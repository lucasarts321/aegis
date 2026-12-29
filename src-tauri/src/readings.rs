//! Training log of shops and NPC panels: the full-size screen goes in a folder
//! and a row in telemetry.sqlite3 points to it, with what was read, what was
//! advised and what changed afterwards. Everything stays on this PC.
//! The WebView names a captured frame, never a file or folder.
use rusqlite::{params, Connection};
use serde::Deserialize;
use serde_json::Value;
use std::{
    path::{Path, PathBuf},
    sync::Mutex,
    time::Duration,
};
use tauri::Manager;

/// Room for the screens of about 25 runs. The oldest runs make way.
const LIMIT: u64 = 2 * 1024 * 1024 * 1024;
const MAX_JSON: usize = 256 * 1024;

#[derive(Deserialize)]
pub struct Note {
    session: i64,
    /// `captured` of the scan this is about. Absent when no frame was taken.
    frame: Option<u64>,
    kind: String,
    status: String,
    reason: Option<String>,
    read: Option<Value>,
}
#[derive(Deserialize)]
pub struct Update {
    id: i64,
    /// The last frame with the panel still open.
    frame: Option<u64>,
    advice: Option<Value>,
    outcome: Option<Value>,
}
struct Store {
    root: PathBuf,
    db: Connection,
}
#[derive(Default)]
pub struct Readings(std::sync::Arc<Mutex<Option<Store>>>);

