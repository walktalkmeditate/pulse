use std::io::{self, Write};
use std::sync::{Arc, Mutex};
use std::thread::sleep;
use std::time::{Duration, Instant};

use pulse::canvas::Job;
use pulse::painter::Painter;
use pulse::term::caps::{Caps, ColorDepth, Graphics};
use pulse_core::draw::Rgb;
use pulse_core::scene::Motion;

const PAPER: Rgb = Rgb(18, 22, 29);

#[derive(Clone)]
struct SlowTerminal {
    written: Arc<Mutex<Vec<String>>>,
    delay: Duration,
}

impl Write for SlowTerminal {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        sleep(self.delay);
        self.written
            .lock()
            .unwrap()
            .push(String::from_utf8_lossy(bytes).into_owned());
        Ok(bytes.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

struct Broken;

impl Write for Broken {
    fn write(&mut self, _bytes: &[u8]) -> io::Result<usize> {
        Err(io::Error::other("the terminal went away"))
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

fn caps() -> Caps {
    Caps {
        graphics: Graphics::Braille,
        color: ColorDepth::None,
        reduce_motion: false,
    }
}

fn job(name: &str) -> Job {
    Job::Text {
        size: (40, 10),
        lines: vec![name.to_string()],
    }
}

fn slow(delay_ms: u64) -> (SlowTerminal, Arc<Mutex<Vec<String>>>) {
    let written = Arc::new(Mutex::new(Vec::new()));
    (
        SlowTerminal {
            written: written.clone(),
            delay: Duration::from_millis(delay_ms),
        },
        written,
    )
}

#[test]
fn a_slow_terminal_never_holds_up_painting() {
    let (terminal, _) = slow(300);
    let mut painter = Painter::spawn(caps(), PAPER, terminal);
    let start = Instant::now();
    for i in 0..10 {
        painter.paint(job(&format!("frame {i}"))).unwrap();
    }
    assert!(
        start.elapsed() < Duration::from_millis(150),
        "painting waited {:?}",
        start.elapsed()
    );
}

#[test]
fn only_the_newest_waiting_frame_is_painted() {
    let (terminal, written) = slow(200);
    let mut painter = Painter::spawn(caps(), PAPER, terminal);
    painter.paint(job("first")).unwrap();
    sleep(Duration::from_millis(50));
    painter.paint(job("stale")).unwrap();
    painter.paint(job("newest")).unwrap();
    painter.finish();
    let written = written.lock().unwrap().join("");
    assert!(written.contains("first"));
    assert!(!written.contains("stale"));
    assert!(written.contains("newest"));
}

#[test]
fn finishing_paints_the_last_frame_first() {
    let (terminal, written) = slow(50);
    let mut painter = Painter::spawn(caps(), PAPER, terminal);
    painter.paint(job("goodbye")).unwrap();
    painter.finish();
    assert!(written.lock().unwrap().join("").contains("goodbye"));
}

#[test]
fn frames_are_paced_by_the_terminal_kind() {
    let (terminal, _) = slow(0);
    let mut painter = Painter::spawn(caps(), PAPER, terminal);
    assert!(painter.due(Motion::Full));
    painter.paint(job("a")).unwrap();
    assert!(!painter.due(Motion::Full));
    assert!(!painter.due(Motion::Reduced));
    sleep(Duration::from_millis(110));
    assert!(painter.due(Motion::Full));
    assert!(!painter.due(Motion::Reduced));
}

#[test]
fn kitty_terminals_get_at_most_ten_frames_a_second() {
    let (terminal, _) = slow(0);
    let kitty = Caps {
        graphics: Graphics::Kitty,
        ..caps()
    };
    let mut painter = Painter::spawn(kitty, PAPER, terminal);
    painter.paint(job("a")).unwrap();
    sleep(Duration::from_millis(60));
    assert!(!painter.due(Motion::Full));
}

#[test]
fn a_terminal_that_fails_is_reported_on_the_next_paint() {
    let mut painter = Painter::spawn(caps(), PAPER, Broken);
    painter.paint(job("a")).unwrap();
    let mut failed = false;
    for _ in 0..50 {
        sleep(Duration::from_millis(10));
        if painter.paint(job("b")).is_err() {
            failed = true;
            break;
        }
    }
    assert!(failed, "the write error never came back");
}
