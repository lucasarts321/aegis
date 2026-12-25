use crate::reference::Library;
use axum::{
    extract::{rejection::QueryRejection, Query, State},
    http::{header, HeaderMap, Method, StatusCode},
    response::{Html, IntoResponse, Response},
    routing::get,
    Json, Router,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use std::{
    net::{IpAddr, Ipv4Addr, UdpSocket},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, LazyLock, Mutex,
    },
};
use tokio::{
    net::TcpListener,
    sync::{oneshot, watch, Semaphore},
    time::{timeout, Duration, Instant},
};
use uuid::Uuid;

#[derive(Clone, PartialEq, Deserialize, Serialize)]
pub struct Cue {
    title: String,
    detail: String,
    gold: u32,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "bounded_view"
    )]
    view: Option<serde_json::Value>,
}

const VIEW_LIMIT: usize = 32 * 1024;

// Drop malformed or oversized presentation data, never the new instruction.
fn bounded_view<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<serde_json::Value>, D::Error> {
    let view = Option::<serde_json::Value>::deserialize(deserializer)?;
    Ok(view.filter(|v| {
        v.is_object() && serde_json::to_vec(v).is_ok_and(|bytes| bytes.len() <= VIEW_LIMIT)
    }))
}

const REVISION: &str = "x-aegis-revision";
const HEARTBEAT: Duration = Duration::from_secs(2);
const OFFLINE_AFTER: Duration = Duration::from_secs(8);

// Store the cue and its revision in one atomic snapshot. Only the newest
// advice matters when a phone reconnects after several desktop updates.
#[derive(Clone, Default)]
struct Snapshot {
    revision: u64,
    cue: Option<Cue>,
}

#[derive(Clone)]
struct Latest(watch::Sender<Snapshot>);

impl Default for Latest {
    fn default() -> Self {
        Self(watch::channel(Snapshot::default()).0)
    }
}

impl Latest {
    fn publish(&self, cue: Cue) {
        self.0.send_if_modified(|snapshot| {
            if snapshot.cue.as_ref() == Some(&cue) {
                return false;
            }
            snapshot.revision = snapshot.revision.wrapping_add(1);
            snapshot.cue = Some(cue);
            true
        });
    }
}

#[derive(Default)]
pub struct PhoneState {
    latest: Latest,
    session: Mutex<Option<Session>>,
}

// Only the current pairing's last authorized poll. A page sends its revision
// on the next request after processing the preceding response.
#[derive(Clone, Copy)]
struct LastPoll {
    at: Instant,
    acknowledged: Option<u64>,
}

struct Session {
    url: String,
    active: Arc<AtomicBool>,
    latest: Latest,
    delivery: watch::Sender<Option<LastPoll>>,
    stop: oneshot::Sender<()>,
}

impl Drop for Session {
    fn drop(&mut self) {
        // Dropping the sender triggers graceful shutdown. Revoke existing
        // keep-alive connections before releasing the listening socket.
        self.active.store(false, Ordering::Release);
        // Wake requests waiting on the last revision so they reject the
        // revoked session immediately, even when no further cues arrive.
        self.latest.0.send_modify(|_| {});
    }
}

#[derive(Clone)]
struct Feed {
    latest: Latest,
    active: Arc<AtomicBool>,
    delivery: watch::Sender<Option<LastPoll>>,
    auth: String,
    host: String,
    catalog: Option<Arc<Library>>,
    reads: Arc<Semaphore>,
}

fn local_ip() -> Result<Ipv4Addr, String> {
    // Ask Windows which interface routes outbound traffic. UDP connect
    // determines the route without sending a datagram.
    let addr = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0))
        .and_then(|s| {
            s.connect("192.0.2.1:9")?;
            s.local_addr()
        })
        .map_err(|_| "Connect the PC to a trusted private network first.")?;
    match addr.ip() {
        IpAddr::V4(ip) if ip.is_private() => Ok(ip),
        _ => Err("No private IPv4 route found. Check your Wi-Fi and VPN.".into()),
    }
}

