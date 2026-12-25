//! One installed Aegis that keeps itself up to date.
//! New versions come from the project's GitHub releases. Aegis downloads one in
//! the background, checks it and installs it the next time it opens. The
//! installer writes the word "github" beside the program, or a folder on this
//! PC for people testing their own builds. A copy without that file never
//! updates.
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs::File,
    io::{self, Read},
    path::{Path, PathBuf},
    process::Command,
    sync::Mutex,
    time::{Duration, Instant},
};

const LIMIT: u64 = 512 * 1024 * 1024;
const SITE: &str = "https://github.com/lucasarts321/aegis/releases";

#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
pub struct Release {
    pub version: String,
    file: String,
    sha256: String,
}

fn number(version: &str) -> Option<[u32; 3]> {
    let mut parts = version.split('.').map(|p| p.parse().ok());
    let found = [parts.next()??, parts.next()??, parts.next()??];
    parts.next().is_none().then_some(found)
}
fn small(path: &Path) -> Option<String> {
    let mut text = String::new();
    File::open(path)
        .ok()?
        .take(16 * 1024)
        .read_to_string(&mut text)
        .ok()?;
    Some(text.trim_start_matches('\u{feff}').trim().to_string())
}
fn downloads() -> Option<PathBuf> {
    let data = std::env::var_os("LOCALAPPDATA").map(PathBuf::from)?;
    Some(data.join("local.midway.aegis").join("updates"))
}
fn from_github() -> bool {
    program().is_some_and(|p| {
        source(&p).is_some() && small(&p.join("update-source.txt")).as_deref() == Some("github")
    })
}
/// Brings a newer release into `dir`. `latest.json` is written last, so a
/// download that stops halfway is never offered.
fn download(dir: &Path, site: &str, current: &str) -> Option<()> {
    let web = reqwest::blocking::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(20 * 60))
        .user_agent("Aegis")
        .build()
        .ok()?;
    let get = |url: String| web.get(url).send().ok()?.error_for_status().ok();
    let mut note = Vec::new();
    get(format!("{site}/latest/download/latest.json"))?
        .take(16 * 1024)
        .read_to_end(&mut note)
        .ok()?;
    let release = offered(std::str::from_utf8(&note).ok()?, current)?;
    if newer(dir, current).is_some_and(|have| have == release && dir.join(&have.file).is_file()) {
        return Some(());
    }
    // The version in the address keeps a release made meanwhile out of this one.
    let url = format!("{site}/download/v{}/{}", release.version, release.file);
    let _ = std::fs::remove_dir_all(dir);
    std::fs::create_dir_all(dir).ok()?;
    let mut file = File::create(dir.join(&release.file)).ok()?;
    io::copy(&mut get(url)?.take(LIMIT), &mut file).ok()?;
    drop(file);
    fetch(dir, &release, &temp()).ok()?;
    std::fs::write(dir.join("latest.json"), note).ok()
}
/// Looks for a new release at most once an hour.
fn look() {
    static LAST: Mutex<Option<Instant>> = Mutex::new(None);
    // A second caller returns at once instead of downloading the same file.
    let Ok(mut last) = LAST.try_lock() else {
        return;
    };
    if last.is_none_or(|at| at.elapsed() > Duration::from_secs(3600)) {
        *last = Some(Instant::now());
        if let Some(dir) = downloads() {
            download(&dir, SITE, env!("CARGO_PKG_VERSION"));
        }
    }
}
/// The folder this copy updates from. Only an installed copy has one.
fn source(program: &Path) -> Option<PathBuf> {
    if !program.join("uninstall.exe").is_file() {
        return None;
    }
    let text = small(&program.join("update-source.txt"))?;
    if text == "github" {
        return downloads();
    }
    let dir = PathBuf::from(text);
    dir.is_absolute().then_some(dir)
}
fn newer(dir: &Path, current: &str) -> Option<Release> {
    offered(&small(&dir.join("latest.json"))?, current)
}
fn offered(note: &str, current: &str) -> Option<Release> {
    let found: Release = serde_json::from_str(note).ok()?;
    let plain = found.file.ends_with(".exe")
        && found
            .file
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c));
    (plain && number(&found.version)? > number(current)?).then_some(found)
}
/// Copies the installer away from the shared folder and checks that copy, so
/// the file that was checked is the file that runs.
fn fetch(dir: &Path, release: &Release, temp: &Path) -> io::Result<PathBuf> {
    let from = File::open(dir.join(&release.file))?;
    std::fs::create_dir_all(temp)?;
    let to = temp.join(&release.file);
    io::copy(&mut from.take(LIMIT), &mut File::create(&to)?)?;
    let mut hash = Sha256::new();
    let mut file = File::open(&to)?;
    let mut part = vec![0; 1 << 16];
    loop {
        let n = file.read(&mut part)?;
        if n == 0 {
            break;
        }
        hash.update(&part[..n]);
    }
    let found: String = hash.finalize().iter().map(|b| format!("{b:02x}")).collect();
    if !found.eq_ignore_ascii_case(&release.sha256) {
        let _ = std::fs::remove_file(&to);
        return Err(io::Error::other("The update file is damaged."));
    }
    Ok(to)
}
fn temp() -> PathBuf {
    std::env::temp_dir().join("Aegis update")
}
/// Never restart while Dota is open. The button still can.
#[cfg(windows)]
fn dota_open() -> bool {
    use windows::Win32::{
        Foundation::CloseHandle,
        System::Diagnostics::ToolHelp::{
            CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
            TH32CS_SNAPPROCESS,
        },
    };
    unsafe {
        let Ok(list) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return true;
        };
        let mut row = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        let mut more = Process32FirstW(list, &mut row).is_ok();
        let mut found = false;
        while more && !found {
            let name = String::from_utf16_lossy(&row.szExeFile);
            found = name
                .trim_end_matches('\0')
                .split('\0')
                .next()
                .is_some_and(|n| n.eq_ignore_ascii_case("dota2.exe"));
            more = Process32NextW(list, &mut row).is_ok();
        }
        let _ = CloseHandle(list);
        found
    }
}
#[cfg(not(windows))]
fn dota_open() -> bool {
    false
}
fn program() -> Option<PathBuf> {
    Some(std::env::current_exe().ok()?.parent()?.to_path_buf())
}
fn waiting() -> Option<(PathBuf, Release)> {
    let dir = source(&program()?)?;
    let release = newer(&dir, env!("CARGO_PKG_VERSION"))?;
    Some((dir, release))
}
/// Shows a progress bar, asks nothing and opens the new version when done.
fn install(dir: &Path, release: &Release) -> io::Result<()> {
    let setup = fetch(dir, release, &temp())?;
    Command::new(setup).args(["/P", "/R", "/UPDATE"]).spawn()?;
    Ok(())
}
/// True the first time a version is tried. A version that did not install is
/// left to the button, so Aegis can never get stuck restarting itself.
fn first_try(note: &Path, version: &str) -> bool {
    if small(note).as_deref() == Some(version) {
        return false;
    }
    std::fs::write(note, version).is_ok()
}
/// Runs before the window opens. True means the installer took over.
pub fn at_launch() -> bool {
    let Some((dir, release)) = waiting() else {
        return false;
    };
    !dota_open()
        && std::fs::create_dir_all(temp()).is_ok()
        && first_try(&temp().join("tried.txt"), &release.version)
        && install(&dir, &release).is_ok()
}

