#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use axum::{
    body::Body,
    extract::State,
    http::{
        header::{
            ACCEPT, ACCEPT_RANGES, ACCESS_CONTROL_ALLOW_HEADERS, ACCESS_CONTROL_ALLOW_METHODS,
            ACCESS_CONTROL_ALLOW_ORIGIN, ACCESS_CONTROL_EXPOSE_HEADERS, CACHE_CONTROL,
            CONTENT_DISPOSITION, CONTENT_LENGTH, CONTENT_RANGE, CONTENT_TYPE, ETAG, LAST_MODIFIED,
            ORIGIN, RANGE, REFERRER_POLICY, VARY, X_CONTENT_TYPE_OPTIONS,
        },
        HeaderMap, HeaderValue, Method, Request, StatusCode,
    },
    response::{IntoResponse, Response},
    Router,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use bytes::Bytes;
use futures_util::{stream, StreamExt};
use rand::{rngs::OsRng, RngCore};
use reqwest::{
    Client,
    header::{
        HeaderMap as ReqHeaderMap, HeaderName as ReqHeaderName, HeaderValue as ReqHeaderValue,
    },
    redirect::Policy,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    fs,
    net::{IpAddr, SocketAddr, TcpListener},
    path::PathBuf,
    sync::Arc,
    time::{Duration, Instant},
};
use tauri::{Manager, State as TauriState, Window};
use tokio::{sync::{Mutex, Notify}, time::timeout};
use url::{form_urlencoded, Url};

const ALLOWED_BROWSER_ORIGIN: &str = "https://view.maxxtopia.com";
const LOCAL_ORIGINS: &[&str] = &[
    "http://tauri.localhost",
    "https://tauri.localhost",
    "tauri://localhost",
    "http://127.0.0.1:5173",
    "http://localhost:5173",
];
const MEDIA_PROXY_HOST: &str = "megacloud.animanga.fun";
const ANIME_PROXY_HOST: &str = "upcloud.animanga.fun";
const ANIME_MEDIA_HOST: &str = "cdn.watching.onl";
const LEGACY_ANIME_MEDIA_HOST: &str = "cdn.kryntal.top";
const MAX_SOURCE_LENGTH: usize = 16 * 1024;
const MAX_HEADER_VALUE_LENGTH: usize = 2048;
const UPSTREAM_ATTEMPT_TIMEOUT: Duration = Duration::from_millis(6500);
const UPSTREAM_MAX_ATTEMPTS: usize = 2;
const FLIXHQ_DOH_ENDPOINT: &str = "https://cloudflare-dns.com/dns-query";
const FLIXHQ_DNS_CACHE_FLOOR: Duration = Duration::from_secs(15);
const FLIXHQ_DNS_CACHE_CAP: Duration = Duration::from_secs(300);
const MAX_PLAYLIST_BYTES: usize = 8 * 1024 * 1024;
const SAFE_PROVIDER_HEADERS: &[&str] = &["Accept", "Origin", "Referer", "User-Agent"];
const RETRYABLE_STATUSES: &[u16] = &[408, 425, 500, 502, 503, 504];

#[derive(Clone)]
struct RelayState {
    client: reqwest::Client,
    flix_hq_dns_cache: Arc<Mutex<HashMap<String, FlixHqDnsCacheEntry>>>,
    port: u16,
    relay_base_url: String,
    resolver_base_url: String,
    shutdown: Arc<Notify>,
    runtime_info_path: Arc<PathBuf>,
    local_files: Arc<Mutex<HashMap<String, LocalFileRecord>>>,
}

#[derive(Clone)]
struct LocalFileRecord {
    path: PathBuf,
    _title: String,
}

#[derive(Clone, Serialize)]
struct RuntimeInfo {
    relay_base_url: String,
    resolver_base_url: String,
    health_url: String,
    port: u16,
    version: &'static str,
}

#[derive(Clone)]
struct FlixHqDnsCacheEntry {
    addresses: Vec<SocketAddr>,
    expires_at: Instant,
}

#[derive(Deserialize)]
struct DnsJsonAnswer {
    #[serde(rename = "type")]
    record_type: u16,
    data: String,
    ttl: Option<u64>,
}

#[derive(Deserialize)]
struct DnsJsonResponse {
    #[serde(rename = "Answer")]
    answer: Option<Vec<DnsJsonAnswer>>,
}

#[derive(Clone)]
struct ParsedSource {
    source_url: Url,
    is_provider_proxy: bool,
    is_known_media_host: bool,
    is_anime_source: bool,
}

#[derive(Clone)]
struct ResolvedUpstream {
    source_url: Url,
    upstream_url: Url,
    playlist_base_url: Url,
    provider_headers: HashMap<String, String>,
    is_provider_proxy: bool,
    decoded_flix: bool,
}

