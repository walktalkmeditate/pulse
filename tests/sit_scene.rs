use std::f64::consts::TAU;
use std::time::Duration;

use anyhow::Result;
use crossterm::event::{KeyCode, KeyEvent, KeyModifiers};
use pulse::bell::SilentBell;
use pulse::cli::{BellMode, Scene};
use pulse::config::SitSettings;
use pulse::diagnostics::Diagnostics;
use pulse::simulated;
use pulse::sit::{Frame, RevealFrame, SitOutcome, SitSetup, SitView, run_sit, seal_from_journal};
use pulse_core::draw::{Drawing, Shape};
use pulse_core::scene::{Motion, Reveal};
use pulse_core::seal::Seal;
use pulse_core::sit::Phase;
use tempfile::tempdir;
use tokio::sync::mpsc;
use tokio::time::sleep;

fn press(code: KeyCode) -> KeyEvent {
    KeyEvent::new(code, KeyModifiers::NONE)
}

fn fixed_clock() -> String {
    "2026-12-17T06:40:00+09:00".to_string()
}

#[derive(Default)]
struct Recorder {
    frames: usize,
    frames_with_breaths: usize,
    frames_with_lines: usize,
    pops: Vec<f64>,
    reveals: Vec<f64>,
    notes: Vec<Option<Seal>>,
    order: Vec<&'static str>,
    first_rings: Option<usize>,
}

impl SitView for Recorder {
    fn render(&mut self, frame: &Frame<'_>) -> Result<()> {
        if matches!(frame.phase, Phase::Sitting { .. }) {
            self.frames += 1;
            self.first_rings
                .get_or_insert_with(|| frame.scene.seal_so_far(frame.scene_now).rings());
            if let Some(beat) = frame.scene.last_beat()
                && self.pops.last() != Some(&beat)
            {
                self.pops.push(beat);
            }
            if self.frames.is_multiple_of(200)
                && !frame.scene.seal_so_far(frame.scene_now).marks.is_empty()
            {
                self.frames_with_breaths += 1;
            }
            if self.frames.is_multiple_of(200)
                && frame
                    .scene
                    .frame(frame.scene_now, frame.motion)
                    .shapes
                    .iter()
                    .any(|s| matches!(s, Shape::Line { .. }))
            {
                self.frames_with_lines += 1;
            }
        }
        Ok(())
    }

    fn render_reveal(&mut self, reveal: &RevealFrame<'_>) -> Result<()> {
        self.reveals.push(reveal.t);
        if self.order.last() != Some(&"reveal") {
            self.order.push("reveal");
        }
        Ok(())
    }

    fn render_note(&mut self, seal: Option<&Seal>, _text: &str) -> Result<()> {
        self.notes.push(seal.cloned());
        if self.order.last() != Some(&"note") {
            self.order.push("note");
        }
        Ok(())
    }
}

fn setup(dir: &std::path::Path, scene: Scene, minutes: u32) -> SitSetup {
    SitSetup {
        id: "scene-sit".into(),
        settings: SitSettings {
            practice: "zazen".into(),
            minutes: Some(minutes),
            scene,
            bell: BellMode::Off,
            dot: true,
        },
        journal_dir: dir.join("journal"),
        clock: fixed_clock,
        motion: Motion::Full,
        marks: None,
        inhale: None,
    }
}

