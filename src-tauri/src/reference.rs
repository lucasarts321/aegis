//! Lazily index the packaged reference art, independently of match recording.
//! Metadata stays in memory after the SQLite sync. Read image bytes only on demand.
use base64::{engine::general_purpose::STANDARD, Engine};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    fs,
    io::Read,
    path::{Path, PathBuf},
    sync::{Arc, OnceLock},
};
use tauri::Manager;

#[derive(Clone, Deserialize, Serialize, PartialEq)]
pub struct Entry {
    #[serde(skip_deserializing)]
    collection: String,
    kind: String,
    key: String,
    name: String,
    path: String,
    source: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    hero: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    category: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pool: Option<Vec<String>>,
}

pub(crate) struct Library {
    root: PathBuf,
    /// Copied from the player's own game. The catalogs ship without pictures.
    art: PathBuf,
    entries: Vec<Entry>,
    paths: HashSet<String>,
}

#[derive(Default)]
pub struct Index(OnceLock<Result<Arc<Library>, String>>);

pub(crate) fn packaged_root() -> Result<PathBuf, String> {
    let mut dir = std::env::current_exe().map_err(|e| e.to_string())?;
    dir.set_file_name("reference");
    #[cfg(debug_assertions)]
    if !dir.is_dir() {
        return Ok(Path::new(env!("CARGO_MANIFEST_DIR")).join("../reference"));
    }
    Ok(dir)
}

fn read_entries(db: &Connection) -> rusqlite::Result<Vec<Entry>> {
    let mut query = db.prepare(
        "SELECT collection, kind, key, name, path, source, description, hero, category, pool
         FROM reference_assets ORDER BY collection, kind, key",
    )?;
    let rows = query.query_map([], |r| {
        Ok(Entry {
            collection: r.get(0)?,
            kind: r.get(1)?,
            key: r.get(2)?,
            name: r.get(3)?,
            path: r.get(4)?,
            source: r.get(5)?,
            description: r.get(6)?,
            hero: r.get(7)?,
            category: r.get(8)?,
            pool: r
                .get::<_, Option<String>>(9)?
                .map(|text| serde_json::from_str(&text))
                .transpose()
                .map_err(|e| {
                    rusqlite::Error::FromSqlConversionFailure(
                        9,
                        rusqlite::types::Type::Text,
                        Box::new(e),
                    )
                })?,
        })
    })?;
    rows.collect()
}

// A version change can add, rename or remove assets. Either the entire new
// catalog is committed or the prior index is left intact.
fn sync(db: &mut Connection, assets: &[Entry]) -> rusqlite::Result<Vec<Entry>> {
    let tx = db.transaction()?;
    tx.execute_batch(
        "CREATE TABLE IF NOT EXISTS reference_assets(
           collection TEXT NOT NULL, kind TEXT NOT NULL, key TEXT NOT NULL,
           name TEXT NOT NULL, path TEXT NOT NULL, source TEXT NOT NULL,
           description TEXT, hero TEXT, category TEXT, pool TEXT,
           PRIMARY KEY(collection, kind, key)
         ) WITHOUT ROWID",
    )?;
    let has_pool: bool = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM pragma_table_info('reference_assets') WHERE name='pool')",
        [],
        |row| row.get(0),
    )?;
    if !has_pool {
        tx.execute("ALTER TABLE reference_assets ADD COLUMN pool TEXT", [])?;
    }
    let mut indexed = read_entries(&tx)?;
    if indexed != assets {
        tx.execute("DELETE FROM reference_assets", [])?;
        {
            let mut put = tx.prepare(
                "INSERT INTO reference_assets
                 (collection, kind, key, name, path, source, description, hero, category, pool)
                 VALUES (?,?,?,?,?,?,?,?,?,?)",
            )?;
            for a in assets {
                put.execute(params![
                    a.collection,
                    a.kind,
                    a.key,
                    a.name,
                    a.path,
                    a.source,
                    a.description,
                    a.hero,
                    a.category,
                    a.pool
                        .as_ref()
                        .map(serde_json::to_string)
                        .transpose()
                        .map_err(|e| rusqlite::Error::ToSqlConversionFailure(Box::new(e)))?
                ])?;
            }
        }
        indexed = read_entries(&tx)?;
    }
    tx.commit()?;
    Ok(indexed)
}