#[tauri::command]
pub async fn phone_start(
    app: tauri::AppHandle,
    state: tauri::State<'_, PhoneState>,
) -> Result<String, String> {
    let ip = local_ip()?;
    let listener = TcpListener::bind((ip, 0))
        .await
        .map_err(|_| "Could not open a local port for your phone.")?;
    // Share the existing catalog, not the app handle. Text coaching is still
    // available if a user has moved the executable without its artwork.
    let catalog =
        tauri::async_runtime::spawn_blocking(move || crate::reference::library(&app).ok().cloned())
            .await
            .map_err(|_| "Could not prepare phone sharing.")?;
    let mut session = state.session.lock().map_err(|_| "Phone unavailable")?;
    if let Some(current) = session.as_ref().filter(|s| !s.stop.is_closed()) {
        return Ok(current.url.clone());
    }
    let new = serve(listener, state.latest.clone(), catalog)?;
    let url = new.url.clone();
    *session = Some(new);
    Ok(url)
}

#[tauri::command]
pub fn phone_stop(state: tauri::State<'_, PhoneState>) -> Result<(), String> {
    *state.session.lock().map_err(|_| "Phone unavailable")? = None;
    Ok(())
}

impl PhoneState {
    fn status(&self, now: Instant) -> &'static str {
        let session = self.session.lock().unwrap_or_else(|e| e.into_inner());
        let Some(session) = session.as_ref().filter(|s| !s.stop.is_closed()) else {
            return "off";
        };
        let Some(last) = *session.delivery.borrow() else {
            return "waiting";
        };
        if now.saturating_duration_since(last.at) > OFFLINE_AFTER {
            "offline"
        } else if last.acknowledged == Some(session.latest.0.borrow().revision) {
            "synced"
        } else {
            "syncing"
        }
    }
}

#[tauri::command]
pub fn phone_status(state: tauri::State<'_, PhoneState>) -> String {
    state.status(Instant::now()).to_owned()
}

#[tauri::command]
pub fn phone_update(cue: Cue, state: tauri::State<'_, PhoneState>) -> Result<(), String> {
    // Recordings keep the instruction and the shop plan, not the artwork.
    let mut cue = cue;
    let view = cue.view.take();
    let plan = view.as_ref().and_then(|v| v.get("plan"));
    crate::live_review::cue(&cue, plan.filter(|p| p.is_object()));
    cue.view = view;
    state.latest.publish(cue);
    Ok(())
}

fn serve(
    listener: TcpListener,
    latest: Latest,
    catalog: Option<Arc<Library>>,
) -> Result<Session, String> {
    let host = listener
        .local_addr()
        .map_err(|_| "Address unavailable")?
        .to_string();
    let token = Uuid::new_v4().simple().to_string();
    let url = format!("http://{host}/#{token}");
    let active = Arc::new(AtomicBool::new(true));
    let delivery = watch::channel(None).0;
    let feed = Feed {
        latest: latest.clone(),
        active: active.clone(),
        delivery: delivery.clone(),
        auth: format!("Bearer {token}"),
        host,
        catalog,
        reads: Arc::new(Semaphore::new(6)),
    };
    let app = Router::new()
        .route("/", get(index))
        .route("/cue", get(current))
        .route("/art", get(art))
        .with_state(feed);
    let (stop, closed) = oneshot::channel();
    tokio::spawn(async move {
        let _ = axum::serve(listener, app)
            .with_graceful_shutdown(async {
                let _ = closed.await;
            })
            .await;
    });
    Ok(Session {
        url,
        active,
        latest,
        delivery,
        stop,
    })
}

fn valid_host(headers: &HeaderMap, feed: &Feed) -> bool {
    headers
        .get(header::HOST)
        .is_some_and(|host| host.as_bytes() == feed.host.as_bytes())
        && feed.active.load(Ordering::Acquire)
}

async fn index(State(feed): State<Feed>, headers: HeaderMap) -> Response {
    if !valid_host(&headers, &feed) {
        return StatusCode::FORBIDDEN.into_response();
    }
    ([
        ("cache-control","no-store"),
        ("referrer-policy","no-referrer"),
        ("x-frame-options","DENY"),
        ("content-security-policy","default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src blob: data:; font-src data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"),
    ], Html(PAGE.as_str())).into_response()
}

