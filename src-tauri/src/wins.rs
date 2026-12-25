//! Optional, bounded discovery of public Midway wins. All game data used for
//! discovery is public. The player session, account and GSI never enter here.
mod db;
mod index;
mod public;
mod verify;
use reqwest::{redirect, Client, StatusCode};
use serde::Serialize;
use serde_json::Value;
use std::{
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::Manager;

type DbResult<T> = Result<T, String>;
fn err(e: impl std::fmt::Display) -> String {
    format!("Win library unavailable. {e}")
}
fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}
const INTERVAL: i64 = 6 * 3600 * 1000;
const LIMIT: usize = 48;
const WAIT: Duration = Duration::from_millis(1450);
#[derive(Default)]
struct Progress {
    busy: bool,
    status: String,
    error: String,
}
#[derive(Default)]
struct Keeper {
    stop: AtomicBool,
    progress: Mutex<Progress>,
}
impl Keeper {
    fn stopped(&self) -> bool {
        self.stop.load(Ordering::Relaxed)
    }
    fn status(&self, value: impl Into<String>) {
        self.progress.lock().unwrap().status = value.into();
    }
}
#[derive(Default)]
pub struct Discovery(Arc<Keeper>);
#[derive(Serialize)]
pub struct Snapshot {
    builds: Vec<Value>,
    automatic: bool,
    enabled: bool,
    updated: Option<i64>,
    status: String,
    error: String,
    busy: bool,
}

