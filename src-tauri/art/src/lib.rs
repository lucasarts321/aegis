//! Aegis ships without Valve's artwork. This crate gives each player their own
//! copy: from the Dota 2 folder on their PC first, then from Valve's servers.
//! It only reads game files. It never changes them or talks to the game.
mod steam;
mod vpk;
mod vtex;
pub use steam::{game_folder, inside};

use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashSet},
    fs, io,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicUsize, Ordering},
        Mutex,
    },
    time::Duration,
};

const SITE: &str = "https://cdn.steamstatic.com/apps/dota2/";
/// Not a catalog entry. The courier shown beside the hero count.
pub const COURIER: &str = "midway/baby-roshan.png";
const COURIER_SOURCE: &str =
    "panorama/images/econ/courier/baby_rosh/babyroshan_dark_carnival_png.vtex_c";
const LIMIT: u64 = 48 * 1024 * 1024;

#[derive(Deserialize)]
struct Row {
    name: String,
    path: String,
    source: String,
}

/// Where one picture can come from, best first.
#[derive(Debug, Default, PartialEq)]
struct Places {
    package: Option<String>,
    file: Option<String>,
    url: Option<String>,
}
fn places(source: &str) -> Places {
    let mut found = Places::default();
    if let Some(path) = source.strip_prefix("steam://570/game/") {
        found.file = Some(path.into());
        return found;
    }
    if let Some(path) = source.strip_prefix("vpk://dota/") {
        found.package = Some(path.into());
        let rest = path.strip_prefix("panorama/images/").unwrap_or_default();
        let name = rest
            .rsplit('/')
            .next()
            .unwrap_or_default()
            .trim_end_matches(".vtex_c")
            .trim_end_matches("_png")
            .trim_end_matches("_psd");
        let folder = rest.split('/').next().unwrap_or_default();
        found.url = match folder {
            "heroes" => Some(("heroes", name.trim_start_matches("npc_dota_hero_"))),
            "items" => Some(("items", name)),
            "spellicons" => Some(("abilities", name)),
            _ => None,
        }
        .map(|(folder, name)| {
            let name = name.trim_end_matches("_carnival");
            format!("{SITE}images/dota_react/{folder}/{name}.png")
        });
        return found;
    }
    if let Some(rest) = source.strip_prefix(&format!("{SITE}images/dota_react/")) {
        found.url = Some(source.into());
        let name = rest.trim_end_matches(".png");
        found.package = match name.split_once('/') {
            Some(("heroes", n)) => Some(format!("heroes/npc_dota_hero_{n}")),
            Some(("items", n)) => Some(format!("items/{n}")),
            Some(("abilities", n)) => Some(format!("spellicons/{n}")),
            _ => None,
        }
        .map(|p| format!("panorama/images/{p}_png.vtex_c"));
    }
    found
}

fn picture(bytes: &[u8]) -> bool {
    bytes.starts_with(&[137, 80, 78, 71, 13, 10, 26, 10])
}
/// Never leaves half a file behind, and leaves an unchanged one alone.
fn save(path: &Path, bytes: &[u8]) -> io::Result<()> {
    if fs::read(path).is_ok_and(|old| old == bytes) {
        return Ok(());
    }
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let part = path.with_extension("part");
    fs::write(&part, bytes)?;
    fs::rename(part, path)
}
fn client() -> Option<reqwest::blocking::Client> {
    reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(60))
        .connect_timeout(Duration::from_secs(8))
        .https_only(true)
        .user_agent("Aegis")
        .build()
        .ok()
}
fn download(web: &reqwest::blocking::Client, url: &str) -> Option<Vec<u8>> {
    use std::io::Read;
    for _ in 0..2 {
        let Ok(reply) = web.get(url).send() else {
            continue;
        };
        if !reply.status().is_success() {
            if reply.status().is_server_error() {
                continue;
            }
            return None;
        }
        let mut bytes = Vec::new();
        if reply.take(LIMIT + 1).read_to_end(&mut bytes).is_ok() && bytes.len() as u64 <= LIMIT {
            return Some(bytes);
        }
    }
    None
}

/// Changes whenever Steam updates the game's pictures.
pub fn stamp(game: &Path) -> Option<String> {
    let meta = fs::metadata(game.join("dota/pak01_dir.vpk")).ok()?;
    let time = meta.modified().ok()?.duration_since(std::time::UNIX_EPOCH);
    Some(format!("{}-{}", meta.len(), time.ok()?.as_secs()))
}

#[derive(Clone, Debug, Default, Serialize)]
pub struct Report {
    pub total: usize,
    pub from_game: usize,
    pub from_web: usize,
    /// Already on disk. Neither source had it this time.
    pub kept: usize,
    /// Names of heroes, items and so on that have no picture.
    pub missing: Vec<String>,
}