#[tokio::test(start_paused = true)]
async fn the_scene_hears_the_sit_and_the_seal_comes_before_the_note() {
    let dir = tempdir().unwrap();
    let (key_tx, key_rx) = mpsc::channel(8);
    let keys = tokio::spawn(async move {
        sleep(Duration::from_secs(6)).await;
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
        sleep(Duration::from_secs(140)).await;
        key_tx.send(press(KeyCode::Esc)).await.unwrap();
    });
    let mut view = Recorder::default();
    let outcome = run_sit(
        &setup(dir.path(), Scene::Darkroom, 2),
        simulated::connect(7),
        key_rx,
        &mut view,
        &SilentBell,
        &mut Diagnostics::none(),
    )
    .await
    .unwrap();
    keys.await.unwrap();

    assert!(matches!(outcome, SitOutcome::Saved { .. }));
    assert!(
        view.frames_with_breaths > 0,
        "the seal never wrote a breath"
    );
    assert_eq!(view.order, vec!["reveal", "note"]);
    assert_eq!(view.reveals.first(), Some(&0.0));
    assert_eq!(view.reveals.last(), Some(&8.0));
    let seal = view.notes[0]
        .as_ref()
        .expect("the note is asked under the seal");
    assert_eq!(seal.caption.minutes, 2);
    assert_eq!(seal.caption.started_at, "2026-12-17T06:40:00+09:00");
    assert!(!seal.marks.is_empty());
}

#[tokio::test(start_paused = true)]
async fn the_corona_moves_with_the_heart() {
    let dir = tempdir().unwrap();
    let (key_tx, key_rx) = mpsc::channel(8);
    let keys = tokio::spawn(async move {
        sleep(Duration::from_secs(6)).await;
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
        sleep(Duration::from_secs(70)).await;
        key_tx.send(press(KeyCode::Esc)).await.unwrap();
    });
    let mut view = Recorder::default();
    run_sit(
        &setup(dir.path(), Scene::Corona, 1),
        simulated::connect(5),
        key_rx,
        &mut view,
        &SilentBell,
        &mut Diagnostics::none(),
    )
    .await
    .unwrap();
    keys.await.unwrap();
    assert!(view.frames_with_lines > 0, "the corona drew no heartbeats");
    assert_eq!(view.reveals.last(), Some(&3.1));
}

#[tokio::test(start_paused = true)]
async fn the_corona_pops_once_per_heartbeat_not_once_per_packet() {
    let dir = tempdir().unwrap();
    let (key_tx, key_rx) = mpsc::channel(8);
    let keys = tokio::spawn(async move {
        sleep(Duration::from_secs(6)).await;
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
        sleep(Duration::from_secs(70)).await;
        key_tx.send(press(KeyCode::Esc)).await.unwrap();
    });
    let mut view = Recorder::default();
    let outcome = run_sit(
        &setup(dir.path(), Scene::Corona, 1),
        simulated::connect(5),
        key_rx,
        &mut view,
        &SilentBell,
        &mut Diagnostics::none(),
    )
    .await
    .unwrap();
    keys.await.unwrap();
    let SitOutcome::Saved {
        journal, ended_at, ..
    } = outcome
    else {
        panic!("expected a saved sit");
    };
    let (_, entries) = pulse::journal::read(&journal).unwrap();
    let packets = entries
        .iter()
        .filter(|e| matches!(e, pulse_core::journal::Entry::HeartRate(_)))
        .count();
    let beats: usize = entries
        .iter()
        .map(|e| match e {
            pulse_core::journal::Entry::HeartRate(sample) => sample.rr_ms.len(),
            _ => 0,
        })
        .sum();
    assert!(
        beats > packets,
        "the simulated heart beats faster than one packet a second"
    );
    assert!(
        view.pops.len() + 2 >= beats,
        "{} pops for {beats} beats in {packets} packets ({ended_at})",
        view.pops.len()
    );
}

