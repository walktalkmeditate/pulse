use pulse_core::journal::Entry;
use pulse_core::pmd::{start_acc_command, start_ecg_command};
use pulse_core::session::{AccFrame, EcgFrame, Event, EventKind, HeartRateSample};
use pulse_core::sit::{Action, Input, Phase, SitConfig, SitEngine, StreamSet};

fn hr_packet(rr_1024: u16) -> Vec<u8> {
    let [lo, hi] = rr_1024.to_le_bytes();
    vec![0x16, 60, lo, hi]
}

fn no_contact_packet() -> Vec<u8> {
    vec![0x14, 60, 0x00, 0x04]
}

fn start_response(measurement: u8, status: u8) -> Vec<u8> {
    vec![0xF0, 0x02, measurement, status, 0x00]
}

fn pmd_frame(measurement: u8, device_time: u64, frame_type: u8, content: &[u8]) -> Vec<u8> {
    let mut bytes = vec![measurement];
    bytes.extend_from_slice(&device_time.to_le_bytes());
    bytes.push(frame_type);
    bytes.extend_from_slice(content);
    bytes
}

fn engine(minutes: Option<u32>, has_pmd: bool) -> SitEngine {
    SitEngine::new(SitConfig { minutes, has_pmd })
}

fn pass_signal_gate(engine: &mut SitEngine) -> Vec<Action> {
    let mut last = Vec::new();
    for second in 1..=3 {
        last = engine.handle(f64::from(second), Input::HeartRate(hr_packet(1024)));
    }
    last
}

fn arrive(engine: &mut SitEngine) {
    pass_signal_gate(engine);
    engine.handle(3.1, Input::PmdControl(start_response(0, 0)));
    engine.handle(3.2, Input::PmdControl(start_response(2, 0)));
}

fn sitting(minutes: Option<u32>) -> SitEngine {
    let mut e = engine(minutes, true);
    arrive(&mut e);
    e.handle(10.0, Input::Enter);
    e
}

fn records(actions: &[Action]) -> Vec<Entry> {
    actions
        .iter()
        .filter_map(|action| match action {
            Action::Record(entry) => Some(entry.clone()),
            _ => None,
        })
        .collect()
}

fn event(at: f64, kind: EventKind) -> Entry {
    Entry::Event(Event { at, kind })
}

#[test]
fn waits_for_three_good_packets_before_starting_streams() {
    let mut e = engine(None, true);
    e.handle(1.0, Input::HeartRate(hr_packet(1024)));
    e.handle(2.0, Input::HeartRate(hr_packet(1024)));
    assert_eq!(
        e.phase(),
        Phase::Listening {
            contact_hint: false
        }
    );
    let actions = e.handle(3.0, Input::HeartRate(hr_packet(1024)));
    assert!(actions.contains(&Action::SendPmd(start_ecg_command())));
    assert!(!actions.contains(&Action::SendPmd(start_acc_command())));
    assert_eq!(e.phase(), Phase::StartingStreams);
}

#[test]
fn a_packet_without_contact_resets_the_signal_gate() {
    let mut e = engine(None, true);
    let packets = [
        hr_packet(1024),
        hr_packet(1024),
        no_contact_packet(),
        hr_packet(1024),
        hr_packet(1024),
    ];
    for (i, packet) in packets.into_iter().enumerate() {
        e.handle(i as f64, Input::HeartRate(packet));
    }
    assert_eq!(
        e.phase(),
        Phase::Listening {
            contact_hint: false
        }
    );
}

#[test]
fn shows_a_contact_hint_after_fifteen_seconds_without_signal() {
    let mut e = engine(None, true);
    e.handle(14.9, Input::Tick);
    assert_eq!(
        e.phase(),
        Phase::Listening {
            contact_hint: false
        }
    );
    e.handle(15.0, Input::Tick);
    assert_eq!(e.phase(), Phase::Listening { contact_hint: true });
}