fn acceptable(path: &str, collection: &str) -> bool {
    path.split('/').next() == Some(collection)
        && path
            .split('/')
            .all(|s| !s.is_empty() && !s.ends_with(['.', ' ']) && !s.contains(['\\', ':', '\0']))
        && matches!(
            Path::new(path).extension().and_then(|s| s.to_str()),
            Some("png" | "jpg" | "jpeg" | "webp")
        )
}

// Reject links (including NTFS junctions) at every level. Re-check when
// opening each image because the filesystem may have changed since indexing.
fn checked(root: &Path, relative: &str) -> Result<PathBuf, String> {
    let mut path = root.to_owned();
    for part in std::iter::once("").chain(relative.split('/')) {
        if !part.is_empty() {
            path.push(part);
        }
        let meta = fs::symlink_metadata(&path).map_err(|_| "Reference file missing.")?;
        #[cfg(windows)]
        let link = {
            use std::os::windows::fs::MetadataExt;
            meta.file_attributes() & 0x400 != 0 // FILE_ATTRIBUTE_REPARSE_POINT
        };
        #[cfg(not(windows))]
        let link = meta.is_symlink();
        if link {
            return Err("Linked reference paths are not supported.".into());
        }
    }
    if !path.is_file() {
        return Err("Invalid reference file.".into());
    }
    Ok(path)
}

impl Library {
    pub(crate) fn load(root: PathBuf, data: PathBuf) -> Result<Self, String> {
        let mut assets = Vec::new();
        for collection in ["dota", "midway"] {
            let relative = format!("{collection}/catalog.json");
            if !root.join(&relative).exists() {
                continue;
            }
            let file = checked(&root, &relative)?;
            let json = fs::read(file).map_err(|e| e.to_string())?;
            let list: Vec<Entry> = serde_json::from_slice(&json)
                .map_err(|e| format!("Invalid {collection} reference catalog. {e}"))?;
            for mut entry in list {
                if !acceptable(&entry.path, collection) {
                    return Err(format!("Invalid reference image path for {}.", entry.name));
                }
                entry.collection = collection.to_owned();
                assets.push(entry);
            }
        }
        if assets.is_empty() {
            return Err(
                "Missing reference catalogs. Keep the reference folder beside Aegis.exe.".into(),
            );
        }
        assets.sort_unstable_by(|a, b| {
            (&a.collection, &a.kind, &a.key).cmp(&(&b.collection, &b.kind, &b.key))
        });
        fs::create_dir_all(&data).map_err(|e| e.to_string())?;
        let mut db = Connection::open(data.join("reference.sqlite3")).map_err(|e| e.to_string())?;
        let entries = sync(&mut db, &assets).map_err(|e| e.to_string())?;
        let paths = entries.iter().map(|e| e.path.clone()).collect();
        Ok(Self {
            root,
            art: crate::setup::art_dir(&data),
            entries,
            paths,
        })
    }

    pub(crate) fn has_hero(&self, key: &str) -> bool {
        self.entries
            .iter()
            .any(|e| e.collection == "midway" && e.kind == "hero" && e.key == key)
    }

