use std::cell::RefCell;
use std::time::Duration;

use crossterm::event::{KeyCode, KeyEvent, KeyModifiers};
use pulse::bell::{Bell, SilentBell};
use pulse::cli::{BellMode, Scene};
use pulse::config::SitSettings;
use pulse::device::{DeviceEvent, DeviceInfo, DeviceLink};
use pulse::diagnostics::Diagnostics;
use pulse::marks::read_marks;
use pulse::sit::{
    Frame, NullView, RevealFrame, SitKey, SitOutcome, SitSetup, SitView, run_sit, sit_key,
};
use pulse::store;
use pulse_core::pmd::{start_acc_command, start_ecg_command};
use pulse_core::scene::Motion;
use pulse_core::seal::Seal;
use pulse_core::session::{EventKind, Session};
use tempfile::tempdir;
use tokio::sync::mpsc;
use tokio::time::sleep;

fn press(code: KeyCode) -> KeyEvent {
    KeyEvent::new(code, KeyModifiers::NONE)
}

fn hr_packet() -> Vec<u8> {
    vec![0x16, 60, 0x00, 0x04]
}

fn pmd_frame(measurement: u8, frame_type: u8, content: &[u8]) -> Vec<u8> {
    let mut bytes = vec![measurement];
    bytes.extend_from_slice(&1u64.to_le_bytes());
    bytes.push(frame_type);
    bytes.extend_from_slice(content);
    bytes
}

fn settings(minutes: Option<u32>) -> SitSettings {
    SitSettings {
        practice: "metta".into(),
        minutes,
        scene: Scene::Darkroom,
        bell: BellMode::Off,
        dot: true,
    }
}

fn fixed_clock() -> String {
    "2026-12-16T07:30:00-08:00".to_string()
}

#[test]
fn keys_map_to_sit_controls() {
    assert_eq!(sit_key(&press(KeyCode::Enter)), Some(SitKey::Enter));
    assert_eq!(sit_key(&press(KeyCode::Char('q'))), Some(SitKey::Quit));
    assert_eq!(sit_key(&press(KeyCode::Esc)), Some(SitKey::Quit));
    assert_eq!(
        sit_key(&KeyEvent::new(KeyCode::Char('c'), KeyModifiers::CONTROL)),
        Some(SitKey::Quit)
    );
    assert_eq!(sit_key(&press(KeyCode::Char('t'))), Some(SitKey::PeekTime));
    assert_eq!(sit_key(&press(KeyCode::Char(' '))), Some(SitKey::Mark));
    assert_eq!(sit_key(&press(KeyCode::Char('x'))), None);
}

