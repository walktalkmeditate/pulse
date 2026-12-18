//! The dashboard behind `pulse open`: the web app built into the binary and a
//! small API over the sits folder, for 127.0.0.1 only. Every request must name
//! this server's own host and port, and every API call must carry the token
//! printed at launch. Exports and imports run through the same code as
//! `pulse export` and `pulse import`.

use std::borrow::Cow;
use std::fs;
use std::future::Future;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};

use anyhow::{Context, Result, bail};
use axum::Router;
use axum::body::Body;
use axum::extract::{Path as UrlPath, Request, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, Uri, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use futures::StreamExt;
use pulse_core::analysis::summary::Summary;
use pulse_core::seal::Seal;
use serde::Serialize;
use serde_json::json;
use tokio::io::AsyncWriteExt;
use tokio::net::TcpListener;
use tokio_util::io::ReaderStream;
use uuid::Uuid;

use crate::export;
use crate::import::{self, MAX_SIT_BYTES, Source};
use crate::index;
use crate::store;

pub const CSP: &str = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; \
style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; \
connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
pub const TOKEN_HEADER: &str = "x-pulse-token";
/// The uploaded file's own name, percent-encoded; it only labels the report.
pub const FILE_NAME_HEADER: &str = "x-pulse-file-name";
/// The largest upload `POST /api/import` takes.
pub const UPLOAD_LIMIT: u64 = 4 * 1024 * 1024 * 1024;
const ANNOUNCE_OVER: usize = 5;
const NO_DASHBOARD: &str = "this pulse was built without its dashboard. \
Build it with `npm run build` in web/, then rebuild pulse.";

pub struct Asset {
    pub bytes: Cow<'static, [u8]>,
    pub mime: String,
}

pub trait Assets: Send + Sync {
    fn get(&self, path: &str) -> Option<Asset>;
    fn is_empty(&self) -> bool;
}

#[derive(rust_embed::Embed)]
#[folder = "web/dist/"]
#[allow_missing = true]
struct Dist;

/// The web app as built into this binary from `web/dist`.
pub struct Built;

impl Assets for Built {
    fn get(&self, path: &str) -> Option<Asset> {
        Dist::get(path).map(|file| Asset {
            mime: file.metadata.mimetype().to_string(),
            bytes: file.data,
        })
    }

    fn is_empty(&self) -> bool {
        Dist::iter().next().is_none()
    }
}

pub struct Dashboard {
    pub sits: PathBuf,
    pub trash: PathBuf,
    pub token: String,
    pub port: u16,
    pub assets: Box<dyn Assets>,
    pub upload_limit: u64,
    /// Held while an import runs, so a second one sees what the first added.
    pub importing: Mutex<()>,
}

impl Dashboard {
    /// Where exports and uploads are kept while they are worked on: beside the
    /// sits folder, never inside it.
    fn work_dir(&self) -> PathBuf {
        self.sits
            .parent()
            .map_or_else(|| self.sits.clone(), Path::to_path_buf)
    }

    fn serves(&self, host: &str) -> bool {
        host == format!("127.0.0.1:{}", self.port) || host == format!("localhost:{}", self.port)
    }

    fn admits(&self, headers: &HeaderMap) -> bool {
        headers
            .get(TOKEN_HEADER)
            .is_some_and(|token| same(token.as_bytes(), self.token.as_bytes()))
    }
}

/// Opens an address in a browser; `pulse open` uses the system's default.
pub type Browser<'a> = &'a dyn Fn(&str) -> io::Result<()>;

pub struct Started {
    pub url: String,
    pub port: u16,
    listener: TcpListener,
    dashboard: Arc<Dashboard>,
}

/// Brings the index up to date, binds a free port on 127.0.0.1, prints the
/// address with its token, and opens the browser there when asked.
pub async fn start(
    sits: &Path,
    trash: &Path,
    assets: Box<dyn Assets>,
    out: &mut dyn Write,
    browser: Option<Browser<'_>>,
) -> Result<Started> {
    if assets.is_empty() {
        bail!(NO_DASHBOARD);
    }
    let waiting = index::pending(sits)?;
    if waiting > ANNOUNCE_OVER {
        writeln!(out, "reading {waiting} sits…")?;
    }
    index::refresh(sits)?;
    let listener = TcpListener::bind(("127.0.0.1", 0))
        .await
        .context("couldn't start the dashboard")?;
    let port = listener.local_addr()?.port();
    let token = new_token()?;
    let url = format!("http://127.0.0.1:{port}/#token={token}");
    writeln!(out, "pulse is open at {url} · ctrl-c to close")?;
    if let Some(open) = browser
        && open(&url).is_err()
    {
        writeln!(out, "couldn't open a browser; open the address above")?;
    }
    Ok(Started {
        url,
        port,
        listener,
        dashboard: Arc::new(Dashboard {
            sits: sits.to_path_buf(),
            trash: trash.to_path_buf(),
            token,
            port,
            assets,
            upload_limit: UPLOAD_LIMIT,
            importing: Mutex::new(()),
        }),
    })
}

pub async fn serve(
    started: Started,
    shutdown: impl Future<Output = ()> + Send + 'static,
) -> Result<()> {
    axum::serve(started.listener, router(started.dashboard))
        .with_graceful_shutdown(shutdown)
        .await
        .context("the dashboard stopped")
}

pub fn new_token() -> Result<String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|err| anyhow::anyhow!("couldn't make a token: {err}"))?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

