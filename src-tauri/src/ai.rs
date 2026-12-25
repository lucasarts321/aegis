//! Every AI request the app makes goes through `ask`. It keeps finished plans,
//! allows one call at a time, enforces the limits and records what each call
//! cost. Calls are off until the `enabled` row is set, and nothing sets it yet.
use reqwest::{redirect, Client};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    future::Future,
    path::Path,
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    time::{Duration, Instant},
};
use tauri::Manager;

const ENDPOINT: &str = "https://api.openai.com/v1/responses";
const MODEL: &str = "gpt-6.2-sol";
/// Dollars per million tokens: input, cached input, cache write, output.
const RATE: [f64; 4] = [2.0, 0.1, 2.5, 10.0];
const MAX_OUTPUT: u64 = 8000;
const MAX_REQUEST: usize = 64 * 1024;
const MAX_REPLY: usize = 1024 * 1024;
const TIMEOUT: Duration = Duration::from_secs(30);
/// Quiet time after a failed call, and how often one shop may fail.
const PAUSE: i64 = 60;
const TRIES: u32 = 2;

pub struct Limits {
    run_cost: f64,
    day_cost: f64,
    run_calls: u32,
    day_calls: u32,
}
const LIMITS: Limits = Limits {
    run_cost: 1.0,
    day_cost: 3.0,
    run_calls: 60,
    day_calls: 150,
};

type Res<T> = Result<T, String>;
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[derive(Deserialize)]
pub struct Job {
    run: String,
    core: String,
    shop: String,
    saved: Value,
    request: Value,
}
#[derive(Debug, Default, PartialEq, Serialize)]
pub struct Reply {
    #[serde(skip_serializing_if = "Option::is_none")]
    plan: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    reason: Option<String>,
}
impl Reply {
    fn no(reason: &str) -> Self {
        Self {
            plan: None,
            reason: Some(reason.into()),
        }
    }
}
/// What came back from the network. `cost` is None when it is unknown.
pub struct Outcome {
    plan: Result<Value, String>,
    cost: Option<f64>,
    seconds: f64,
}

#[derive(Default)]
pub struct Gate {
    db: Mutex<Option<Connection>>,
    busy: AtomicBool,
}
struct Turn<'a>(&'a AtomicBool);
impl Drop for Turn<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

fn init(db: Connection) -> rusqlite::Result<Connection> {
    db.busy_timeout(Duration::from_secs(3))?;
    // `cost` starts at the most the call could cost. A call that never
    // reports back, or an app that closes mid-call, keeps counting in full.
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS options(name TEXT PRIMARY KEY, value TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS plans(
            shop TEXT PRIMARY KEY, core TEXT NOT NULL, saved TEXT NOT NULL,
            plan TEXT NOT NULL, at INTEGER NOT NULL);
         CREATE INDEX IF NOT EXISTS plans_core ON plans(core, at);
         CREATE TABLE IF NOT EXISTS calls(
            id INTEGER PRIMARY KEY, at INTEGER NOT NULL, day TEXT NOT NULL,
            run TEXT NOT NULL, shop TEXT NOT NULL, model TEXT NOT NULL,
            state TEXT NOT NULL, cost REAL NOT NULL, seconds REAL);
         CREATE INDEX IF NOT EXISTS calls_day ON calls(day);
         CREATE INDEX IF NOT EXISTS calls_run ON calls(run);",
    )?;
    Ok(db)
}

fn enabled(db: &Connection) -> rusqlite::Result<bool> {
    Ok(db
        .query_row("SELECT value FROM options WHERE name='enabled'", [], |r| {
            r.get::<_, String>(0)
        })
        .optional()?
        .as_deref()
        == Some("1"))
}