    // The phone and desktop share one allowlist and the same checks on each read.
    pub(crate) fn image_bytes(&self, path: &str) -> Result<(&'static str, Vec<u8>), String> {
        let render = path
            .strip_prefix("renders/")
            .and_then(|p| p.strip_suffix(".png"))
            .is_some_and(|hero| self.has_hero(hero));
        if !render && path != aegis_art::COURIER && !self.paths.contains(path) {
            return Err("Unknown reference image.".into());
        }
        const LIMIT: u64 = 8 * 1024 * 1024;
        let place = checked(&self.art, path).or_else(|_| checked(&self.root, path))?;
        let file = fs::File::open(place).map_err(|e| e.to_string())?;
        let mut bytes = Vec::new();
        file.take(LIMIT + 1)
            .read_to_end(&mut bytes)
            .map_err(|e| e.to_string())?;
        if bytes.len() as u64 > LIMIT {
            return Err("Reference image exceeds 8 MiB.".into());
        }
        let mime = match bytes.as_slice() {
            [137, 80, 78, 71, 13, 10, 26, 10, ..] => "image/png",
            [255, 216, 255, ..] => "image/jpeg",
            b if b.starts_with(b"RIFF") && b.get(8..12) == Some(b"WEBP") => "image/webp",
            _ => return Err("Unsupported reference image.".into()),
        };
        Ok((mime, bytes))
    }

    fn image(&self, path: &str) -> Result<String, String> {
        let (mime, bytes) = self.image_bytes(path)?;
        let mut url = format!("data:{mime};base64,");
        STANDARD.encode_string(bytes, &mut url);
        Ok(url)
    }
}

pub(crate) fn library(app: &tauri::AppHandle) -> Result<&Arc<Library>, String> {
    app.state::<Index>()
        .inner()
        .0
        .get_or_init(|| {
            Library::load(
                packaged_root()?,
                app.path().app_local_data_dir().map_err(|e| e.to_string())?,
            )
            .map(Arc::new)
        })
        .as_ref()
        .map_err(Clone::clone)
}

