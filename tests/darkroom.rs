use crossterm::style::Color;
use pulse::darkroom::{caption, dot_color, place};
use std::sync::LazyLock;

use pulse::sit::Frame;
use pulse_core::scene::{Motion, SceneKind, SceneState};
use pulse_core::seal::SealInput;
use pulse_core::sit::{Phase, StreamSet};

static SCENE: LazyLock<SceneState> =
    LazyLock::new(|| SceneState::new(SceneKind::Darkroom, SealInput::default()));

fn frame(phase: Phase) -> Frame<'static> {
    Frame {
        phase,
        practice: "metta",
        minutes: Some(20),
        elapsed: None,
        show_time: false,
        glow: 0.0,
        dot: true,
        scene: &SCENE,
        scene_now: 0.0,
        motion: Motion::Full,
        marking: false,
    }
}

#[test]
fn listening_says_so_and_adds_a_hint_when_contact_is_missing() {
    assert_eq!(
        caption(&frame(Phase::Listening {
            contact_hint: false
        })),
        vec!["listening for your heart…"]
    );
    let hinted = caption(&frame(Phase::Listening { contact_hint: true }));
    assert_eq!(hinted.len(), 2);
    assert!(hinted[1].contains("wet the strap"));
}

#[test]
fn starting_streams_says_the_sensors_are_waking() {
    assert_eq!(
        caption(&frame(Phase::StartingStreams)),
        vec!["waking the strap's sensors…"]
    );
}

#[test]
fn unavailable_streams_name_what_is_missing() {
    let none = caption(&frame(Phase::StreamsUnavailable {
        available: StreamSet::NONE,
    }));
    assert_eq!(none[0], "the strap didn't start ECG or breath sensing.");
    let ecg_only = caption(&frame(Phase::StreamsUnavailable {
        available: StreamSet {
            ecg: true,
            acc: false,
        },
    }));
    assert_eq!(ecg_only[0], "the strap didn't start breath sensing.");
    assert!(ecg_only[1].contains("enter"));
}

#[test]
fn arrival_shows_practice_length_and_what_will_be_recorded() {
    assert_eq!(
        caption(&frame(Phase::Arrival {
            streams: StreamSet::BOTH
        })),
        vec!["metta · 20 min", "enter to begin · q to quit"]
    );
    let mut open_ended = frame(Phase::Arrival {
        streams: StreamSet::NONE,
    });
    open_ended.minutes = None;
    assert_eq!(
        caption(&open_ended)[0],
        "metta · open-ended · heartbeats only"
    );
}

#[test]
fn arrival_says_when_breaths_are_being_marked() {
    let mut marking = frame(Phase::Arrival {
        streams: StreamSet::BOTH,
    });
    marking.marking = true;
    assert_eq!(caption(&marking)[0], "metta · 20 min · marking breaths");
}

#[test]
fn the_sit_itself_shows_nothing_unless_asked_for_the_time() {
    let mut sitting = frame(Phase::Sitting {
        started: 0.0,
        streams: StreamSet::BOTH,
    });
    sitting.elapsed = Some(754.2);
    assert!(caption(&sitting).is_empty());
    sitting.show_time = true;
    assert_eq!(caption(&sitting), vec!["12:34"]);
    assert!(caption(&frame(Phase::Done)).is_empty());
}

#[test]
fn the_dot_sits_in_the_middle_with_captions_below() {
    let placement = place(20, 10, true, &["abcd".to_string()]);
    assert_eq!(placement.dot, Some((10, 4)));
    assert_eq!(placement.lines, vec![(8, 6, "abcd".to_string())]);
}

#[test]
fn placement_survives_tiny_terminals() {
    assert_eq!(place(0, 0, true, &["x".to_string()]).dot, None);
    let one = place(1, 1, true, &["listening…".to_string()]);
    assert_eq!(one.dot, Some((0, 0)));
    assert!(one.lines.is_empty());
    let narrow = place(10, 5, false, &["a much longer line than ten".to_string()]);
    assert_eq!(narrow.dot, None);
    assert_eq!(narrow.lines, vec![(0, 4, "a much lon".to_string())]);
}

#[test]
fn the_dot_brightens_with_the_glow_and_clamps() {
    assert_eq!(
        dot_color(0.0),
        Color::Rgb {
            r: 58,
            g: 51,
            b: 44
        }
    );
    assert_eq!(
        dot_color(1.0),
        Color::Rgb {
            r: 201,
            g: 183,
            b: 156
        }
    );
    assert_eq!(dot_color(7.0), dot_color(1.0));
}