fn saved(db: &Connection, core: &str) -> rusqlite::Result<Vec<Value>> {
    let mut q =
        db.prepare("SELECT saved,plan FROM plans WHERE core=?1 ORDER BY at DESC LIMIT 20")?;
    let rows = q.query_map([core], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
    })?;
    let mut out = Vec::new();
    for row in rows {
        let (saved, plan) = row?;
        if let (Ok(Value::Object(mut saved)), Ok(plan)) =
            (serde_json::from_str(&saved), serde_json::from_str(&plan))
        {
            saved.insert("plan".into(), plan);
            out.push(Value::Object(saved));
        }
    }
    Ok(out)
}

/// The most this request could cost. No token is shorter than one byte.
fn worst(request: &str) -> f64 {
    (request.len() as f64 * RATE[2] + MAX_OUTPUT as f64 * RATE[3]) / 1e6
}

enum Start {
    Done(Reply),
    Call(i64),
}
fn start(
    db: &Connection,
    job: &Job,
    most: f64,
    limits: &Limits,
    now: i64,
) -> rusqlite::Result<Start> {
    let no = |reason| Ok(Start::Done(Reply::no(reason)));
    if !enabled(db)? {
        return no("off");
    }
    let ready: Option<String> = db
        .query_row("SELECT plan FROM plans WHERE shop=?1", [&job.shop], |r| {
            r.get(0)
        })
        .optional()?;
    if let Some(plan) = ready.and_then(|p| serde_json::from_str(&p).ok()) {
        return Ok(Start::Done(Reply {
            plan: Some(plan),
            reason: None,
        }));
    }
    let failed: u32 = db.query_row(
        "SELECT count(*) FROM calls WHERE shop=?1 AND state<>'ok'",
        [&job.shop],
        |r| r.get(0),
    )?;
    if failed >= TRIES {
        return no("failed");
    }
    let resting: bool = db.query_row(
        "SELECT EXISTS(SELECT 1 FROM calls WHERE state<>'ok' AND at>?1)",
        [now - PAUSE],
        |r| r.get(0),
    )?;
    if resting {
        return no("resting");
    }
    let sum = |sql: &str, p: &[&dyn rusqlite::ToSql]| {
        db.query_row(sql, p, |r| Ok((r.get::<_, u32>(0)?, r.get::<_, f64>(1)?)))
    };
    let (calls, cost) = sum(
        "SELECT count(*),total(cost) FROM calls WHERE run=?1",
        &[&job.run],
    )?;
    if calls >= limits.run_calls || cost + most > limits.run_cost {
        return no("run limit");
    }
    let (calls, cost) = sum(
        "SELECT count(*),total(cost) FROM calls WHERE day=date(?1,'unixepoch','localtime')",
        &[&now],
    )?;
    if calls >= limits.day_calls || cost + most > limits.day_cost {
        return no("day limit");
    }
    db.execute(
        "INSERT INTO calls(at,day,run,shop,model,state,cost)
         VALUES(?1,date(?1,'unixepoch','localtime'),?2,?3,?4,'started',?5)",
        params![now, job.run, job.shop, MODEL, most],
    )?;
    Ok(Start::Call(db.last_insert_rowid()))
}

fn finish(
    db: &mut Connection,
    id: i64,
    job: &Job,
    out: Outcome,
    now: i64,
) -> rusqlite::Result<Reply> {
    let tx = db.transaction()?;
    let state = match &out.plan {
        Ok(_) => "ok",
        Err(why) => why.as_str(),
    };
    tx.execute(
        "UPDATE calls SET state=?2,seconds=?3,cost=coalesce(?4,cost) WHERE id=?1",
        params![id, state, out.seconds, out.cost],
    )?;
    let reply = match out.plan {
        Ok(plan) => {
            tx.execute(
                "INSERT OR REPLACE INTO plans(shop,core,saved,plan,at) VALUES(?1,?2,?3,?4,?5)",
                params![
                    job.shop,
                    job.core,
                    job.saved.to_string(),
                    plan.to_string(),
                    now
                ],
            )?;
            Reply {
                plan: Some(plan),
                reason: None,
            }
        }
        Err(_) => Reply::no("failed"),
    };
    tx.commit()?;
    Ok(reply)
}

fn now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs() as i64)
}