pub fn router(dashboard: Arc<Dashboard>) -> Router {
    Router::new()
        .route("/api/sits", get(list))
        .route("/api/sits/{file}", get(sit))
        .route("/api/sits/{file}/trash", post(trash))
        .route("/api/trash/{name}/restore", post(restore))
        .route("/api/export", get(export_sits))
        .route("/api/import", post(import_sits))
        .fallback(asset)
        .layer(middleware::from_fn_with_state(dashboard.clone(), guard))
        .with_state(dashboard)
}

async fn guard(State(dashboard): State<Arc<Dashboard>>, request: Request, next: Next) -> Response {
    let api = request.uri().path().starts_with("/api/");
    let host = request
        .headers()
        .get(header::HOST)
        .and_then(|host| host.to_str().ok());
    let response = if !host.is_some_and(|host| dashboard.serves(host)) {
        problem(StatusCode::FORBIDDEN, "this address isn't served here")
    } else if api && !dashboard.admits(request.headers()) {
        problem(
            StatusCode::UNAUTHORIZED,
            "this page's key no longer works. Run `pulse open` again.",
        )
    } else {
        next.run(request).await
    };
    locked_down(response, api)
}

fn locked_down(mut response: Response, api: bool) -> Response {
    let headers = response.headers_mut();
    headers.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static(CSP),
    );
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    if api {
        headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    }
    response
}

#[derive(Serialize)]
struct Listed<'a> {
    sits: Vec<ListedSit<'a>>,
    problems: &'a [String],
}

#[derive(Serialize)]
struct ListedSit<'a> {
    file: &'a str,
    summary: &'a Summary,
    seal: &'a Seal,
    curve: &'a [Option<f64>],
}

async fn list(State(dashboard): State<Arc<Dashboard>>) -> Response {
    match index::refresh(&dashboard.sits) {
        Ok(listing) => axum::Json(Listed {
            sits: listing
                .entries
                .iter()
                .map(|entry| ListedSit {
                    file: &entry.file,
                    summary: &entry.summary,
                    seal: &entry.seal,
                    curve: &entry.curve,
                })
                .collect(),
            problems: &listing.problems,
        })
        .into_response(),
        Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
    }
}

