use std::time::Duration;

use crossterm::event::{KeyCode, KeyEvent, KeyModifiers};
use pulse::bell::SilentBell;
use pulse::cli::{BellMode, Scene};
use pulse::config::SitSettings;
use pulse::diagnostics::Diagnostics;
use pulse::simulated::{self, SIMULATED_NAME};
use pulse::sit::{NullView, SitOutcome, SitSetup, run_sit};
use pulse::store;
use pulse_core::scene::Motion;
use pulse_core::session::{EventKind, Session};
use tempfile::tempdir;
use tokio::sync::mpsc;
use tokio::time::sleep;

fn press(code: KeyCode) -> KeyEvent {
    KeyEvent::new(code, KeyModifiers::NONE)
}

fn fixed_clock() -> String {
    "2026-12-16T07:30:00-08:00".to_string()
}

#[tokio::test(start_paused = true)]
async fn a_simulated_strap_records_a_full_sit() {
    let dir = tempdir().unwrap();
    let (key_tx, key_rx) = mpsc::channel(8);
    let setup = SitSetup {
        id: "simulated".into(),
        settings: SitSettings {
            practice: "breath".into(),
            minutes: Some(1),
            scene: Scene::Darkroom,
            bell: BellMode::Off,
            dot: true,
        },
        journal_dir: dir.path().join("journal"),
        clock: fixed_clock,
        motion: Motion::Full,
        marks: None,
        inhale: None,
    };
    let keys = tokio::spawn(async move {
        sleep(Duration::from_secs(6)).await;
        key_tx.send(press(KeyCode::Enter)).await.unwrap();
        sleep(Duration::from_secs(70)).await;
        key_tx.send(press(KeyCode::Esc)).await.unwrap();
    });

    let mut diag = Diagnostics::none();
    let outcome = run_sit(
        &setup,
        simulated::connect(7),
        key_rx,
        &mut NullView,
        &SilentBell,
        &mut diag,
    )
    .await
    .unwrap();
    keys.await.unwrap();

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
    assert_eq!(session.device.model, SIMULATED_NAME);
    assert!(
        (55..=65).contains(&session.streams.heart_rate.len()),
        "{} heart rate samples in a 1-minute sit",
        session.streams.heart_rate.len()
    );
    let ecg_samples: usize = session
        .streams
        .ecg
        .as_ref()
        .unwrap()
        .frames
        .iter()
        .map(|f| f.samples.len())
        .sum();
    assert!(
        (7_500..=7_900).contains(&ecg_samples),
        "{ecg_samples} ECG samples"
    );
    let acc_values: usize = session
        .streams
        .accelerometer
        .as_ref()
        .unwrap()
        .frames
        .iter()
        .map(|f| f.xyz.len())
        .sum();
    assert!(
        (8_800..=9_200).contains(&acc_values),
        "{acc_values} accelerometer values"
    );
    let kinds: Vec<EventKind> = session.events.iter().map(|e| e.kind).collect();
    assert_eq!(kinds, vec![EventKind::Bell, EventKind::ClosingBell]);
    assert!(diag.summary().is_empty(), "problems: {:?}", diag.summary());
}
