use std::borrow::Cow;
use std::fs;
use std::path::Path;
use std::sync::Arc;

use axum::body::Body;
use axum::http::{Request, Response, StatusCode};
use http_body_util::BodyExt;
use pulse::open::{Asset, Assets, CSP, Dashboard, new_token, router};
use pulse::store::save;
use pulse_core::sim::simulated_session;
use serde_json::Value;
use tempfile::{TempDir, tempdir};
use tower::ServiceExt;

const TOKEN: &str = "launch-token";
const HOST: &str = "127.0.0.1:4321";
const NAME: &str = "2026-12-16_0730_breath.pulse.json";

struct Files;

impl Assets for Files {
    fn get(&self, path: &str) -> Option<Asset> {
        let (bytes, mime): (&'static [u8], &str) = match path {
            "index.html" => (b"<!doctype html><title>pulse</title>", "text/html"),
            "pulse_wasm_bg.wasm" => (b"\0asm", "application/wasm"),
            _ => return None,
        };
        Some(Asset {
            bytes: Cow::Borrowed(bytes),
            mime: mime.to_string(),
        })
    }

    fn is_empty(&self) -> bool {
        false
    }
}

fn dashboard(dir: &Path) -> Arc<Dashboard> {
    Arc::new(Dashboard {
        sits: dir.join("sits"),
        trash: dir.join("trash"),
        token: TOKEN.to_string(),
        port: 4321,
        assets: Box::new(Files),
        upload_limit: pulse::open::UPLOAD_LIMIT,
        importing: std::sync::Mutex::new(()),
    })
}

fn with_sit() -> (TempDir, Arc<Dashboard>) {
    let dir = tempdir().unwrap();
    let start = "2026-12-16T07:30:00-08:00";
    save(
        &dir.path().join("sits"),
        &simulated_session(1, 120.0, start, start, "breath"),
    )
    .unwrap();
    let served = dashboard(dir.path());
    (dir, served)
}

async fn send(
    served: &Arc<Dashboard>,
    method: &str,
    uri: &str,
    host: Option<&str>,
    token: Option<&str>,
) -> Response<Body> {
    let mut request = Request::builder().method(method).uri(uri);
    if let Some(host) = host {
        request = request.header("host", host);
    }
    if let Some(token) = token {
        request = request.header("x-pulse-token", token);
    }
    router(served.clone())
        .oneshot(request.body(Body::empty()).unwrap())
        .await
        .unwrap()
}

async fn api(served: &Arc<Dashboard>, method: &str, uri: &str) -> Response<Body> {
    send(served, method, uri, Some(HOST), Some(TOKEN)).await
}

async fn json(response: Response<Body>) -> Value {
    serde_json::from_slice(&response.into_body().collect().await.unwrap().to_bytes()).unwrap()
}

#[tokio::test]
async fn the_api_needs_the_launch_token() {
    let (_dir, served) = with_sit();
    let missing = send(&served, "GET", "/api/sits", Some(HOST), None).await;
    assert_eq!(missing.status(), StatusCode::UNAUTHORIZED);
    let wrong = send(
        &served,
        "GET",
        "/api/sits",
        Some(HOST),
        Some("launch-tokeN"),
    )
    .await;
    assert_eq!(wrong.status(), StatusCode::UNAUTHORIZED);
    let longer = send(
        &served,
        "GET",
        "/api/sits",
        Some(HOST),
        Some("launch-token!"),
    )
    .await;
    assert_eq!(longer.status(), StatusCode::UNAUTHORIZED);
    assert_eq!(
        api(&served, "GET", "/api/sits").await.status(),
        StatusCode::OK
    );
}

#[tokio::test]
async fn requests_for_any_other_host_are_refused() {
    let (_dir, served) = with_sit();
    for host in [
        Some("evil.example:4321"),
        Some("127.0.0.1:9999"),
        Some("localhost.evil.example:4321"),
        Some("127.0.0.1"),
        None,
    ] {
        for uri in ["/", "/api/sits"] {
            let response = send(&served, "GET", uri, host, Some(TOKEN)).await;
            assert_eq!(response.status(), StatusCode::FORBIDDEN, "{host:?} {uri}");
        }
    }
    for host in ["127.0.0.1:4321", "localhost:4321"] {
        let response = send(&served, "GET", "/api/sits", Some(host), Some(TOKEN)).await;
        assert_eq!(response.status(), StatusCode::OK, "{host}");
    }
}

