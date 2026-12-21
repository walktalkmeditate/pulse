use std::collections::VecDeque;

use pulse_core::analysis::analyze;
use pulse_core::journal::{Entry, assemble, parse_journal};
use pulse_core::live::{LiveAction, LiveSetup, LiveSit};
use pulse_core::scene::{BellStrike, Motion, Reveal, SceneKind};
use pulse_core::seal::{Seal, SealInput};
use pulse_core::session::{Device, EventKind};
use pulse_core::sim::{SimPacket, Simulator};
use pulse_core::sit::{Input, Phase};

const STEP: f64 = 0.05;

fn setup(minutes: Option<u32>, scene: SceneKind, has_pmd: bool) -> LiveSetup {
    LiveSetup {
        id: "live-test".to_string(),
        practice: "zazen".to_string(),
        minutes,
        scene,
        has_pmd,
        recorded_by: "pulse 0.1.0 (web)".to_string(),
        device: Device::from_advertised_name("Polar H10 A1B2C3D4", Some("3.1.1".to_string())),
    }
}

/// The local time `now` seconds after 06:40, as the page passes it.
fn wall(now: f64) -> String {
    let secs = now as u64;
    format!("2026-12-17T06:{:02}:{:02}+09:00", 40 + secs / 60, secs % 60)
}

/// A sit played against the simulator, beginning at arrival, until `until`
/// or its end, with `events` fed in at their times.
struct Played {
    sit: LiveSit,
    actions: Vec<(f64, LiveAction)>,
    now: f64,
    brightest: f32,
}

impl Played {
    fn journal(&self) -> String {
        self.actions
            .iter()
            .filter_map(|(_, action)| match action {
                LiveAction::Journal(line) => Some(line.as_str()),
                _ => None,
            })
            .collect::<Vec<_>>()
            .join("\n")
    }

    fn when(&self, wanted: impl Fn(&LiveAction) -> bool) -> Option<f64> {
        self.actions
            .iter()
            .find(|(_, action)| wanted(action))
            .map(|(at, _)| *at)
    }

    fn seal(&self) -> Seal {
        let (header, entries) = parse_journal(&self.journal()).unwrap();
        let session = assemble(header, entries, wall(self.now), None);
        Seal::build(&SealInput::from_analysis(&session, &analyze(&session)))
    }
}

fn play(setup: LiveSetup, until: f64, events: &[(f64, Input)]) -> Played {
    let mut sit = LiveSit::new(setup);
    let mut sim = Simulator::new(7);
    let mut actions = Vec::new();
    let mut pending: VecDeque<(f64, Input)> = events.iter().cloned().collect();
    let mut now = 0.0;
    let mut begun = false;
    let mut brightest: f32 = 0.0;
    while now <= until && sit.phase() != Phase::Done {
        let mut inputs: Vec<Input> = sim
            .advance(now)
            .into_iter()
            .map(|(_, packet)| match packet {
                SimPacket::HeartRate(bytes) => Input::HeartRate(bytes),
                SimPacket::PmdData(bytes) => Input::PmdData(bytes),
            })
            .collect();
        while pending.front().is_some_and(|(at, _)| *at <= now) {
            inputs.push(pending.pop_front().unwrap().1);
        }
        if !begun && matches!(sit.phase(), Phase::Arrival { .. }) {
            inputs.push(Input::Enter);
            begun = true;
        }
        inputs.push(Input::Tick);
        let mut queue: VecDeque<Input> = inputs.into();
        while let Some(input) = queue.pop_front() {
            for action in sit.handle(now, &wall(now), input) {
                if let LiveAction::Send(command) = &action {
                    queue.push_back(Input::PmdControl(sim.answer(command)));
                }
                actions.push((now, action));
            }
        }
        brightest = brightest.max(sit.glow());
        now += STEP;
    }
    Played {
        sit,
        actions,
        now,
        brightest,
    }
}

fn event_kinds(journal: &str) -> Vec<EventKind> {
    let (_, entries) = parse_journal(journal).unwrap();
    entries
        .into_iter()
        .filter_map(|entry| match entry {
            Entry::Event(event) => Some(event.kind),
            _ => None,
        })
        .collect()
}

#[test]
fn a_timed_sit_journals_what_the_strap_sent() {
    let played = play(setup(Some(1), SceneKind::Corona, true), 200.0, &[]);
    let (header, entries) = parse_journal(&played.journal()).unwrap();
    assert_eq!(
        (
            header.practice.as_str(),
            header.scene.as_str(),
            header.recorded_by.as_str()
        ),
        ("zazen", "corona", "pulse 0.1.0 (web)")
    );
    assert_eq!(header.device.model, "Polar H10");
    assert!(header.ecg && header.accelerometer);
    let heart = entries
        .iter()
        .filter(|e| matches!(e, Entry::HeartRate(_)))
        .count();
    let motion: usize = entries
        .iter()
        .map(|e| match e {
            Entry::Acc(frame) => frame.xyz.len() / 3,
            _ => 0,
        })
        .sum();
    assert!(heart > 50, "{heart} heart-rate entries");
    assert!(
        motion > 2500,
        "{motion} accelerometer samples in a minute at 50 Hz"
    );
}

