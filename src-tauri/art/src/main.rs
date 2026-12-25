//! `npm run art`: fills `reference/` for people who build Aegis themselves.
//!   npm run art                       find Dota through Steam
//!   npm run art -- "D:\Games\Steam"   or name the folder
//!   npm run art -- --no-renders       skip the large hero videos (about 150 MB)
use std::path::{Path, PathBuf};

fn main() {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../reference");
    let chosen = args
        .iter()
        .find(|a| !a.starts_with("--"))
        .map(PathBuf::from);
    let game = aegis_art::game_folder(chosen.as_deref());
    match &game {
        Some(path) => println!("Dota 2: {}", path.display()),
        None => println!("Dota 2 was not found. Using Valve's servers, which lack most souvenirs."),
    }
    let report = match aegis_art::fill(&root, &root, game.as_deref(), true, |_, _| {}) {
        Ok(r) => r,
        Err(e) => {
            eprintln!("{e}");
            std::process::exit(1);
        }
    };
    println!(
        "{} pictures: {} from Dota, {} from Valve's servers, {} already here",
        report.total, report.from_game, report.from_web, report.kept
    );
    let mut missing = report.missing;
    if !args.iter().any(|a| a == "--no-renders") {
        let heroes = std::fs::read_dir(root.join("midway/heroes"))
            .into_iter()
            .flatten();
        for file in heroes.flatten() {
            let name = file.file_name().to_string_lossy().replace(".png", "");
            for moving in [false, true] {
                if aegis_art::render(&root, &name, moving).is_none() {
                    missing.push(format!("{name} (large picture)"));
                }
            }
        }
    }
    if !missing.is_empty() {
        println!("Missing: {}", missing.join(", "));
        std::process::exit(1);
    }
}