#[tokio::test(start_paused = true)]
async fn a_key_skips_the_reveal() {
    let dir = tempdir().unwrap();
    let (key_tx, key_rx) = mpsc::channel(8);
    let keys = tokio::spawn(async move {
        sleep(Duration::from_secs(6)).await;
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
        sleep(Duration::from_secs(61)).await;
        key_tx.send(press(KeyCode::Char(' '))).await.unwrap();
        sleep(Duration::from_secs(1)).await;
        for c in "ok".chars() {
            key_tx.send(press(KeyCode::Char(c))).await.unwrap();
        }
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
    });
    let mut view = Recorder::default();
    let outcome = run_sit(
        &setup(dir.path(), Scene::Darkroom, 1),
        simulated::connect(7),
        key_rx,
        &mut view,
        &SilentBell,
        &mut Diagnostics::none(),
    )
    .await
    .unwrap();
    keys.await.unwrap();

    assert_eq!(view.reveals.last(), Some(&8.0));
    assert!(
        view.reveals.len() < 60,
        "{} reveal frames",
        view.reveals.len()
    );
    let SitOutcome::Saved { note, .. } = outcome else {
        panic!("expected a saved sit");
    };
    assert_eq!(
        note.as_deref(),
        Some("ok"),
        "the skip key is not part of the note"
    );
}

#[tokio::test(start_paused = true)]
async fn the_seal_comes_from_the_saved_journal() {
    let dir = tempdir().unwrap();
    let (key_tx, key_rx) = mpsc::channel(8);
    let keys = tokio::spawn(async move {
        sleep(Duration::from_secs(6)).await;
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
        sleep(Duration::from_secs(70)).await;
        key_tx.send(press(KeyCode::Esc)).await.unwrap();
    });
    let mut view = Recorder::default();
    let outcome = run_sit(
        &setup(dir.path(), Scene::Darkroom, 1),
        simulated::connect(7),
        key_rx,
        &mut view,
        &SilentBell,
        &mut Diagnostics::none(),
    )
    .await
    .unwrap();
    keys.await.unwrap();
    let SitOutcome::Saved {
        journal, ended_at, ..
    } = outcome
    else {
        panic!("expected a saved sit");
    };
    let seal = seal_from_journal(&journal, &ended_at).unwrap();
    assert_eq!(Some(&seal), view.notes[0].as_ref());
}

#[tokio::test(start_paused = true)]
async fn a_sit_ended_right_after_the_bell_still_gets_a_seal() {
    let dir = tempdir().unwrap();
    let (key_tx, key_rx) = mpsc::channel(8);
    let keys = tokio::spawn(async move {
        sleep(Duration::from_secs(6)).await;
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
        sleep(Duration::from_secs(1)).await;
        key_tx.send(press(KeyCode::Char('q'))).await.unwrap();
        sleep(Duration::from_secs(20)).await;
        key_tx.send(press(KeyCode::Esc)).await.unwrap();
    });
    let mut view = Recorder::default();
    let outcome = run_sit(
        &setup(dir.path(), Scene::Darkroom, 20),
        simulated::connect(7),
        key_rx,
        &mut view,
        &SilentBell,
        &mut Diagnostics::none(),
    )
    .await
    .unwrap();
    keys.await.unwrap();
    assert!(matches!(outcome, SitOutcome::Saved { .. }));
    let seal = view.notes[0].as_ref().expect("even a short sit has a seal");
    assert_eq!(seal.caption.minutes, 0);
    assert_eq!(seal.rings(), 1);
}

#[test]
fn an_unreadable_journal_gives_no_seal() {
    let dir = tempdir().unwrap();
    assert!(
        seal_from_journal(
            &dir.path().join("missing.jsonl"),
            "2026-12-17T07:00:00+09:00"
        )
        .is_err()
    );
}

#[derive(Default)]
struct Handover {
    last_live: Option<Drawing>,
    first_reveal: Option<Drawing>,
}

impl SitView for Handover {
    fn render(&mut self, frame: &Frame<'_>) -> Result<()> {
        self.last_live = Some(frame.scene.frame(frame.scene_now, frame.motion));
        Ok(())
    }

    fn render_reveal(&mut self, reveal: &RevealFrame<'_>) -> Result<()> {
        if self.first_reveal.is_none()
            && let Reveal::Drawing(drawing) =
                reveal.scene.reveal(reveal.seal, reveal.t, reveal.motion)
        {
            self.first_reveal = Some(drawing);
        }
        Ok(())
    }

