use std::borrow::Cow;
use std::io;
use std::path::Path;
use std::sync::{Arc, Mutex};

use clap::Parser;
use pulse::cli::{Cli, Command};
use pulse::open::{Asset, Assets, serve, start};
use pulse::store::save;
use pulse_core::sim::simulated_session;
use tempfile::tempdir;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::oneshot;

struct Files(bool);

impl Assets for Files {
    fn get(&self, path: &str) -> Option<Asset> {
        (self.0 && path == "index.html").then(|| Asset {
            bytes: Cow::Borrowed(b"<!doctype html>"),
            mime: "text/html".to_string(),
        })
    }

    fn is_empty(&self) -> bool {
        !self.0
    }
}

fn save_sits(sits: &Path, count: u64) {
    for day in 1..=count {
        let start = format!("2026-12-{day:02}T07:30:00-08:00");
        save(
            sits,
            &simulated_session(day, 60.0, &start, &start, "breath"),
        )
        .unwrap();
    }
}

fn token_of(url: &str) -> &str {
    url.split("#token=").nth(1).unwrap()
}

async fn get(port: u16, path: &str, token: Option<&str>) -> String {
    let mut stream = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
    let token = token.map_or(String::new(), |t| format!("x-pulse-token: {t}\r\n"));
    let request = format!(
        "GET {path} HTTP/1.1\r\nhost: 127.0.0.1:{port}\r\n{token}connection: close\r\n\r\n"
    );
    stream.write_all(request.as_bytes()).await.unwrap();
    let mut response = String::new();
    stream.read_to_string(&mut response).await.unwrap();
    response
}

#[tokio::test]
async fn the_dashboard_answers_at_the_printed_address_with_its_token() {
    let dir = tempdir().unwrap();
    save_sits(&dir.path().join("sits"), 1);
    let mut out = Vec::new();
    let started = start(
        &dir.path().join("sits"),
        &dir.path().join("trash"),
        Box::new(Files(true)),
        &mut out,
        None,
    )
    .await
    .unwrap();
    let printed = String::from_utf8(out).unwrap();
    assert!(printed.contains(&format!(
        "pulse is open at {} · ctrl-c to close",
        started.url
    )));
    assert!(
        started
            .url
            .starts_with(&format!("http://127.0.0.1:{}/#token=", started.port))
    );
    let port = started.port;
    let token = token_of(&started.url).to_string();
    let (stop, stopped) = oneshot::channel::<()>();
    let server = tokio::spawn(serve(started, async {
        stopped.await.ok();
    }));
    let listed = get(port, "/api/sits", Some(&token)).await;
    assert!(listed.starts_with("HTTP/1.1 200"), "{listed}");
    assert!(listed.contains("2026-12-01_0730_breath.pulse.json"));
    let refused = get(port, "/api/sits", None).await;
    assert!(refused.starts_with("HTTP/1.1 401"), "{refused}");
    stop.send(()).unwrap();
    server.await.unwrap().unwrap();
}

#[tokio::test]
async fn the_browser_opens_at_the_printed_address() {
    let dir = tempdir().unwrap();
    let opened = Arc::new(Mutex::new(Vec::<String>::new()));
    let record = {
        let opened = opened.clone();
        move |url: &str| -> io::Result<()> {
            opened.lock().unwrap().push(url.to_string());
            Ok(())
        }
    };
    let mut out = Vec::new();
    let started = start(
        &dir.path().join("sits"),
        &dir.path().join("trash"),
        Box::new(Files(true)),
        &mut out,
        Some(&record),
    )
    .await
    .unwrap();
    assert_eq!(*opened.lock().unwrap(), vec![started.url.clone()]);
}

#[tokio::test]
async fn a_browser_that_wont_open_leaves_the_address_to_open_by_hand() {
    let dir = tempdir().unwrap();
    let fail = |_: &str| -> io::Result<()> { Err(io::Error::other("no browser")) };
    let mut out = Vec::new();
    start(
        &dir.path().join("sits"),
        &dir.path().join("trash"),
        Box::new(Files(true)),
        &mut out,
        Some(&fail),
    )
    .await
    .unwrap();
    let printed = String::from_utf8(out).unwrap();
    assert!(printed.ends_with("couldn't open a browser; open the address above\n"));
}

#[tokio::test]
async fn many_new_sits_are_announced_while_they_are_read() {
    let dir = tempdir().unwrap();
    let sits = dir.path().join("sits");
    save_sits(&sits, 6);
    let mut out = Vec::new();
    start(
        &sits,
        &dir.path().join("trash"),
        Box::new(Files(true)),
        &mut out,
        None,
    )
    .await
    .unwrap();
    assert!(
        String::from_utf8(out)
            .unwrap()
            .starts_with("reading 6 sits…\n")
    );
    let mut again = Vec::new();
    start(
        &sits,
        &dir.path().join("trash"),
        Box::new(Files(true)),
        &mut again,
        None,
    )
    .await
    .unwrap();
    assert!(!String::from_utf8(again).unwrap().contains("reading"));
}

#[tokio::test]
async fn a_build_without_the_dashboard_says_how_to_build_it() {
    let dir = tempdir().unwrap();
    let mut out = Vec::new();
    let err = start(
        &dir.path().join("sits"),
        &dir.path().join("trash"),
        Box::new(Files(false)),
        &mut out,
        None,
    )
    .await
    .err()
    .unwrap();
    assert_eq!(
        err.to_string(),
        "this pulse was built without its dashboard. Build it with `npm run build` in web/, then rebuild pulse."
    );
}

#[test]
fn open_is_a_command() {
    let cli = Cli::try_parse_from(["pulse", "open", "--simulated", "--no-browser"]).unwrap();
    let Command::Open(args) = cli.command else {
        panic!("expected pulse open");
    };
    assert!(args.simulated && args.no_browser);
}