fn authorized(headers: &HeaderMap, feed: &Feed) -> bool {
    valid_host(headers, feed)
        && headers
            .get(header::AUTHORIZATION)
            .is_some_and(|auth| auth.as_bytes() == feed.auth.as_bytes())
}

#[derive(Deserialize)]
struct ArtQuery {
    path: String,
}

async fn art(
    State(feed): State<Feed>,
    headers: HeaderMap,
    query: Result<Query<ArtQuery>, QueryRejection>,
) -> Response {
    if !authorized(&headers, &feed) {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    let Ok(Query(ArtQuery { path })) = query else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    let Some(catalog) = feed.catalog.clone() else {
        return StatusCode::NOT_FOUND.into_response();
    };
    // Keep disk work bounded and off the executor serving live long polls.
    let Ok(permit) = feed.reads.clone().acquire_owned().await else {
        return StatusCode::SERVICE_UNAVAILABLE.into_response();
    };
    if !feed.active.load(Ordering::Acquire) {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    let result = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        catalog.image_bytes(&path)
    })
    .await;
    if !feed.active.load(Ordering::Acquire) {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    let Ok(Ok((mime, bytes))) = result else {
        return StatusCode::NOT_FOUND.into_response();
    };
    (
        [
            ("content-type", mime),
            ("cache-control", "no-store"),
            ("cross-origin-resource-policy", "same-origin"),
            ("x-content-type-options", "nosniff"),
        ],
        bytes,
    )
        .into_response()
}

async fn current(State(feed): State<Feed>, method: Method, headers: HeaderMap) -> Response {
    if !authorized(&headers, &feed) {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    // Subscribe before comparing so a change between the comparison and
    // the wait is still delivered. Never retain a watch borrow over await.
    let mut changes = feed.latest.0.subscribe();
    let previous = headers
        .get(REVISION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<u64>().ok());
    let revision = changes.borrow_and_update().revision;
    // Record at request time, before a long poll can block. A new cue
    // immediately invalidates the acknowledgment until the page polls again.
    if method == Method::GET {
        feed.delivery.send_replace(Some(LastPoll {
            at: Instant::now(),
            acknowledged: previous.filter(|n| *n == revision),
        }));
    }
    if previous == Some(revision) && feed.active.load(Ordering::Acquire) {
        let _ = timeout(HEARTBEAT, changes.changed()).await;
    }
    let latest = changes.borrow().clone();
    if !valid_host(&headers, &feed) {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    let revision = latest.revision.to_string();
    (
        [
            ("cache-control", "no-store"),
            ("cross-origin-resource-policy", "same-origin"),
            ("x-content-type-options", "nosniff"),
            (REVISION, revision.as_str()),
        ],
        Json(latest.cue),
    )
        .into_response()
}

// The page may only talk to this server, so its fonts travel inside.
static PAGE: LazyLock<String> = LazyLock::new(|| {
    let data = |mime: &str, bytes: &[u8]| {
        format!("data:{mime};base64,{}", STANDARD.encode(bytes))
    };
    include_str!("phone.html")
        .replace(
            "{{manrope}}",
            &data("font/woff2", include_bytes!("phone/manrope.woff2")),
        )
        .replace(
            "{{cinzel}}",
            &data("font/woff2", include_bytes!("phone/cinzel.woff2")),
        )
});

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpStream;

    async fn request(host: &str, token: &str) -> String {
        poll(host, token, None).await
    }

    async fn poll(host: &str, token: &str, revision: Option<u64>) -> String {
        let condition = revision
            .map(|n| format!("{REVISION}: {n}\r\n"))
            .unwrap_or_default();
        String::from_utf8(get_bytes(host, host, token, "/cue", &condition).await).unwrap()
    }

    async fn get_bytes(
        addr: &str,
        host: &str,
        token: &str,
        route: &str,
        condition: &str,
    ) -> Vec<u8> {
        let mut conn = TcpStream::connect(addr).await.unwrap();
        let req = format!("GET {route} HTTP/1.1\r\nHost: {host}\r\nAuthorization: Bearer {token}\r\n{condition}Connection: close\r\n\r\n");
        conn.write_all(req.as_bytes()).await.unwrap();
        let mut data = Vec::new();
        conn.read_to_end(&mut data).await.unwrap();
        data
    }

    #[test]
    fn accepts_legacy_cues_and_caps_view_by_encoded_byte_size() {
        let base = json!({"title":"Save", "detail":"Later", "gold": 1250});
        let decode = |value| serde_json::from_value::<Cue>(value).unwrap();
        assert_eq!(serde_json::to_value(decode(base.clone())).unwrap(), base);
        let mut extended = base.clone();
        let overhead = json!({"hero": ""}).to_string().len();
        extended["view"] = json!({"hero": "a".repeat(VIEW_LIMIT - overhead)});
        assert_eq!(
            serde_json::to_value(decode(extended.clone())).unwrap(),
            extended
        );
        extended["view"] = json!({"hero": "a".repeat(VIEW_LIMIT - overhead + 1)});
        assert_eq!(
            serde_json::to_value(decode(extended.clone())).unwrap(),
            base
        );
        extended["view"] = json!(["not", "an", "object"]);
        assert_eq!(serde_json::to_value(decode(extended)).unwrap(), base);
    }

    #[tokio::test]
    async fn changing_only_the_view_delivers_a_fresh_revision() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let host = listener.local_addr().unwrap().to_string();
        let latest = Latest::default();
        let session = serve(listener, latest.clone(), None).unwrap();
        let token = session.url.split_once('#').unwrap().1;
        let mut cue: Cue = serde_json::from_value(json!({
            "title":"Save", "detail":"Later", "gold":1250, "view":{"lives":2}
        }))
        .unwrap();
        latest.publish(cue.clone());
        latest.publish(cue.clone());
        let first = request(&host, token).await;
        assert!(first.contains("x-aegis-revision: 1") && first.contains("\"lives\":2"));
        cue.view = Some(json!({"lives":1}));
        latest.publish(cue);
        let next = poll(&host, token, Some(1)).await;
        assert!(next.contains("x-aegis-revision: 2") && next.contains("\"lives\":1"));
    }

    #[tokio::test]
    async fn paired_art_requires_valid_host_session_and_catalog_path() {
        use std::fs;
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("reference");
        fs::create_dir_all(root.join("midway")).unwrap();
        let png = STANDARD.decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=").unwrap();
        fs::write(root.join("midway/catalog.json"), json!([{
            "kind":"hero","key":"dawn","name":"Dawnbreaker","path":"midway/hero.png","source":"fixture"
        }]).to_string()).unwrap();
        fs::write(root.join("midway/hero.png"), &png).unwrap();
        fs::write(root.join("midway/hidden.png"), &png).unwrap();
        let catalog = Library::load(root.clone(), dir.path().join("data")).unwrap();
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let host = listener.local_addr().unwrap().to_string();
        let session = serve(listener, Latest::default(), Some(Arc::new(catalog))).unwrap();
        let token = session.url.split_once('#').unwrap().1;
        let art = crate::setup::art_dir(&dir.path().join("data")).join("renders");
        fs::create_dir_all(&art).unwrap();
        fs::write(art.join("dawn.png"), &png).unwrap();
        fs::write(art.join("oracle.png"), &png).unwrap();
        let page = String::from_utf8(get_bytes(&host, &host, "", "/", "").await).unwrap();
        assert!(page.contains("img-src blob: data:") && page.contains("connect-src 'self'"));
        assert!(!page.contains(token));
        assert!(!page.contains("{{") && page.contains("data:font/woff2;base64,"));
        let route = "/art?path=midway%2Fhero.png";
        let allowed = get_bytes(&host, &host, token, route, "").await;
        let headers = String::from_utf8_lossy(&allowed);
        assert!(headers.starts_with("HTTP/1.1 200"));
        assert!(headers.contains("content-type: image/png"));
        assert!(headers.contains("no-store") && headers.contains("nosniff"));
        assert!(allowed.ends_with(&png));
        let large = "/art?path=renders%2Fdawn.png";
        assert!(get_bytes(&host, &host, token, large, "").await.ends_with(&png));
        for (name, key, path, status) in [
            (host.as_str(), "wrong", route, 401),
            ("example.com", token, route, 401),
            (
                host.as_str(),
                "wrong",
                "/art?path=renders%2Foracle.png",
                401,
            ),
            (
                host.as_str(),
                token,
                "/art?path=renders%2Foracle.png",
                404,
            ),
            (host.as_str(), token, "/art?path=renders%2Fnobody.png", 404),
            (host.as_str(), token, "/art", 400),
            (host.as_str(), token, "/art?path=midway%2Fhidden.png", 404),
            (
                host.as_str(),
                token,
                "/art?path=..%2Fmidway%2Fhero.png",
                404,
            ),
            (host.as_str(), token, "/art?path=midway%2Fcatalog.json", 404),
        ] {
            let data = get_bytes(&host, name, key, path, "").await;
            assert!(data.starts_with(format!("HTTP/1.1 {status}").as_bytes()));
            assert!(!data.ends_with(&png));
        }
        fs::write(root.join("midway/hero.png"), b"invalid").unwrap();
        assert!(get_bytes(&host, &host, token, route, "")
            .await
            .starts_with(b"HTTP/1.1 404"));
        session.active.store(false, Ordering::Release);
        assert!(get_bytes(&host, &host, token, route, "")
            .await
            .starts_with(b"HTTP/1.1 401"));
    }

    #[tokio::test]
    async fn authenticated_snapshot_and_revocation() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let host = listener.local_addr().unwrap().to_string();
        let state = PhoneState::default();
        let session = serve(listener, state.latest.clone(), None).unwrap();
        let token = session.url.split_once('#').unwrap().1;
        assert!(request(&host, "wrong").await.starts_with("HTTP/1.1 401"));
        assert!(request(&host, token).await.ends_with("null"));
        state.latest.publish(Cue {
            title: "Cloak".into(),
            detail: "Test".into(),
            gold: 927,
            view: None,
        });
        let body = request(&host, token).await;
        assert!(body.contains("Cloak"));
        assert!(body.contains("no-store"));
        assert!(body.contains("x-aegis-revision: 1"));
        let active = session.active.clone();
        drop(session);
        assert!(!active.load(Ordering::Acquire));
    }

    async fn waiting(latest: &Latest) {
        timeout(Duration::from_secs(1), async {
            while latest.0.receiver_count() == 0 {
                tokio::task::yield_now().await;
            }
        })
        .await
        .expect("paired phone did not subscribe");
    }

    #[tokio::test]
    async fn phone_status_follows_valid_polls_and_the_rendered_revision() {
        let state = PhoneState::default();
        let status = || state.status(Instant::now());
        assert_eq!(status(), "off");
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let host = listener.local_addr().unwrap().to_string();
        let session = serve(listener, state.latest.clone(), None).unwrap();
        let token = session.url.split_once('#').unwrap().1.to_owned();
        *state.session.lock().unwrap() = Some(session);
        get_bytes(&host, &host, &token, "/", "").await;
        get_bytes(&host, "example.com", &token, "/cue", "").await;
        get_bytes(&host, &host, &token, "/art?path=a", "").await;
        poll(&host, "wrong", Some(0)).await;
        assert_eq!(status(), "waiting");

        let cue = Cue {
            title: "Cloak".into(),
            detail: "Test".into(),
            gold: 927,
            view: None,
        };
        state.latest.publish(cue.clone());
        assert!(request(&host, &token).await.contains("Cloak"));
        assert_eq!(status(), "syncing");
        let (body, ()) = tokio::join!(poll(&host, &token, Some(1)), async {
            waiting(&state.latest).await;
            assert_eq!(status(), "synced");
            assert_eq!(
                state.status(Instant::now() + Duration::from_secs(9)),
                "offline"
            );
            state.latest.publish(cue.clone());
            assert_eq!(status(), "synced");
            state.latest.publish(Cue {
                gold: 1250,
                ..cue.clone()
            });
            assert_eq!(status(), "syncing");
        });
        assert!(body.contains("x-aegis-revision: 2"));
        assert_eq!(status(), "syncing");
        // Never count a future revision as acknowledged when it appears.
        poll(&host, &token, Some(3)).await;
        state.latest.publish(cue);
        assert_eq!(status(), "syncing");
        *state.session.lock().unwrap() = None;
        assert_eq!(status(), "off");
    }

    #[tokio::test]
    async fn replacing_a_pairing_resets_delivery_even_with_an_old_poll_pending() {
        let state = PhoneState::default();
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let host = listener.local_addr().unwrap().to_string();
        let first = serve(listener, state.latest.clone(), None).unwrap();
        let token = first.url.split_once('#').unwrap().1.to_owned();
        *state.session.lock().unwrap() = Some(first);
        let replacement = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let new_host = replacement.local_addr().unwrap().to_string();
        let (body, ()) = tokio::join!(poll(&host, &token, Some(0)), async {
            waiting(&state.latest).await;
            assert_eq!(state.status(Instant::now()), "synced");
            let new = serve(replacement, state.latest.clone(), None).unwrap();
            *state.session.lock().unwrap() = Some(new);
        });
        assert!(body.starts_with("HTTP/1.1 401"));
        assert!(request(&new_host, &token).await.starts_with("HTTP/1.1 401"));
        assert_eq!(state.status(Instant::now()), "waiting");
    }

    #[tokio::test]
    async fn cue_wakes_phone_and_reconnect_gets_latest_only() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let host = listener.local_addr().unwrap().to_string();
        let latest = Latest::default();
        let session = serve(listener, latest.clone(), None).unwrap();
        let token = session.url.split_once('#').unwrap().1;
        let cue = Cue {
            title: "Butterfly".into(),
            detail: "Socket 3".into(),
            gold: 0,
            view: None,
        };
        let (body, started) = tokio::join!(poll(&host, token, Some(0)), async {
            waiting(&latest).await;
            let start = tokio::time::Instant::now();
            latest.publish(cue.clone());
            start
        });
        let elapsed = started.elapsed();
        assert!(
            elapsed < Duration::from_millis(350),
            "delivery took {elapsed:?}"
        );
        assert!(body.contains("Socket 3") && body.contains("x-aegis-revision: 1"));
        latest.publish(cue.clone());
        latest.publish(Cue {
            title: "Power Treads".into(),
            ..cue
        });
        let body = timeout(Duration::from_secs(1), poll(&host, token, Some(1)))
            .await
            .unwrap();
        assert!(body.contains("Power Treads") && !body.contains("Butterfly"));
        assert!(body.contains("x-aegis-revision: 2"));
    }

    #[tokio::test]
    async fn revoke_wakes_pending_phone_without_exposing_another_cue() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let host = listener.local_addr().unwrap().to_string();
        let latest = Latest::default();
        let session = serve(listener, latest.clone(), None).unwrap();
        let token = session.url.split_once('#').unwrap().1.to_owned();
        let bad = timeout(Duration::from_secs(1), poll(&host, "bad", Some(0)))
            .await
            .unwrap();
        assert!(bad.starts_with("HTTP/1.1 401"));
        let (body, ()) = tokio::join!(
            timeout(Duration::from_secs(1), poll(&host, &token, Some(0))),
            async {
                waiting(&latest).await;
                drop(session);
                latest.publish(Cue {
                    title: "Private cue".into(),
                    detail: "Hidden".into(),
                    gold: 700,
                    view: None,
                });
            }
        );
        let body = body.expect("revocation did not terminate poll");
        assert!(body.starts_with("HTTP/1.1 401"));
        assert!(!body.contains("Private cue"));
    }

    #[tokio::test]
    async fn idle_phone_receives_bounded_heartbeat() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let host = listener.local_addr().unwrap().to_string();
        let latest = Latest::default();
        let session = serve(listener, latest, None).unwrap();
        let token = session.url.split_once('#').unwrap().1;
        let start = tokio::time::Instant::now();
        let body = timeout(
            HEARTBEAT + Duration::from_secs(1),
            poll(&host, token, Some(0)),
        )
        .await
        .unwrap();
        assert!(start.elapsed() >= HEARTBEAT);
        assert!(body.contains("x-aegis-revision: 0") && body.ends_with("null"));
    }
}