#[test]
fn starts_the_accelerometer_after_ecg_is_accepted() {
    let mut e = engine(None, true);
    pass_signal_gate(&mut e);
    let actions = e.handle(3.1, Input::PmdControl(start_response(0, 0)));
    assert_eq!(actions, vec![Action::SendPmd(start_acc_command())]);
    e.handle(3.2, Input::PmdControl(start_response(2, 0)));
    assert_eq!(
        e.phase(),
        Phase::Arrival {
            streams: StreamSet::BOTH
        }
    );
}

#[test]
fn counts_an_already_running_stream_as_available() {
    let mut e = engine(None, true);
    pass_signal_gate(&mut e);
    e.handle(3.1, Input::PmdControl(start_response(0, 6)));
    e.handle(3.2, Input::PmdControl(start_response(2, 6)));
    assert_eq!(
        e.phase(),
        Phase::Arrival {
            streams: StreamSet::BOTH
        }
    );
}

#[test]
fn offers_what_is_available_when_a_stream_is_refused() {
    let mut e = engine(None, true);
    pass_signal_gate(&mut e);
    e.handle(3.1, Input::PmdControl(start_response(0, 0)));
    let actions = e.handle(3.2, Input::PmdControl(start_response(2, 3)));
    assert!(matches!(actions.as_slice(), [Action::Log(_)]));
    let ecg_only = StreamSet {
        ecg: true,
        acc: false,
    };
    assert_eq!(
        e.phase(),
        Phase::StreamsUnavailable {
            available: ecg_only
        }
    );
    e.handle(4.0, Input::Enter);
    assert_eq!(e.phase(), Phase::Arrival { streams: ecg_only });
}

#[test]
fn treats_a_silent_strap_as_streams_unavailable() {
    let mut e = engine(None, true);
    pass_signal_gate(&mut e);
    e.handle(7.9, Input::Tick);
    assert_eq!(e.phase(), Phase::StartingStreams);
    e.handle(8.0, Input::Tick);
    assert_eq!(
        e.phase(),
        Phase::StreamsUnavailable {
            available: StreamSet::NONE
        }
    );
}

#[test]
fn straps_without_pmd_go_straight_to_arrival() {
    let mut e = engine(None, false);
    let actions = pass_signal_gate(&mut e);
    assert!(!actions.iter().any(|a| matches!(a, Action::SendPmd(_))));
    assert_eq!(
        e.phase(),
        Phase::Arrival {
            streams: StreamSet::NONE
        }
    );
}

#[test]
fn enter_begins_the_sit_with_a_bell_at_zero() {
    let mut e = engine(None, true);
    arrive(&mut e);
    let actions = e.handle(10.0, Input::Enter);
    assert_eq!(
        actions,
        vec![
            Action::Begin {
                streams: StreamSet::BOTH
            },
            Action::OpeningBell,
            Action::Record(event(0.0, EventKind::Bell)),
        ]
    );
    assert_eq!(e.elapsed(12.5), Some(2.5));
}

#[test]
fn nothing_is_recorded_before_the_sit_begins() {
    let mut e = engine(None, true);
    arrive(&mut e);
    let actions = e.handle(5.0, Input::HeartRate(hr_packet(1024)));
    assert_eq!(actions, vec![Action::Beats(vec![1000.0])]);
}

#[test]
fn records_heart_rate_relative_to_the_opening_bell() {
    let mut e = sitting(None);
    let actions = e.handle(12.5, Input::HeartRate(hr_packet(1024)));
    assert_eq!(
        records(&actions),
        vec![Entry::HeartRate(HeartRateSample {
            at: 2.5,
            bpm: 60,
            rr_ms: vec![1000.0],
            contact: Some(true),
        })]
    );
}

#[test]
fn records_ecg_and_accelerometer_frames_with_device_time() {
    let mut e = sitting(None);
    let ecg = e.handle(
        11.0,
        Input::PmdData(pmd_frame(0x00, 500, 0x00, &[0x10, 0x00, 0x00])),
    );
    let acc = e.handle(
        11.5,
        Input::PmdData(pmd_frame(0x02, 600, 0x01, &[1, 0, 2, 0, 3, 0])),
    );
    assert_eq!(
        records(&ecg),
        vec![Entry::Ecg(EcgFrame {
            device_time: 500,
            at: 1.0,
            samples: vec![16]
        })]
    );
    assert_eq!(
        records(&acc),
        vec![Entry::Acc(AccFrame {
            device_time: 600,
            at: 1.5,
            xyz: vec![1, 2, 3]
        })]
    );
}

