//! Read only the optional, locally generated aggregate next to the app.
//! The archive itself stays on the data drive. No player records cross IPC.
use std::{fs::File, io::Read, path::Path};
const LIMIT: u64 = 48 * 1024 * 1024;
fn read_update(root: &Path) -> Option<String> {
    let file = root.join("intelligence.json");
    let meta = file.symlink_metadata().ok()?;
    if !meta.is_file() || meta.len() > LIMIT {
        return None;
    }
    let mut text = String::new();
    File::open(file)
        .ok()?
        .take(LIMIT + 1)
        .read_to_string(&mut text)
        .ok()?;
    (text.len() as u64 <= LIMIT && text.starts_with("{\"meta\":")).then_some(text)
}
#[tauri::command]
pub async fn augment_snapshot() -> Option<String> {
    tauri::async_runtime::spawn_blocking(|| {
        let exe = std::env::current_exe().ok()?;
        read_update(exe.parent()?)
    })
    .await
    .ok()
    .flatten()
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn snapshot_is_optional_local_and_bounded() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("intelligence.json");
        assert!(read_update(dir.path()).is_none());
        std::fs::write(&p, "{}").unwrap();
        assert!(read_update(dir.path()).is_none());
        std::fs::write(&p, "{\"meta\":{}}").unwrap();
        assert!(read_update(dir.path()).is_some());
        File::create(&p).unwrap().set_len(LIMIT + 1).unwrap();
        assert!(read_update(dir.path()).is_none());
    }
}