impl Gate {
    fn with<T>(
        &self,
        dir: Option<&Path>,
        f: impl FnOnce(&mut Connection) -> rusqlite::Result<T>,
    ) -> Res<T> {
        let mut slot = self.db.lock().map_err(err)?;
        if slot.is_none() {
            let dir = dir.ok_or("The AI record is not open.")?;
            std::fs::create_dir_all(dir).map_err(err)?;
            *slot =
                Some(init(Connection::open(dir.join("ai.sqlite3")).map_err(err)?).map_err(err)?);
        }
        f(slot.as_mut().unwrap()).map_err(err)
    }

    /// Runs `send` only when nothing saved fits, no call is running and the
    /// limits leave room for the most it could cost.
    async fn ask<F, Fut>(
        &self,
        dir: Option<&Path>,
        mut job: Job,
        limits: &Limits,
        send: F,
    ) -> Res<Reply>
    where
        F: FnOnce(String) -> Fut,
        Fut: Future<Output = Outcome>,
    {
        let Some(body) = job.request.as_object_mut() else {
            return Ok(Reply::no("invalid"));
        };
        // Fixed here so no caller can pick a dearer model or have it stored.
        body.insert("model".into(), json!(MODEL));
        body.insert("store".into(), json!(false));
        body.insert("max_output_tokens".into(), json!(MAX_OUTPUT));
        let request = job.request.to_string();
        if request.len() > MAX_REQUEST || job.run.is_empty() || job.shop.is_empty() {
            return Ok(Reply::no("invalid"));
        }
        if self.busy.swap(true, Ordering::AcqRel) {
            return Ok(Reply::no("busy"));
        }
        let _turn = Turn(&self.busy);
        let most = worst(&request);
        let id = match self.with(dir, |db| start(db, &job, most, limits, now()))? {
            Start::Done(reply) => return Ok(reply),
            Start::Call(id) => id,
        };
        let out = send(request).await;
        self.with(dir, |db| finish(db, id, &job, out, now()))
    }
}

/// Dollars from the token counts OpenAI returns. Reasoning is in the output.
fn cost(usage: &Value) -> Option<f64> {
    let n = |v: &Value| v.as_f64();
    let input = n(&usage["input_tokens"])?;
    let output = n(&usage["output_tokens"])?;
    let details = &usage["input_tokens_details"];
    let cached = n(&details["cached_tokens"]).unwrap_or(0.0);
    let written = n(&details["cache_write_tokens"]).unwrap_or(0.0);
    Some(
        ((input - cached - written) * RATE[0]
            + cached * RATE[1]
            + written * RATE[2]
            + output * RATE[3])
            / 1e6,
    )
}

/// The plan inside a finished reply. Errors are short codes for the record.
fn read(body: &Value) -> Result<Value, String> {
    if body["status"] != "completed" {
        return Err("incomplete".into());
    }
    let mut text = String::new();
    for part in body["output"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|o| o["type"] == "message")
        .flat_map(|o| o["content"].as_array().into_iter().flatten())
    {
        if part["type"] == "refusal" {
            return Err("refused".into());
        }
        text += part["text"].as_str().unwrap_or("");
    }
    let plan: Value = serde_json::from_str(&text).map_err(|_| "unreadable")?;
    let shaped = plan["headline"].is_string()
        && ["steps", "overlooked", "hunt"]
            .iter()
            .all(|k| plan[k].is_array());
    shaped.then_some(plan).ok_or("unreadable".into())
}

