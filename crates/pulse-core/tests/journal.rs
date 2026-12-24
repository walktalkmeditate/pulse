use pulse_core::journal::{Entry, Header, JournalError, assemble, last_at, parse_journal};
use pulse_core::session::{
    AccFrame, Device, EcgFrame, Event, EventKind, FORMAT, HeartRateSample, VERSION,
};

fn header(ecg: bool, accelerometer: bool) -> Header {
    Header {
        id: "sit-1".into(),
        started_at: "2026-12-16T07:30:00-08:00".into(),
        practice: "metta".into(),
        scene: "darkroom".into(),
        recorded_by: "pulse 0.1.0 (cli)".into(),
        device: Device::from_advertised_name("Polar H10 A1B2C3D4", None),
        ecg,
        accelerometer,
        inhale: None,
    }
}

fn beat(at: f64) -> Entry {
    Entry::HeartRate(HeartRateSample {
        at,
        bpm: 60,
        rr_ms: vec![1000.0],
        contact: Some(true),
    })
}

fn ecg(at: f64) -> Entry {
    Entry::Ecg(EcgFrame {
        device_time: 1,
        at,
        samples: vec![1, 2],
    })
}

fn acc(at: f64) -> Entry {
    Entry::Acc(AccFrame {
        device_time: 2,
        at,
        xyz: vec![1, 2, 3],
    })
}

fn event(at: f64, kind: EventKind) -> Entry {
    Entry::Event(Event { at, kind })
}

fn journal_text(header: &Header, entries: &[Entry]) -> String {
    let mut text = serde_json::to_string(header).unwrap() + "\n";
    for entry in entries {
        text += &(serde_json::to_string(entry).unwrap() + "\n");
    }
    text
}

#[test]
fn entries_carry_a_kind_tag() {
    assert_eq!(
        serde_json::to_value(beat(1.5)).unwrap(),
        serde_json::json!({"kind": "heartRate", "at": 1.5, "bpm": 60, "rrMs": [1000.0], "contact": true})
    );
    assert_eq!(
        serde_json::to_value(event(0.0, EventKind::Bell)).unwrap(),
        serde_json::json!({"kind": "event", "at": 0.0, "type": "bell"})
    );
}

#[test]
fn assemble_routes_entries_into_streams_in_order() {
    let session = assemble(
        header(true, true),
        vec![
            event(0.0, EventKind::Bell),
            beat(1.0),
            ecg(1.1),
            acc(1.2),
            beat(2.0),
        ],
        "2026-12-16T07:50:00-08:00".into(),
        None,
    );
    assert_eq!(session.format, FORMAT);
    assert_eq!(session.version, VERSION);
    assert_eq!(session.ended_at, "2026-12-16T07:50:00-08:00");
    assert_eq!(session.streams.heart_rate.len(), 2);
    assert_eq!(session.streams.heart_rate[1].at, 2.0);
    let ecg_stream = session.streams.ecg.unwrap();
    assert_eq!(
        (
            ecg_stream.rate_hz,
            ecg_stream.unit.as_str(),
            ecg_stream.frames.len()
        ),
        (130, "uV", 1)
    );
    let acc_stream = session.streams.accelerometer.unwrap();
    assert_eq!(
        (
            acc_stream.rate_hz,
            acc_stream.range_g,
            acc_stream.frames.len()
        ),
        (50, 2, 1)
    );
    assert_eq!(session.events.len(), 1);
}

#[test]
fn assemble_leaves_out_streams_that_never_started() {
    let session = assemble(
        header(false, false),
        vec![beat(1.0), ecg(1.1), acc(1.2)],
        "end".into(),
        None,
    );
    assert!(session.streams.ecg.is_none());
    assert!(session.streams.accelerometer.is_none());
    assert_eq!(session.streams.heart_rate.len(), 1);
}

#[test]
fn assemble_trims_the_note_and_drops_a_blank_one() {
    let kept = assemble(
        header(false, false),
        vec![],
        "end".into(),
        Some("  calm \n".into()),
    );
    assert_eq!(kept.note.as_deref(), Some("calm"));
    let blank = assemble(
        header(false, false),
        vec![],
        "end".into(),
        Some("   ".into()),
    );
    assert_eq!(blank.note, None);
}

#[test]
fn last_at_is_the_latest_entry_time() {
    assert_eq!(
        last_at(&[beat(1.0), event(9.5, EventKind::EndedEarly), beat(3.0)]),
        9.5
    );
    assert_eq!(last_at(&[]), 0.0);
}

#[test]
fn parses_a_journal_back_into_header_and_entries() {
    let entries = vec![event(0.0, EventKind::Bell), beat(1.0), ecg(1.1)];
    let (parsed_header, parsed_entries) =
        parse_journal(&journal_text(&header(true, false), &entries)).unwrap();
    assert_eq!(parsed_header, header(true, false));
    assert_eq!(parsed_entries, entries);
}

#[test]
fn ignores_a_last_line_cut_off_by_a_crash() {
    let text =
        journal_text(&header(false, false), &[beat(1.0)]) + r#"{"kind":"heartRate","at":2.0,"bp"#;
    let (_, entries) = parse_journal(&text).unwrap();
    assert_eq!(entries, vec![beat(1.0)]);
}

#[test]
fn reports_a_corrupt_line_in_the_middle_with_its_number() {
    let text = journal_text(&header(false, false), &[beat(1.0)])
        + "garbage\n"
        + &serde_json::to_string(&beat(2.0)).unwrap()
        + "\n";
    match parse_journal(&text) {
        Err(JournalError::BadEntry { line, .. }) => assert_eq!(line, 3),
        other => panic!("expected BadEntry, got {other:?}"),
    }
}

#[test]
fn an_empty_journal_is_an_error() {
    assert!(matches!(parse_journal(""), Err(JournalError::Empty)));
}

#[test]
fn a_journal_header_from_pulse_0_1_0_reads_without_a_direction() {
    let written_by_0_1_0 = serde_json::to_string(&header(true, true)).unwrap();
    assert!(!written_by_0_1_0.contains("inhale"));
    let read: Header = serde_json::from_str(&written_by_0_1_0).unwrap();
    assert_eq!(read.inhale, None);
}