#[tokio::test(start_paused = true)]
async fn records_a_timed_sit_from_signal_to_saved_file() {
    let dir = tempdir().unwrap();
    let (strap_tx, strap_rx) = mpsc::channel(64);
    let (command_tx, mut command_rx) = mpsc::channel(8);
    let (key_tx, key_rx) = mpsc::channel(8);
    let link = DeviceLink {
        info: DeviceInfo {
            name: "Polar H10 A1B2C3D4".into(),
            has_pmd: true,
            firmware: Some("3.1.1".into()),
        },
        events: strap_rx,
        commands: command_tx,
    };
    let setup = SitSetup {
        id: "test-sit".into(),
        settings: settings(Some(1)),
        journal_dir: dir.path().join("journal"),
        clock: fixed_clock,
        motion: Motion::Full,
        marks: None,
        inhale: None,
    };

    let strap = tokio::spawn(async move {
        for _ in 0..3 {
            strap_tx
                .send(DeviceEvent::HeartRate(hr_packet()))
                .await
                .unwrap();
            sleep(Duration::from_secs(1)).await;
        }
        assert_eq!(command_rx.recv().await.unwrap(), start_ecg_command());
        strap_tx
            .send(DeviceEvent::PmdControl(vec![0xF0, 0x02, 0x00, 0x00, 0x00]))
            .await
            .unwrap();
        assert_eq!(command_rx.recv().await.unwrap(), start_acc_command());
        strap_tx
            .send(DeviceEvent::PmdControl(vec![0xF0, 0x02, 0x02, 0x00, 0x00]))
            .await
            .unwrap();
        sleep(Duration::from_millis(200)).await;
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
        sleep(Duration::from_millis(200)).await;
        for _ in 0..5 {
            strap_tx
                .send(DeviceEvent::HeartRate(hr_packet()))
                .await
                .unwrap();
            strap_tx
                .send(DeviceEvent::PmdData(pmd_frame(
                    0x00,
                    0x00,
                    &[0x10, 0x00, 0x00],
                )))
                .await
                .unwrap();
            strap_tx
                .send(DeviceEvent::PmdData(pmd_frame(
                    0x02,
                    0x01,
                    &[1, 0, 2, 0, 3, 0],
                )))
                .await
                .unwrap();
            sleep(Duration::from_secs(1)).await;
        }
        sleep(Duration::from_secs(70)).await;
        for c in "calm".chars() {
            key_tx.send(press(KeyCode::Char(c))).await.unwrap();
        }
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
    });

    let outcome = run_sit(
        &setup,
        link,
        key_rx,
        &mut NullView,
        &SilentBell,
        &mut Diagnostics::none(),
    )
    .await
    .unwrap();
    strap.await.unwrap();

    let SitOutcome::Saved {
        journal,
        ended_at,
        note,
    } = outcome
    else {
        panic!("expected a saved sit, got {outcome:?}");
    };
    assert_eq!(note.as_deref(), Some("calm"));
    let saved = store::finalize(&journal, &dir.path().join("sits"), Some(ended_at), note).unwrap();
    assert_eq!(
        saved.file_name().unwrap(),
        "2026-12-16_0730_metta.pulse.json"
    );
    let session = Session::from_json(&std::fs::read(&saved).unwrap()).unwrap();
    assert_eq!(session.device.id, "A1B2C3D4");
    assert_eq!(session.device.firmware.as_deref(), Some("3.1.1"));
    assert_eq!(session.streams.heart_rate.len(), 5);
    assert_eq!(session.streams.ecg.as_ref().unwrap().frames.len(), 5);
    assert_eq!(
        session.streams.accelerometer.as_ref().unwrap().frames.len(),
        5
    );
    let kinds: Vec<EventKind> = session.events.iter().map(|e| e.kind).collect();
    assert_eq!(kinds, vec![EventKind::Bell, EventKind::ClosingBell]);
    assert!((session.events[1].at - 60.0).abs() < 0.1);
    assert!(!journal.exists());
}

#[tokio::test(start_paused = true)]
async fn quitting_before_the_bell_saves_nothing() {
    let dir = tempdir().unwrap();
    let (strap_tx, strap_rx) = mpsc::channel(64);
    let (command_tx, _command_rx) = mpsc::channel(8);
    let (key_tx, key_rx) = mpsc::channel(8);
    let link = DeviceLink {
        info: DeviceInfo {
            name: "TICKR".into(),
            has_pmd: false,
            firmware: None,
        },
        events: strap_rx,
        commands: command_tx,
    };
    let setup = SitSetup {
        id: "quit".into(),
        settings: settings(None),
        journal_dir: dir.path().join("journal"),
        clock: fixed_clock,
        motion: Motion::Full,
        marks: None,
        inhale: None,
    };
    let strap = tokio::spawn(async move {
        for _ in 0..3 {
            strap_tx
                .send(DeviceEvent::HeartRate(hr_packet()))
                .await
                .unwrap();
            sleep(Duration::from_secs(1)).await;
        }
        key_tx.send(press(KeyCode::Char('q'))).await.unwrap();
        strap_tx
    });

    let outcome = run_sit(
        &setup,
        link,
        key_rx,
        &mut NullView,
        &SilentBell,
        &mut Diagnostics::none(),
    )
    .await
    .unwrap();
    drop(strap.await.unwrap());
    assert_eq!(outcome, SitOutcome::Quit);
    assert!(!dir.path().join("journal").exists());
}

struct TroubledBell {
    problem: RefCell<Option<String>>,
}

impl Bell for TroubledBell {
    fn ring(&self) {}

    fn take_problem(&self) -> Option<String> {
        self.problem.borrow_mut().take()
    }
}