/// Puts every picture named by the catalogs in `catalogs` under `out`.
/// `step` hears how many of the pictures are done.
pub fn fill(
    catalogs: &Path,
    out: &Path,
    game: Option<&Path>,
    online: bool,
    step: impl Fn(usize, usize) + Sync,
) -> Result<Report, String> {
    let mut wanted = BTreeMap::new();
    for collection in ["dota", "midway"] {
        let file = catalogs.join(collection).join("catalog.json");
        let text = fs::read(&file).map_err(|e| format!("{}: {e}", file.display()))?;
        let rows: Vec<Row> = serde_json::from_slice(&text).map_err(|e| e.to_string())?;
        for row in rows {
            let inside = row.path.split('/').all(|p| {
                !p.is_empty()
                    && p.chars()
                        .all(|c| c.is_ascii_alphanumeric() || "_-.".contains(c))
                    && !p.starts_with('.')
            });
            if !inside || !row.path.ends_with(".png") {
                return Err(format!("Unsafe picture path for {}.", row.name));
            }
            wanted
                .entry(row.path)
                .or_insert((row.name, places(&row.source)));
        }
    }
    let courier = places(&format!("vpk://dota/{COURIER_SOURCE}"));
    wanted.insert(COURIER.into(), ("Baby Roshan".into(), courier));

    let names: HashSet<&str> = wanted
        .values()
        .filter_map(|(_, p)| p.package.as_deref())
        .collect();
    let package = game
        .and_then(|g| vpk::Vpk::open(&g.join("dota/pak01_dir.vpk"), |p| names.contains(p)).ok());
    let web = online.then(client).flatten();
    let total = wanted.len();
    let report = Mutex::new(Report {
        total,
        ..Default::default()
    });
    let next = AtomicUsize::new(0);
    let list: Vec<_> = wanted.iter().collect();
    std::thread::scope(|s| {
        for _ in 0..8 {
            s.spawn(|| {
                while let Some((path, (name, from))) =
                    list.get(next.fetch_add(1, Ordering::Relaxed))
                {
                    let target = out.join(path);
                    let local = from
                        .package
                        .as_deref()
                        .and_then(|p| package.as_ref()?.read(p)?.ok())
                        .or_else(|| fs::read(game?.join(from.file.as_ref()?)).ok())
                        .and_then(|b| vtex::to_png(&b))
                        .is_some_and(|b| save(&target, &b).is_ok());
                    let have = !local && target.is_file();
                    let online = !local
                        && !have
                        && from
                            .url
                            .as_deref()
                            .and_then(|url| download(web.as_ref()?, url))
                            .is_some_and(|b| picture(&b) && save(&target, &b).is_ok());
                    let mut r = report.lock().unwrap();
                    if local {
                        r.from_game += 1;
                    } else if online {
                        r.from_web += 1;
                    } else if have {
                        r.kept += 1;
                    } else {
                        r.missing.push(name.clone());
                    }
                    let done = r.from_game + r.from_web + r.kept + r.missing.len();
                    drop(r);
                    step(done, total);
                }
            });
        }
    });
    let mut report = report.into_inner().unwrap();
    report.missing.sort();
    report.missing.dedup();
    Ok(report)
}

/// The large moving hero (`webm`) and its still (`png`) from Valve's hero
/// pages. Fetched once, when first shown. `hero` must come from a catalog.
pub fn render(out: &Path, hero: &str, moving: bool) -> Option<PathBuf> {
    if hero.is_empty() || !hero.bytes().all(|c| c.is_ascii_lowercase() || c == b'_') {
        return None;
    }
    let kind = if moving { "webm" } else { "png" };
    let file = out.join("renders").join(format!("{hero}.{kind}"));
    if file.is_file() {
        return Some(file);
    }
    let url = format!("{SITE}videos/dota_react/heroes/renders/{hero}.{kind}");
    let bytes = download(&client()?, &url)?;
    let good = if moving {
        bytes.starts_with(&[0x1a, 0x45, 0xdf, 0xa3])
    } else {
        picture(&bytes)
    };
    (good && save(&file, &bytes).is_ok()).then_some(file)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn each_source_has_its_places() {
        let p = places("vpk://dota/panorama/images/heroes/npc_dota_hero_axe_carnival_png.vtex_c");
        assert!(p.url.unwrap().ends_with("/heroes/axe.png"));
        let p = places(&format!("{SITE}images/dota_react/abilities/some_spell.png"));
        assert_eq!(
            p.package.as_deref(),
            Some("panorama/images/spellicons/some_spell_png.vtex_c")
        );
        assert_eq!(places("https://example.com/a.png"), Places::default());
    }
    #[test]
    fn missing_pictures_are_named_and_old_ones_stay() {
        let d = tempfile::tempdir().unwrap();
        for (c, keys) in [("dota", vec!["one"]), ("midway", vec!["two", "three"])] {
            let rows: Vec<_> = keys
                .iter()
                .map(|k| {
                    serde_json::json!({"name":k,"path":format!("{c}/items/{k}.png"),
                    "source":format!("vpk://dota/panorama/images/items/{k}_png.vtex_c")})
                })
                .collect();
            fs::create_dir_all(d.path().join(c)).unwrap();
            fs::write(
                d.path().join(c).join("catalog.json"),
                serde_json::to_vec(&rows).unwrap(),
            )
            .unwrap();
        }
        let out = d.path().join("art");
        save(&out.join("midway/items/two.png"), b"old").unwrap();
        let r = fill(d.path(), &out, None, false, |_, _| {}).unwrap();
        assert_eq!((r.total, r.kept), (4, 1));
        assert_eq!(r.missing, ["Baby Roshan", "one", "three"]);
        let bad = r#"[{"name":"x","path":"dota/../../x.png","source":""}]"#;
        fs::write(d.path().join("dota/catalog.json"), bad).unwrap();
        assert!(fill(d.path(), &out, None, false, |_, _| {}).is_err());
        assert_eq!(render(&out, "../axe", false), None);
    }
}