#[tokio::test]
async fn the_list_carries_each_sits_summary_seal_and_curve() {
    let (_dir, served) = with_sit();
    let listed = json(api(&served, "GET", "/api/sits").await).await;
    assert_eq!(listed["sits"][0]["file"], NAME);
    assert_eq!(listed["sits"][0]["summary"]["practice"], "breath");
    assert!(listed["sits"][0]["seal"]["guides"].is_array());
    assert_eq!(listed["sits"][0]["curve"].as_array().unwrap().len(), 40);
    assert_eq!(listed["problems"], serde_json::json!([]));
}

#[tokio::test]
async fn a_sit_is_served_only_by_a_name_in_the_list() {
    let (dir, served) = with_sit();
    fs::write(dir.path().join("outside.pulse.json"), b"{}").unwrap();
    let response = api(&served, "GET", &format!("/api/sits/{NAME}")).await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(response.headers()["content-type"], "application/json");
    let body = response.into_body().collect().await.unwrap().to_bytes();
    assert_eq!(
        body.as_ref(),
        fs::read(dir.path().join("sits").join(NAME)).unwrap()
    );
    for uri in [
        "/api/sits/..%2Foutside.pulse.json",
        "/api/sits/%2e%2e",
        "/api/sits/missing.pulse.json",
        "/api/sits/a%5Cb.pulse.json",
        "/api/sits/index.json",
    ] {
        assert_eq!(
            api(&served, "GET", uri).await.status(),
            StatusCode::NOT_FOUND,
            "{uri}"
        );
    }
}

#[tokio::test]
async fn a_sit_moves_to_the_trash_and_back() {
    let (dir, served) = with_sit();
    let trashed = api(&served, "POST", &format!("/api/sits/{NAME}/trash")).await;
    assert_eq!(trashed.status(), StatusCode::OK);
    assert_eq!(json(trashed).await["trashed"], NAME);
    assert!(dir.path().join("trash").join(NAME).is_file());
    let listed = json(api(&served, "GET", "/api/sits").await).await;
    assert_eq!(listed["sits"], serde_json::json!([]));
    let restored = api(&served, "POST", &format!("/api/trash/{NAME}/restore")).await;
    assert_eq!(restored.status(), StatusCode::OK);
    assert_eq!(json(restored).await["restored"], NAME);
    assert!(dir.path().join("sits").join(NAME).is_file());
}

#[tokio::test]
async fn only_listed_names_can_be_trashed_or_restored() {
    let (dir, served) = with_sit();
    fs::write(dir.path().join("outside.pulse.json"), b"{}").unwrap();
    for uri in [
        "/api/sits/missing.pulse.json/trash",
        "/api/sits/..%2Foutside.pulse.json/trash",
        "/api/trash/..%2Foutside.pulse.json/restore",
        &format!("/api/trash/{NAME}/restore"),
    ] {
        assert_eq!(
            api(&served, "POST", uri).await.status(),
            StatusCode::NOT_FOUND,
            "{uri}"
        );
    }
    assert!(dir.path().join("outside.pulse.json").is_file());
    assert!(dir.path().join("sits").join(NAME).is_file());
}

#[test]
fn the_page_carries_the_servers_policy_for_hosts_that_send_no_headers() {
    let page =
        fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("web/index.html")).unwrap();
    let without_framing = CSP
        .strip_suffix("; frame-ancestors 'none'")
        .expect("the policy ends with frame-ancestors");
    let meta =
        format!(r#"<meta http-equiv="Content-Security-Policy" content="{without_framing}" />"#);
    assert!(page.contains(&meta), "{page}");
}

#[tokio::test]
async fn every_response_is_locked_down_and_grants_no_cross_site_access() {
    let (_dir, served) = with_sit();
    for (uri, token) in [("/", None), ("/api/sits", Some(TOKEN)), ("/api/sits", None)] {
        let response = send(&served, "GET", uri, Some(HOST), token).await;
        let headers = response.headers();
        assert_eq!(headers["content-security-policy"], CSP, "{uri}");
        assert_eq!(headers["x-content-type-options"], "nosniff");
        assert_eq!(headers["referrer-policy"], "no-referrer");
        assert!(
            headers
                .keys()
                .all(|name| !name.as_str().starts_with("access-control-")),
            "{uri}"
        );
    }
    let listed = api(&served, "GET", "/api/sits").await;
    assert_eq!(listed.headers()["cache-control"], "no-store");
    let preflight = send(&served, "OPTIONS", "/api/sits", Some(HOST), None).await;
    assert!(!preflight.status().is_success());
}