async fn sit(State(dashboard): State<Arc<Dashboard>>, UrlPath(file): UrlPath<String>) -> Response {
    match listed(&dashboard, &file) {
        Ok(true) => match std::fs::read(dashboard.sits.join(&file))
            .with_context(|| format!("couldn't read {file}"))
        {
            Ok(bytes) => ([(header::CONTENT_TYPE, "application/json")], bytes).into_response(),
            Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
        },
        Ok(false) => not_found(),
        Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
    }
}

async fn trash(
    State(dashboard): State<Arc<Dashboard>>,
    UrlPath(file): UrlPath<String>,
) -> Response {
    match listed(&dashboard, &file) {
        Ok(true) => match store::trash(&dashboard.sits, &dashboard.trash, &file) {
            Ok(name) => axum::Json(json!({ "trashed": name })).into_response(),
            Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
        },
        Ok(false) => not_found(),
        Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
    }
}

async fn restore(
    State(dashboard): State<Arc<Dashboard>>,
    UrlPath(name): UrlPath<String>,
) -> Response {
    let in_trash = match store::trashed(&dashboard.trash) {
        Ok(names) => names.contains(&name),
        Err(err) => return problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
    };
    if !in_trash {
        return not_found();
    }
    match store::restore(&dashboard.trash, &dashboard.sits, &name) {
        Ok(file) => axum::Json(json!({ "restored": file })).into_response(),
        Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
    }
}

async fn export_sits(State(dashboard): State<Arc<Dashboard>>) -> Response {
    let work = dashboard.work_dir();
    let sits = dashboard.sits.clone();
    let built = tokio::task::spawn_blocking(move || {
        fs::create_dir_all(&work).with_context(|| format!("couldn't create {}", work.display()))?;
        let zip = Removing(work.join(format!(".export-{}.zip", Uuid::new_v4().simple())));
        Ok::<_, anyhow::Error>(export::export_all(&sits, &zip.0)?.map(|_| zip))
    })
    .await;
    match built {
        Ok(Ok(Some(zip))) => match download(zip).await {
            Ok(response) => response,
            Err(err) => problem(
                StatusCode::INTERNAL_SERVER_ERROR,
                &format!("couldn't send the export: {err}"),
            ),
        },
        Ok(Ok(None)) => problem(StatusCode::CONFLICT, "no sits to export"),
        Ok(Err(err)) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
        Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &err.to_string()),
    }
}

/// Streams the zip from disk; it is removed once the download ends or is dropped.
async fn download(zip: Removing) -> io::Result<Response> {
    let file = tokio::fs::File::open(&zip.0).await?;
    let stream = ReaderStream::new(file).map(move |chunk| {
        let _streaming = &zip;
        chunk
    });
    let name = export::zip_name(&chrono::Local::now().format("%Y-%m-%d").to_string());
    Ok((
        [
            (header::CONTENT_TYPE, "application/zip".to_string()),
            (
                header::CONTENT_DISPOSITION,
                format!("attachment; filename=\"{name}\""),
            ),
        ],
        Body::from_stream(stream),
    )
        .into_response())
}

async fn import_sits(
    State(dashboard): State<Arc<Dashboard>>,
    headers: HeaderMap,
    body: Body,
) -> Response {
    let name = headers
        .get(FILE_NAME_HEADER)
        .and_then(|value| value.to_str().ok())
        .map(percent_decoded)
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| "upload".to_string());
    let stated = headers
        .get(header::CONTENT_LENGTH)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<u64>().ok());
    if stated.is_some_and(|length| length > dashboard.upload_limit) {
        return problem(StatusCode::PAYLOAD_TOO_LARGE, "too large to import");
    }
    let work = dashboard.work_dir();
    if let Err(err) = tokio::fs::create_dir_all(&work).await {
        return problem(
            StatusCode::INTERNAL_SERVER_ERROR,
            &format!("couldn't create {}: {err}", work.display()),
        );
    }
    let upload = Removing(work.join(format!(".import-{}.upload", Uuid::new_v4().simple())));
    match receive(&upload.0, body, dashboard.upload_limit).await {
        Ok(true) => {}
        Ok(false) => return problem(StatusCode::PAYLOAD_TOO_LARGE, "too large to import"),
        Err(err) => {
            return problem(
                StatusCode::INTERNAL_SERVER_ERROR,
                &format!("couldn't receive {name}: {err}"),
            );
        }
    }
    let imported = tokio::task::spawn_blocking(move || {
        let sources = [Source {
            path: &upload.0,
            name: &name,
        }];
        let _one_at_a_time = dashboard
            .importing
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        import::import(&dashboard.sits, &sources, MAX_SIT_BYTES)
    })
    .await;
    match imported {
        Ok(Ok(report)) => axum::Json(report).into_response(),
        Ok(Err(err)) => problem(StatusCode::INTERNAL_SERVER_ERROR, &format!("{err:#}")),
        Err(err) => problem(StatusCode::INTERNAL_SERVER_ERROR, &err.to_string()),
    }
}

