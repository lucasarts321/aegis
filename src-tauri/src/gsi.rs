use axum::{
    body::Bytes,
    extract::{DefaultBodyLimit, State},
    http::{HeaderMap, StatusCode},
    routing::post,
    Router,
};
use rusqlite::Connection;
use serde_json::{json, Value as V};
use std::{
    sync::{Arc, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::Manager;

const PORT: u16 = 41906;
fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}
fn clean(v: &V) -> Option<&str> {
    v.as_str().filter(|s| {
        !s.is_empty()
            && s.len() <= 128
            && s.chars()
                .all(|c| c.is_ascii_alphanumeric() || "_-. /".contains(c))
    })
}
fn num(v: &V) -> Option<i64> {
    v.as_i64().or_else(|| v.as_str()?.parse().ok())
}
fn fields(v: &V, keys: &[&str]) -> V {
    let mut out = json!({});
    for k in keys {
        let x = &v[*k];
        if x.is_boolean() || x.is_number() || clean(x).is_some() {
            out[*k] = x.clone()
        }
    }
    out
}
// Adapted from ImBIOS Midway Oracle gsiParser.ts (MIT, see third-party).
// Preserve original IDs, slot positions and duplicates for retrospective analysis.
fn normalize(v: &V) -> Option<V> {
    if num(&v["provider"]["appid"]).is_some_and(|id| id != 570)
        || v["provider"]["appid"] != V::Null && num(&v["provider"]["appid"]).is_none()
    {
        return None;
    }
    if !["map", "hero", "player", "items", "abilities", "provider"]
        .iter()
        .any(|k| v[*k].is_object())
    {
        return None;
    }
    let p = &v["player"];
    // A partial split does not tell us the player's spendable balance.
    let gold = num(&p["gold"])
        .or_else(|| num(&p["gold_reliable"])?.checked_add(num(&p["gold_unreliable"])?));
    let mut map = fields(
        &v["map"],
        &[
            "name",
            "customgamename",
            "matchid",
            "game_time",
            "clock_time",
            "game_state",
            "win_team",
            "paused",
        ],
    );
    for (field, alias) in [
        ("customgamename", "custom_game_name"),
        ("matchid", "match_id"),
    ] {
        let alt = &v["map"][alias];
        if map[field].is_null() && (clean(alt).is_some() || num(alt).is_some()) {
            map[field] = alt.clone();
        }
    }
    let mut out = json!({
 "map":map,
 "hero":fields(&v["hero"],&["name","id","level","alive","health","max_health","health_percent","mana","max_mana","mana_percent","respawn_seconds","buyback_cost","lives","extra_lives"]),
 "player":fields(p,&["kills","deaths","assists","last_hits","denies","gpm","xpm","net_worth","gold_reliable","gold_unreliable","hero_damage","hero_healing","boss_damage","lives","extra_lives"]),
 "gold":gold,"sections":[]});
    // Surface possible event-specific fields for review, never arbitrary values.
    let mut hints = Vec::new();
    for group in ["map", "hero", "player", "items", "abilities"] {
        if let Some(section) = v[group].as_object() {
            for field in section.keys().take(128) {
                if field.len() <= 48
                    && field.chars().all(|c| c.is_ascii_lowercase() || c == '_')
                    && [
                        "souvenir", "augment", "lives", "boss", "shop", "round", "stage", "damage",
                        "healing", "score", "relic",
                    ]
                    .iter()
                    .any(|word| field.contains(word))
                {
                    hints.push(format!("{group}.{field}"));
                }
            }
        }
    }
    if !hints.is_empty() {
        out["eventFields"] = json!(hints)
    }
    for k in ["provider", "map", "hero", "player", "items", "abilities"] {
        if v[k].is_object() {
            out["sections"].as_array_mut()?.push(json!(k))
        }
    }
    let mut empty_slots = Vec::new();
    for group in ["items", "abilities"] {
        let Some(entries) = v[group].as_object() else {
            continue;
        };
        out[group] = json!({});
        for (k, x) in entries.iter().take(64) {
            if k.len() > 24 || !k.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
                continue;
            }
            let Some(name) = clean(&x["name"]) else {
                continue;
            };
            if name == "empty" {
                if group == "items" {
                    empty_slots.push(k);
                }
                continue;
            }
            let mut item = fields(
                x,
                &[
                    "name", "level", "cooldown", "can_cast", "charges", "passive", "ultimate",
                    "active",
                ],
            );
            if group == "items" {
                item["base"] = json!(name.replacen("item_dc_", "item_", 1));
            }
            out[group][k] = item;
        }
    }
    // Keep explicit empties out of inventory counts and event detection while
    // distinguishing them from unobserved slots when syncing the live coach.
    if !empty_slots.is_empty() {
        out["emptyItemSlots"] = json!(empty_slots);
    }
    Some(out)
}