#[derive(Serialize)]
pub struct Status {
    installed: bool,
    /// A version that is ready to install.
    version: Option<String>,
}
#[tauri::command]
pub async fn update_status() -> Status {
    if from_github() {
        std::thread::spawn(look);
    }
    tauri::async_runtime::spawn_blocking(|| Status {
        installed: program().and_then(|p| source(&p)).is_some(),
        version: waiting().map(|(_, r)| r.version),
    })
    .await
    .unwrap_or(Status {
        installed: false,
        version: None,
    })
}
#[tauri::command]
pub async fn update_install(app: tauri::AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(|| {
        let (dir, release) = waiting().ok_or("Aegis is already up to date.")?;
        install(&dir, &release).map_err(|e| format!("Could not start the update. {e}"))
    })
    .await
    .map_err(|_| "Could not start the update.")??;
    app.exit(0);
    Ok(())
}

/// One icon, one window. A second start brings the open window forward.
#[cfg(windows)]
pub fn already_open() -> bool {
    use windows::{
        core::w,
        Win32::{
            Foundation::{GetLastError, ERROR_ALREADY_EXISTS},
            System::Threading::CreateMutexW,
            UI::WindowsAndMessaging::{
                FindWindowW, IsIconic, SetForegroundWindow, ShowWindow, SW_RESTORE,
            },
        },
    };
    unsafe {
        // Kept open until the program ends.
        let lock = CreateMutexW(None, false, w!("Local\\local.midway.aegis"));
        if lock.is_err() || GetLastError() != ERROR_ALREADY_EXISTS {
            return false;
        }
        if let Ok(window) = FindWindowW(w!("Tauri Window"), w!("Aegis")) {
            if IsIconic(window).as_bool() {
                let _ = ShowWindow(window, SW_RESTORE);
            }
            let _ = SetForegroundWindow(window);
        }
        true
    }
}
#[cfg(not(windows))]
pub fn already_open() -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;
    fn publish(dir: &Path, version: &str, file: &str, data: &[u8]) {
        let sha256: String = Sha256::digest(data)
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();
        std::fs::write(dir.join("setup.exe"), data).unwrap();
        std::fs::write(
            dir.join("latest.json"),
            serde_json::json!({"version":version,"file":file,"sha256":sha256}).to_string(),
        )
        .unwrap();
    }
    #[test]
    fn only_a_newer_version_counts() {
        let d = tempfile::tempdir().unwrap();
        assert_eq!(newer(d.path(), "1.10.0"), None);
        for (version, found) in [
            ("1.10.0", false),
            ("1.9.9", false),
            ("1.10.1", true),
            ("1.11.0", true),
            ("2.0.0", true),
            ("1.11", false),
            ("next", false),
        ] {
            publish(d.path(), version, "setup.exe", b"x");
            assert_eq!(newer(d.path(), "1.10.0").is_some(), found, "{version}");
        }
        for file in ["../setup.exe", "a\\setup.exe", "C:setup.exe", "setup.bat"] {
            publish(d.path(), "2.0.0", file, b"x");
            assert_eq!(newer(d.path(), "1.10.0"), None, "{file}");
        }
    }
    #[test]
    fn only_an_installed_copy_updates() {
        let d = tempfile::tempdir().unwrap();
        let text = d.path().join("update-source.txt");
        std::fs::write(&text, d.path().to_str().unwrap()).unwrap();
        assert_eq!(source(d.path()), None);
        std::fs::write(d.path().join("uninstall.exe"), "").unwrap();
        assert_eq!(source(d.path()).as_deref(), Some(d.path()));
        std::fs::write(&text, "updates").unwrap();
        assert_eq!(source(d.path()), None);
    }
    /// A tiny web server in place of GitHub.
    fn site(files: &Path) -> String {
        use std::io::{BufRead, BufReader, Write};
        let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", server.local_addr().unwrap());
        let files = files.to_owned();
        std::thread::spawn(move || {
            for stream in server.incoming() {
                let mut stream = stream.unwrap();
                let mut lines = BufReader::new(stream.try_clone().unwrap()).lines();
                let path = lines.next().unwrap().unwrap();
                while lines.next().is_some_and(|l| !l.unwrap().is_empty()) {}
                let name = path
                    .split(' ')
                    .nth(1)
                    .unwrap()
                    .rsplit('/')
                    .next()
                    .unwrap()
                    .to_owned();
                let (code, body) = match std::fs::read(files.join(name)) {
                    Ok(b) => ("200 OK", b),
                    Err(_) => ("404 Not Found", Vec::new()),
                };
                let head = format!(
                    "HTTP/1.1 {code}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    body.len()
                );
                let _ = stream.write_all(head.as_bytes());
                let _ = stream.write_all(&body);
            }
        });
        url
    }
    #[test]
    fn a_release_is_offered_only_when_complete() {
        let (web, d) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let dir = d.path().join("updates");
        let url = site(web.path());
        assert!(download(&dir, &url, "1.0.0").is_none());
        publish(web.path(), "2.0.0", "setup.exe", b"good");
        assert!(download(&dir, &url, "2.0.0").is_none(), "already installed");
        assert!(!dir.exists());
        std::fs::write(web.path().join("setup.exe"), b"half").unwrap();
        assert!(download(&dir, &url, "1.0.0").is_none());
        assert_eq!(newer(&dir, "1.0.0"), None);
        publish(web.path(), "2.0.0", "setup.exe", b"good");
        assert!(download(&dir, &url, "1.0.0").is_some());
        assert_eq!(newer(&dir, "1.0.0").unwrap().version, "2.0.0");
        assert_eq!(std::fs::read(dir.join("setup.exe")).unwrap(), b"good");
    }
    #[test]
    fn a_damaged_file_never_runs() {
        let (d, t) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        publish(d.path(), "2.0.0", "setup.exe", b"good");
        let release = newer(d.path(), "1.0.0").unwrap();
        let copy = fetch(d.path(), &release, t.path()).unwrap();
        assert_eq!(std::fs::read(copy).unwrap(), b"good");
        std::fs::write(d.path().join("setup.exe"), b"half").unwrap();
        assert!(fetch(d.path(), &release, t.path()).is_err());
        assert!(!t.path().join("setup.exe").exists());
    }
    #[test]
    fn a_failed_update_is_not_repeated() {
        let d = tempfile::tempdir().unwrap();
        let note = d.path().join("tried.txt");
        assert!(first_try(&note, "1.11.0"));
        assert!(!first_try(&note, "1.11.0"));
        assert!(first_try(&note, "1.12.0"));
        assert!(!first_try(&d.path().join("missing/tried.txt"), "1.12.0"));
    }
}