fn text(v: &Option<Value>) -> Result<Option<String>, String> {
    let s = v.as_ref().filter(|v| !v.is_null()).map(Value::to_string);
    match s {
        Some(s) if s.len() > MAX_JSON => Err("The reading is too long to save.".into()),
        s => Ok(s),
    }
}
fn folder_size(dir: &Path) -> u64 {
    std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|f| f.metadata().ok())
        .map(|m| m.len())
        .sum()
}
impl Store {
    fn open(dir: &Path) -> rusqlite::Result<Self> {
        let db = Connection::open(dir.join("telemetry.sqlite3"))?;
        db.busy_timeout(Duration::from_secs(3))?;
        db.execute_batch(
            "CREATE TABLE IF NOT EXISTS readings(
               id INTEGER PRIMARY KEY, session INTEGER NOT NULL, ms INTEGER NOT NULL,
               version TEXT NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL, reason TEXT,
               file TEXT, closing TEXT, read TEXT, advice TEXT, outcome TEXT);
             CREATE INDEX IF NOT EXISTS readings_session ON readings(session,ms);",
        )?;
        Ok(Self {
            root: dir.join("readings"),
            db,
        })
    }
    /// Frees space, oldest run first. Only folders this module made are
    /// touched, and never the current run. The rows stay.
    fn prune(&self, active: i64, limit: u64) {
        let mut runs: Vec<(i64, PathBuf, u64)> = std::fs::read_dir(&self.root)
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|d| {
                let id = d.file_name().to_str()?.parse().ok()?;
                let path = d.path();
                let size = folder_size(&path);
                Some((id, path, size))
            })
            .collect();
        runs.sort_by_key(|r| r.0);
        let mut total: u64 = runs.iter().map(|r| r.2).sum();
        for (id, path, size) in runs {
            if total <= limit {
                break;
            }
            if id != active && std::fs::remove_dir_all(&path).is_ok() {
                total -= size;
                let _ = self.db.execute(
                    "UPDATE readings SET file=NULL,closing=NULL WHERE session=?1",
                    [id],
                );
            }
        }
    }
    /// Writes one screen and returns its path below the readings folder.
    fn screen(&self, session: i64, name: &str, jpg: &[u8]) -> std::io::Result<String> {
        let dir = self.root.join(session.to_string());
        std::fs::create_dir_all(&dir)?;
        std::fs::write(dir.join(name), jpg)?;
        Ok(format!("{session}/{name}"))
    }
    fn add(&self, n: &Note, ms: u64, jpg: Option<Vec<u8>>) -> Result<i64, String> {
        if n.session <= 0
            || !["shop", "souvenir", "npc", "draft", "unknown"].contains(&n.kind.as_str())
            || !["read", "partial", "unread"].contains(&n.status.as_str())
        {
            return Err("Unknown kind of reading.".into());
        }
        let read = text(&n.read)?;
        let reason: Option<String> = n.reason.as_ref().map(|r| r.chars().take(2000).collect());
        // The log entry matters even if the disk refuses the picture.
        let file = jpg.and_then(|j| {
            self.screen(n.session, &format!("{ms}-{}-{}.jpg", n.kind, n.status), &j)
                .ok()
        });
        self.db
            .execute(
                "INSERT INTO readings(session,ms,version,kind,status,reason,file,read)
                 VALUES(?,?,?,?,?,?,?,?)",
                params![
                    n.session,
                    ms as i64,
                    env!("CARGO_PKG_VERSION"),
                    n.kind,
                    n.status,
                    reason,
                    file,
                    read
                ],
            )
            .map_err(|e| e.to_string())?;
        Ok(self.db.last_insert_rowid())
    }
    fn update(&self, u: &Update, jpg: Option<Vec<u8>>) -> Result<(), String> {
        let (advice, outcome) = (text(&u.advice)?, text(&u.outcome)?);
        let closing = match (jpg, u.frame) {
            (Some(j), Some(ms)) => self
                .db
                .query_row("SELECT session FROM readings WHERE id=?1", [u.id], |r| {
                    r.get::<_, i64>(0)
                })
                .ok()
                .and_then(|s| self.screen(s, &format!("{ms}-closing.jpg"), &j).ok()),
            _ => None,
        };
        self.db
            .execute(
                "UPDATE readings SET advice=COALESCE(?2,advice),outcome=COALESCE(?3,outcome),
                 closing=COALESCE(?4,closing) WHERE id=?1",
                params![u.id, advice, outcome, closing],
            )
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
}
async fn with_store<T: Send + 'static>(
    app: tauri::AppHandle,
    active: i64,
    work: impl FnOnce(&Store) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let shared = app.state::<Readings>().0.clone();
    let dir = app
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut slot = shared.lock().unwrap_or_else(|e| e.into_inner());
        if slot.is_none() {
            let store = Store::open(&dir).map_err(|e| e.to_string())?;
            store.prune(active, LIMIT);
            *slot = Some(store);
        }
        work(slot.as_ref().unwrap())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn reading_note(app: tauri::AppHandle, note: Note) -> Result<i64, String> {
    with_store(app, note.session, move |s| {
        let ms = note.frame.unwrap_or_else(crate::live_review::now);
        s.add(&note, ms, note.frame.and_then(crate::capture::still))
    })
    .await
}
#[tauri::command]
pub async fn reading_update(app: tauri::AppHandle, update: Update) -> Result<(), String> {
    with_store(app, 0, move |s| {
        s.update(&update, update.frame.and_then(crate::capture::still))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn note(session: i64, status: &str) -> Note {
        serde_json::from_value(json!({"session":session,"frame":5,"kind":"shop","status":status,
            "reason":"Check the main item names","read":{"offers":[]}}))
        .unwrap()
    }
    #[test]
    fn a_row_points_to_its_screen_and_gets_the_outcome() {
        let d = tempfile::tempdir().unwrap();
        let s = Store::open(d.path()).unwrap();
        let id = s.add(&note(7, "unread"), 5, Some(b"one".into())).unwrap();
        let u: Update = serde_json::from_value(
            json!({"id":id,"frame":9,"advice":{"title":"Buy"},"outcome":[{"gold":[9,1]}]}),
        )
        .unwrap();
        s.update(&u, Some(b"two".into())).unwrap();
        // A later update without advice keeps what was there.
        let u: Update = serde_json::from_value(json!({"id":id})).unwrap();
        s.update(&u, None).unwrap();
        let row: (String, String, String, String, String) = s
            .db
            .query_row(
                "SELECT file,closing,reason,advice,outcome FROM readings",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
            )
            .unwrap();
        assert_eq!(row.0, "7/5-shop-unread.jpg");
        assert_eq!(std::fs::read(s.root.join(&row.0)).unwrap(), b"one");
        assert_eq!(std::fs::read(s.root.join(&row.1)).unwrap(), b"two");
        assert_eq!(row.2, "Check the main item names");
        assert_eq!(row.3, r#"{"title":"Buy"}"#);
        assert_eq!(row.4, r#"[{"gold":[9,1]}]"#);
    }
    #[test]
    fn logs_without_a_picture_and_rejects_unknown_kinds() {
        let d = tempfile::tempdir().unwrap();
        let s = Store::open(d.path()).unwrap();
        assert!(s.add(&note(7, "unread"), 5, None).is_ok());
        assert!(s.add(&note(0, "unread"), 5, None).is_err());
        assert!(s.add(&note(7, "../x"), 5, None).is_err());
        assert!(!s.root.exists());
    }
    #[test]
    fn makes_room_from_the_oldest_run_and_leaves_other_folders() {
        let d = tempfile::tempdir().unwrap();
        let s = Store::open(d.path()).unwrap();
        for run in [1, 2, 3] {
            s.add(&note(run, "read"), 5, Some(vec![0; 100])).unwrap();
        }
        std::fs::create_dir(s.root.join("keep")).unwrap();
        std::fs::write(s.root.join("keep").join("a"), vec![0; 900]).unwrap();
        s.prune(1, 200);
        assert!(s.root.join("1").exists(), "the current run stays");
        assert!(!s.root.join("2").exists());
        assert!(s.root.join("3").exists() && s.root.join("keep").exists());
        let gone: i64 = s
            .db
            .query_row("SELECT count(*) FROM readings WHERE file IS NULL", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(gone, 1);
    }
}