use crate::{analysis, storage};
use std::{
    path::Path,
    sync::{
        atomic::{AtomicU64, Ordering::Relaxed},
        RwLock,
    },
    time::{Duration, Instant},
};
use tokio::sync::{mpsc, oneshot};

const CAP: usize = 256;
#[derive(Clone, Default)]
struct Current {
    last: i64,
    session: i64,
    enabled: bool,
    value: Option<Arc<V>>,
    error: Option<String>,
    written: u64,
    duplicates: u64,
    commit_us: u64,
    retention: i64,
}
#[derive(Default)]
struct Monitor {
    current: RwLock<Current>,
    rejected: AtomicU64,
    received: AtomicU64,
}
impl Monitor {
    fn snapshot(&self) -> Current {
        self.current
            .read()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }
    fn publish(&self, v: Current) {
        *self.current.write().unwrap_or_else(|e| e.into_inner()) = v;
    }
}
enum Action {
    Packet(V, i64),
    Enable(bool),
    Retain(i64),
}
type Job = (Action, oneshot::Sender<Result<(), String>>);
struct Channel {
    tx: mpsc::Sender<Job>,
    monitor: Arc<Monitor>,
    reader: Mutex<Connection>,
}
type Shared = Arc<Channel>;
#[derive(Clone)]
pub struct Service(Arc<RwLock<Result<Shared, String>>>);
impl Service {
    fn new(initial: Result<Shared, String>) -> Self {
        Self(Arc::new(RwLock::new(initial)))
    }
    fn publish(&self, state: Result<Shared, String>) {
        *self.0.write().unwrap_or_else(|e| e.into_inner()) = state;
    }
    fn channel(&self) -> Result<Shared, String> {
        self.0.read().unwrap_or_else(|e| e.into_inner()).clone()
    }
}
struct Writer {
    db: Connection,
    state: Current,
    session: i64,
    ordinal: i64,
    match_id: Option<i64>,
    checked: i64,
}
fn init_db(mut db: Connection) -> rusqlite::Result<Writer> {
    db.busy_timeout(std::time::Duration::from_secs(3))?;
    db.set_prepared_statement_cache_capacity(48);
    db.execute_batch("PRAGMA journal_mode=WAL;PRAGMA synchronous=NORMAL;PRAGMA foreign_keys=ON;
 CREATE TABLE IF NOT EXISTS frames(id INTEGER PRIMARY KEY, session INTEGER NOT NULL, ms INTEGER NOT NULL, data TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS timeline ON frames(session,id);
 CREATE TABLE IF NOT EXISTS preferences(id INTEGER PRIMARY KEY,days INTEGER NOT NULL CHECK(days IN (0,30,90,365)));
 INSERT OR IGNORE INTO preferences VALUES(1,0);")?;
    storage::init(&db)?;
    analysis::init(&db)?;
    let retention = db.query_row("SELECT days FROM preferences WHERE id=1", [], |r| r.get(0))?;
    let latest = analysis::overview(&db, None)?["session"]
        .as_i64()
        .unwrap_or(0);
    if retention > 0 {
        purge(&mut db, retention, now(), 0)?;
    }
    Ok(Writer {
        db,
        session: latest,
        match_id: None,
        ordinal: 0,
        checked: now(),
        state: Current {
            enabled: true,
            retention,
            ..Default::default()
        },
    })
}
fn purge(db: &mut Connection, days: i64, ms: i64, active: i64) -> rusqlite::Result<()> {
    if !matches!(days, 0 | 30 | 90 | 365) {
        return Err(rusqlite::Error::InvalidQuery);
    }
    let tx = db.transaction()?;
    if days > 0 {
        for s in analysis::expired(&tx, ms - days * 86400000)? {
            if s == active {
                continue;
            }
            storage::prune(&tx, s)?;
            analysis::prune(&tx, s)?;
        }
    }
    tx.execute("UPDATE preferences SET days=?1 WHERE id=1", [days])?;
    tx.commit()
}
impl Writer {
    fn record(&mut self, data: V, ms: i64) -> rusqlite::Result<()> {
        if !self.state.enabled {
            return Ok(());
        }
        let id = num(&data["map"]["matchid"]).filter(|n| *n > 0);
        let previous = self.state.value.as_deref();
        let prior = previous
            .and_then(|p| p["map"]["game_state"].as_str())
            .unwrap_or("");
        let state = data["map"]["game_state"].as_str().unwrap_or("");
        let split = previous.is_none()
            || ms - self.state.last > 90000
            || matches!((self.match_id,id),(Some(a),Some(b)) if a!=b)
            || (prior.ends_with("POST_GAME") && !state.is_empty() && state != prior)
            || (state.ends_with("HERO_SELECTION") && prior.ends_with("IN_PROGRESS"));
        if !split && previous == Some(&data) {
            self.state.duplicates += 1;
            self.state.last = ms;
            return Ok(());
        }
        let session = if split {
            ms.max(self.session.saturating_add(1))
        } else {
            self.session
        };
        let prev = if split { None } else { previous };
        let ordinal = if split { 0 } else { self.ordinal };
        let start = Instant::now();
        let tx = self.db.transaction()?;
        storage::append(&tx, session, ms, prev, &data, ordinal)?;
        analysis::update(&tx, session, ms, prev, &data)?;
        tx.commit()?;
        self.state.commit_us = start.elapsed().as_micros() as u64;
        self.state.written += 1;
        self.session = session;
        self.ordinal = ordinal + 1;
        self.match_id = if split { id } else { id.or(self.match_id) };
        self.state.last = ms;
        self.state.session = session;
        self.state.value = Some(Arc::new(data));
        Ok(())
    }
    fn apply(&mut self, action: Action) -> rusqlite::Result<()> {
        match action {
            Action::Packet(data, ms) => {
                if self.state.retention > 0 && ms - self.checked > 86400000 {
                    purge(&mut self.db, self.state.retention, ms, self.session)?;
                    self.checked = ms;
                }
                self.record(data, ms)
            }
            Action::Enable(on) => {
                if self.state.enabled != on {
                    self.state.enabled = on;
                    self.state.value = None;
                    self.state.last = 0;
                    self.state.session = 0;
                }
                Ok(())
            }
            Action::Retain(days) => {
                purge(
                    &mut self.db,
                    days,
                    now(),
                    if self.state.last > 0 { self.session } else { 0 },
                )?;
                self.state.retention = days;
                Ok(())
            }
        }
    }
}
fn open(path: &Path) -> Result<Shared, String> {
    let mut writer =
        init_db(Connection::open(path).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    let reader = Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|e| e.to_string())?;
    let monitor = Arc::new(Monitor::default());
    monitor.publish(writer.state.clone());
    let (tx, mut rx) = mpsc::channel::<Job>(CAP);
    let channel = Arc::new(Channel {
        tx,
        monitor: monitor.clone(),
        reader: Mutex::new(reader),
    });
    std::thread::Builder::new()
        .name("aegis-writer".into())
        .spawn(move || {
            while let Some((action, done)) = rx.blocking_recv() {
                let outcome = writer.apply(action).map_err(|e| e.to_string());
                writer.state.error = outcome.as_ref().err().cloned();
                monitor.publish(writer.state.clone());
                let _ = done.send(outcome);
            }
        })
        .map_err(|e| e.to_string())?;
    Ok(channel)
}
impl Channel {
    async fn submit(&self, action: Action) -> Result<(), String> {
        let (tx, rx) = oneshot::channel();
        self.tx
            .try_send((action, tx))
            .map_err(|e| format!("GSI write queue: {e}"))?;
        rx.await.map_err(|_| "Recorder stopped".to_string())?
    }
    fn report(&self, selected: Option<i64>, before: Option<i64>) -> Result<V, String> {
        let reader = self.reader.lock().map_err(|_| "Reader unavailable")?;
        let mut out = read_page(&reader, selected, before).map_err(|e| e.to_string())?;
        let current = self.monitor.snapshot();
        out["enabled"] = json!(current.enabled);
        out["last"] = json!(current.last);
        out["error"] = json!(if self.tx.is_closed() {
            Some("Recorder stopped".to_string())
        } else {
            current.error
        });
        out["live"] = json!(current.value.as_deref());
        out["metrics"] = json!({
        "received":self.monitor.received.load(Relaxed),"rejected":self.monitor.rejected.load(Relaxed),
        "written":current.written,"duplicates":current.duplicates,"commitUs":current.commit_us,
        "queue":CAP-self.tx.capacity(),"retentionDays":current.retention,
        "dbBytes":reader.query_row("SELECT page_count*page_size FROM pragma_page_count(),pragma_page_size()",[],|r|r.get::<_,i64>(0)).map_err(|e|e.to_string())?
        });
        Ok(out)
    }
}
fn read_page(db: &Connection, selected: Option<i64>, before: Option<i64>) -> rusqlite::Result<V> {
    let tx = db.unchecked_transaction()?;
    let mut out = analysis::overview(&tx, selected)?;
    let session = out["session"].as_i64().unwrap_or_default();
    let (rows, more) = storage::page(&tx, session, before)?;
    out["rows"] = V::Array(rows);
    out["more"] = json!(more);
    tx.commit()?;
    Ok(out)
}
async fn ingest(State(store): State<Shared>, headers: HeaderMap, body: Bytes) -> StatusCode {
    let reject = |code| {
        store.monitor.rejected.fetch_add(1, Relaxed);
        code
    };
    if headers.contains_key("origin") || headers.contains_key("sec-fetch-site") {
        return reject(StatusCode::FORBIDDEN);
    }
    let Some(data) = serde_json::from_slice::<V>(&body)
        .ok()
        .as_ref()
        .and_then(normalize)
    else {
        return reject(StatusCode::BAD_REQUEST);
    };
    store.monitor.received.fetch_add(1, Relaxed);
    if store.submit(Action::Packet(data, now())).await.is_err() {
        return reject(StatusCode::SERVICE_UNAVAILABLE);
    }
    StatusCode::OK
}
fn router(key: &str, store: Shared) -> Router {
    Router::new()
        .route(&format!("/gsi/{key}"), post(ingest))
        .layer(DefaultBodyLimit::max(512 * 1024))
        .with_state(store)
}
async fn receive(
    service: &Service,
    dir: &Path,
    port: u16,
    writer: &mut Option<Shared>,
) -> Result<(), String> {
    let key = tokio::fs::read_to_string(dir.join("gsi.key"))
        .await
        .map_err(|e| format!("Cannot read the GSI key ({e}). Setup has not connected Dota yet."))?;
    let key = key.trim();
    if key.len() != 32 || !key.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("Invalid GSI setup key.".into());
    }

    // The port is also our single-writer guard. A second app must not even
    // start migration or retention while another copy owns the receiver.
    let listener = tokio::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, port))
        .await
        .map_err(|e| match e.kind() {
            std::io::ErrorKind::AddrInUse => {
                format!("Port {port} is busy. Close any other copy of Aegis.")
            }
            _ => format!("Port {port} could not be opened ({e})."),
        })?;
    let log = match writer {
        Some(existing) => existing.clone(),
        None => {
            let path = dir.join("telemetry.sqlite3");
            let log = tokio::task::spawn_blocking(move || open(&path))
                .await
                .map_err(|e| format!("Recorder startup failed ({e})."))?
                .map_err(|e| format!("Cannot open the telemetry database ({e})."))?;
            *writer = Some(log.clone());
            log
        }
    };
    let api = router(key, log.clone());
    service.publish(Ok(log));
    axum::serve(listener, api)
        .await
        .map_err(|e| format!("GSI receiver stopped ({e})."))
}

