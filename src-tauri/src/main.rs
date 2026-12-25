#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod ai;
mod analysis;
mod journal;
mod capture;
mod digits;
mod live_review;
mod gsi;
mod community;
mod opendota;
mod midway_meta;
mod rewards;
mod setup;
mod wins;
mod phone;
mod reference;
mod readings;
mod intelligence;
mod storage;
mod update;
use tauri::Manager;

#[derive(serde::Deserialize, serde::Serialize)]
struct ReviewedRun {
    id: String,
    #[serde(default,rename="matchId",skip_serializing_if = "Option::is_none")]
    match_id: Option<String>,
    source: String,
    hero: String,
    outcome: String,
    damage: String,
    boss: String,
    kills: String,
    deaths: String,
    taken: String,
    notes: String,
}

#[tauri::command]
async fn reviewed_runs(app: tauri::AppHandle) -> Result<Vec<ReviewedRun>, String> {
    use std::io::{ErrorKind, Read};
    const LIMIT: u64 = 1024 * 1024;
    let path = app
        .path()
        .app_local_data_dir()
        .map_err(|_| "Cannot locate the local run journal.")?
        .join("reviewed-runs.json");
    tauri::async_runtime::spawn_blocking(move || {
        match std::fs::symlink_metadata(&path) {
            Err(e) if e.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
            Ok(meta) if meta.is_file() => {}
            _ => return Err("Cannot access reviewed-runs.json.".to_string()),
        }
        let mut data = Vec::new();
        std::fs::File::open(path)
            .and_then(|file| file.take(LIMIT + 1).read_to_end(&mut data))
            .map_err(|_| "Cannot read reviewed-runs.json.")?;
        if data.len() as u64 > LIMIT {
            return Err("The reviewed runs file exceeds 1 MiB.".into());
        }
        serde_json::from_slice(data.strip_prefix(b"\xef\xbb\xbf").unwrap_or(&data))
            .map_err(|_| "Check the format of reviewed-runs.json.".to_string())
    })
    .await
    .map_err(|_| "Could not read reviewed runs.")?
}

fn main() {
    if update::already_open() || update::at_launch() {
        return;
    }
    tauri::Builder::default()
        .setup(|app| {
            live_review::init(
                app.path().video_dir().ok().as_deref(),
                app.path().app_local_data_dir().ok().as_deref(),
            );
            setup::start(app.handle());
            gsi::init(app);
            Ok(())
        })
        .manage(phone::PhoneState::default())
        .manage(reference::Index::default())
        .manage(setup::Setup::default())
        .manage(readings::Readings::default())
        .manage(wins::Discovery::default())
        .manage(ai::Gate::default())
        .invoke_handler(tauri::generate_handler![
            reviewed_runs,
            update::update_status,
            update::update_install,
            live_review::record_matches,
            ai::ai_enabled,
            ai::ai_saved,
            ai::ai_ask,
            gsi::finished_runs,
            community::community_load,
            community::community_save,
            community::open_community_source,
            opendota::opendota_match,
            wins::wins_status,
            wins::wins_configure,
            wins::wins_refresh,
            wins::wins_stop,
            intelligence::augment_snapshot,
            reference::reference_catalog,
            reference::reference_image,
            setup::setup_status,
            setup::setup_folder,
            setup::hero_render,
            readings::reading_note,
            readings::reading_update,
            gsi::gsi_enable,
            gsi::gsi_live,
            capture::scan_dota,
            capture::scan_photo,
            gsi::gsi_report,
            gsi::gsi_retention,
            phone::phone_start,
            phone::phone_status,
            phone::phone_update,
            phone::phone_stop
        ])
        .run(tauri::generate_context!())
        .expect("Unable to launch Aegis")
}