pub fn run() {
    tauri::Builder::default()
        // Register this before setup so a second launch is handed to the
        // existing process instead of starting another relay on a new port.
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .setup(|app| {
            #[cfg(desktop)]
            {
                app.handle().plugin(tauri_plugin_process::init())?;
                app.handle().plugin(tauri_plugin_dialog::init())?;
                app.handle().plugin(tauri_plugin_updater::Builder::new().build())?;
            }

            let state = start_loopback_relay().map_err(std::io::Error::other)?;
            app.manage(state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_local_relay_base_url,
            get_local_resolver_base_url,
            desktop_runtime_info,
            set_native_fullscreen,
            register_local_file,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Viewmaxxing")
        .run(|app_handle, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                if let Some(state) = app_handle.try_state::<RelayState>() {
                    state.shutdown.notify_waiters();
                    state.remove_runtime_info();
                }
            }
        });
}

impl RelayState {
    fn remove_runtime_info(&self) {
        let _ = fs::remove_file(self.runtime_info_path.as_ref());
    }
}

fn start_loopback_relay() -> Result<RelayState, String> {
    let listener = TcpListener::bind("127.0.0.1:0")
        .map_err(|error| format!("Could not bind the local relay: {error}"))?;
    listener
        .set_nonblocking(true)
        .map_err(|error| format!("Could not configure the local relay: {error}"))?;
    let port = listener
        .local_addr()
        .map_err(|error| format!("Could not read the local relay port: {error}"))?
        .port();
    let listener =
        tauri::async_runtime::block_on(async { tokio::net::TcpListener::from_std(listener) })
            .map_err(|error| format!("Could not start the local relay listener: {error}"))?;
    let relay_base_url = format!("http://127.0.0.1:{port}/api/vidnest/stream");
    let resolver_base_url = format!("http://127.0.0.1:{port}/api/vidnest");
    let info_path =
        std::env::temp_dir().join(format!("viewmaxxing-relay-{}.json", std::process::id()));
    let runtime_info = RuntimeInfo {
        relay_base_url: relay_base_url.clone(),
        resolver_base_url: resolver_base_url.clone(),
        health_url: format!("http://127.0.0.1:{port}/healthz"),
        port,
        version: env!("CARGO_PKG_VERSION"),
    };
    fs::write(
        &info_path,
        serde_json::to_vec_pretty(&runtime_info).map_err(|error| error.to_string())?,
    )
    .map_err(|error| format!("Could not write the relay runtime info: {error}"))?;

    let client = reqwest::Client::builder()
        .redirect(Policy::none())
        .connect_timeout(Duration::from_millis(6500))
        .http2_adaptive_window(true)
        .build()
        .map_err(|error| format!("Could not create the relay HTTP client: {error}"))?;
    let shutdown = Arc::new(Notify::new());
    let state = RelayState {
        client,
        flix_hq_dns_cache: Arc::new(Mutex::new(HashMap::new())),
        port,
        relay_base_url,
        resolver_base_url,
        shutdown: shutdown.clone(),
        runtime_info_path: Arc::new(info_path.clone()),
        local_files: Arc::new(Mutex::new(HashMap::new())),
    };
    let server_state = state.clone();
    tauri::async_runtime::spawn(async move {
        let router = Router::new()
            .fallback(native_request)
            .with_state(server_state.clone());
        let result = axum::serve(listener, router)
            .with_graceful_shutdown(async move {
                shutdown.notified().await;
            })
            .await;
        let _ = fs::remove_file(&info_path);
        if let Err(error) = result {
            eprintln!("Viewmaxxing local relay stopped: {error}");
        }
    });
    Ok(state)
}

#[tauri::command]
fn get_local_relay_base_url(state: TauriState<'_, RelayState>) -> String {
    state.relay_base_url.clone()
}

#[tauri::command]
fn get_local_resolver_base_url(state: TauriState<'_, RelayState>) -> String {
    state.resolver_base_url.clone()
}

#[tauri::command]
fn desktop_runtime_info(state: TauriState<'_, RelayState>) -> RuntimeInfo {
    RuntimeInfo {
        relay_base_url: state.relay_base_url.clone(),
        resolver_base_url: state.resolver_base_url.clone(),
        health_url: format!("http://127.0.0.1:{}/healthz", state.port),
        port: state.port,
        version: env!("CARGO_PKG_VERSION"),
    }
}

#[tauri::command]
fn set_native_fullscreen(window: Window, fullscreen: bool) -> Result<(), String> {
    window
        .set_fullscreen(fullscreen)
        .map_err(|error| format!("Could not change native fullscreen state: {error}"))
}

#[tauri::command]
fn register_local_file(
    state: TauriState<'_, RelayState>,
    id: String,
    path: String,
    title: String,
) -> Result<(), String> {
    if !is_uuid(&id) { return Err("The local file id is invalid.".to_owned()); }
    let extension = PathBuf::from(&path).extension().and_then(|value| value.to_str()).unwrap_or_default().to_ascii_lowercase();
    if !matches!(extension.as_str(), "mp4" | "webm" | "mkv" | "m3u8") { return Err("Only MP4, WebM, MKV, and M3U8 files can be registered.".to_owned()); }
    let canonical = fs::canonicalize(&path).map_err(|error| format!("Could not access the selected file: {error}"))?;
    if !canonical.is_file() { return Err("The selected path is not a file.".to_owned()); }
    if title.trim().is_empty() || title.len() > 240 { return Err("The local file title is invalid.".to_owned()); }
    tauri::async_runtime::block_on(async { state.local_files.lock().await.insert(id, LocalFileRecord { path: canonical, _title: title }); });
    Ok(())
}

fn is_uuid(value: &str) -> bool {
    value.len() == 36 && value.bytes().enumerate().all(|(index, byte)| {
        (matches!(index, 8 | 13 | 18 | 23) && byte == b'-')
            || (!matches!(index, 8 | 13 | 18 | 23) && byte.is_ascii_hexdigit())
    })
}

async fn native_request(State(state): State<RelayState>, request: Request<Body>) -> Response {
    let origin = request
        .headers()
        .get(ORIGIN)
        .and_then(|value| value.to_str().ok())
        .map(str::to_owned);
    if !origin_is_allowed(origin.as_deref()) {
        return json_response(
            None,
            StatusCode::FORBIDDEN,
            json!({
                "error": "Origin is not allowed for the local relay.",
            }),
        );
    }

    if request.method() == Method::OPTIONS {
        return empty_response(origin.as_deref(), StatusCode::NO_CONTENT);
    }
    if request.method() != Method::GET {
        return json_response(
            origin.as_deref(),
            StatusCode::METHOD_NOT_ALLOWED,
            json!({
                "error": "Only GET and OPTIONS are supported.",
            }),
        );
    }

    let path = request.uri().path().trim_end_matches('/').to_owned();
    match path.as_str() {
        "/healthz" => json_response(
            origin.as_deref(),
            StatusCode::OK,
            json!({
                "ok": true,
                "service": "viewmaxxing-desktop-relay",
                "bind": "127.0.0.1",
                "port": state.port,
            }),
        ),
        "/stream" | "/api/vidnest/stream" => handle_stream(state, request, origin).await,
        value if value.starts_with("/local/") => handle_local_file(state, request, value, origin).await,
        "/api/provider-health" => local_provider_health(state, origin.as_deref()),
        "/api/vidnest" => json_response(
            origin.as_deref(),
            StatusCode::NOT_FOUND,
            json!({
                "error": "Unsupported direct playback route.",
            }),
        ),
        value if value.starts_with("/api/vidnest/") => {
            handle_resolver(state, request, origin).await
        }
        _ => json_response(
            origin.as_deref(),
            StatusCode::NOT_FOUND,
            json!({
                "error": "Not found.",
            }),
        ),
    }
}

async fn handle_local_file(
    state: RelayState,
    request: Request<Body>,
    path: &str,
    origin: Option<String>,
) -> Response {
    let id = path.trim_start_matches("/local/");
    if !is_uuid(id) || id.contains('/') {
        return json_response(origin.as_deref(), StatusCode::NOT_FOUND, json!({ "error": "Unknown local file." }));
    }
    let record = state.local_files.lock().await.get(id).cloned();
    let Some(record) = record else {
        return json_response(origin.as_deref(), StatusCode::NOT_FOUND, json!({ "error": "Local file is not registered." }));
    };
    let bytes = match tokio::fs::read(&record.path).await {
        Ok(bytes) => bytes,
        Err(_) => return json_response(origin.as_deref(), StatusCode::NOT_FOUND, json!({ "error": "Local file is unavailable." })),
    };
    let total = bytes.len() as u64;
    if total == 0 {
        let mut headers = cors_headers(origin.as_deref());
        headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/octet-stream"));
        headers.insert(CONTENT_LENGTH, HeaderValue::from_static("0"));
        return (StatusCode::OK, headers, Body::empty()).into_response();
    }
    let (status, start, end) = match request.headers().get(RANGE).and_then(|value| value.to_str().ok()) {
        None => (StatusCode::OK, 0_u64, total.saturating_sub(1)),
        Some(value) => match parse_local_range(value, total) {
            Some((start, end)) => (StatusCode::PARTIAL_CONTENT, start, end),
            None => {
                let mut headers = cors_headers(origin.as_deref());
                headers.insert(CONTENT_RANGE, HeaderValue::from_str(&format!("bytes */{total}")).unwrap());
                return (StatusCode::RANGE_NOT_SATISFIABLE, headers, Body::empty()).into_response();
            }
        },
    };
    let content_type = match record.path.extension().and_then(|value| value.to_str()).unwrap_or_default().to_ascii_lowercase().as_str() {
        "m3u8" => "application/vnd.apple.mpegurl",
        "webm" => "video/webm",
        _ => "video/mp4",
    };
    let mut headers = cors_headers(origin.as_deref());
    headers.insert(CONTENT_TYPE, HeaderValue::from_static(content_type));
    headers.insert(ACCEPT_RANGES, HeaderValue::from_static("bytes"));
    headers.insert(CONTENT_LENGTH, HeaderValue::from_str(&end.saturating_sub(start).saturating_add(1).to_string()).unwrap());
    if status == StatusCode::PARTIAL_CONTENT { headers.insert(CONTENT_RANGE, HeaderValue::from_str(&format!("bytes {start}-{end}/{total}")).unwrap()); }
    headers.insert(CACHE_CONTROL, HeaderValue::from_static("no-store"));
    let body = if total == 0 { Bytes::new() } else { Bytes::copy_from_slice(&bytes[start as usize..=end as usize]) };
    (status, headers, Body::from(body)).into_response()
}

fn parse_local_range(value: &str, total: u64) -> Option<(u64, u64)> {
    let raw = value.strip_prefix("bytes=")?.split(',').next()?.trim();
    let (start, end) = raw.split_once('-')?;
    let start = start.parse::<u64>().ok()?;
    if start >= total { return None; }
    let end = if end.is_empty() { total.saturating_sub(1) } else { end.parse::<u64>().ok()?.min(total.saturating_sub(1)) };
    (end >= start).then_some((start, end))
}

#[cfg(test)]
mod local_library_tests {
    use super::{is_uuid, parse_local_range};

    #[test]
    fn accepts_bounded_range_and_rejects_invalid_or_traversal_ids() {
        assert_eq!(parse_local_range("bytes=0-1023", 4096), Some((0, 1023)));
        assert_eq!(parse_local_range("bytes=4095-", 4096), Some((4095, 4095)));
        assert_eq!(parse_local_range("bytes=4096-5000", 4096), None);
        assert!(!is_uuid("../../secret"));
        assert!(!is_uuid("00000000-0000-0000-0000-000000000000/extra"));
        assert!(is_uuid("00000000-0000-0000-0000-000000000000"));
    }
}

/// Desktop health is intentionally an advisory, local snapshot. It does not
/// fan out to every upstream from a shared cloud edge and it must not become a
/// global playback gate. The selected title/episode still goes through the
/// resolver's per-route identity, media, duration, codec, and playhead checks.
fn local_provider_health(state: RelayState, origin: Option<&str>) -> Response {
    json_response(
        origin,
        StatusCode::OK,
        json!({
            "service": "viewmaxxing",
            "status": "healthy",
            "alertLevel": "none",
            "checkedAt": null,
            "canary": {
                "key": "desktop-local-resolver",
                "title": "Title-specific native resolver",
                "kind": "tv"
            },
            "playbackProof": {
                "status": "unverified",
                "scope": "route-health"
            },
            "legacyStatus": "healthy",
            "approvedFallback": null,
            "routeCoverage": {
                "approved": 0,
                "total": 0,
                "providers": [],
                "failureDomains": {
                    "approved": [],
                    "total": []
                }
            },
            "incident": {
                "scope": "none",
                "reason": null,
                "retryAfterSeconds": null,
                "fingerprint": null,
                "failureDomain": null,
                "observedProviderCount": 0
            },
            "policy": {
                "version": 1,
                "disabledProviders": [],
                "playbackMode": "normal",
                "reason": "Desktop mode uses title-specific local resolver checks; no shared provider gate is applied.",
                "updatedAt": null,
                "expiresAt": null
            },
            "userTelemetry": {
                "status": "quiet",
                "observedAttempts": 0,
                "observedFailures": 0,
                "failureRate": null
            },
            "probe": {
                "strategy": "desktop-local-no-fanout",
                "attempted": 0,
                "suppressed": 0,
                "sharedRateLimitObserved": false
            },
            "providers": [],
            "desktop": true,
            "relayPort": state.port
        }),
    )
}

fn origin_is_allowed(origin: Option<&str>) -> bool {
    origin.is_none()
        || origin == Some(ALLOWED_BROWSER_ORIGIN)
        || origin.is_some_and(|value| LOCAL_ORIGINS.contains(&value))
}

fn cors_headers(origin: Option<&str>) -> HeaderMap {
    let mut headers = HeaderMap::new();
    let allow_origin = origin.unwrap_or(ALLOWED_BROWSER_ORIGIN);
    if let Ok(value) = HeaderValue::from_str(allow_origin) {
        headers.insert(ACCESS_CONTROL_ALLOW_ORIGIN, value);
    }
    headers.insert(
        ACCESS_CONTROL_ALLOW_METHODS,
        HeaderValue::from_static("GET, OPTIONS"),
    );
    headers.insert(
        ACCESS_CONTROL_ALLOW_HEADERS,
        HeaderValue::from_static("Range, Content-Type"),
    );
    headers.insert(
        ACCESS_CONTROL_EXPOSE_HEADERS,
        HeaderValue::from_static("Content-Length, Content-Range, Accept-Ranges"),
    );
    headers.insert(VARY, HeaderValue::from_static("Origin"));
    headers.insert(X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    headers.insert(REFERRER_POLICY, HeaderValue::from_static("no-referrer"));
    headers
}

fn json_response(origin: Option<&str>, status: StatusCode, payload: Value) -> Response {
    let mut headers = cors_headers(origin);
    headers.insert(
        CONTENT_TYPE,
        HeaderValue::from_static("application/json; charset=utf-8"),
    );
    headers.insert(CACHE_CONTROL, HeaderValue::from_static("no-store"));
    (status, headers, Body::from(payload.to_string())).into_response()
}

fn empty_response(origin: Option<&str>, status: StatusCode) -> Response {
    let mut headers = cors_headers(origin);
    headers.insert(CACHE_CONTROL, HeaderValue::from_static("no-store"));
    (status, headers, Body::empty()).into_response()
}

fn query_map(request: &Request<Body>) -> HashMap<String, String> {
    request
        .uri()
        .query()
        .map(|query| {
            form_urlencoded::parse(query.as_bytes())
                .into_owned()
                .collect::<HashMap<_, _>>()
        })
        .unwrap_or_default()
}

fn parse_provider_headers(value: Option<&str>) -> Result<HashMap<String, String>, String> {
    let Some(value) = value else {
        return Ok(HashMap::new());
    };
    let parsed: Value =
        serde_json::from_str(value).map_err(|_| "Invalid stream request.".to_owned())?;
    let object = parsed
        .as_object()
        .ok_or_else(|| "Invalid stream request.".to_owned())?;
    let mut headers = HashMap::new();
    for key in SAFE_PROVIDER_HEADERS {
        if let Some(value) = object.get(*key).and_then(Value::as_str) {
            if value.len() <= MAX_HEADER_VALUE_LENGTH {
                headers.insert((*key).to_owned(), value.to_owned());
            }
        }
    }
    Ok(headers)
}

fn host_of(url: &Url) -> String {
    url.host_str().unwrap_or_default().to_ascii_lowercase()
}

fn is_rasta_media_host(hostname: &str) -> bool {
    hostname.ends_with(".rasta428jem.com")
        || hostname.ends_with(".qixno442run.com")
        || hostname.ends_with(".geffe448mik.com")
        || hostname.ends_with(".husvu445bey.com")
}

fn is_anime_media_host(hostname: &str) -> bool {
    [
        "cdn.watching.onl",
        "cdn.imgnex.top",
        "ncdn.imgnex.top",
        "megap.shiora.top",
        "megap.shiora.site",
        "megap.akirax.buzz",
        "megap.mikora.top",
        "megap.norami.top",
        "megavid.buzz",
        "megavid.se",
    ]
    .contains(&hostname)
        || hostname.ends_with(".dpopdrop89.store")
        || hostname.ends_with(".echovideo.to")
        || hostname.ends_with(".echovideo.ru")
        || hostname.ends_with(".store")
        || hostname.ends_with(".aniwatchtv.site")
        || hostname.ends_with(".broforgotsave.online")
        || hostname.ends_with(".krussdomi.com")
        || hostname.ends_with(".megavid.se")
        || hostname.ends_with(".megavid.buzz")
        || hostname.ends_with(".dragonbyte.cc")
}

fn is_approved_media_host(hostname: &str) -> bool {
    [
        "i-arch-400.rasta428jem.com",
        "i-arch-400.husvu445bey.com",
        "i-arch-400.geffe448mik.com",
        "i-arch-400.quske451vub.com",
        "i-cdn-0.husvu445bey.com",
        "i-cdn-0.geffe448mik.com",
    ]
    .contains(&hostname)
        || is_rasta_media_host(hostname)
}

fn is_direct_media_host(hostname: &str) -> bool {
    ["bcdn.hakunaymatata.com", "macdn.aoneroom.com"].contains(&hostname)
}

fn is_hls_media_host(hostname: &str) -> bool {
    [
        "tiktoks.animanga.fun",
        "pwcloud.animanga.fun",
        "akcloud.animanga.fun",
        "authenticbrandbuilders.site",
        "scalableimpactgroup.site",
        "innovationdrivenstudio.site",
        "conversionfocusedstudio.site",
        "streamvaultsrc.click",
        "cdn6.streamraiwind.stream",
        "s1.streamflixserver.site",
        "s8-t25.97bf1.com",
        "embed.vidrift.net",
    ]
    .contains(&hostname)
        || hostname.ends_with(".site")
        || hostname.ends_with(".individualbranding.cyou")
        || hostname.ends_with(".tiktokcdn.com")
}

fn is_flix_worker_media_host(hostname: &str) -> bool {
    let parts = hostname.split('.').collect::<Vec<_>>();
    parts.len() == 4
        && parts[0] == "ss-cf"
        && !parts[1].is_empty()
        && parts[1]
            .chars()
            .all(|value| value.is_ascii_alphanumeric() || value == '-')
        && parts[2] == "workers"
        && parts[3] == "dev"
}

fn is_flix_hq_segment_worker_target(url: &Url) -> bool {
    if url.scheme() != "https"
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some()
    {
        return false;
    }

    let hostname = host_of(url);
    let parts = hostname.split('.').collect::<Vec<_>>();
    let valid_label = |value: &str| {
        (1..=64).contains(&value.len())
            && value.starts_with(|character: char| character.is_ascii_alphanumeric())
            && value.ends_with(|character: char| character.is_ascii_alphanumeric())
            && value
                .chars()
                .all(|character| character.is_ascii_alphanumeric() || character == '-')
    };
    if parts.len() != 4
        || parts[0].eq_ignore_ascii_case("ss-cf")
        || !valid_label(parts[0])
        || !valid_label(parts[1])
        || parts[2] != "workers"
        || parts[3] != "dev"
    {
        return false;
    }

    let path = url.path();
    if path != "/" {
        let Some(filename) = path.strip_prefix('/') else {
            return false;
        };
        if filename.is_empty()
            || filename.len() > 128
            || filename.contains('/')
            || !filename
                .chars()
                .all(|character| character.is_ascii_alphanumeric() || matches!(character, '_' | '-' | '.'))
        {
            return false;
        }
        let Some((_, extension)) = filename.rsplit_once('.') else {
            return false;
        };
        if ![
            "m3u8", "m4s", "mp4", "ts", "aac", "m4a", "mp3", "vtt", "webvtt",
        ]
        .iter()
        .any(|allowed| extension.eq_ignore_ascii_case(allowed))
        {
            return false;
        }
    }

    let mut q_count = 0usize;
    let mut type_count = 0usize;
    let mut type_is_hls = true;
    for (key, value) in url.query_pairs() {
        match key.as_ref() {
            "q" => {
                q_count += 1;
                if !(16..=8192).contains(&value.len())
                    || value.chars().any(|character| character.is_control())
                {
                    return false;
                }
            }
            "type" => {
                type_count += 1;
                type_is_hls = value == "hls";
            }
            _ => return false,
        }
    }
    q_count == 1 && type_count <= 1 && type_is_hls
}

fn is_flix_hq_direct_media_source(url: &Url) -> bool {
    let hostname = host_of(url);
    if hostname != "plainspark.top" || !url.path().starts_with("/vdb/") {
        return false;
    }
    let Some(last) = url.path_segments().and_then(|segments| segments.last()) else {
        return false;
    };
    (last.starts_with("seg-") && last.ends_with(".m4s"))
        || (last.starts_with("init-") && last.ends_with(".mp4"))
}

fn is_flix_hq_cdn_media_source(url: &Url) -> bool {
    if url.scheme() != "https"
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some()
    {
        return false;
    }
    let hostname = host_of(url);
    let path = url.path();
    if hostname == "fastzebra.top" {
        return path.starts_with("/vd/")
            && [".m3u8", ".m4s", ".mp4"]
                .iter()
                .any(|suffix| path.to_ascii_lowercase().ends_with(suffix));
    }
    let host_parts = hostname.split('.').collect::<Vec<_>>();
      let rotating_host = host_parts.len() == 3
          && ((host_parts[0] == "moon")
              || host_parts[0].strip_prefix("sun").is_some_and(|suffix| {
                  !suffix.is_empty() && suffix.chars().all(|character| character.is_ascii_digit())
              }))
        && !host_parts[1].is_empty()
        && host_parts[1]
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || character == '-')
        && host_parts[2] == "top";
    if !rotating_host {
        return false;
    }
    let parts = path.split('/').filter(|part| !part.is_empty()).collect::<Vec<_>>();
    let signed_path_start = if parts.len() >= 3
        && parts[0].eq_ignore_ascii_case("vd")
        && (16..=256).contains(&parts[1].len())
        && parts[1]
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || matches!(character, '_' | '-'))
    {
        2
    } else if parts.len() >= 2
        && (6..=64).contains(&parts[0].len())
        && parts[0]
            .chars()
            .all(|character| character.is_ascii_alphanumeric() || character == '-')
    {
        1
    } else {
        return false;
    };
    if !parts[signed_path_start..].iter().all(|part| {
        !part.is_empty()
            && part
                .chars()
                .all(|character| character.is_ascii_alphanumeric() || matches!(character, '_' | '-' | '.'))
    }) {
        return false;
    }
    // FlixHQ obfuscates some signed HLS segments with html/css/js/pdf/webp
    // endings. The signed rotating-host path checks above keep these from
    // becoming a generic static-file proxy.
    [
        ".m3u8", ".m4s", ".mp4", ".ts", ".aac", ".m4a", ".mp3", ".vtt",
        ".webvtt", ".html", ".css", ".js", ".pdf", ".webp",
    ]
        .iter()
        .any(|suffix| path.to_ascii_lowercase().ends_with(suffix))
}