async fn supervise(service: Service, dir: &Path, port: u16, retry: Duration) {
    // Exactly one task owns startup and retries, independently of UI polling.
    // Reuse the channel if the listener ever exits, preserving pause state.
    let mut writer = None;
    loop {
        let error = receive(&service, dir, port, &mut writer)
            .await
            .err()
            .unwrap_or_else(|| "GSI receiver stopped.".into());
        service.publish(Err(format!("{error} Retrying automatically.")));
        tokio::time::sleep(retry).await;
    }
}
pub fn init(app: &tauri::App) {
    let service = Service::new(Err("Starting GSI.".into()));
    app.manage(service.clone());
    match app.path().app_local_data_dir() {
        Ok(dir) => {
            tauri::async_runtime::spawn(async move {
                supervise(service, &dir, PORT, Duration::from_secs(2)).await;
            });
        }
        Err(error) => service.publish(Err(error.to_string())),
    }
}

// All fields come from one committed snapshot. Never contend with the history reader.
#[tauri::command]
pub fn gsi_live(service: tauri::State<'_, Service>) -> V {
    let mut data = live_snapshot(&service);
    if let Some(info) = crate::live_review::status() {
        data["review"] = info;
    }
    data
}
fn live_snapshot(service: &Service) -> V {
    let state = match service.channel() {
        Ok(channel) => {
            let mut state = channel.monitor.snapshot();
            if channel.tx.is_closed() {
                state.error = Some("Recorder stopped".to_owned());
            }
            state
        }
        Err(message) => Current {
            error: Some(message),
            ..Default::default()
        },
    };
    json!({
        "enabled":state.enabled,
        "last":state.last,
        "session":state.session,
        "live":state.value.as_deref(),
        "error":state.error,
    })
}
#[cfg(test)]
mod live_tests {
    use super::*;

