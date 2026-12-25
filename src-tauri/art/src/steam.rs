//! Finds the installed game. Steam can keep it on any drive.
use std::path::{Path, PathBuf};

const GAME: &str = "steamapps/common/dota 2 beta/game";

fn is_game(path: &Path) -> bool {
    path.join("dota/pak01_dir.vpk").is_file()
}
/// Accepts the folder a person would pick: the game's own folder, its `game`
/// folder or the Steam library around it.
pub fn inside(path: &Path) -> Option<PathBuf> {
    [path.to_owned(), path.join("game"), path.join(GAME)]
        .into_iter()
        .find(|p| is_game(p))
}
fn libraries(list: &str) -> Vec<PathBuf> {
    list.lines()
        .filter_map(|line| {
            let mut parts = line.trim().split('"').filter(|s| !s.trim().is_empty());
            (parts.next()? == "path")
                .then(|| parts.next().map(|p| p.replace("\\\\", "\\").into()))?
        })
        .collect()
}
#[cfg(windows)]
fn steam() -> Vec<PathBuf> {
    use winreg::{enums::*, RegKey};
    [
        (HKEY_CURRENT_USER, "Software\\Valve\\Steam", "SteamPath"),
        (
            HKEY_LOCAL_MACHINE,
            "SOFTWARE\\WOW6432Node\\Valve\\Steam",
            "InstallPath",
        ),
    ]
    .into_iter()
    .filter_map(|(root, key, value)| {
        let path: String = RegKey::predef(root)
            .open_subkey(key)
            .ok()?
            .get_value(value)
            .ok()?;
        Some(path.into())
    })
    .collect()
}
#[cfg(not(windows))]
fn steam() -> Vec<PathBuf> {
    std::env::var_os("HOME")
        .map(|h| PathBuf::from(h).join(".steam/steam"))
        .into_iter()
        .collect()
}
/// `chosen` is a folder the person named. It wins when Dota is there.
pub fn game_folder(chosen: Option<&Path>) -> Option<PathBuf> {
    chosen.and_then(inside).or_else(|| {
        steam().into_iter().find_map(|root| {
            let list = std::fs::read_to_string(root.join("steamapps/libraryfolders.vdf"));
            std::iter::once(root)
                .chain(libraries(&list.unwrap_or_default()))
                .find_map(|library| inside(&library))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reads_steam_libraries_and_picked_folders() {
        let text = "\"libraryfolders\"\n{\n\t\"0\"\n\t{\n\t\t\"path\"\t\t\"D:\\\\Games\\\\Steam\"\n\t\t\"label\"\t\t\"\"\n\t}\n}";
        assert_eq!(libraries(text), [PathBuf::from("D:\\Games\\Steam")]);
        let d = tempfile::tempdir().unwrap();
        let game = d.path().join(GAME);
        std::fs::create_dir_all(game.join("dota")).unwrap();
        assert_eq!(inside(d.path()), None);
        std::fs::write(game.join("dota/pak01_dir.vpk"), "").unwrap();
        for pick in [d.path(), game.parent().unwrap(), &game] {
            assert_eq!(inside(pick).as_deref(), Some(game.as_path()));
        }
    }
}
