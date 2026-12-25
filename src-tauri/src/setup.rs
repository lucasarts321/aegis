//! Gets a new PC ready without asking: finds Dota 2, connects its game feed
//! and copies the pictures Aegis shows from the player's own game. Aegis is
//! shared without Valve's artwork, so every PC makes its own copy.
use crate::reference;
use serde::Serialize;
use std::{
    fs,
    io::ErrorKind,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};
use tauri::{ipc::Response, Manager};

#[derive(Clone, Default, Serialize)]
pub struct Status {
    working: bool,
    done: usize,
    total: usize,
    /// The Dota folder in use.
    dota: Option<String>,
    /// Names of heroes, items and so on without a picture.
    missing: Vec<String>,
    error: Option<String>,
}
#[derive(Clone, Default)]
pub struct Setup(Arc<Mutex<Status>>);
impl Setup {
    fn change(&self, edit: impl FnOnce(&mut Status)) {
        edit(&mut self.0.lock().unwrap_or_else(|e| e.into_inner()));
    }
    /// False when another run is already going.
    fn begin(&self) -> bool {
        let mut free = false;
        self.change(|s| {
            free = !s.working;
            if free {
                *s = Status {
                    working: true,
                    ..Default::default()
                };
            }
        });
        free
    }
}

pub fn art_dir(data: &Path) -> PathBuf {
    data.join("art")
}
fn text(path: &Path) -> Option<String> {
    Some(fs::read_to_string(path).ok()?.trim().to_owned())
}

fn valid(key: &str) -> bool {
    key.len() == 32
        && key
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}
fn feed(key: &str) -> String {
    let rows: String = ["provider", "map", "player", "hero", "items", "abilities"]
        .map(|k| format!("        \"{k}\" \"1\"\r\n"))
        .concat();
    let settings: String = [
        ("uri", format!("http://127.0.0.1:41906/gsi/{key}")),
        ("timeout", "5.0".into()),
        ("buffer", "0.2".into()),
        ("throttle", "0.5".into()),
        ("heartbeat", "10.0".into()),
    ]
    .map(|(k, v)| format!("    \"{k}\" \"{v}\"\r\n"))
    .concat();
    format!(
        "\"Aegis local telemetry\"\r\n{{\r\n{settings}    \"data\"\r\n    {{\r\n{rows}    }}\r\n}}\r\n"
    )
}
/// Asks Dota to report matches to this PC only. The key keeps other programs
/// out. A file that differs is someone's own, so it is never changed.
fn connect(game: &Path, data: &Path) -> Result<(), String> {
    let folder = game.join("dota/cfg/gamestate_integration");
    let (file, saved) = (
        folder.join("gamestate_integration_aegis.cfg"),
        data.join("gsi.key"),
    );
    let there = match fs::read_to_string(&file) {
        Ok(t) => Some(t),
        Err(e) if e.kind() == ErrorKind::NotFound => None,
        Err(_) => return Err("Aegis can’t read its Dota feed file.".into()),
    };
    let key = match (text(&saved), &there) {
        (Some(key), _) if valid(&key) => key,
        (Some(_), _) => return Err("The saved Dota feed key is damaged.".into()),
        // Aegis was removed and installed again. Dota still has the key.
        (None, Some(old)) => old
            .split_once("/gsi/")
            .and_then(|(_, rest)| rest.get(..32))
            .filter(|key| valid(key))
            .ok_or("Another Aegis feed file is in the Dota folder. I left it alone.")?
            .to_owned(),
        (None, None) => uuid::Uuid::new_v4().simple().to_string(),
    };
    let same = |a: &str, b: &str| a.split_whitespace().eq(b.split_whitespace());
    match there {
        Some(old) if !same(&old, &feed(&key)) => {
            return Err("Another Aegis feed file is in the Dota folder. I left it alone.".into())
        }
        Some(_) => {}
        None => fs::create_dir_all(&folder)
            .and_then(|()| fs::write(&file, feed(&key)))
            .map_err(|_| "Aegis can’t write its feed file to the Dota folder.")?,
    }
    fs::create_dir_all(data)
        .and_then(|()| fs::write(saved, key))
        .map_err(|_| "Aegis can’t save its Dota feed key.".into())
}