fn is_provider_proxy_host(hostname: &str) -> bool {
    hostname == MEDIA_PROXY_HOST
        || hostname == ANIME_PROXY_HOST
        || is_flix_worker_media_host(hostname)
}

fn append_safe_provider_headers(headers: &mut HashMap<String, String>, value: Option<&Value>) {
    if let Some(object) = value.and_then(Value::as_object) {
        for key in SAFE_PROVIDER_HEADERS {
            if let Some(value) = object.get(*key).and_then(Value::as_str) {
                if value.len() <= MAX_HEADER_VALUE_LENGTH {
                    headers.insert((*key).to_owned(), value.to_owned());
                }
            }
        }
    }
}

fn decode_flix_worker_source(source: &Url) -> Option<(Url, HashMap<String, String>)> {
    let hostname = host_of(source);
    if !is_flix_worker_media_host(&hostname) {
        return None;
    }
    let segments = source.path_segments()?.collect::<Vec<_>>();
    let kind_index = segments
        .iter()
        .position(|part| *part == "hls" || *part == "seg")?;
    let kind = segments.get(kind_index)?;
    let token = percent_encoding::percent_decode_str(segments.get(kind_index + 1)?)
        .decode_utf8()
        .ok()?;
    let bytes = URL_SAFE_NO_PAD
        .decode(token.trim_end_matches('=').as_bytes())
        .ok()?;
    let payload: Value = serde_json::from_slice(&bytes).ok()?;
    let mut target = Url::parse(payload.get("u")?.as_str()?).ok()?;
    if target.scheme() != "https" {
        return None;
    }
    let mut headers = HashMap::new();
    append_safe_provider_headers(&mut headers, payload.get("h"));

    // The outer HLS token can point at a title-bound promox token which emits
    // a second, rotating Workers host for the actual playlist. Decode exactly
    // that one extra hop; never turn arbitrary .workers.dev into a proxy.
    // When the nested target is a signed FlixHQ CDN URL, retain the
    // title-bound promox playlist as the upstream: rotating CDN hosts can
    // return 403 while promox still emits the matching fastzebra segments.
    // This keeps the source boundary narrow and preserves safe-header
    // filtering and cookie/auth stripping.
    if *kind == "hls" && host_of(&target) == "promox.vidnest.fun" {
        let target_parts = target
            .path_segments()
            .map(|segments| segments.collect::<Vec<_>>())
            .unwrap_or_default();
        if target_parts.len() == 3 && target_parts[0] == "movy" && target_parts[1] == "pl" {
            let nested_token = target_parts[2];
            if let Ok(nested_bytes) = URL_SAFE_NO_PAD.decode(nested_token.trim_end_matches('=')) {
                if let Ok(nested_payload) = serde_json::from_slice::<Value>(&nested_bytes) {
                    if let Some(nested_raw_url) = nested_payload.get("u").and_then(Value::as_str) {
                        let nested_target = Url::parse(nested_raw_url).ok()?;
                        if !is_flix_hq_segment_worker_target(&nested_target)
                            && !is_flix_hq_cdn_media_source(&nested_target)
                        {
                            return None;
                        }
                        if !is_flix_hq_cdn_media_source(&nested_target) {
                            target = nested_target;
                        }
                        append_safe_provider_headers(&mut headers, nested_payload.get("h"));
                    }
                }
            }
        }
    }

    let target_host = host_of(&target);
    if *kind == "hls" {
        let is_promox_playlist = target_host == "promox.vidnest.fun"
            && target.path().starts_with("/movy/");
        if !is_promox_playlist
            && !is_flix_hq_segment_worker_target(&target)
            && !is_flix_hq_cdn_media_source(&target)
        {
            return None;
        }
    } else if *kind == "seg" {
        if !is_flix_hq_direct_media_source(&target)
            && !is_flix_hq_segment_worker_target(&target)
            && !is_flix_hq_cdn_media_source(&target)
        {
            return None;
        }
    } else {
        return None;
    }
    Some((target, headers))
}

