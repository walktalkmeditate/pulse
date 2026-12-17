use std::io;

use crossterm::event::{Event, EventStream, KeyEvent, KeyEventKind};
use futures::StreamExt;
use tokio::sync::mpsc;
use tokio::task::JoinHandle;

pub fn spawn() -> (mpsc::Receiver<KeyEvent>, JoinHandle<io::Result<()>>) {
    let (tx, rx) = mpsc::channel(32);
    let task = tokio::spawn(async move {
        let mut stream = EventStream::new();
        while let Some(event) = stream.next().await {
            let Event::Key(key) = event? else {
                continue;
            };
            if key.kind == KeyEventKind::Press && tx.send(key).await.is_err() {
                break;
            }
        }
        Ok(())
    });
    (rx, task)
}