#[tauri::command]
pub async fn reference_catalog(app: tauri::AppHandle) -> Result<Vec<Entry>, String> {
    tauri::async_runtime::spawn_blocking(move || Ok(library(&app)?.entries.clone()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn reference_image(app: tauri::AppHandle, path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || library(&app)?.image(&path))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const PIXEL: &str = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

    fn fixture(root: &Path, collection: &str, keys: &[&str]) {
        let dir = root.join(collection);
        fs::create_dir_all(dir.join("heroes")).unwrap();
        let entries: Vec<_> = keys
            .iter()
            .map(|key| {
                json!({
                    "kind": "hero", "key": key, "name": "Test hero",
                    "path": format!("{collection}/heroes/test.png"), "source": "fixture",
                    "collection": "ignored", "category":"Strength"
                })
            })
            .collect();
        fs::write(
            dir.join("catalog.json"),
            serde_json::to_vec(&entries).unwrap(),
        )
        .unwrap();
        fs::write(dir.join("heroes/test.png"), STANDARD.decode(PIXEL).unwrap()).unwrap();
    }

    #[test]
    fn reopens_updates_and_rolls_back_invalid_imports() {
        let base = tempfile::tempdir().unwrap();
        let root = base.path().join("reference");
        let data = base.path().join("data");
        let load = || Library::load(root.clone(), data.clone());
        fixture(&root, "dota", &["one", "two"]);
        fixture(&root, "midway", &["one"]);
        let lib = load().unwrap();
        assert_eq!(lib.entries.len(), 3);
        assert_eq!(lib.paths.len(), 2);
        let row = serde_json::to_value(&lib.entries[2]).unwrap();
        assert_eq!(row["collection"], "midway");
        assert_eq!(row["category"], "Strength");
        assert!(row.get("hero").is_none());
        assert!(load().unwrap().entries == lib.entries);
        fixture(&root, "dota", &["duplicate", "duplicate"]);
        assert!(load().is_err());
        let conn = Connection::open(data.join("reference.sqlite3")).unwrap();
        assert!(read_entries(&conn).unwrap() == lib.entries);
        fixture(&root, "dota", &["new"]);
        let updated = load().unwrap();
        assert_eq!(updated.entries[0].key, "new");
        assert_eq!(read_entries(&conn).unwrap().len(), 2);
    }

    #[test]
    fn adds_and_persists_optional_hero_pool() {
        let base = tempfile::tempdir().unwrap();
        let root = base.path().join("reference");
        let data = base.path().join("data");
        let load = || Library::load(root.clone(), data.clone()).unwrap();
        fixture(&root, "midway", &["one", "two"]);
        let original = load();
        let db = Connection::open(data.join("reference.sqlite3")).unwrap();
        db.execute("ALTER TABLE reference_assets DROP COLUMN pool", [])
            .unwrap();
        assert!(load().entries == original.entries);
        let mut catalog = serde_json::to_value(&original.entries).unwrap();
        let names = json!(["Dawnbreaker", "Timbersaw"]);
        catalog[0]["pool"] = names.clone();
        fs::write(root.join("midway/catalog.json"), catalog.to_string()).unwrap();
        assert_eq!(serde_json::to_value(&load().entries).unwrap(), catalog);
        let stored: String = db
            .query_row(
                "SELECT pool FROM reference_assets WHERE key='one'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(stored, names.to_string());
        assert_eq!(
            serde_json::to_value(read_entries(&db).unwrap()).unwrap(),
            catalog
        );
    }

    #[test]
    fn reads_only_indexed_valid_images() {
        let base = tempfile::tempdir().unwrap();
        let root = base.path().join("reference");
        fixture(&root, "dota", &["one"]);
        let lib = Library::load(root.clone(), base.path().join("data")).unwrap();
        let path = "dota/heroes/test.png";
        assert_eq!(
            lib.image(path).unwrap(),
            format!("data:image/png;base64,{PIXEL}")
        );
        fs::copy(root.join(path), root.join("dota/other.png")).unwrap();
        assert!(lib.image("dota/other.png").is_err());
        assert!(lib.image("dota/heroes/../heroes/test.png").is_err());
        fs::write(root.join(path), b"not an image").unwrap();
        assert!(lib.image(path).is_err());
        fs::remove_file(root.join(path)).unwrap();
        assert!(lib.image(path).is_err());
    }

    #[test]
    fn rejects_links_introduced_after_indexing() {
        let base = tempfile::tempdir().unwrap();
        let root = base.path().join("reference");
        fixture(&root, "dota", &["one"]);
        let lib = Library::load(root.clone(), base.path().join("data")).unwrap();
        let directory = root.join("dota/heroes");
        let outside = base.path().join("outside");
        fs::rename(&directory, &outside).unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(&outside, &directory).unwrap();
        #[cfg(windows)]
        // Directory junctions work on NTFS without developer mode.
        assert!(std::process::Command::new("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-Command",
                "New-Item -ItemType Junction -Path $env:TEST_LINK -Target $env:TEST_TARGET -ErrorAction Stop | Out-Null"])
            .env("TEST_LINK", &directory)
            .env("TEST_TARGET", &outside)
            .status().unwrap().success());
        assert!(directory.join("test.png").is_file());
        assert!(lib.image("dota/heroes/test.png").is_err());
    }

    #[test]
    fn rejects_unsafe_manifest_paths() {
        for p in [
            "dota/../secret.png",
            "dota//secret.png",
            "dota/./secret.png",
            "dota/.. /secret.png",
            r"dota/..\secret.png",
            r"dota/C:\secret.png",
            "dota/secret:ads.png",
            "/dota/path.png",
            "midway/path.png",
            "dota/secret.svg",
            "dota/secret.exe",
        ] {
            assert!(!acceptable(p, "dota"), "{p}");
        }
    }

    #[test]
    fn verifies_catalogs_and_the_pictures_that_were_copied() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../reference");
        if !["midway", "dota"]
            .iter()
            .any(|dir| root.join(dir).join("catalog.json").is_file())
        {
            return;
        }
        let data = tempfile::tempdir().unwrap();
        let lib = Library::load(root.clone(), data.path().to_owned()).unwrap();
        // The pictures are not in the repository. See npm run art.
        if !root.join("midway/baby-roshan.png").is_file() {
            return;
        }
        for path in &lib.paths {
            lib.image(path).unwrap_or_else(|e| panic!("{path} — {e}"));
        }
        println!(
            "Verified {} entries and {} image files",
            lib.entries.len(),
            lib.paths.len()
        );
    }
}