#[tokio::test(start_paused = true)]
async fn bell_problems_are_noted_for_after_the_sit_not_printed() {
    let dir = tempdir().unwrap();
    let (strap_tx, strap_rx) = mpsc::channel(64);
    let (command_tx, _command_rx) = mpsc::channel(8);
    let (key_tx, key_rx) = mpsc::channel(8);
    let link = DeviceLink {
        info: DeviceInfo {
            name: "TICKR".into(),
            has_pmd: false,
            firmware: None,
        },
        events: strap_rx,
        commands: command_tx,
    };
    let setup = SitSetup {
        id: "bell".into(),
        settings: settings(None),
        journal_dir: dir.path().join("journal"),
        clock: fixed_clock,
        motion: Motion::Full,
        marks: None,
        inhale: None,
    };
    let bell = TroubledBell {
        problem: RefCell::new(Some("the audio device went away".into())),
    };
    let strap = tokio::spawn(async move {
        strap_tx
            .send(DeviceEvent::HeartRate(hr_packet()))
            .await
            .unwrap();
        sleep(Duration::from_secs(1)).await;
        key_tx.send(press(KeyCode::Char('q'))).await.unwrap();
        strap_tx
    });

    let mut diag = Diagnostics::none();
    run_sit(&setup, link, key_rx, &mut NullView, &bell, &mut diag)
        .await
        .unwrap();
    drop(strap.await.unwrap());
    assert_eq!(
        diag.summary(),
        vec!["1 × bell: the audio device went away".to_string()]
    );
}

#[tokio::test(start_paused = true)]
async fn space_marks_breaths_while_sitting_and_only_then() {
    let dir = tempdir().unwrap();
    let marks = dir.path().join("marks").join("marked-sit.jsonl");
    let (strap_tx, strap_rx) = mpsc::channel(64);
    let (command_tx, mut command_rx) = mpsc::channel(8);
    let (key_tx, key_rx) = mpsc::channel(8);
    let link = DeviceLink {
        info: DeviceInfo {
            name: "Polar H10 A1B2C3D4".into(),
            has_pmd: true,
            firmware: None,
        },
        events: strap_rx,
        commands: command_tx,
    };
    let setup = SitSetup {
        id: "marked-sit".into(),
        settings: settings(Some(1)),
        journal_dir: dir.path().join("journal"),
        clock: fixed_clock,
        motion: Motion::Full,
        marks: Some(marks.clone()),
        inhale: None,
    };

    let strap = tokio::spawn(async move {
        for _ in 0..3 {
            strap_tx
                .send(DeviceEvent::HeartRate(hr_packet()))
                .await
                .unwrap();
            sleep(Duration::from_secs(1)).await;
        }
        assert_eq!(command_rx.recv().await.unwrap(), start_ecg_command());
        strap_tx
            .send(DeviceEvent::PmdControl(vec![0xF0, 0x02, 0x00, 0x00, 0x00]))
            .await
            .unwrap();
        assert_eq!(command_rx.recv().await.unwrap(), start_acc_command());
        strap_tx
            .send(DeviceEvent::PmdControl(vec![0xF0, 0x02, 0x02, 0x00, 0x00]))
            .await
            .unwrap();
        sleep(Duration::from_millis(200)).await;
        key_tx.send(press(KeyCode::Char(' '))).await.unwrap();
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
        sleep(Duration::from_secs(4)).await;
        key_tx.send(press(KeyCode::Char(' '))).await.unwrap();
        sleep(Duration::from_secs(5)).await;
        key_tx.send(press(KeyCode::Char(' '))).await.unwrap();
        sleep(Duration::from_secs(60)).await;
        key_tx.send(press(KeyCode::Char(' '))).await.unwrap();
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
    });

    let outcome = run_sit(
        &setup,
        link,
        key_rx,
        &mut NullView,
        &SilentBell,
        &mut Diagnostics::none(),
    )
    .await
    .unwrap();
    strap.await.unwrap();

    assert!(matches!(outcome, SitOutcome::Saved { .. }), "{outcome:?}");
    let kept = read_marks(&marks).unwrap();
    assert!(
        kept.len() == 2 && (kept[0] - 4.0).abs() < 0.2 && (kept[1] - 9.0).abs() < 0.2,
        "{kept:?}"
    );
}

#[derive(Default)]
struct RevealCounter {
    frames: usize,
}

impl SitView for RevealCounter {
    fn render(&mut self, _frame: &Frame<'_>) -> anyhow::Result<()> {
        Ok(())
    }

    fn render_reveal(&mut self, _reveal: &RevealFrame<'_>) -> anyhow::Result<()> {
        self.frames += 1;
        Ok(())
    }

