//! Optional, local trace with one folder per match. Only the review copy, a
//! launch path or the player's own switch in Setup enables it.
//! The application never receives a destination path from a WebView.
use serde::Serialize;
use serde_json::{json, Value};
use std::{
    fs::{File, OpenOptions},
    io::{self, Write},
    path::{Path, PathBuf},
    sync::{Mutex, MutexGuard},
    time::{SystemTime, UNIX_EPOCH},
};
struct Log {
    root: PathBuf,
    file: File,
    start: u64,
    session: i64,
    last: u64,
    frames: u64,
    bytes: u64,
    failed: bool,
}
/// `log` is the open recording. With the player's switch on, a folder is made
/// when a match starts, and the next match gets a new one.
struct State {
    log: Option<Log>,
    parents: Vec<PathBuf>,
    /// Armed for one session by the review copy or a launch path.
    armed: bool,
    switched_on: bool,
    unavailable: bool,
}
static STATE: Mutex<State> = Mutex::new(State {
    log: None,
    parents: Vec::new(),
    armed: false,
    switched_on: false,
    unavailable: false,
});
fn state() -> MutexGuard<'static, State> {
    STATE.lock().unwrap_or_else(|e| e.into_inner())
}
fn folder() -> String {
    let version = env!("CARGO_PKG_VERSION").replace('.', "");
    format!("AEGIS-v{version}-Live-{}", now())
}
impl State {
    fn switch(&mut self, on: bool) {
        if self.armed || self.switched_on == on {
            return;
        }
        self.switched_on = on;
        self.unavailable = false;
        self.log = None;
    }
    fn wants(&mut self, id: i64, t: u64) -> bool {
        // Session ids only grow, so a late frame of the last match stays out.
        if self.switched_on && id > self.log.as_ref().map_or(0, |l| l.session) {
            self.log = open_first(&self.parents, &folder());
            self.unavailable = self.log.is_none();
        }
        self.log.as_ref().is_some_and(|l| l.accepts(id, t))
    }
    fn status(&self, t: u64) -> Option<Value> {
        if self.unavailable {
            return Some(
                json!({"state":"Cannot create the recording folder","frames":0,"session":0}),
            );
        }
        let Some(log) = &self.log else {
            // "Armed" would also turn on shop reading, which is its own switch.
            return self
                .switched_on
                .then(|| json!({"state":"Ready","frames":0,"session":0}));
        };
        Some(
            json!({"state":if log.failed{"Write error"}else if log.expired(t){"Limit reached"}else if log.frames==0{"Armed"}else if t.saturating_sub(log.last)>3500{"Waiting"}else{"Recording"},"frames":log.frames,"session":log.session}),
        )
    }
}
#[tauri::command]
pub fn record_matches(on: bool) {
    state().switch(on);
}
pub fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
impl Log {
    fn append(&mut self, v: Value) -> io::Result<()> {
        let mut line = serde_json::to_vec(&v)?;
        line.push(b'\n');
        self.file.write_all(&line)
    }
    fn open(root: PathBuf) -> io::Result<Self> {
        // Create missing parents, but never reuse an earlier session's folder.
        if let Some(parent) = root.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::create_dir(&root)?;
        std::fs::create_dir(root.join("frames"))?;
        let file = OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(root.join("timeline.jsonl"))?;
        let mut log = Self {
            root,
            file,
            start: now(),
            session: 0,
            last: 0,
            frames: 0,
            bytes: 0,
            failed: false,
        };
        log.append(json!({"ms":log.start,"kind":"armed","version":env!("CARGO_PKG_VERSION"),"source":"Dota foreground","audio":false}))?;
        log.file.sync_data()?;
        Ok(log)
    }
    fn expired(&self, t: u64) -> bool {
        t.saturating_sub(self.start) >= 3 * 3600 * 1000 || self.bytes >= 12 * 1024 * 1024 * 1024
    }
    fn accepts(&self, id: i64, t: u64) -> bool {
        id > 0 && !self.failed && !self.expired(t) && (self.session == 0 || self.session == id)
    }
    fn save(&mut self, id: i64, t: u64, data: &[u8]) -> io::Result<()> {
        if !self.accepts(id, t) {
            return Ok(());
        }
        let name = format!("{t}-{:05}.jpg", self.frames);
        let mut f = OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(self.root.join("frames").join(&name))?;
        f.write_all(data)?;
        self.session = id;
        self.last = t;
        self.bytes += data.len() as u64;
        self.frames += 1;
        self.append(json!({"ms":t,"kind":"screen","session":id,"file":name}))
    }
}
fn open_first(parents: &[PathBuf], name: &str) -> Option<Log> {
    parents
        .iter()
        .filter(|parent| parent.is_absolute())
        .find_map(|parent| Log::open(parent.join(name)).ok())
}
/// Arms the review copy. A folder that cannot be created never stops the
/// app from opening. The coach shows that recording is unavailable instead.
pub fn init(videos: Option<&Path>, local_data: Option<&Path>) {
    let mut state = state();
    state.parents = [
        videos.map(|dir| dir.join("Aegis Recordings")),
        local_data.map(|dir| dir.join("recordings")),
    ]
    .into_iter()
    .flatten()
    .collect();
    let log = if let Some(path) = std::env::var_os("AEGIS_LIVE_REVIEW").map(PathBuf::from) {
        path.is_absolute().then(|| Log::open(path).ok()).flatten()
    } else {
        let review_copy = std::env::current_exe().is_ok_and(|exe| {
            exe.file_name()
                .is_some_and(|name| name.eq_ignore_ascii_case("Aegis-Review.exe"))
        });
        if !review_copy {
            return;
        }
        open_first(&state.parents, &folder())
    };
    state.armed = true;
    state.unavailable = log.is_none();
    state.log = log;
}
pub fn status() -> Option<Value> {
    state().status(now())
}
pub fn wants(id: i64, t: u64) -> bool {
    state().wants(id, t)
}
pub fn frame(id: i64, t: u64, data: Option<&[u8]>) {
    if let Some(l) = state().log.as_mut() {
        if data.is_none_or(|d| l.save(id, t, d).is_err()) {
            l.failed = true
        }
    }
}
/// Saves the advice with the whole shop plan behind it, if there was one.
pub fn cue(value: &impl Serialize, plan: Option<&Value>) {
    let t = now();
    if let Some(l) = state().log.as_mut() {
        let id = l.session;
        let frame_ms = l.last;
        if l.accepts(id, t)
            && t.saturating_sub(frame_ms) < 10000
            && l.append(entry(t, id, frame_ms, value, plan)).is_err()
        {
            l.failed = true
        }
    }
}
fn entry(t: u64, id: i64, frame_ms: u64, cue: &impl Serialize, plan: Option<&Value>) -> Value {
    let mut line = json!({"ms":t,"kind":"cue","session":id,"frame_ms":frame_ms,"cue":cue});
    if let Some(plan) = plan {
        line["plan"] = plan.clone();
    }
    line
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn the_switch_gives_each_match_its_own_folder() {
        let d = tempfile::tempdir().unwrap();
        let folders = || std::fs::read_dir(d.path()).unwrap().count();
        let mut s = State {
            log: None,
            parents: vec![d.path().to_path_buf()],
            armed: false,
            switched_on: false,
            unavailable: false,
        };
        assert!(!s.wants(4, now()) && s.status(now()).is_none());
        s.switch(true);
        // No match yet: ready, without an empty folder.
        assert!(!s.wants(0, now()));
        assert_eq!(s.status(now()).unwrap()["state"], "Ready");
        assert_eq!(folders(), 0);
        assert!(s.wants(4, now()));
        s.log.as_mut().unwrap().save(4, now(), b"one").unwrap();
        assert!(s.wants(4, now()));
        assert_eq!(folders(), 1);
        std::thread::sleep(std::time::Duration::from_millis(3));
        assert!(s.wants(5, now()));
        s.log.as_mut().unwrap().save(5, now(), b"two").unwrap();
        assert_eq!(folders(), 2);
        assert!(!s.wants(4, now()), "a late frame of the last match");
        s.switch(false);
        assert!(!s.wants(5, now()) && s.status(now()).is_none());
        s.parents.clear();
        s.switch(true);
        assert!(!s.wants(6, now()));
        assert_eq!(
            s.status(now()).unwrap()["state"],
            "Cannot create the recording folder"
        );
    }
    #[test]
    fn live_review_limits_and_alignment() {
        let d = tempfile::tempdir().unwrap();
        let path = d.path().join("match");
        let mut l = Log::open(path.clone()).unwrap();
        let t = l.start;
        assert!(!l.accepts(0, t));
        l.save(12, t, b"sample").unwrap();
        l.save(13, t + 1, b"excluded").unwrap();
        assert_eq!(l.frames, 1);
        assert!(!l.accepts(12, t + 10800000));
        assert!(Log::open(path.clone()).is_err());
        assert_eq!(
            std::fs::read_to_string(path.join("timeline.jsonl"))
                .unwrap()
                .lines()
                .count(),
            2
        );
    }
    #[test]
    fn cues_keep_their_plan_only_when_there_is_one() {
        let cue = json!({"title":"Buy Platemail"});
        let plan = json!({"steps":[{"kind":"buy","name":"Platemail"}],"remaining":74});
        let full = entry(5, 1, 4, &cue, Some(&plan));
        assert_eq!(full["plan"], plan);
        assert_eq!(full["cue"], cue);
        assert!(entry(5, 1, 4, &cue, None).get("plan").is_none());
    }
    #[test]
    fn creates_missing_folders_on_every_launch() {
        let d = tempfile::tempdir().unwrap();
        let videos = d.path().join("Videos").join("Aegis Recordings");
        let first = open_first(&[videos.clone()], "one").unwrap();
        assert_eq!(first.root, videos.join("one"));
        drop(first);
        std::fs::remove_dir_all(d.path().join("Videos")).unwrap();
        let second = open_first(&[videos.clone()], "two").unwrap();
        assert!(second.root.join("frames").is_dir());
        assert!(second.root.join("timeline.jsonl").is_file());
    }
    #[test]
    fn falls_back_and_never_fails_the_launch() {
        let d = tempfile::tempdir().unwrap();
        // A file where a folder should be cannot be created on any system.
        let blocked = d.path().join("blocked");
        std::fs::write(&blocked, b"").unwrap();
        let local = d.path().join("local");
        let log = open_first(&[blocked.join("a"), local.clone()], "one").unwrap();
        assert_eq!(log.root, local.join("one"));
        assert!(open_first(&[blocked.join("a")], "two").is_none());
        assert!(open_first(&[PathBuf::from("relative")], "three").is_none());
        assert!(open_first(&[], "four").is_none());
    }
}