fn prepare(status: &Setup, catalogs: &Path, data: &Path) {
    let chosen = text(&data.join("dota-folder.txt")).map(PathBuf::from);
    let game = aegis_art::game_folder(chosen.as_deref());
    let error = game.as_deref().and_then(|g| connect(g, data).err());
    status.change(|s| {
        s.dota = game.as_ref().map(|g| g.display().to_string());
        s.error = error;
    });
    // Copy again only after Dota or Aegis changes, or when some were missing.
    let art = art_dir(data);
    let note = art.join("copied.txt");
    let now = game.as_deref().and_then(aegis_art::stamp);
    let mark = now.map(|n| format!("{} {n}", env!("CARGO_PKG_VERSION")));
    if mark.is_some() && text(&note) == mark {
        return;
    }
    let result = aegis_art::fill(catalogs, &art, game.as_deref(), true, |done, total| {
        status.change(|s| (s.done, s.total) = (s.done.max(done), total))
    });
    match result {
        Ok(report) => {
            if let (true, Some(mark)) = (report.missing.is_empty(), mark) {
                let _ = fs::write(note, mark);
            }
            status.change(|s| s.missing = report.missing);
        }
        Err(e) => status.change(|s| s.error = Some(e)),
    }
}

pub fn start(app: &tauri::AppHandle) {
    let status = app.state::<Setup>().inner().clone();
    let (Ok(data), Ok(catalogs)) = (app.path().app_local_data_dir(), reference::packaged_root())
    else {
        return;
    };
    if !status.begin() {
        return;
    }
    std::thread::spawn(move || {
        // A failure in here must not leave the screen saying "working".
        let run = std::panic::AssertUnwindSafe(|| prepare(&status, &catalogs, &data));
        let failed = std::panic::catch_unwind(run).is_err();
        status.change(|s| {
            s.working = false;
            if failed {
                s.error = Some("Copying Dota’s pictures failed.".into());
            }
        });
    });
}

#[tauri::command]
pub fn setup_status(status: tauri::State<'_, Setup>) -> Status {
    status.0.lock().unwrap_or_else(|e| e.into_inner()).clone()
}
/// Remembers the folder the player names, then tries again.
#[tauri::command]
pub async fn setup_folder(app: tauri::AppHandle, path: Option<String>) -> Result<(), String> {
    let data = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    if let Some(path) = path {
        let path = PathBuf::from(path.trim().trim_matches('"'));
        let game = aegis_art::inside(&path).ok_or("Dota 2 isn’t in that folder.")?;
        fs::create_dir_all(&data)
            .and_then(|()| fs::write(data.join("dota-folder.txt"), game.display().to_string()))
            .map_err(|_| "Aegis can’t save that folder.")?;
    }
    start(&app);
    Ok(())
}
/// The large hero on the home screen: a still, or the moving clip.
#[tauri::command]
pub async fn hero_render(
    app: tauri::AppHandle,
    hero: String,
    moving: bool,
) -> Result<Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let data = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
        if !reference::library(&app)?.has_hero(&hero) {
            return Err("Unknown hero.".to_string());
        }
        let file = aegis_art::render(&art_dir(&data), &hero, moving)
            .ok_or("This picture is not available.")?;
        fs::read(file).map(Response::new).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn connects_dota_once_and_keeps_the_key() {
        let d = tempfile::tempdir().unwrap();
        let (game, data) = (d.path().join("game"), d.path().join("data"));
        let file = game.join("dota/cfg/gamestate_integration/gamestate_integration_aegis.cfg");
        connect(&game, &data).unwrap();
        let (key, cfg) = (text(&data.join("gsi.key")).unwrap(), text(&file).unwrap());
        assert!(valid(&key) && cfg.contains(&format!("127.0.0.1:41906/gsi/{key}\"")));
        connect(&game, &data).unwrap();
        assert_eq!(text(&file).unwrap(), cfg);
        // Reinstalled: the key comes back from Dota's own file.
        fs::remove_dir_all(&data).unwrap();
        connect(&game, &data).unwrap();
        assert_eq!(text(&data.join("gsi.key")).unwrap(), key);
        // Someone's own settings stay as they are.
        let own = cfg.replace("0.5", "1.0");
        fs::write(&file, &own).unwrap();
        assert!(connect(&game, &data).is_err());
        assert_eq!(text(&file).unwrap(), own);
    }
    /// The file the older setup script wrote must not count as foreign.
    #[test]
    fn accepts_the_file_from_the_setup_script() {
        let d = tempfile::tempdir().unwrap();
        let (game, data) = (d.path().join("game"), d.path().join("data"));
        let key = "0123456789abcdef0123456789abcdef";
        let script = include_str!("../../setup-gsi.ps1");
        let (_, rest) = script.split_once("$cfg=@\"").unwrap();
        let cfg = rest.split_once("\"@").unwrap().0.replace("$key", key);
        let folder = game.join("dota/cfg/gamestate_integration");
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join("gamestate_integration_aegis.cfg"), &cfg).unwrap();
        connect(&game, &data).unwrap();
        assert_eq!(text(&data.join("gsi.key")).as_deref(), Some(key));
    }
}
