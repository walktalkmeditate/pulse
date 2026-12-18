use std::borrow::Cow;
use std::fs;
use std::io::Read;
use std::path::Path;
use std::sync::Arc;
use std::task::Poll;
use std::time::Duration;

use axum::body::Body;
use axum::http::{Request, Response, StatusCode, header};
use http_body_util::BodyExt;
use pulse::export::export_all;
use pulse::import::{MAX_SIT_BYTES, Source, import};
use pulse::open::{Asset, Assets, Dashboard, UPLOAD_LIMIT, remove_temporary, router};
use pulse::store::save;
use pulse_core::sim::simulated_session;
use serde_json::{Value, json};
use tempfile::tempdir;
use tower::ServiceExt;

const TOKEN: &str = "launch-token";
const HOST: &str = "127.0.0.1:4321";

struct NoFiles;

impl Assets for NoFiles {
    fn get(&self, _path: &str) -> Option<Asset> {
        Some(Asset {
            bytes: Cow::Borrowed(b""),
            mime: "text/html".to_string(),
        })
    }

    fn is_empty(&self) -> bool {
        false
    }
}

fn dashboard(dir: &Path, upload_limit: u64) -> Arc<Dashboard> {
    Arc::new(Dashboard {
        sits: dir.join("sits"),
        trash: dir.join("trash"),
        token: TOKEN.to_string(),
        port: 4321,
        assets: Box::new(NoFiles),
        upload_limit,
        importing: std::sync::Mutex::new(()),
    })
}

fn save_sits(sits: &Path, days: &[u32]) {
    for (seed, day) in days.iter().enumerate() {
        let start = format!("2026-12-{day:02}T07:30:00-08:00");
        save(
            sits,
            &simulated_session(seed as u64, 120.0, &start, &start, "breath"),
        )
        .unwrap();
    }
}

fn sits_in(dir: &Path) -> Vec<(String, Vec<u8>)> {
    let mut sits: Vec<(String, Vec<u8>)> = fs::read_dir(dir)
        .unwrap()
        .map(|e| e.unwrap().path())
        .filter(|p| p.to_string_lossy().ends_with(".pulse.json"))
        .map(|p| {
            (
                p.file_name().unwrap().to_string_lossy().into_owned(),
                fs::read(&p).unwrap(),
            )
        })
        .collect();
    sits.sort();
    sits
}

fn hidden_in(dir: &Path) -> Vec<String> {
    fs::read_dir(dir)
        .unwrap()
        .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
        .filter(|name| name.starts_with('.'))
        .collect()
}

async fn send(served: &Arc<Dashboard>, request: Request<Body>) -> Response<Body> {
    router(served.clone()).oneshot(request).await.unwrap()
}

fn export_request() -> Request<Body> {
    Request::get("/api/export")
        .header("host", HOST)
        .header("x-pulse-token", TOKEN)
        .body(Body::empty())
        .unwrap()
}

fn import_request(name: &str, bytes: Vec<u8>) -> Request<Body> {
    Request::post("/api/import")
        .header("host", HOST)
        .header("x-pulse-token", TOKEN)
        .header("x-pulse-file-name", name)
        .body(Body::from(bytes))
        .unwrap()
}

async fn body(response: Response<Body>) -> Vec<u8> {
    response
        .into_body()
        .collect()
        .await
        .unwrap()
        .to_bytes()
        .to_vec()
}

async fn json(response: Response<Body>) -> Value {
    serde_json::from_slice(&body(response).await).unwrap()
}

fn zip_entries(bytes: &[u8]) -> Vec<String> {
    let mut archive = zip::ZipArchive::new(std::io::Cursor::new(bytes)).unwrap();
    let mut names: Vec<String> = (0..archive.len())
        .map(|i| {
            let mut entry = archive.by_index(i).unwrap();
            let mut sink = Vec::new();
            entry.read_to_end(&mut sink).unwrap();
            entry.name().unwrap().to_string()
        })
        .collect();
    names.sort();
    names
}

#[tokio::test]
async fn export_downloads_every_sit_as_a_zip_and_leaves_no_temporary_file() {
    let dir = tempdir().unwrap();
    save_sits(&dir.path().join("sits"), &[14, 15]);
    let served = dashboard(dir.path(), UPLOAD_LIMIT);
    let response = send(&served, export_request()).await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(response.headers()[header::CONTENT_TYPE], "application/zip");
    let disposition = response.headers()[header::CONTENT_DISPOSITION]
        .to_str()
        .unwrap()
        .to_string();
    assert!(
        disposition.starts_with("attachment; filename=\"pulse-sits-"),
        "{disposition}"
    );
    assert!(disposition.ends_with(".zip\""), "{disposition}");
    let zip = body(response).await;
    assert_eq!(
        zip_entries(&zip),
        [
            "sits/2026-12-14_0730_breath.pulse.json",
            "sits/2026-12-15_0730_breath.pulse.json"
        ]
    );
    assert!(
        hidden_in(dir.path()).is_empty(),
        "{:?}",
        hidden_in(dir.path())
    );
}