#[test]
fn drops_frames_for_streams_that_did_not_start() {
    let mut e = engine(None, true);
    pass_signal_gate(&mut e);
    e.handle(3.1, Input::PmdControl(start_response(0, 0)));
    e.handle(3.2, Input::PmdControl(start_response(2, 3)));
    e.handle(4.0, Input::Enter);
    e.handle(5.0, Input::Enter);
    let actions = e.handle(
        6.0,
        Input::PmdData(pmd_frame(0x02, 600, 0x01, &[1, 0, 2, 0, 3, 0])),
    );
    assert!(records(&actions).is_empty());
}

#[test]
fn records_contact_lost_and_restored() {
    let mut e = sitting(None);
    e.handle(11.0, Input::HeartRate(hr_packet(1024)));
    let lost = e.handle(12.0, Input::HeartRate(no_contact_packet()));
    let restored = e.handle(13.0, Input::HeartRate(hr_packet(1024)));
    assert_eq!(records(&lost)[0], event(2.0, EventKind::ContactLost));
    assert_eq!(
        records(&restored)[0],
        event(3.0, EventKind::ContactRestored)
    );
}

#[test]
fn records_a_disconnect_and_restarts_streams_after_reconnecting() {
    let mut e = sitting(None);
    assert_eq!(
        records(&e.handle(20.0, Input::Disconnected)),
        vec![event(10.0, EventKind::Disconnected)]
    );
    assert_eq!(
        e.handle(25.0, Input::Reconnected),
        vec![
            Action::Record(event(15.0, EventKind::Reconnected)),
            Action::SendPmd(start_ecg_command()),
        ]
    );
    assert_eq!(
        e.handle(25.5, Input::PmdControl(start_response(0, 0))),
        vec![Action::SendPmd(start_acc_command())]
    );
}

#[test]
fn the_timer_rings_the_closing_bell_and_finishes() {
    let mut e = sitting(Some(1));
    assert!(e.handle(69.9, Input::Tick).is_empty());
    assert_eq!(
        e.handle(70.0, Input::Tick),
        vec![
            Action::ClosingBell,
            Action::Record(event(60.0, EventKind::ClosingBell)),
            Action::Finished { ended_early: false },
        ]
    );
    assert_eq!(e.phase(), Phase::Done);
}

#[test]
fn the_timer_still_ends_the_sit_when_the_strap_never_comes_back() {
    let mut e = sitting(Some(1));
    e.handle(20.0, Input::Disconnected);
    assert!(
        e.handle(70.0, Input::Tick)
            .contains(&Action::Finished { ended_early: false })
    );
}

#[test]
fn an_open_ended_sit_never_times_out() {
    let mut e = sitting(None);
    assert!(e.handle(10_000.0, Input::Tick).is_empty());
    assert!(matches!(e.phase(), Phase::Sitting { .. }));
}

#[test]
fn quitting_while_sitting_ends_early_and_keeps_the_sit() {
    let mut e = sitting(None);
    let actions = e.handle(10.5, Input::Quit);
    assert_eq!(records(&actions), vec![event(0.5, EventKind::EndedEarly)]);
    assert!(actions.contains(&Action::Finished { ended_early: true }));
    assert_eq!(e.phase(), Phase::Done);
}

#[test]
fn quitting_before_the_sit_begins_records_nothing() {
    let mut e = engine(None, true);
    arrive(&mut e);
    assert_eq!(e.handle(5.0, Input::Quit), vec![Action::Quit]);
    assert_eq!(e.phase(), Phase::Done);
}

#[test]
fn malformed_packets_are_logged_not_fatal() {
    let mut e = sitting(None);
    let actions = e.handle(11.0, Input::HeartRate(vec![]));
    assert!(matches!(actions.as_slice(), [Action::Log(_)]));
    assert!(matches!(e.phase(), Phase::Sitting { .. }));
}