#[tokio::test]
async fn the_app_is_served_from_its_built_files() {
    let (_dir, served) = with_sit();
    let page = send(&served, "GET", "/", Some(HOST), None).await;
    assert_eq!(page.status(), StatusCode::OK);
    assert_eq!(page.headers()["content-type"], "text/html");
    let wasm = send(&served, "GET", "/pulse_wasm_bg.wasm", Some(HOST), None).await;
    assert_eq!(wasm.headers()["content-type"], "application/wasm");
    let missing = send(&served, "GET", "/missing.js", Some(HOST), None).await;
    assert_eq!(missing.status(), StatusCode::NOT_FOUND);
    let posted = send(&served, "POST", "/", Some(HOST), None).await;
    assert_eq!(posted.status(), StatusCode::NOT_FOUND);
}

#[test]
fn each_launch_gets_a_fresh_256_bit_token() {
    let (a, b) = (new_token().unwrap(), new_token().unwrap());
    assert_eq!(a.len(), 64);
    assert!(a.chars().all(|c| c.is_ascii_hexdigit()));
    assert_ne!(a, b);
}

#[tokio::test]
async fn a_file_copied_in_by_hand_opens_and_moves_like_any_other() {
    let (dir, served) = with_sit();
    let copy = "2026-12-16_0730_breath copy #2.pulse.json";
    fs::copy(
        dir.path().join("sits").join(NAME),
        dir.path().join("sits").join(copy),
    )
    .unwrap();
    let escaped = "2026-12-16_0730_breath%20copy%20%232.pulse.json";
    let opened = api(&served, "GET", &format!("/api/sits/{escaped}")).await;
    assert_eq!(opened.status(), StatusCode::OK);
    let trashed = api(&served, "POST", &format!("/api/sits/{escaped}/trash")).await;
    assert_eq!(json(trashed).await["trashed"], copy);
    let restored = api(&served, "POST", &format!("/api/trash/{escaped}/restore")).await;
    assert_eq!(json(restored).await["restored"], copy);
}

#[tokio::test]
async fn a_sits_folder_that_cannot_be_read_is_explained() {
    let dir = tempdir().unwrap();
    fs::write(dir.path().join("sits"), b"not a folder").unwrap();
    let served = dashboard(dir.path());
    let response = api(&served, "GET", "/api/sits").await;
    assert_eq!(response.status(), StatusCode::INTERNAL_SERVER_ERROR);
    let said = json(response).await;
    assert!(
        said["error"].as_str().unwrap().contains("couldn't list"),
        "{said}"
    );
}

#[tokio::test]
async fn deleting_twice_moves_the_sit_once() {
    let (dir, served) = with_sit();
    let first = api(&served, "POST", &format!("/api/sits/{NAME}/trash")).await;
    assert_eq!(first.status(), StatusCode::OK);
    let second = api(&served, "POST", &format!("/api/sits/{NAME}/trash")).await;
    assert_eq!(second.status(), StatusCode::NOT_FOUND);
    assert_eq!(fs::read_dir(dir.path().join("trash")).unwrap().count(), 1);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn requests_arriving_together_all_succeed() {
    let (dir, served) = with_sit();
    let start = "2026-12-15T07:30:00-08:00";
    save(
        &dir.path().join("sits"),
        &simulated_session(2, 120.0, start, start, "metta"),
    )
    .unwrap();
    for _ in 0..5 {
        let _ = fs::remove_file(dir.path().join("sits").join("index.json"));
        let calls: Vec<_> = (0..12)
            .map(|i| {
                let served = served.clone();
                tokio::spawn(async move {
                    let uri = if i % 2 == 0 {
                        "/api/sits".to_string()
                    } else {
                        format!("/api/sits/{NAME}")
                    };
                    api(&served, "GET", &uri).await.status()
                })
            })
            .collect();
        for call in calls {
            assert_eq!(call.await.unwrap(), StatusCode::OK);
        }
    }
}