/// The key saved by scripts/plans/save-key.ps1. Windows ties it to this
/// account. It never reaches the window, the record or an error message.
#[cfg(windows)]
fn key(home: &Path) -> Option<String> {
    use windows::Win32::{
        Foundation::{LocalFree, HLOCAL},
        Security::Cryptography::{CryptUnprotectData, CRYPT_INTEGER_BLOB},
    };
    let text = std::fs::read_to_string(home.join(".aegis").join("openai-key.txt")).ok()?;
    let text = text.trim();
    if !text.is_ascii() || text.len() % 2 != 0 {
        return None;
    }
    let mut bytes = (0..text.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&text[i..i + 2], 16).ok())
        .collect::<Option<Vec<u8>>>()?;
    let input = CRYPT_INTEGER_BLOB {
        cbData: bytes.len() as u32,
        pbData: bytes.as_mut_ptr(),
    };
    let mut output = CRYPT_INTEGER_BLOB::default();
    let wide = unsafe {
        CryptUnprotectData(&input, None, None, None, None, 0, &mut output).ok()?;
        let wide: Vec<u16> = std::slice::from_raw_parts(output.pbData, output.cbData as usize)
            .chunks_exact(2)
            .map(|b| u16::from_le_bytes([b[0], b[1]]))
            .collect();
        LocalFree(Some(HLOCAL(output.pbData.cast())));
        wide
    };
    let key = String::from_utf16(&wide).ok()?;
    key.starts_with("sk-").then_some(key)
}
#[cfg(not(windows))]
fn key(_: &Path) -> Option<String> {
    None
}

async fn post(key: Option<String>, request: String) -> Outcome {
    let began = Instant::now();
    let done = |plan, cost| Outcome {
        plan,
        cost,
        seconds: began.elapsed().as_secs_f64(),
    };
    let Some(key) = key else {
        return done(Err("no key".into()), Some(0.0));
    };
    let client = match Client::builder()
        .timeout(TIMEOUT)
        .redirect(redirect::Policy::none())
        .https_only(true)
        .build()
    {
        Ok(c) => c,
        Err(_) => return done(Err("network".into()), Some(0.0)),
    };
    let sent = client
        .post(ENDPOINT)
        .header("content-type", "application/json")
        .bearer_auth(key)
        .body(request)
        .send()
        .await;
    let mut response = match sent {
        Ok(r) => r,
        // It may have been answered and billed, unless it never connected.
        Err(e) => {
            return done(
                Err(if e.is_timeout() { "slow" } else { "network" }.into()),
                e.is_connect().then_some(0.0),
            )
        }
    };
    let status = response.status();
    if !status.is_success() {
        return done(Err(format!("status {}", status.as_u16())), Some(0.0));
    }
    let mut body = Vec::new();
    loop {
        match response.chunk().await {
            Ok(Some(part)) if body.len() + part.len() <= MAX_REPLY => body.extend_from_slice(&part),
            Ok(None) => break,
            Err(e) if e.is_timeout() => return done(Err("slow".into()), None),
            _ => return done(Err("network".into()), None),
        }
    }
    match serde_json::from_slice::<Value>(&body) {
        Ok(v) => done(read(&v), cost(&v["usage"])),
        Err(_) => done(Err("unreadable".into()), None),
    }
}