#[tokio::test]
async fn export_without_sits_says_so() {
    let dir = tempdir().unwrap();
    let served = dashboard(dir.path(), UPLOAD_LIMIT);
    let response = send(&served, export_request()).await;
    assert_eq!(response.status(), StatusCode::CONFLICT);
    assert_eq!(
        json(response).await,
        json!({ "error": "no sits to export" })
    );
}

#[tokio::test]
async fn import_adds_an_uploaded_zips_sits_and_answers_the_report() {
    let from = tempdir().unwrap();
    save_sits(from.path(), &[14, 15]);
    let zip = from.path().join("upload.zip");
    export_all(from.path(), &zip).unwrap();
    let dir = tempdir().unwrap();
    let served = dashboard(dir.path(), UPLOAD_LIMIT);
    let response = send(
        &served,
        import_request("my%20sits.zip", fs::read(&zip).unwrap()),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(
        json(response).await,
        json!({
            "added": ["2026-12-14_0730_breath.pulse.json", "2026-12-15_0730_breath.pulse.json"],
            "skipped": 0,
            "invalid": []
        })
    );
    assert_eq!(sits_in(&dir.path().join("sits")).len(), 2);
    assert!(
        hidden_in(dir.path()).is_empty(),
        "{:?}",
        hidden_in(dir.path())
    );
}

#[tokio::test]
async fn an_unreadable_upload_is_named_as_it_was_called() {
    let dir = tempdir().unwrap();
    let served = dashboard(dir.path(), UPLOAD_LIMIT);
    let response = send(
        &served,
        import_request("%E7%9E%91%E6%83%B3.pulse.json", b"{\"hello\": 1}".to_vec()),
    )
    .await;
    assert_eq!(
        json(response).await["invalid"],
        json!([{ "name": "瞑想.pulse.json", "reason": "not a pulse session file" }])
    );
}

#[tokio::test]
async fn import_takes_a_body_well_over_two_megabytes() {
    let dir = tempdir().unwrap();
    let start = "2026-12-14T07:30:00-08:00";
    let big = simulated_session(1, 2400.0, start, start, "zazen")
        .to_json()
        .unwrap();
    assert!(big.len() > 2 * 1024 * 1024, "{}", big.len());
    let served = dashboard(dir.path(), UPLOAD_LIMIT);
    let response = send(&served, import_request("big.pulse.json", big)).await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(
        json(response).await["added"],
        json!(["2026-12-14_0730_zazen.pulse.json"])
    );
}

#[tokio::test]
async fn an_upload_over_the_limit_is_refused_and_leaves_nothing() {
    let dir = tempdir().unwrap();
    let served = dashboard(dir.path(), 1000);
    let response = send(&served, import_request("big.zip", vec![b' '; 2000])).await;
    assert_eq!(response.status(), StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(
        json(response).await,
        json!({ "error": "too large to import" })
    );
    assert!(
        hidden_in(dir.path()).is_empty(),
        "{:?}",
        hidden_in(dir.path())
    );
}

#[cfg(unix)]
#[tokio::test]
async fn an_import_that_cannot_write_says_what_it_added_and_leaves_nothing() {
    use std::os::unix::fs::PermissionsExt;
    let from = tempdir().unwrap();
    save_sits(from.path(), &[14]);
    let zip = from.path().join("upload.zip");
    export_all(from.path(), &zip).unwrap();
    let dir = tempdir().unwrap();
    let sits = dir.path().join("sits");
    fs::create_dir(&sits).unwrap();
    pulse::index::refresh(&sits).unwrap();
    fs::set_permissions(&sits, fs::Permissions::from_mode(0o555)).unwrap();
    let served = dashboard(dir.path(), UPLOAD_LIMIT);
    let response = send(
        &served,
        import_request("upload.zip", fs::read(&zip).unwrap()),
    )
    .await;
    fs::set_permissions(&sits, fs::Permissions::from_mode(0o755)).unwrap();
    assert_eq!(response.status(), StatusCode::INTERNAL_SERVER_ERROR);
    let error = json(response).await["error"].as_str().unwrap().to_string();
    assert!(error.contains("after adding 0 sits"), "{error}");
    assert!(
        hidden_in(dir.path()).is_empty(),
        "{:?}",
        hidden_in(dir.path())
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn two_imports_at_once_add_each_sit_once() {
    let from = tempdir().unwrap();
    save_sits(from.path(), &(1..=20).collect::<Vec<u32>>());
    let zip = from.path().join("upload.zip");
    export_all(from.path(), &zip).unwrap();
    let bytes = fs::read(&zip).unwrap();
    let dir = tempdir().unwrap();
    let served = dashboard(dir.path(), UPLOAD_LIMIT);
    let (first, second) = tokio::join!(
        send(&served, import_request("first.zip", bytes.clone())),
        send(&served, import_request("second.zip", bytes)),
    );
    let (first, second) = (json(first).await, json(second).await);
    let added =
        first["added"].as_array().unwrap().len() + second["added"].as_array().unwrap().len();
    let skipped = first["skipped"].as_u64().unwrap() + second["skipped"].as_u64().unwrap();
    assert_eq!((added, skipped), (20, 20), "{first} {second}");
    assert_eq!(sits_in(&dir.path().join("sits")).len(), 20);
}

#[tokio::test]
async fn an_upload_that_says_it_is_over_the_limit_is_refused_before_it_is_read() {
    let dir = tempdir().unwrap();
    let served = dashboard(dir.path(), 1000);
    let endless = futures::stream::pending::<Result<Vec<u8>, std::io::Error>>();
    let request = Request::post("/api/import")
        .header("host", HOST)
        .header("x-pulse-token", TOKEN)
        .header("x-pulse-file-name", "huge.zip")
        .header(header::CONTENT_LENGTH, "2000")
        .body(Body::from_stream(endless))
        .unwrap();
    let response = tokio::time::timeout(Duration::from_secs(5), send(&served, request))
        .await
        .expect("an answer without reading the body");
    assert_eq!(response.status(), StatusCode::PAYLOAD_TOO_LARGE);
    assert!(
        hidden_in(dir.path()).is_empty(),
        "{:?}",
        hidden_in(dir.path())
    );
}

#[tokio::test]
async fn export_and_import_need_the_token_and_this_host() {
    let dir = tempdir().unwrap();
    let served = dashboard(dir.path(), UPLOAD_LIMIT);
    let no_token = Request::get("/api/export")
        .header("host", HOST)
        .body(Body::empty())
        .unwrap();
    assert_eq!(
        send(&served, no_token).await.status(),
        StatusCode::UNAUTHORIZED
    );
    let foreign = Request::post("/api/import")
        .header("host", "evil.example:4321")
        .header("x-pulse-token", TOKEN)
        .body(Body::from("{}"))
        .unwrap();
    assert_eq!(send(&served, foreign).await.status(), StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn sits_go_from_the_cli_through_the_dashboard_and_back_unchanged() {
    let a = tempdir().unwrap();
    save_sits(a.path(), &[14, 15, 16]);
    let first = a.path().join("from-cli.zip");
    export_all(a.path(), &first).unwrap();

    let b = tempdir().unwrap();
    let served = dashboard(b.path(), UPLOAD_LIMIT);
    let uploaded = send(
        &served,
        import_request("from-cli.zip", fs::read(&first).unwrap()),
    )
    .await;
    assert_eq!(uploaded.status(), StatusCode::OK);
    let second = body(send(&served, export_request()).await).await;
    let downloaded = a.path().join("from-dashboard.zip");
    fs::write(&downloaded, second).unwrap();

    let c = tempdir().unwrap();
    let sources = [Source {
        path: &downloaded,
        name: "from-dashboard.zip",
    }];
    import(c.path(), &sources, MAX_SIT_BYTES).unwrap();

    let original = sits_in(a.path());
    assert_eq!(original.len(), 3);
    assert_eq!(sits_in(&b.path().join("sits")), original);
    assert_eq!(sits_in(c.path()), original);
}

#[test]
fn an_export_abandoned_while_it_is_gathered_leaves_no_file_behind() {
    let dir = tempdir().unwrap();
    save_sits(&dir.path().join("sits"), &[14, 15]);
    let served = dashboard(dir.path(), UPLOAD_LIMIT);
    let runtime = tokio::runtime::Runtime::new().unwrap();
    runtime.block_on(async {
        let mut export = Box::pin(send(&served, export_request()));
        let first = std::future::poll_fn(|cx| Poll::Ready(export.as_mut().poll(cx))).await;
        assert!(first.is_pending(), "the export was ready at once");
    });
    runtime.shutdown_timeout(Duration::from_secs(30));
    assert!(
        hidden_in(dir.path()).is_empty(),
        "{:?}",
        hidden_in(dir.path())
    );
}

#[test]
fn a_temporary_file_that_will_not_go_is_reported() {
    let dir = tempdir().unwrap();
    let stuck = dir.path().join(".export-stuck.zip");
    fs::create_dir(&stuck).unwrap();
    fs::write(stuck.join("inside"), b"").unwrap();
    let mut said = Vec::new();
    remove_temporary(&stuck, &mut said);
    remove_temporary(&dir.path().join(".already-gone.zip"), &mut said);
    let said = String::from_utf8(said).unwrap();
    assert!(
        said.starts_with(&format!(
            "pulse: couldn't remove the temporary file {}:",
            stuck.display()
        )),
        "{said}"
    );
    assert_eq!(said.lines().count(), 1, "{said}");
}