#[test]
fn the_sit_starts_at_the_wall_time_of_begin_and_ends_on_time_with_the_closing_bell() {
    let played = play(setup(Some(1), SceneKind::Corona, true), 200.0, &[]);
    let opened = played
        .when(|a| *a == LiveAction::Bell(BellStrike::Opening))
        .unwrap();
    let closed = played
        .when(|a| *a == LiveAction::Bell(BellStrike::Closing))
        .unwrap();
    let (header, _) = parse_journal(&played.journal()).unwrap();
    assert_eq!(header.started_at, wall(opened));
    assert!(
        (closed - opened - 60.0).abs() <= STEP * 1.5,
        "{opened} → {closed}"
    );
    assert!(played.actions.iter().any(|(at, a)| *a
        == LiveAction::Ended {
            ended_at: wall(*at),
            early: false,
        }));
    assert_eq!(played.sit.phase(), Phase::Done);
    assert!(event_kinds(&played.journal()).contains(&EventKind::ClosingBell));
}

#[test]
fn quitting_ends_the_sit_early_and_keeps_what_was_recorded() {
    let played = play(
        setup(None, SceneKind::Corona, true),
        200.0,
        &[(40.0, Input::Quit)],
    );
    assert!(
        played
            .actions
            .iter()
            .any(|(_, a)| matches!(a, LiveAction::Ended { early: true, .. }))
    );
    assert!(event_kinds(&played.journal()).contains(&EventKind::EndedEarly));
    assert!(played.now < 42.0);
}

#[test]
fn a_drop_and_a_return_are_journaled_and_the_streams_restarted() {
    let played = play(
        setup(None, SceneKind::Corona, true),
        40.0,
        &[(20.0, Input::Disconnected), (25.0, Input::Reconnected)],
    );
    let kinds = event_kinds(&played.journal());
    assert!(kinds.contains(&EventKind::Disconnected) && kinds.contains(&EventKind::Reconnected));
    assert!(
        played
            .actions
            .iter()
            .any(|(at, a)| *at >= 25.0 && matches!(a, LiveAction::Send(_)))
    );
}

#[test]
fn a_strap_without_pmd_records_heartbeats_only() {
    let played = play(setup(Some(1), SceneKind::Corona, false), 200.0, &[]);
    let (header, entries) = parse_journal(&played.journal()).unwrap();
    assert!(!header.ecg && !header.accelerometer);
    assert!(
        !entries
            .iter()
            .any(|e| matches!(e, Entry::Acc(_) | Entry::Ecg(_)))
    );
    assert!(
        !played
            .actions
            .iter()
            .any(|(_, a)| matches!(a, LiveAction::Send(_)))
    );
}

#[test]
fn the_corona_waits_as_a_faint_circle_then_moves_with_the_sit() {
    let waiting = LiveSit::new(setup(None, SceneKind::Corona, true));
    let played = play(setup(None, SceneKind::Corona, true), 30.0, &[]);
    assert_eq!(waiting.frame(0.0, Motion::Full).shapes.len(), 1);
    assert!(played.sit.frame(played.now, Motion::Full).shapes.len() > 20);
    assert!(played.sit.elapsed(played.now).unwrap() > 20.0);
}

#[test]
fn the_darkroom_draws_nothing_live_but_its_dot_glows_with_the_beats() {
    let played = play(setup(None, SceneKind::Darkroom, true), 30.0, &[]);
    assert!(played.sit.frame(played.now, Motion::Full).shapes.is_empty());
    assert!(played.brightest > 0.5, "{}", played.brightest);
}

#[test]
fn the_reveal_plays_from_the_sit_into_its_seal() {
    let played = play(setup(Some(1), SceneKind::Corona, true), 200.0, &[]);
    let seal = played.seal();
    let secs = played.sit.reveal_secs(Motion::Full);
    let Reveal::Drawing(start) = played.sit.reveal(&seal, 0.0, Motion::Full) else {
        panic!("the corona's reveal is a drawing");
    };
    let Reveal::Drawing(end) = played.sit.reveal(&seal, secs, Motion::Full) else {
        panic!("the corona's reveal is a drawing");
    };
    assert!(secs > 0.0);
    assert!(!start.shapes.is_empty());
    assert_eq!(end, seal.drawing());
}