    fn render_note(&mut self, _seal: Option<&Seal>, _text: &str) -> Result<()> {
        Ok(())
    }
}

fn lasting(drawing: &Drawing) -> Vec<Shape> {
    drawing
        .shapes
        .iter()
        .copied()
        .filter(|s| !matches!(s, Shape::Arc { start, end, .. } if end - start >= TAU))
        .collect()
}

fn moved(a: &Shape, b: &Shape) -> f64 {
    let gap = |p: (f64, f64), q: (f64, f64)| (p.0 - q.0).hypot(p.1 - q.1);
    match (*a, *b) {
        (Shape::Line { from, to, .. }, Shape::Line { from: f, to: t, .. }) => {
            gap(from, f).max(gap(to, t))
        }
        (
            Shape::Arc {
                radius,
                start,
                end,
                width,
                ..
            },
            Shape::Arc {
                radius: r,
                start: s,
                end: e,
                width: w,
                ..
            },
        ) => (radius - r)
            .abs()
            .max((start - s).abs() * radius)
            .max((end - e).abs() * radius)
            .max((width - w).abs()),
        (
            Shape::Band { inner, outer, .. },
            Shape::Band {
                inner: i, outer: o, ..
            },
        ) => (inner - i).abs().max((outer - o).abs()),
        (Shape::Dot { at, .. }, Shape::Dot { at: p, .. }) => gap(at, p),
        _ => f64::INFINITY,
    }
}

#[tokio::test(start_paused = true)]
async fn the_reveal_begins_where_the_live_corona_left_off() {
    let dir = tempdir().unwrap();
    let (key_tx, key_rx) = mpsc::channel(8);
    let keys = tokio::spawn(async move {
        sleep(Duration::from_secs(6)).await;
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
        sleep(Duration::from_secs(70)).await;
        key_tx.send(press(KeyCode::Esc)).await.unwrap();
    });
    let mut view = Handover::default();
    run_sit(
        &setup(dir.path(), Scene::Corona, 1),
        simulated::connect(5),
        key_rx,
        &mut view,
        &SilentBell,
        &mut Diagnostics::none(),
    )
    .await
    .unwrap();
    keys.await.unwrap();
    let live = lasting(&view.last_live.expect("the sit drew live frames"));
    let reveal = lasting(&view.first_reveal.expect("the sit was revealed"));
    assert_eq!(
        live.len(),
        reveal.len(),
        "shapes appeared or vanished at the reveal"
    );
    let jumps: Vec<(usize, f64)> = live
        .iter()
        .zip(&reveal)
        .map(|(a, b)| moved(a, b))
        .enumerate()
        .filter(|&(_, d)| d > 0.002)
        .collect();
    assert!(
        jumps.is_empty(),
        "{} shapes jumped: {:?}",
        jumps.len(),
        &jumps[..jumps.len().min(8)]
    );
}

#[tokio::test(start_paused = true)]
async fn a_timed_sit_lays_out_every_ring_from_the_start() {
    let dir = tempdir().unwrap();
    let (key_tx, key_rx) = mpsc::channel(8);
    let keys = tokio::spawn(async move {
        sleep(Duration::from_secs(6)).await;
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
        sleep(Duration::from_secs(10)).await;
        key_tx.send(press(KeyCode::Char('q'))).await.unwrap();
        sleep(Duration::from_secs(20)).await;
        key_tx.send(press(KeyCode::Esc)).await.unwrap();
    });
    let mut view = Recorder::default();
    run_sit(
        &setup(dir.path(), Scene::Corona, 30),
        simulated::connect(7),
        key_rx,
        &mut view,
        &SilentBell,
        &mut Diagnostics::none(),
    )
    .await
    .unwrap();
    keys.await.unwrap();
    assert_eq!(view.first_rings, Some(6));
}