    fn render_note(&mut self, _seal: Option<&Seal>, _text: &str) -> anyhow::Result<()> {
        Ok(())
    }
}

#[tokio::test(start_paused = true)]
async fn space_during_the_reveal_doesnt_cut_it_short_while_marking() {
    let dir = tempdir().unwrap();
    let (strap_tx, strap_rx) = mpsc::channel(64);
    let (command_tx, mut command_rx) = mpsc::channel(8);
    let (key_tx, key_rx) = mpsc::channel(8);
    let link = DeviceLink {
        info: DeviceInfo {
            name: "Polar H10 A1B2C3D4".into(),
            has_pmd: true,
            firmware: None,
        },
        events: strap_rx,
        commands: command_tx,
    };
    let setup = SitSetup {
        id: "marked-sit".into(),
        settings: settings(Some(1)),
        journal_dir: dir.path().join("journal"),
        clock: fixed_clock,
        motion: Motion::Full,
        marks: Some(dir.path().join("marks").join("marked-sit.jsonl")),
        inhale: None,
    };

    let strap = tokio::spawn(async move {
        for _ in 0..3 {
            strap_tx
                .send(DeviceEvent::HeartRate(hr_packet()))
                .await
                .unwrap();
            sleep(Duration::from_secs(1)).await;
        }
        assert_eq!(command_rx.recv().await.unwrap(), start_ecg_command());
        strap_tx
            .send(DeviceEvent::PmdControl(vec![0xF0, 0x02, 0x00, 0x00, 0x00]))
            .await
            .unwrap();
        assert_eq!(command_rx.recv().await.unwrap(), start_acc_command());
        strap_tx
            .send(DeviceEvent::PmdControl(vec![0xF0, 0x02, 0x02, 0x00, 0x00]))
            .await
            .unwrap();
        sleep(Duration::from_millis(200)).await;
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
        sleep(Duration::from_millis(60_500)).await;
        key_tx.send(press(KeyCode::Char(' '))).await.unwrap();
        sleep(Duration::from_secs(60)).await;
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
    });

    let mut view = RevealCounter::default();
    let outcome = run_sit(
        &setup,
        link,
        key_rx,
        &mut view,
        &SilentBell,
        &mut Diagnostics::none(),
    )
    .await
    .unwrap();
    strap.await.unwrap();

    assert!(
        matches!(outcome, SitOutcome::Saved { .. }) && view.frames > 50,
        "{outcome:?}, {} reveal frames",
        view.frames
    );
}

#[tokio::test(start_paused = true)]
async fn a_sit_records_the_in_breath_it_was_given() {
    let dir = tempdir().unwrap();
    let (strap_tx, strap_rx) = mpsc::channel(64);
    let (command_tx, _command_rx) = mpsc::channel(8);
    let (key_tx, key_rx) = mpsc::channel(8);
    let link = DeviceLink {
        info: DeviceInfo {
            name: "TICKR".into(),
            has_pmd: false,
            firmware: None,
        },
        events: strap_rx,
        commands: command_tx,
    };
    let setup = SitSetup {
        id: "taught".into(),
        settings: settings(Some(1)),
        journal_dir: dir.path().join("journal"),
        clock: fixed_clock,
        motion: Motion::Full,
        marks: None,
        inhale: Some([0.0, -0.6, -0.8]),
    };
    let strap = tokio::spawn(async move {
        for _ in 0..3 {
            strap_tx
                .send(DeviceEvent::HeartRate(hr_packet()))
                .await
                .unwrap();
            sleep(Duration::from_secs(1)).await;
        }
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
        sleep(Duration::from_secs(70)).await;
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
        strap_tx
    });

    let outcome = run_sit(
        &setup,
        link,
        key_rx,
        &mut NullView,
        &SilentBell,
        &mut Diagnostics::none(),
    )
    .await
    .unwrap();
    drop(strap.await.unwrap());
    let SitOutcome::Saved {
        journal,
        ended_at,
        note,
    } = outcome
    else {
        panic!("expected a saved sit, got {outcome:?}");
    };
    let saved = store::finalize(&journal, &dir.path().join("sits"), Some(ended_at), note).unwrap();
    let session = Session::from_json(&std::fs::read(&saved).unwrap()).unwrap();
    assert_eq!(session.inhale, Some([0.0, -0.6, -0.8]));
}