fn parse_source(raw_source: &str) -> Result<ParsedSource, String> {
    if raw_source.is_empty() || raw_source.len() > MAX_SOURCE_LENGTH {
        return Err("Missing or oversized stream source.".to_owned());
    }
    let mut source_url = Url::parse(raw_source).map_err(|_| "Invalid stream source.".to_owned())?;
    if source_url.scheme() != "https" {
        return Err("Stream source must use HTTPS.".to_owned());
    }
    if host_of(&source_url) == LEGACY_ANIME_MEDIA_HOST && source_url.path().starts_with("/anime/") {
        source_url
            .set_host(Some(ANIME_MEDIA_HOST))
            .map_err(|_| "Invalid stream source.".to_owned())?;
    }
    let hostname = host_of(&source_url);
    let is_provider_proxy = is_provider_proxy_host(&hostname);
    let is_known_media_host = is_approved_media_host(&hostname);
    let is_anime_source = is_anime_media_host(&hostname);
    let allowed = is_provider_proxy
        || is_known_media_host
        || is_anime_source
        || is_direct_media_host(&hostname)
        || is_flix_hq_direct_media_source(&source_url)
        || is_flix_hq_cdn_media_source(&source_url)
        || is_flix_hq_segment_worker_target(&source_url)
        || is_hls_media_host(&hostname);
    if !allowed {
        return Err("Stream source is not on the approved media relay.".to_owned());
    }
    Ok(ParsedSource {
        source_url,
        is_provider_proxy,
        is_known_media_host,
        is_anime_source,
    })
}

fn encoded_headers(headers: &HashMap<String, String>) -> String {
    serde_json::to_string(headers).unwrap_or_else(|_| "{}".to_owned())
}

fn resolve_upstream(
    parsed: &ParsedSource,
    provider_headers: HashMap<String, String>,
) -> Result<ResolvedUpstream, String> {
    let decoded = if is_flix_worker_media_host(&host_of(&parsed.source_url)) {
        decode_flix_worker_source(&parsed.source_url)
    } else {
        None
    };
    let relay_provider_headers = if let Some((_, decoded_headers)) = &decoded {
        let mut merged = provider_headers.clone();
        merged.extend(decoded_headers.clone());
        merged
    } else {
        provider_headers
    };
    let mut upstream_url = decoded
        .as_ref()
        .map(|value| value.0.clone())
        .unwrap_or_else(|| parsed.source_url.clone());
    if parsed.is_known_media_host {
        let mut proxy = Url::parse(&format!("https://{MEDIA_PROXY_HOST}/proxy"))
            .map_err(|_| "Invalid media proxy URL.".to_owned())?;
        proxy
            .query_pairs_mut()
            .append_pair("url", upstream_url.as_str())
            .append_pair("headers", &encoded_headers(&relay_provider_headers));
        upstream_url = proxy;
    } else if parsed.is_anime_source && !host_of(&parsed.source_url).ends_with(".dragonbyte.cc") {
        let anime_ref = relay_provider_headers
            .get("Referer")
            .cloned()
            .unwrap_or_else(|| "https://play.echovideo.ru/".to_owned());
        let mut proxy = Url::parse(&format!("https://{ANIME_PROXY_HOST}/fetch"))
            .map_err(|_| "Invalid anime proxy URL.".to_owned())?;
        proxy
            .query_pairs_mut()
            .append_pair("url", upstream_url.as_str())
            .append_pair("ref", &anime_ref);
        upstream_url = proxy;
    }
    let playlist_base_url = if decoded.is_some() {
        upstream_url.clone()
    } else if !parsed.is_provider_proxy {
        parsed.source_url.clone()
    } else {
        upstream_url
            .query_pairs()
            .find(|(key, _)| key == "url")
            .and_then(|(_, value)| Url::parse(value.as_ref()).ok())
            .unwrap_or_else(|| upstream_url.clone())
    };
    Ok(ResolvedUpstream {
        source_url: parsed.source_url.clone(),
        upstream_url,
        playlist_base_url,
        provider_headers: relay_provider_headers,
        is_provider_proxy: parsed.is_provider_proxy,
        decoded_flix: decoded.is_some(),
    })
}

fn req_header(headers: &mut ReqHeaderMap, name: &str, value: &str) {
    if let (Ok(name), Ok(value)) = (
        ReqHeaderName::from_bytes(name.as_bytes()),
        ReqHeaderValue::from_str(value),
    ) {
        headers.insert(name, value);
    }
}

fn is_safe_flix_hq_dns_address(address: IpAddr) -> bool {
    match address {
        IpAddr::V4(value) => {
            !value.is_loopback()
                && !value.is_private()
                && !value.is_link_local()
                && !value.is_unspecified()
        }
        IpAddr::V6(value) => {
            !value.is_loopback()
                && !value.is_unique_local()
                && !value.is_unspecified()
                && !value.is_unicast_link_local()
        }
    }
}