/// Writes the request body to `path`; false, and nothing kept, once it passes `limit` bytes.
async fn receive(path: &Path, body: Body, limit: u64) -> io::Result<bool> {
    let mut file = tokio::fs::File::create(path).await?;
    let mut chunks = body.into_data_stream();
    let mut total = 0u64;
    while let Some(chunk) = chunks.next().await {
        let chunk = chunk.map_err(io::Error::other)?;
        total += chunk.len() as u64;
        if total > limit {
            return Ok(false);
        }
        file.write_all(&chunk).await?;
    }
    file.flush().await?;
    Ok(true)
}

/// A temporary file, removed when this is dropped, even by a task whose caller
/// has gone. One that won't go is reported on the terminal pulse open runs in.
struct Removing(PathBuf);

impl Drop for Removing {
    fn drop(&mut self) {
        remove_temporary(&self.0, &mut io::stderr());
    }
}

/// Removes a temporary file, saying on `out` when it stays; one already gone
/// is fine. A failure to say so has nowhere left to go.
pub fn remove_temporary(path: &Path, out: &mut impl Write) {
    if let Err(err) = fs::remove_file(path)
        && err.kind() != io::ErrorKind::NotFound
    {
        let _ = writeln!(
            out,
            "pulse: couldn't remove the temporary file {}: {err}",
            path.display()
        );
    }
}

/// `value` with each `%XX` turned back into its byte, read as UTF-8.
fn percent_decoded(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        let hex = bytes
            .get(i + 1..i + 3)
            .and_then(|pair| std::str::from_utf8(pair).ok())
            .and_then(|pair| u8::from_str_radix(pair, 16).ok());
        match (bytes[i], hex) {
            (b'%', Some(byte)) => {
                out.push(byte);
                i += 3;
            }
            (byte, _) => {
                out.push(byte);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

async fn asset(State(dashboard): State<Arc<Dashboard>>, method: Method, uri: Uri) -> Response {
    if method != Method::GET {
        return not_found();
    }
    let path = match uri.path().trim_start_matches('/') {
        "" => "index.html",
        path => path,
    };
    match dashboard.assets.get(path) {
        Some(asset) => (
            [(header::CONTENT_TYPE, asset.mime)],
            Body::from(asset.bytes.into_owned()),
        )
            .into_response(),
        None => not_found(),
    }
}

fn listed(dashboard: &Dashboard, file: &str) -> Result<bool> {
    let listing = index::refresh(&dashboard.sits)?;
    Ok(listing.entries.iter().any(|entry| entry.file == file))
}

fn not_found() -> Response {
    problem(StatusCode::NOT_FOUND, "not here")
}

fn problem(status: StatusCode, message: &str) -> Response {
    (status, axum::Json(json!({ "error": message }))).into_response()
}

fn same(given: &[u8], expected: &[u8]) -> bool {
    given.len() == expected.len()
        && given
            .iter()
            .zip(expected)
            .fold(0u8, |differs, (a, b)| differs | (a ^ b))
            == 0
}