    #[test]
    fn explicit_empty_slots_and_split_gold_are_distinct_from_missing_fields() {
        let v = normalize(&json!({
            "map":{"custom_game_name":"dark_carnival", "match_id":"123"},
            "hero":{"name":"npc_dota_hero_shredder"},
            "player":{"extra_lives":0, "gold_unreliable":41, "name":"PRIVATE"},
            "items":{"slot1":{"name":"empty"}, "slot2":{}, "slot3":{"name":"item_dc_cloak"}}
        }))
        .unwrap();
        assert_eq!(v["map"]["matchid"], "123");
        assert_eq!(v["map"]["customgamename"], "dark_carnival");
        assert_eq!(v["player"]["extra_lives"], 0);
        assert!(v["gold"].is_null());
        assert_eq!(v["emptyItemSlots"], json!(["slot1"]));
        assert_eq!(v["items"]["slot3"]["base"], "item_cloak");
        assert_eq!(v["items"].as_object().unwrap().len(), 1);
        assert!(!v.to_string().contains("PRIVATE"));
    }

    #[tokio::test]
    async fn ram_snapshot_tracks_committed_session_heartbeats_and_pause() {
        let temp = tempfile::tempdir().unwrap();
        let channel = open(&temp.path().join("test.sqlite3")).unwrap();
        let service = Service::new(Ok(channel.clone()));
        let data = json!({"map":{"matchid":"10"},"gold":0});
        channel
            .submit(Action::Packet(data.clone(), 100))
            .await
            .unwrap();
        channel
            .submit(Action::Packet(data.clone(), 110))
            .await
            .unwrap();
        assert_eq!(
            live_snapshot(&service),
            json!({
                "enabled":true,"last":110,"session":100,"live":data,"error":null
            })
        );
        channel
            .submit(Action::Packet(json!({"map":{"matchid":"11"}}), 120))
            .await
            .unwrap();
        assert_eq!(live_snapshot(&service)["session"], 120);
        channel.submit(Action::Enable(false)).await.unwrap();
        assert_eq!(
            live_snapshot(&service),
            json!({
                "enabled":false,"last":0,"session":0,"live":null,"error":null
            })
        );
        assert_eq!(
            live_snapshot(&Service::new(Err("busy".into())))["error"],
            "busy"
        );
    }
}

#[tauri::command]
pub async fn gsi_enable(service: tauri::State<'_, Service>, enabled: bool) -> Result<(), String> {
    service.channel()?.submit(Action::Enable(enabled)).await
}
#[tauri::command]
pub async fn gsi_retention(service: tauri::State<'_, Service>, days: i64) -> Result<(), String> {
    service.channel()?.submit(Action::Retain(days)).await
}
#[tauri::command]
pub async fn finished_runs(service: tauri::State<'_, Service>) -> Result<Vec<V>, String> {
    let shared = service.channel()?;
    tokio::task::spawn_blocking(move || {
        let reader = shared.reader.lock().map_err(|_| "Reader unavailable")?;
        crate::journal::finished(&reader).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn gsi_report(
    service: tauri::State<'_, Service>,
    selected: Option<i64>,
    before: Option<i64>,
) -> Result<V, String> {
    let shared = service.channel()?;
    tokio::task::spawn_blocking(move || shared.report(selected, before))
        .await
        .map_err(|e| e.to_string())?
}
#[cfg(test)]
#[path = "gsi_tests.rs"]
mod tests;