fn is_flix_hq_media_request(url: &Url) -> bool {
    is_flix_hq_direct_media_source(url)
        || is_flix_hq_cdn_media_source(url)
        || is_flix_hq_segment_worker_target(url)
}

async fn cached_flix_hq_dns_addresses(
    state: &RelayState,
    hostname: &str,
) -> Option<Vec<SocketAddr>> {
    let cache = state.flix_hq_dns_cache.lock().await;
    cache.get(hostname).and_then(|entry| {
        (entry.expires_at > Instant::now()).then(|| entry.addresses.clone())
    })
}

async fn resolve_flix_hq_dns_addresses(
    state: &RelayState,
    hostname: &str,
) -> Option<Vec<SocketAddr>> {
    if let Some(addresses) = cached_flix_hq_dns_addresses(state, hostname).await {
        return Some(addresses);
    }

    let mut addresses = Vec::new();
    let mut ttl_seconds: Option<u64> = None;
    for record_type in ["A", "AAAA"] {
        let query_url = format!("{FLIXHQ_DOH_ENDPOINT}?name={hostname}&type={record_type}");
        let response = match timeout(
            UPSTREAM_ATTEMPT_TIMEOUT,
            state
                .client
                .get(query_url)
                .header("Accept", "application/dns-json")
                .send(),
        )
        .await
        {
            Ok(Ok(response)) if response.status().is_success() => response,
            _ => continue,
        };
        let payload = match timeout(
            UPSTREAM_ATTEMPT_TIMEOUT,
            response.json::<DnsJsonResponse>(),
        )
        .await
        {
            Ok(Ok(payload)) => payload,
            _ => continue,
        };
        for answer in payload.answer.unwrap_or_default() {
            if !matches!(answer.record_type, 1 | 28) {
                continue;
            }
            let Ok(address) = answer.data.parse::<IpAddr>() else {
                continue;
            };
            if !is_safe_flix_hq_dns_address(address) {
                continue;
            }
            let socket = SocketAddr::new(address, 0);
            if !addresses.contains(&socket) {
                addresses.push(socket);
            }
            if let Some(ttl) = answer.ttl {
                ttl_seconds = Some(ttl_seconds.map_or(ttl, |current| current.min(ttl)));
            }
        }
    }

    if addresses.is_empty() {
        return None;
    }

    let ttl = Duration::from_secs(
        ttl_seconds
            .unwrap_or(60)
            .clamp(FLIXHQ_DNS_CACHE_FLOOR.as_secs(), FLIXHQ_DNS_CACHE_CAP.as_secs()),
    );
    let expires_at = Instant::now() + ttl;
    state.flix_hq_dns_cache.lock().await.insert(
        hostname.to_owned(),
        FlixHqDnsCacheEntry {
            addresses: addresses.clone(),
            expires_at,
        },
    );
    eprintln!(
        "[ViewMaxxing][relay] FlixHQ DNS fallback active for {hostname} ({count} address(es)).",
        count = addresses.len()
    );
    Some(addresses)
}

fn flix_hq_client_for_address(hostname: &str, address: SocketAddr) -> Result<Client, String> {
    Client::builder()
        .redirect(Policy::none())
        .connect_timeout(UPSTREAM_ATTEMPT_TIMEOUT)
        .http2_adaptive_window(true)
        .resolve(hostname, address)
        .build()
        .map_err(|error| format!("Could not create the FlixHQ relay client: {error}"))
}

async fn fetch_upstream(
    state: &RelayState,
    url: &Url,
    provider_headers: &HashMap<String, String>,
    request_headers: &HeaderMap,
    forward_provider_headers: bool,
) -> Result<reqwest::Response, String> {
    let mut headers = ReqHeaderMap::new();
    let accept = request_headers
        .get(ACCEPT)
        .and_then(|value| value.to_str().ok())
        .or_else(|| {
            if forward_provider_headers {
                provider_headers.get("Accept").map(String::as_str)
            } else {
                None
            }
        })
        .unwrap_or("*/*");
    req_header(&mut headers, "Accept", accept);
    if let Some(value) = request_headers
        .get(RANGE)
        .and_then(|value| value.to_str().ok())
    {
        req_header(&mut headers, "Range", value);
    }
    if forward_provider_headers {
        for key in ["Referer", "Origin", "User-Agent"] {
            if let Some(value) = provider_headers.get(key) {
                req_header(&mut headers, key, value);
            }
        }
    }

    let flix_hq_media_request = is_flix_hq_media_request(url);
    let flix_hq_hostname = host_of(url);
    let mut flix_hq_dns_addresses = if flix_hq_media_request {
        cached_flix_hq_dns_addresses(state, &flix_hq_hostname).await
    } else {
        None
    };
    let mut attempted_flix_hq_dns_fallback = flix_hq_dns_addresses.is_some();
    let mut last_error = "Stream relay is unavailable.".to_owned();
    for attempt in 0..UPSTREAM_MAX_ATTEMPTS {
        let client = flix_hq_dns_addresses
            .as_ref()
            .and_then(|addresses| addresses.get(attempt % addresses.len()))
            .and_then(|address| flix_hq_client_for_address(&flix_hq_hostname, *address).ok())
            .unwrap_or_else(|| state.client.clone());
        let result = timeout(
            UPSTREAM_ATTEMPT_TIMEOUT,
            client
                .get(url.clone())
                .headers(headers.clone())
                .send(),
        )
        .await;
        let response = match result {
            Ok(Ok(response)) => response,
            Ok(Err(error)) => {
                last_error = error.to_string();
                if flix_hq_media_request
                    && !attempted_flix_hq_dns_fallback
                    && attempt + 1 < UPSTREAM_MAX_ATTEMPTS
                {
                    attempted_flix_hq_dns_fallback = true;
                    flix_hq_dns_addresses =
                        resolve_flix_hq_dns_addresses(state, &flix_hq_hostname).await;
                }
                if attempt + 1 == UPSTREAM_MAX_ATTEMPTS {
                    return Err(last_error);
                }
                tokio::time::sleep(Duration::from_millis(180 * (attempt as u64 + 1))).await;
                continue;
            }
            Err(_) => {
                last_error = "Stream relay upstream timed out.".to_owned();
                if flix_hq_media_request
                    && !attempted_flix_hq_dns_fallback
                    && attempt + 1 < UPSTREAM_MAX_ATTEMPTS
                {
                    attempted_flix_hq_dns_fallback = true;
                    flix_hq_dns_addresses =
                        resolve_flix_hq_dns_addresses(state, &flix_hq_hostname).await;
                }
                if attempt + 1 == UPSTREAM_MAX_ATTEMPTS {
                    return Err(last_error);
                }
                tokio::time::sleep(Duration::from_millis(180 * (attempt as u64 + 1))).await;
                continue;
            }
        };
        let retryable = RETRYABLE_STATUSES.contains(&response.status().as_u16())
            || response.content_length() == Some(0);
        if !retryable || attempt + 1 == UPSTREAM_MAX_ATTEMPTS {
            return Ok(response);
        }
        last_error = format!("Relay upstream returned {}.", response.status());
        drop(response);
        if flix_hq_media_request
            && !attempted_flix_hq_dns_fallback
            && attempt + 1 < UPSTREAM_MAX_ATTEMPTS
        {
            attempted_flix_hq_dns_fallback = true;
            flix_hq_dns_addresses =
                resolve_flix_hq_dns_addresses(state, &flix_hq_hostname).await;
        }
        tokio::time::sleep(Duration::from_millis(180 * (attempt as u64 + 1))).await;
    }
    Err(last_error)
}

fn hls_attribute(line: &str, key: &str) -> String {
    let marker = format!("{key}=");
    let lower = line.to_ascii_lowercase();
    let Some(start) = lower.find(&marker.to_ascii_lowercase()) else {
        return String::new();
    };
    let value = &line[start + marker.len()..];
    if let Some(stripped) = value.strip_prefix('"') {
        stripped.split('"').next().unwrap_or_default().to_owned()
    } else {
        value
            .split(',')
            .next()
            .unwrap_or_default()
            .trim()
            .to_owned()
    }
}

fn line_is_audio_mode(line: &str, requested: &str) -> bool {
    let name = hls_attribute(line, "NAME").to_ascii_lowercase();
    let language = hls_attribute(line, "LANGUAGE").to_ascii_lowercase();
    if requested == "dub" {
        name.contains("english")
            || name.contains("dub")
            || language.starts_with("en")
            || language.contains("english")
    } else {
        name.contains("japanese")
            || name.contains("original")
            || name.contains("sub")
            || language.starts_with("ja")
            || language.contains("japanese")
    }
}

fn set_hls_default(line: &str, selected: bool) -> String {
    let value = if selected { "YES" } else { "NO" };
    let lower = line.to_ascii_lowercase();
    if let Some(index) = lower.find("default=") {
        let end = line[index + 8..]
            .find(',')
            .map(|offset| index + 8 + offset)
            .unwrap_or(line.len());
        let mut output = line.to_owned();
        output.replace_range(index + 8..end, value);
        output
    } else {
        line.replacen(
            "#EXT-X-MEDIA:",
            &format!("#EXT-X-MEDIA:DEFAULT={value},"),
            1,
        )
    }
}

