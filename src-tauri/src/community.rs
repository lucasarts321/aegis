//! User-reviewed builds are isolated from match telemetry and the chat archive.
use rusqlite::{Connection, OptionalExtension};
use serde_json::Value;
use tauri::{Manager, Url};

fn checked_link(raw: &str) -> Result<Url, String> {
    const BAD: &str = "Use a public HTTPS link without credentials or custom ports.";
    if raw.len() > 2048
        || !raw.starts_with("https://")
        || raw
            .chars()
            .any(|c| c.is_control() || c.is_whitespace() || matches!(c, '\\' | '"' | '<' | '>'))
    {
        return Err(BAD.into());
    }
    let u = Url::parse(raw).map_err(|_| BAD)?;
    let host = u.domain().ok_or(BAD)?;
    let top = host.rsplit('.').next().ok_or(BAD)?;
    let label_ok = |s: &str| {
        !s.is_empty()
            && s.len() <= 63
            && !s.starts_with('-')
            && !s.ends_with('-')
            && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
    };
    if u.scheme() != "https"
        || u.port().is_some()
        || !u.username().is_empty()
        || u.password().is_some()
        || !host.contains('.')
        || !host.split('.').all(label_ok)
        || top.len() < 2
        || !top.bytes().all(|b| b.is_ascii_alphabetic())
        || matches!(
            top,
            "localhost" | "local" | "lan" | "internal" | "home" | "onion"
        )
    {
        return Err(BAD.into());
    }
    Ok(u)
}

fn library(app: &tauri::AppHandle) -> Result<Connection, String> {
    let path = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    let db = Connection::open(path.join("community.sqlite3")).map_err(|e| e.to_string())?;
    db.execute_batch("PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS library(id INTEGER PRIMARY KEY CHECK(id=1), builds TEXT NOT NULL);").map_err(|e|e.to_string())?;
    Ok(db)
}

fn read(db: &Connection) -> Result<Option<Value>, String> {
    let data: Option<String> = db
        .query_row("SELECT builds FROM library WHERE id=1", [], |r| r.get(0))
        .optional()
        .map_err(|e| e.to_string())?;
    data.map(|s| serde_json::from_str(&s))
        .transpose()
        .map_err(|e| e.to_string())
}
fn write(db: &Connection, builds: Value) -> Result<(), String> {
    let mut links = std::collections::HashSet::new();
    for row in builds.as_array().ok_or("Invalid library.")? {
        let url = checked_link(row["url"].as_str().ok_or("Missing build link.")?)?;
        if !links.insert(url) {
            return Err("This link has already been saved.".into());
        }
    }
    let text = builds.to_string();
    if text.len() > 16 * 1024 * 1024 {
        return Err("The build library exceeds 16 MiB.".into());
    }
    db.execute("INSERT INTO library(id,builds) VALUES(1,?1) ON CONFLICT(id) DO UPDATE SET builds=excluded.builds",[text]).map_err(|e|e.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn community_load(app: tauri::AppHandle) -> Result<Option<Value>, String> {
    tauri::async_runtime::spawn_blocking(move || read(&library(&app)?))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn community_save(app: tauri::AppHandle, builds: Value) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || write(&library(&app)?, builds))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn open_community_source(url: String) -> Result<(), String> {
    let url = checked_link(&url)?;
    #[cfg(windows)]
    {
        use windows::{
            core::{w, PCWSTR},
            Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
        };
        let arg: Vec<u16> = url.as_str().encode_utf16().chain(Some(0)).collect();
        // Pass a single validated URL directly to the registered HTTPS handler.
        let handle = unsafe {
            ShellExecuteW(
                None,
                w!("open"),
                PCWSTR(arg.as_ptr()),
                PCWSTR::null(),
                PCWSTR::null(),
                SW_SHOWNORMAL,
            )
        };
        if (handle.0 as isize) > 32 {
            return Ok(());
        }
    }
    Err(format!(
        "Could not open {} in the browser.",
        url.domain().unwrap_or("this source")
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn opens_only_public_web_addresses() {
        for bad in [
            "file:///C:/a",
            "https://127.1",
            "https://[::1]/",
            "https://foo.local/",
            "https://user@host.org",
            "https://host.org:9001",
            "https://localhost/",
            "https://example.org/\nfoo",
            "javascript:alert(1)",
            "https://foo.test/\" abc",
        ] {
            assert!(checked_link(bad).is_err(), "{bad}");
        }
        assert!(checked_link("https://dota.sh/midway?a=b&player=0").is_ok());
    }
    #[test]
    fn failed_save_keeps_previous_data_and_empty_is_different_from_fresh() {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch("CREATE TABLE library(id INTEGER PRIMARY KEY,builds TEXT NOT NULL)")
            .unwrap();
        assert_eq!(read(&db).unwrap(), None);
        let row = json!({"url":"https://example.org/run","notes":"It’s a win."});
        write(&db, json!([row])).unwrap();
        assert!(write(&db, json!([row, row])).is_err());
        assert!(write(&db, json!([{"url":"file:///C:/x"}])).is_err());
        assert_eq!(read(&db).unwrap(), Some(json!([row])));
        write(&db, json!([])).unwrap();
        assert_eq!(read(&db).unwrap(), Some(json!([])));
    }
}