fn client() -> DbResult<Client> {
    // GitHub release assets use a signed CDN redirect. No other destination
    // is allowed. Never send secrets, receive cookies or follow match links.
    Client::builder()
        .https_only(true)
        .connect_timeout(Duration::from_secs(6))
        .timeout(Duration::from_secs(18))
        .user_agent(concat!("Aegis/", env!("CARGO_PKG_VERSION")))
        .retry(reqwest::retry::never())
        .redirect(redirect::Policy::custom(|a| {
            if a.previous().len() == 1
                && a.previous()[0].host_str() == Some("github.com")
                && a.url().scheme() == "https"
                && a.url().port().is_none()
                && a.url().host_str() == Some("release-assets.githubusercontent.com")
            {
                a.follow()
            } else {
                a.stop()
            }
        }))
        .build()
        .map_err(|_| "Could not start public match lookup.".into())
}
async fn get(client: &Client, url: &str, max: usize) -> DbResult<Vec<u8>> {
    let mut res = client
        .get(url)
        .send()
        .await
        .map_err(|_| "Could not contact the public match source.")?;
    let limited = [
        "x-rate-limit-remaining-minute",
        "x-rate-limit-remaining-day",
        "x-ratelimit-remaining",
    ]
    .iter()
    .any(|k| {
        res.headers()
            .get(*k)
            .and_then(|v| v.to_str().ok()?.parse::<u32>().ok())
            .is_some_and(|left| left <= 3)
    });
    if limited
        || matches!(
            res.status(),
            StatusCode::TOO_MANY_REQUESTS | StatusCode::FORBIDDEN
        )
    {
        return Err("Source rate limit or access restriction. Try again later.".into());
    }
    if !res.status().is_success() {
        return Err(format!(
            "Public match source returned HTTP {}.",
            res.status().as_u16()
        ));
    }
    if res.content_length().is_some_and(|n| n > max as u64) {
        return Err("Match response is too large.".into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = res
        .chunk()
        .await
        .map_err(|_| "Incomplete match response.")?
    {
        if bytes.len() + chunk.len() > max {
            return Err("Match response is too large.".into());
        }
        bytes.extend_from_slice(&chunk)
    }
    Ok(bytes)
}

async fn collect(path: &Path, keeper: &Keeper) -> DbResult<String> {
    let client = client()?;
    let (seen, counts) = {
        let db = db::open(path)?;
        (db::checked(&db, true)?, db::counts(&db)?)
    };
    keeper.status("Finding Puppet King replays…");
    let shortlist = index::sample(&client, keeper, &seen, counts, LIMIT).await;
    if keeper.stopped() {
        return Ok("Stopped. Verified wins are saved.".into());
    }
    let mut candidates = vec![];
    let mut fallback_reason = None;
    match shortlist {
        Ok(rows) if !rows.is_empty() => {
            for replay in rows {
                candidates.push((replay.id, Some(replay)))
            }
        }
        other => {
            if let Err(error) = other {
                fallback_reason = Some(error);
            }
            keeper.status("Checking OpenDota’s public match list…");
            let known = db::checked(&db::open(path)?, false)?;
            for id in public::discover(&client)
                .await?
                .into_iter()
                .filter(|id| !known.contains(id))
                .take(12)
            {
                candidates.push((id, None));
            }
        }
    }
    let total = candidates.len();
    let mut saved = 0;
    let mut failed = 0;
    let mut eligible = 0;
    let mut missed = 0;
    for (i, (id, seed)) in candidates.into_iter().enumerate() {
        if keeper.stopped() {
            break;
        }
        keeper.status(format!(
            "Checking {} of {total} matches · {eligible} new builds for Coach",
            i + 1
        ));
        if i > 0 || seed.is_none() {
            tokio::time::sleep(WAIT).await;
        }
        if keeper.stopped() {
            break;
        }
        let url = format!("https://api.opendota.com/api/matches/{id}?meta=1");
        let bytes = match get(&client, &url, 3 * 1024 * 1024).await {
            Ok(v) => v,
            Err(e) => {
                failed += 1;
                missed += 1;
                if e.contains("limit") || failed >= 3 {
                    return Err(e);
                }
                continue;
            }
        };
        failed = 0;
        if keeper.stopped() {
            break;
        }
        if let Some(rows) = verify::verify(id, &bytes, seed.as_ref()) {
            db::commit(&db::open(path)?, id, &rows)?;
            eligible += rows.iter().filter(|r| r["enabled"] == true).count();
            saved += 1;
        } else {
            missed += 1;
        }
    }
    if keeper.stopped() {
        return Ok("Stopped. Verified wins are saved.".into());
    }
    let mut message = if total == 0 {
        "No new wins in this sample.".to_string()
    } else {
        format!("{saved} wins checked · {eligible} new builds for Coach")
    };
    if missed > 0 {
        message.push_str(&format!(" · {missed} unverified matches skipped"));
    }
    if let Some(e) = fallback_reason {
        message.push_str(&format!(". Replay index unavailable. {e}"));
    }
    Ok(message)
}

fn state(path: &Path, k: &Keeper) -> DbResult<Snapshot> {
    let c = db::open(path)?;
    let (automatic, enabled, _, updated) = db::options(&c)?;
    let builds = db::rows(&c)?;
    let p = k.progress.lock().unwrap();
    Ok(Snapshot {
        automatic,
        enabled,
        updated,
        builds,
        status: p.status.clone(),
        error: p.error.clone(),
        busy: p.busy,
    })
}

enum Action {
    Poll,
    Configure(bool, bool),
    Manual,
    Stop,
}
fn dispatch(path: PathBuf, k: Arc<Keeper>, action: Action) -> DbResult<Snapshot> {
    let launch = {
        let mut p = k.progress.lock().unwrap();
        let db = db::open(&path)?;
        if let Action::Configure(automatic, enabled) = action {
            let was_automatic = db::options(&db)?.0;
            db.execute(
                "UPDATE options SET automatic=?1,enabled=?2 WHERE id=1",
                [automatic, enabled],
            )
            .map_err(err)?;
            if was_automatic && !automatic && p.busy {
                k.stop.store(true, Ordering::Relaxed);
            }
        }
        let (automatic, _, attempt, _) = db::options(&db)?;
        let elapsed = now().saturating_sub(attempt);
        let manual = matches!(action, Action::Manual);
        if matches!(action, Action::Stop) {
            k.stop.store(true, Ordering::Relaxed);
            false
        } else if !p.busy && (manual || automatic && (elapsed >= INTERVAL || elapsed < 0)) {
            if manual && elapsed >= 0 && elapsed < 60000 {
                p.error = "Please wait a minute between refreshes.".into();
                false
            } else {
                db.execute("UPDATE options SET attempt=?1 WHERE id=1", [now()])
                    .map_err(err)?;
                k.stop.store(false, Ordering::Relaxed);
                *p = Progress {
                    busy: true,
                    status: "Finding Puppet King wins…".into(),
                    error: String::new(),
                };
                true
            }
        } else {
            false
        }
    };
    if launch {
        let worker = k.clone();
        let out = path.clone();
        tauri::async_runtime::spawn(async move {
            let result = collect(&out, &worker).await;
            let mut p = worker.progress.lock().unwrap();
            p.busy = false;
            match result {
                Ok(message) => p.status = message,
                Err(e) => {
                    p.status = "Saved builds are still available.".into();
                    p.error = e;
                }
            }
        });
    }
    state(&path, &k)
}

async fn command(app: tauri::AppHandle, action: Action) -> DbResult<Snapshot> {
    let dir = app.path().app_local_data_dir().map_err(err)?;
    let keeper = app.state::<Discovery>().0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        std::fs::create_dir_all(&dir).map_err(err)?;
        dispatch(dir.join("wins.sqlite3"), keeper, action)
    })
    .await
    .map_err(err)?
}
#[tauri::command]
pub async fn wins_status(app: tauri::AppHandle) -> DbResult<Snapshot> {
    command(app, Action::Poll).await
}
#[tauri::command]
pub async fn wins_refresh(app: tauri::AppHandle) -> DbResult<Snapshot> {
    command(app, Action::Manual).await
}
#[tauri::command]
pub async fn wins_stop(app: tauri::AppHandle) -> DbResult<Snapshot> {
    command(app, Action::Stop).await
}
#[tauri::command]
pub async fn wins_configure(
    app: tauri::AppHandle,
    automatic: bool,
    enabled: bool,
) -> DbResult<Snapshot> {
    command(app, Action::Configure(automatic, enabled)).await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn offline_disabled_preferences_persist() {
        let tmp = tempfile::tempdir().unwrap();
        let file = tmp.path().join("wins.sqlite3");
        let state = dispatch(
            file.clone(),
            Arc::default(),
            Action::Configure(false, false),
        )
        .unwrap();
        assert!(!state.enabled && !state.automatic && !state.busy);
        let again = dispatch(file, Arc::default(), Action::Poll).unwrap();
        assert!(!again.enabled && !again.automatic && !again.busy);
    }
    #[tokio::test]
    #[ignore = "downloads public win references to an explicitly selected scratch database"]
    async fn live_win_sample() {
        let path = PathBuf::from(std::env::var("AEGIS_WINS_TEST_DB").unwrap());
        assert_eq!(path.file_name().unwrap(), "wins-test.sqlite3");
        let k = Keeper::default();
        db::open(&path)
            .unwrap()
            .execute("UPDATE options SET attempt=?1 WHERE id=1", [now()])
            .unwrap();
        let result = collect(&path, &k).await.unwrap();
        let db = db::open(&path).unwrap();
        let counts = db::counts(&db).unwrap();
        println!(
            "{result}. Coverage {}/31, {} ready builds",
            counts.len(),
            counts.values().sum::<u32>()
        );
        assert!(counts.len() > 0, "{result}");
    }
}