fn select_hls_audio(playlist: &str, requested: Option<&str>) -> String {
    let Some(requested) = requested else {
        return playlist.to_owned();
    };
    let lines = playlist.split('\n').map(str::to_owned).collect::<Vec<_>>();
    let selected = lines
        .iter()
        .enumerate()
        .find(|(_, line)| {
            line.to_ascii_uppercase()
                .contains("#EXT-X-MEDIA:TYPE=AUDIO")
                && line_is_audio_mode(line, requested)
        })
        .map(|(index, _)| index);
    let Some(selected) = selected else {
        return playlist.to_owned();
    };
    lines
        .into_iter()
        .enumerate()
        .map(|(index, line)| {
            if line
                .to_ascii_uppercase()
                .contains("#EXT-X-MEDIA:TYPE=AUDIO")
            {
                set_hls_default(&line, index == selected)
            } else {
                line
            }
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn normalize_vod_playlist(playlist: &str) -> String {
    if !playlist
        .to_ascii_uppercase()
        .contains("#EXT-X-PLAYLIST-TYPE:VOD")
        || playlist.to_ascii_uppercase().contains("#EXT-X-ENDLIST")
    {
        return playlist.to_owned();
    }
    format!("{}\n#EXT-X-ENDLIST\n", playlist.trim_end())
}

fn build_local_stream_url(
    state: &RelayState,
    source: &str,
    headers: &HashMap<String, String>,
    audio: Option<&str>,
) -> String {
    let mut url = Url::parse(&state.relay_base_url).expect("local relay URL is valid");
    url.query_pairs_mut()
        .append_pair("source", source)
        .append_pair("headers", &encoded_headers(headers));
    if let Some(audio) = audio {
        url.query_pairs_mut().append_pair("audio", audio);
    }
    url.to_string()
}

fn rewrite_uri(
    state: &RelayState,
    value: &str,
    playlist_base_url: &Url,
    upstream_url: &Url,
    provider_headers: &HashMap<String, String>,
    requested_audio: Option<&str>,
) -> String {
    let Ok(absolute) = playlist_base_url.join(value).or_else(|_| Url::parse(value)) else {
        return value.to_owned();
    };
    let is_direct_cdn = host_of(&absolute).ends_with(".tiktokcdn.com");
    let relay_source = if host_of(upstream_url) == ANIME_PROXY_HOST && !is_direct_cdn {
        let anime_ref = provider_headers
            .get("Referer")
            .cloned()
            .unwrap_or_else(|| "https://play.echovideo.ru/".to_owned());
        let mut proxy = Url::parse(&format!("https://{ANIME_PROXY_HOST}/fetch"))
            .expect("anime proxy URL is valid");
        proxy
            .query_pairs_mut()
            .append_pair("url", absolute.as_str())
            .append_pair("ref", &anime_ref);
        proxy.to_string()
    } else {
        absolute.to_string()
    };
    build_local_stream_url(state, &relay_source, provider_headers, requested_audio)
}

fn rewrite_uri_attributes(
    state: &RelayState,
    line: &str,
    playlist_base_url: &Url,
    upstream_url: &Url,
    provider_headers: &HashMap<String, String>,
    requested_audio: Option<&str>,
) -> String {
    let mut output = String::with_capacity(line.len());
    let mut rest = line;
    while let Some(start) = rest.find("URI=\"") {
        let prefix = &rest[..start + 5];
        output.push_str(prefix);
        let value_start = &rest[start + 5..];
        let Some(end) = value_start.find('"') else {
            output.push_str(value_start);
            return output;
        };
        let value = &value_start[..end];
        output.push_str(&rewrite_uri(
            state,
            value,
            playlist_base_url,
            upstream_url,
            provider_headers,
            requested_audio,
        ));
        output.push('"');
        rest = &value_start[end + 1..];
    }
    output.push_str(rest);
    output
}

fn is_fmp4(prefix: &[u8]) -> bool {
    prefix.len() >= 8
        && (&prefix[4..8] == b"styp"
            || &prefix[4..8] == b"ftyp"
            || &prefix[4..8] == b"moof"
            || &prefix[4..8] == b"sidx")
}

fn find_ts_prefix(prefix: &[u8]) -> usize {
    if prefix.len() < 377 {
        return 0;
    }
    let limit = prefix.len().saturating_sub(376).min(512);
    for offset in 1..limit {
        if prefix[offset] == 0x47 && prefix[offset + 188] == 0x47 && prefix[offset + 376] == 0x47 {
            return offset;
        }
    }
    0
}

fn copy_upstream_header(
    headers: &mut HeaderMap,
    source: &reqwest::header::HeaderMap,
    name: &'static str,
) {
    if let Some(value) = source.get(name).and_then(|value| value.to_str().ok()) {
        if let Ok(value) = HeaderValue::from_str(value) {
            if let Ok(name) = name.parse::<axum::http::header::HeaderName>() {
                headers.insert(name, value);
            }
        }
    }
}

async fn handle_stream(
    state: RelayState,
    request: Request<Body>,
    origin: Option<String>,
) -> Response {
    let query = query_map(&request);
    let Some(source) = query.get("source") else {
        return json_response(
            origin.as_deref(),
            StatusCode::BAD_REQUEST,
            json!({
                "error": "Missing stream source.",
            }),
        );
    };
    let provider_headers = match parse_provider_headers(query.get("headers").map(String::as_str)) {
        Ok(headers) => headers,
        Err(error) => {
            return json_response(
                origin.as_deref(),
                StatusCode::BAD_REQUEST,
                json!({ "error": error }),
            )
        }
    };
    let parsed = match parse_source(source) {
        Ok(parsed) => parsed,
        Err(error) => {
            let status = if error.contains("approved") || error.contains("HTTPS") {
                StatusCode::FORBIDDEN
            } else {
                StatusCode::BAD_REQUEST
            };
            return json_response(origin.as_deref(), status, json!({ "error": error }));
        }
    };
    let resolved = match resolve_upstream(&parsed, provider_headers) {
        Ok(resolved) => resolved,
        Err(error) => {
            return json_response(
                origin.as_deref(),
                StatusCode::BAD_REQUEST,
                json!({ "error": error }),
            )
        }
    };
    let forward_provider_headers = !resolved.is_provider_proxy || resolved.decoded_flix;
    let upstream = match fetch_upstream(
        &state,
        &resolved.upstream_url,
        &resolved.provider_headers,
        request.headers(),
        forward_provider_headers,
    )
    .await
    {
        Ok(response) => response,
        Err(error) => {
            return json_response(
                origin.as_deref(),
                StatusCode::GATEWAY_TIMEOUT,
                json!({ "error": error }),
            )
        }
    };
    let status =
        StatusCode::from_u16(upstream.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
    let upstream_headers = upstream.headers().clone();
    let content_type = upstream_headers
        .get(CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("application/octet-stream")
        .to_owned();
    let mut body_stream = upstream.bytes_stream();
    let first = match body_stream.next().await {
        Some(Ok(value)) => Some(value),
        Some(Err(error)) => {
            return json_response(
                origin.as_deref(),
                StatusCode::BAD_GATEWAY,
                json!({ "error": error.to_string() }),
            )
        }
        None => None,
    };
    let prefix = first
        .as_ref()
        .map(|value| &value[..value.len().min(1024)])
        .unwrap_or(&[]);
    let prefix_text = String::from_utf8_lossy(prefix);
    let is_playlist = content_type.to_ascii_lowercase().contains("mpegurl")
        || prefix_text.trim_start().starts_with("#EXTM3U");

    if is_playlist {
        let mut bytes = Vec::new();
        if let Some(value) = first {
            bytes.extend_from_slice(&value);
        }
        while let Some(next) = body_stream.next().await {
            match next {
                Ok(value) => {
                    if bytes.len().saturating_add(value.len()) > MAX_PLAYLIST_BYTES {
                        return json_response(
                            origin.as_deref(),
                            StatusCode::BAD_GATEWAY,
                            json!({ "error": "Playlist is too large." }),
                        );
                    }
                    bytes.extend_from_slice(&value);
                }
                Err(error) => {
                    return json_response(
                        origin.as_deref(),
                        StatusCode::BAD_GATEWAY,
                        json!({ "error": error.to_string() }),
                    )
                }
            }
        }
        let raw = String::from_utf8_lossy(&bytes);
        let normalized = select_hls_audio(
            &normalize_vod_playlist(&raw),
            query.get("audio").map(String::as_str),
        );
        let rewritten = normalized
            .split('\n')
            .map(|line| {
                let trimmed = line.trim();
                if !trimmed.is_empty() && !trimmed.starts_with('#') {
                    rewrite_uri(
                        &state,
                        trimmed,
                        &resolved.playlist_base_url,
                        &resolved.upstream_url,
                        &resolved.provider_headers,
                        query.get("audio").map(String::as_str),
                    )
                } else {
                    rewrite_uri_attributes(
                        &state,
                        line,
                        &resolved.playlist_base_url,
                        &resolved.upstream_url,
                        &resolved.provider_headers,
                        query.get("audio").map(String::as_str),
                    )
                }
            })
            .collect::<Vec<_>>()
            .join("\n");
        let mut headers = cors_headers(origin.as_deref());
        headers.insert(
            CONTENT_TYPE,
            HeaderValue::from_static("application/vnd.apple.mpegurl"),
        );
        headers.insert(
            CONTENT_LENGTH,
            HeaderValue::from_str(&rewritten.len().to_string()).unwrap(),
        );
        headers.insert(CACHE_CONTROL, HeaderValue::from_static("no-store"));
        return (status, headers, Body::from(rewritten)).into_response();
    }

    let mut headers = cors_headers(origin.as_deref());
    let mut normalized_type = content_type.clone();
    let mut prefix_length_to_strip = 0usize;
    if is_fmp4(prefix) {
        normalized_type = "video/mp4".to_owned();
    } else if prefix.first() == Some(&0x47) {
        normalized_type = "video/mp2t".to_owned();
    } else {
        prefix_length_to_strip = find_ts_prefix(prefix);
        if prefix_length_to_strip > 0 {
            normalized_type = "video/mp2t".to_owned();
        }
    }
    if let Ok(value) = HeaderValue::from_str(&normalized_type) {
        headers.insert(CONTENT_TYPE, value);
    }
    for name in [
        CONTENT_RANGE.as_str(),
        CONTENT_DISPOSITION.as_str(),
        ACCEPT_RANGES.as_str(),
        ETAG.as_str(),
        LAST_MODIFIED.as_str(),
        VARY.as_str(),
    ] {
        copy_upstream_header(&mut headers, &upstream_headers, name);
    }
    let upstream_cache_control = upstream_headers
        .get(CACHE_CONTROL)
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default();
    let can_use_cache = !resolved.source_url.query().is_some()
        && !upstream_cache_control
            .to_ascii_lowercase()
            .contains("private")
        && !upstream_cache_control
            .to_ascii_lowercase()
            .contains("no-store")
        && !upstream_cache_control
            .to_ascii_lowercase()
            .contains("no-cache")
        && ["public", "max-age", "s-maxage"]
            .iter()
            .any(|value| upstream_cache_control.to_ascii_lowercase().contains(value));
    if can_use_cache {
        if let Ok(value) = HeaderValue::from_str(upstream_cache_control) {
            headers.insert(CACHE_CONTROL, value);
        }
    } else {
        headers.insert(CACHE_CONTROL, HeaderValue::from_static("no-store"));
    }
    if let Some(length) = upstream_headers
        .get(CONTENT_LENGTH)
        .and_then(|value| value.to_str().ok())
    {
        if let Ok(length) = length.parse::<u64>() {
            let adjusted = length.saturating_sub(prefix_length_to_strip as u64);
            if let Ok(value) = HeaderValue::from_str(&adjusted.to_string()) {
                headers.insert(CONTENT_LENGTH, value);
            }
        }
    }
    let body = if let Some(first) = first {
        let first = if prefix_length_to_strip >= first.len() {
            Bytes::new()
        } else {
            first.slice(prefix_length_to_strip..)
        };
        let first_stream = stream::once(async move { Ok::<Bytes, reqwest::Error>(first) });
        Body::from_stream(first_stream.chain(body_stream))
    } else {
        Body::empty()
    };
    (status, headers, body).into_response()
}

fn provider_route(provider: &str) -> Option<&'static str> {
    match provider {
        "catflix" => Some("yflix"),
        "zeta" => Some("nextgencloudfabric"),
        "lamda" => Some("ophim"),
        "delta" => Some("allmovies"),
        "filxer" => Some("rogflix"),
        "prime" => Some("rpmvid"),
        "flixhq" => Some("flixhq"),
        "moviebox" => Some("moviebox"),
        "videasy" => Some("videasy"),
        _ => None,
    }
}

fn anime_route(provider: &str, id: &str, episode: &str, audio: &str) -> Option<String> {
    match provider {
        "aniwave" => Some(format!("aniwave_hls/{id}/{episode}/{audio}")),
        "megaplay" => Some(format!("animehub/{id}/{episode}/{audio}")),
        "anitaku" => Some(format!("hianime/anime/{id}/{episode}/{audio}/hd-1")),
        "hianime" => Some(format!("hianime/anime/{id}/{episode}/{audio}/hd-2")),
        _ => None,
    }
}

fn is_digits(value: &str) -> bool {
    !value.is_empty() && value.chars().all(|character| character.is_ascii_digit())
}

fn nonce() -> String {
    let mut bytes = [0u8; 16];
    OsRng.fill_bytes(&mut bytes);
    URL_SAFE_NO_PAD.encode(bytes)
}

async fn handle_resolver(
    state: RelayState,
    request: Request<Body>,
    origin: Option<String>,
) -> Response {
    let path = request.uri().path().trim_start_matches("/api/vidnest/");
    let parts = path
        .split('/')
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>();
    let query = query_map(&request);
    let is_anime = parts.first() == Some(&"anime");
    let provider = query
        .get("server")
        .map(|value| value.to_ascii_lowercase())
        .unwrap_or_else(|| {
            if is_anime {
                "hianime".to_owned()
            } else {
                "lamda".to_owned()
            }
        });

    let upstream_path =
        if parts.first() == Some(&"movie") && parts.len() == 2 && is_digits(parts[1]) {
            provider_route(&provider).map(|route| format!("{route}/movie/{}", parts[1]))
        } else if parts.first() == Some(&"tv")
            && parts.len() == 4
            && is_digits(parts[1])
            && is_digits(parts[2])
            && is_digits(parts[3])
        {
            provider_route(&provider)
                .map(|route| format!("{route}/tv/{}/{}/{}", parts[1], parts[2], parts[3]))
        } else if is_anime
            && parts.len() == 4
            && is_digits(parts[1])
            && is_digits(parts[2])
            && (parts[3] == "dub" || parts[3] == "sub")
            && provider == "gogoanime"
        {
            return handle_gogo_resolver(state, parts[1], parts[2], parts[3], origin).await;
        } else if is_anime
            && parts.len() == 4
            && is_digits(parts[1])
            && is_digits(parts[2])
            && (parts[3] == "dub" || parts[3] == "sub")
        {
            anime_route(&provider, parts[1], parts[2], parts[3])
        } else {
            None
        };
    let Some(upstream_path) = upstream_path else {
        return json_response(
            origin.as_deref(),
            StatusCode::NOT_FOUND,
            json!({
                "error": "Unsupported direct playback route.",
            }),
        );
    };

    let mut upstream_url = match Url::parse(&format!("https://promox.vidnest.fun/{upstream_path}"))
    {
        Ok(url) => url,
        Err(_) => {
            return json_response(
                origin.as_deref(),
                StatusCode::BAD_GATEWAY,
                json!({
                    "error": "Provider resolver URL is invalid.",
                }),
            )
        }
    };
    upstream_url.query_pairs_mut().append_pair("_n", &nonce());
    if let Some(retry) = query.get("dt_retry") {
        if retry.len() <= 64 {
            upstream_url
                .query_pairs_mut()
                .append_pair("dt_retry", retry);
        }
    }
    let mut headers = HeaderMap::new();
    headers.insert(ACCEPT, HeaderValue::from_static("application/json"));
    if is_anime {
        headers.insert(
            "Referer",
            HeaderValue::from_static("https://megaplay.buzz/"),
        );
        headers.insert("Origin", HeaderValue::from_static("https://megaplay.buzz"));
        headers.insert("User-Agent", HeaderValue::from_static("Mozilla/5.0"));
    }
    let upstream =
        match fetch_upstream(&state, &upstream_url, &HashMap::new(), &headers, false).await {
            Ok(response) => response,
            Err(error) => {
                return json_response(
                    origin.as_deref(),
                    StatusCode::GATEWAY_TIMEOUT,
                    json!({ "error": error }),
                )
            }
        };
    let status =
        StatusCode::from_u16(upstream.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
    let body = match timeout(UPSTREAM_ATTEMPT_TIMEOUT, upstream.bytes()).await {
        Ok(Ok(body)) => body,
        Ok(Err(error)) => {
            return json_response(
                origin.as_deref(),
                StatusCode::BAD_GATEWAY,
                json!({ "error": error.to_string() }),
            )
        }
        Err(_) => {
            return json_response(
                origin.as_deref(),
                StatusCode::GATEWAY_TIMEOUT,
                json!({ "error": "Provider resolver timed out." }),
            )
        }
    };
    let mut response_headers = cors_headers(origin.as_deref());
    response_headers.insert(
        CONTENT_TYPE,
        HeaderValue::from_static("application/json; charset=utf-8"),
    );
    response_headers.insert(CACHE_CONTROL, HeaderValue::from_static("no-store"));
    (status, response_headers, Body::from(body)).into_response()
}

fn gogo_mal_override(id: &str) -> Option<u32> {
    match id {
        "33" => Some(33),
        "269" => Some(269),
        "1686" => Some(1686),
        "2889" => Some(2889),
        "4835" => Some(4835),
        "8247" => Some(8247),
        "1362" => Some(1362),
        "146066" => Some(51180),
        "180745" => Some(59708),
        "176496" => Some(58567),
        "21355" => Some(31240),
        "108632" => Some(39587),
        "119661" => Some(42203),
        "163134" | "163581" => Some(54857),
        "189046" => Some(61316),
        "171018" => Some(57334),
        "185660" => Some(60543),
        "11061" => Some(11061),
        "20613" => Some(22199),
        "101348" => Some(37521),
        "136430" => Some(49387),
        "137822" => Some(49596),
        "163146" => Some(54865),
        "16498" => Some(16498),
        "20958" => Some(25777),
        "99147" => Some(35760),
        "104578" => Some(38524),
        "110277" => Some(40028),
        "131681" => Some(48583),
        "146065" => Some(51535),
        "145139" => Some(51019),
        "166240" => Some(55701),
        "129874" => Some(47778),
        "142329" => Some(49776),
        "101922" => Some(38000),
        "19603" => Some(22297),
        "20792" => Some(28701),
        "10087" => Some(10087),
        "127230" => Some(44511),
        "154587" => Some(52991),
        "151807" => Some(52299),
        "169755" => Some(56784),
        "170083" => Some(56931),
        "153288" => Some(52588),
        "178754" => Some(59177),
        "173780" => Some(57907),
        "177709" => Some(58567),
        "178025" => Some(58569),
        "97940" => Some(34572),
        "195604" => Some(61967),
        "20" => Some(20),
        "1735" => Some(1735),
        "21" => Some(21),
        "1535" => Some(1535),
        "113415" => Some(40748),
        "145064" => Some(51009),
        "140960" => Some(50265),
        "20605" => Some(22319),
        "1" => Some(1),
        "5114" => Some(5114),
        "10620" => Some(10620),
        "21175" => Some(30694),
        "21087" => Some(30276),
        "21459" => Some(31964),
        "19613" => Some(22507),
        "177474" => Some(58811),
        "204650" => Some(63181),
        "71" => Some(71),
        "72" => Some(72),
        "73" => Some(73),
        "21451" => Some(31931),
        _ => None,
    }
}

const GOGO_HEADERS: &[(&str, &str)] = &[
    ("Accept", "*/*"),
    ("Origin", "https://megavid.buzz"),
    ("Referer", "https://megavid.buzz/"),
    ("User-Agent", "Mozilla/5.0"),
];

fn static_headers() -> HashMap<String, String> {
    GOGO_HEADERS
        .iter()
        .map(|(key, value)| ((*key).to_owned(), (*value).to_owned()))
        .collect()
}

fn approved_megavid_source(value: &str) -> bool {
    let Ok(url) = Url::parse(value) else {
        return false;
    };
    if url.scheme() != "https" {
        return false;
    }
    let host = host_of(&url);
    let allowed_host = ["megavid.buzz", "cp.megavid.buzz", "megavid.se"].contains(&host.as_str())
        || host.ends_with(".aniwatchtv.site")
        || host.ends_with(".megavid.se")
        || host.ends_with(".megavid.buzz");
    allowed_host
        && ["/hls/", "/vid/", "/uwu/"]
            .iter()
            .any(|value| url.path().contains(value))
}

fn approved_megavid_track(value: &str) -> bool {
    let Ok(url) = Url::parse(value) else {
        return false;
    };
    if url.scheme() != "https" {
        return false;
    }
    let host = host_of(&url);
    let allowed_host = ["megavid.buzz", "cp.megavid.buzz", "megavid.se"].contains(&host.as_str())
        || host.ends_with(".broforgotsave.online")
        || host.ends_with(".krussdomi.com")
        || host.ends_with(".megavid.se")
        || host.ends_with(".megavid.buzz");
    allowed_host
        && (url.path().starts_with("/sub/")
            || url.path().contains("/subtitles/")
            || url.path().ends_with(".srt")
            || url.path().ends_with(".vtt")
            || url.path().ends_with("/asset.txt")
            || url.path().contains("/asset.txt"))
}

fn megacloud_proxy_url(source: &str, headers: &HashMap<String, String>) -> Option<String> {
    let mut url = Url::parse(&format!("https://{MEDIA_PROXY_HOST}/proxy")).ok()?;
    url.query_pairs_mut()
        .append_pair("url", source)
        .append_pair("headers", &encoded_headers(headers));
    Some(url.to_string())
}

async fn fetch_json_value(state: &RelayState, url: &str, body: Option<Value>) -> Option<Value> {
    let mut headers = ReqHeaderMap::new();
    req_header(&mut headers, "Accept", "application/json");
    let mut request = if body.is_some() {
        state.client.post(url)
    } else {
        state.client.get(url)
    };
    if let Some(body) = body {
        req_header(&mut headers, "Content-Type", "application/json");
        request = request.body(body.to_string());
    }
    let response = timeout(Duration::from_millis(8000), request.headers(headers).send())
        .await
        .ok()?
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    timeout(Duration::from_millis(8000), response.json::<Value>())
        .await
        .ok()?
        .ok()
}

async fn fetch_text_with_headers(
    state: &RelayState,
    url: &str,
    headers: &HashMap<String, String>,
    accept: &str,
) -> Option<String> {
    let mut request_headers = ReqHeaderMap::new();
    req_header(&mut request_headers, "Accept", accept);
    for (key, value) in headers {
        req_header(&mut request_headers, key, value);
    }
    let response = timeout(
        Duration::from_millis(8000),
        state.client.get(url).headers(request_headers).send(),
    )
    .await
    .ok()?
    .ok()?;
    if !response.status().is_success() {
        return None;
    }
    timeout(Duration::from_millis(8000), response.text())
        .await
        .ok()?
        .ok()
}

async fn handle_gogo_resolver(
    state: RelayState,
    anilist_id: &str,
    episode: &str,
    audio: &str,
    origin: Option<String>,
) -> Response {
    let headers = static_headers();
    let uses_anilist_route = matches!(anilist_id, "190327" | "210482");
    let mal_id = if uses_anilist_route {
        None
    } else if let Some(value) = gogo_mal_override(anilist_id) {
        Some(value)
    } else {
        let payload = fetch_json_value(
            &state,
            "https://graphql.anilist.co",
            Some(json!({
                "query": "query($id:Int!){Media(id:$id,type:ANIME){idMal}}",
                "variables": { "id": anilist_id.parse::<u64>().unwrap_or(0) },
            })),
        )
        .await;
        payload
            .and_then(|value| value.pointer("/data/Media/idMal").and_then(Value::as_u64))
            .map(|value| value as u32)
    };
    let source_candidates = if uses_anilist_route {
        vec![format!(
            "https://megavid.buzz/ani/{anilist_id}/{episode}/{audio}/source?provider=1"
        )]
    } else {
        let Some(mal_id) = mal_id else {
            return json_response(
                origin.as_deref(),
                StatusCode::NOT_FOUND,
                json!({
                    "error": "No verified GogoAnime source is available for this episode.",
                }),
            );
        };
        vec![
            format!("https://megavid.buzz/mal/{mal_id}/{episode}/{audio}/source"),
            format!("https://megavid.buzz/mal/{mal_id}/{episode}/{audio}/source?provider=1"),
        ]
    };
    let mut source: Option<String> = None;
    let mut direct_source = false;
    let mut tracks = Vec::new();
    for candidate in source_candidates {
        let Some(payload) = fetch_json_value(&state, &candidate, None).await else {
            continue;
        };
        if payload.get("status").and_then(Value::as_str) != Some("ok") {
            continue;
        }
        let Some(candidate_source) = payload.get("source").and_then(Value::as_str) else {
            continue;
        };
        if !approved_megavid_source(candidate_source) {
            continue;
        }
        let direct_manifest = fetch_text_with_headers(
            &state,
            candidate_source,
            &headers,
            "application/vnd.apple.mpegurl,*/*",
        )
        .await;
        if direct_manifest.as_deref().is_some_and(|value| {
            value.trim_start().starts_with("#EXTM3U") && !value.contains("/forbidden")
        }) {
            source = Some(candidate_source.to_owned());
            direct_source = true;
            tracks = megavid_tracks(&payload, &headers);
            break;
        }
        let Some(proxy_source) = megacloud_proxy_url(candidate_source, &headers) else {
            continue;
        };
        let proxy_manifest = fetch_text_with_headers(
            &state,
            &proxy_source,
            &headers,
            "application/vnd.apple.mpegurl,*/*",
        )
        .await;
        if proxy_manifest.as_deref().is_some_and(|value| {
            value.trim_start().starts_with("#EXTM3U") && !value.contains("/forbidden")
        }) {
            source = Some(candidate_source.to_owned());
            tracks = megavid_tracks(&payload, &headers);
            break;
        }
    }
    let Some(source) = source else {
        return json_response(
            origin.as_deref(),
            StatusCode::NOT_FOUND,
            json!({
                "error": "No verified GogoAnime source is available for this episode.",
            }),
        );
    };
    let mut sources = Vec::new();
    if direct_source {
        sources.push(json!({
            "file": source,
            "type": "hls",
            "label": if audio == "dub" { "MegaVid · English Dub · Direct relay" } else { "MegaVid · Japanese / Subtitles · Direct relay" },
            "language": if audio == "dub" { "English" } else { "Japanese" },
            "headers": headers,
        }));
    }
    if let Some(proxy_source) = megacloud_proxy_url(&source, &static_headers()) {
        sources.push(json!({
            "file": proxy_source,
            "type": "hls",
            "label": if audio == "dub" { "MegaVid · English Dub" } else { "MegaVid · Japanese / Subtitles" },
            "language": if audio == "dub" { "English" } else { "Japanese" },
            "headers": static_headers(),
        }));
    }
    let payload = json!({
        "provider": "gogoanime",
        "sources": sources,
        "tracks": tracks,
    });
    json_response(origin.as_deref(), StatusCode::OK, payload)
}

fn megavid_tracks(payload: &Value, headers: &HashMap<String, String>) -> Vec<Value> {
    payload
        .get("tracks")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|track| {
            let file = track.get("file").and_then(Value::as_str)?;
            if !approved_megavid_track(file) {
                return None;
            }
            let proxied_file = megacloud_proxy_url(file, headers)?;
            Some(json!({
                "file": proxied_file,
                "label": track
                    .get("label")
                    .and_then(Value::as_str)
                    .unwrap_or("English"),
                "kind": track
                    .get("kind")
                    .and_then(Value::as_str)
                    .unwrap_or("subtitles"),
            }))
        })
        .collect()
}