#[tauri::command]
pub async fn ai_enabled(app: tauri::AppHandle, gate: tauri::State<'_, Gate>) -> Res<bool> {
    let dir = app.path().app_local_data_dir().map_err(err)?;
    gate.with(Some(&dir), |db| enabled(db))
}
#[tauri::command]
pub async fn ai_saved(
    app: tauri::AppHandle,
    gate: tauri::State<'_, Gate>,
    core: String,
) -> Res<Vec<Value>> {
    let dir = app.path().app_local_data_dir().map_err(err)?;
    gate.with(Some(&dir), |db| saved(db, &core))
}
#[tauri::command]
pub async fn ai_ask(app: tauri::AppHandle, gate: tauri::State<'_, Gate>, job: Job) -> Res<Reply> {
    let dir = app.path().app_local_data_dir().map_err(err)?;
    let home = app.path().home_dir().map_err(err)?;
    gate.ask(Some(&dir), job, &LIMITS, |request| async move {
        post(key(&home), request).await
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicU32;

    fn gate(on: bool) -> Gate {
        let db = init(Connection::open_in_memory().unwrap()).unwrap();
        if on {
            db.execute("INSERT INTO options VALUES('enabled','1')", [])
                .unwrap();
        }
        Gate {
            db: Mutex::new(Some(db)),
            ..Gate::default()
        }
    }
    fn job(run: &str, shop: &str) -> Job {
        Job {
            run: run.into(),
            core: "core".into(),
            shop: shop.into(),
            saved: json!({"soft":{"gold":5},"ids":["a"]}),
            request: json!({"model":"dearer","store":true,"input":"shop"}),
        }
    }
    fn good() -> Outcome {
        Outcome {
            plan: Ok(json!({"headline":"Save"})),
            cost: Some(0.01),
            seconds: 8.0,
        }
    }
    fn bad(why: &str, cost: Option<f64>) -> Outcome {
        Outcome {
            plan: Err(why.into()),
            cost,
            seconds: 30.0,
        }
    }
    fn total(g: &Gate) -> f64 {
        g.with(None, |db| {
            db.query_row("SELECT total(cost) FROM calls", [], |r| r.get(0))
        })
        .unwrap()
    }
    /// Move earlier failures out of the quiet minute.
    fn later(g: &Gate) {
        g.with(None, |db| db.execute("UPDATE calls SET at=at-61", []))
            .unwrap();
    }

    #[tokio::test]
    async fn off_by_default_and_nothing_is_sent() {
        let g = gate(false);
        let r = g
            .ask(None, job("1", "a"), &LIMITS, |_| async {
                panic!("sent while off")
            })
            .await
            .unwrap();
        assert_eq!(r, Reply::no("off"));
    }

    #[tokio::test]
    async fn one_shop_is_paid_for_once_even_after_a_restart() {
        let dir = tempfile::tempdir().unwrap();
        let first = Gate::default();
        first
            .with(Some(dir.path()), |db| {
                db.execute("INSERT INTO options VALUES('enabled','1')", [])
            })
            .unwrap();
        let r = first
            .ask(
                Some(dir.path()),
                job("1", "a"),
                &LIMITS,
                |body| async move {
                    // The caller cannot choose the model or have it stored.
                    let v: Value = serde_json::from_str(&body).unwrap();
                    assert_eq!((&v["model"], &v["store"]), (&json!(MODEL), &json!(false)));
                    good()
                },
            )
            .await
            .unwrap();
        assert!(r.plan.is_some());
        drop(first);
        let second = Gate::default();
        let again = second
            .ask(Some(dir.path()), job("2", "a"), &LIMITS, |_| async {
                panic!("asked twice")
            })
            .await
            .unwrap();
        assert_eq!(again, r);
        let rows = second.with(None, |db| saved(db, "core")).unwrap();
        assert_eq!(rows[0]["plan"]["headline"], "Save");
        assert_eq!(rows[0]["soft"]["gold"], 5);
        assert!((total(&second) - 0.01).abs() < 1e-9);
    }

    #[tokio::test]
    async fn only_one_call_runs_at_a_time() {
        let g = gate(true);
        let sent = AtomicU32::new(0);
        let (r, ()) = tokio::join!(
            g.ask(None, job("1", "a"), &LIMITS, |_| async {
                sent.fetch_add(1, Ordering::Relaxed);
                tokio::time::sleep(Duration::from_millis(50)).await;
                good()
            }),
            async {
                for shop in ["a", "b"] {
                    let r = g
                        .ask(None, job("1", shop), &LIMITS, |_| async {
                            panic!("second call")
                        })
                        .await
                        .unwrap();
                    assert_eq!(r, Reply::no("busy"));
                }
            }
        );
        assert!(r.unwrap().plan.is_some());
        assert_eq!(sent.load(Ordering::Relaxed), 1);
        assert!(!g.busy.load(Ordering::Relaxed));
    }

    #[tokio::test]
    async fn limits_leave_room_for_the_dearest_reply() {
        let g = gate(true);
        let refuse = |_: String| async { panic!("over the limit") };
        let most = worst(&job("1", "a").request.to_string());
        assert!(most > 0.08);
        let tight = Limits {
            run_cost: 0.1,
            day_cost: 0.11,
            ..LIMITS
        };
        for shop in ["a", "b"] {
            let r = g.ask(None, job("1", shop), &tight, |_| async { good() });
            assert!(r.await.unwrap().plan.is_some());
        }
        let r = g.ask(None, job("1", "c"), &tight, refuse).await.unwrap();
        assert_eq!(r, Reply::no("run limit"));
        let r = g.ask(None, job("2", "c"), &tight, |_| async { good() });
        assert!(r.await.unwrap().plan.is_some());
        let r = g.ask(None, job("3", "d"), &tight, refuse).await.unwrap();
        assert_eq!(r, Reply::no("day limit"));
        let few = Limits {
            run_calls: 2,
            ..LIMITS
        };
        let r = g.ask(None, job("1", "e"), &few, refuse).await.unwrap();
        assert_eq!(r, Reply::no("run limit"));
        // Yesterday's calls do not count today.
        g.with(None, |db| {
            db.execute("UPDATE calls SET day='2000-01-01'", [])
        })
        .unwrap();
        let r = g.ask(None, job("3", "d"), &tight, |_| async { good() });
        assert!(r.await.unwrap().plan.is_some());
    }

    #[tokio::test]
    async fn failures_rest_then_stop_and_unknown_costs_count_in_full() {
        let g = gate(true);
        let refuse = |_: String| async { panic!("too soon or too often") };
        let slow = |_: String| async { bad("slow", None) };
        let r = g.ask(None, job("1", "a"), &LIMITS, slow).await.unwrap();
        assert_eq!(r, Reply::no("failed"));
        assert!(total(&g) > 0.08);
        let r = g.ask(None, job("1", "b"), &LIMITS, refuse).await.unwrap();
        assert_eq!(r, Reply::no("resting"));
        later(&g);
        let r = g.ask(None, job("1", "a"), &LIMITS, |_| async {
            bad("status 429", Some(0.0))
        });
        assert_eq!(r.await.unwrap(), Reply::no("failed"));
        later(&g);
        let r = g.ask(None, job("1", "a"), &LIMITS, refuse).await.unwrap();
        assert_eq!(r, Reply::no("failed"));
        assert!(total(&g) < 0.1);
    }

    #[test]
    fn replies_are_read_and_priced() {
        let body = |status: &str, part: Value| json!({"status":status,"output":[{"type":"reasoning"},{"type":"message","content":[part]}]});
        let plan = r#"{"headline":"Save","steps":[],"overlooked":[],"hunt":[]}"#;
        let text = |t: &str| json!({"type":"output_text","text":t});
        assert!(read(&body("completed", text(plan))).is_ok());
        assert_eq!(
            read(&body("incomplete", text(plan))).unwrap_err(),
            "incomplete"
        );
        assert_eq!(
            read(&body("completed", text("{}"))).unwrap_err(),
            "unreadable"
        );
        assert_eq!(
            read(&body("completed", json!({"type":"refusal"}))).unwrap_err(),
            "refused"
        );
        let usage = json!({"input_tokens":3000,"output_tokens":1000,"input_tokens_details":{"cached_tokens":1000}});
        assert!((cost(&usage).unwrap() - 0.0141).abs() < 1e-9);
        assert_eq!(cost(&Value::Null), None);
    }

    #[tokio::test]
    async fn a_missing_key_sends_nothing() {
        let dir = tempfile::tempdir().unwrap();
        assert!(key(dir.path()).is_none());
        let out = post(None, "{}".into()).await;
        assert_eq!(
            (out.plan.unwrap_err().as_str(), out.cost),
            ("no key", Some(0.0))
        );
    }

    #[test]
    #[ignore = "reads a key file saved by save-key.ps1, from AEGIS_KEY_HOME"]
    fn saved_key_opens() {
        let home = std::env::var("AEGIS_KEY_HOME").unwrap();
        assert!(key(Path::new(&home)).is_some());
    }
}
