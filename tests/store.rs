use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

use pulse::journal::{JournalWriter, read, unfinished};
use pulse::store::{end_from_entries, finalize, rewrite};
use pulse_core::journal::{Entry, Header};
use pulse_core::session::{Device, Event, EventKind, HeartRateSample, Session};
use tempfile::tempdir;

fn header(id: &str) -> Header {
    Header {
        id: id.into(),
        started_at: "2026-12-16T07:30:00-08:00".into(),
        practice: "Body Scan".into(),
        scene: "darkroom".into(),
        recorded_by: "pulse test".into(),
        device: Device::from_advertised_name("Polar H10 A1B2C3D4", None),
        ecg: false,
        accelerometer: false,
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

fn event(at: f64, kind: EventKind) -> Entry {
    Entry::Event(Event { at, kind })
}

fn write_journal(dir: &Path, id: &str, entries: &[Entry]) -> PathBuf {
    let mut journal = JournalWriter::create(dir, &header(id)).unwrap();
    for entry in entries {
        journal.append(entry).unwrap();
    }
    journal.flush().unwrap();
    journal.path().to_path_buf()
}

#[test]
fn finalize_turns_a_journal_into_a_session_file_and_removes_the_journal() {
    let dir = tempdir().unwrap();
    let journal = write_journal(
        &dir.path().join("journal"),
        "a",
        &[event(0.0, EventKind::Bell), beat(1.0), beat(2.0)],
    );
    let saved = finalize(
        &journal,
        &dir.path().join("sits"),
        Some("2026-12-16T07:50:00-08:00".into()),
        Some("  calm ".into()),
    )
    .unwrap();
    assert_eq!(
        saved.file_name().unwrap(),
        "2026-12-16_0730_body-scan.pulse.json"
    );
    let session = Session::from_json(&fs::read(&saved).unwrap()).unwrap();
    assert_eq!(session.streams.heart_rate.len(), 2);
    assert_eq!(session.note.as_deref(), Some("calm"));
    assert_eq!(session.ended_at, "2026-12-16T07:50:00-08:00");
    assert!(!journal.exists());
}

#[test]
fn finalize_handles_a_sit_with_no_heartbeats() {
    let dir = tempdir().unwrap();
    let journal = write_journal(
        &dir.path().join("journal"),
        "a",
        &[
            event(0.0, EventKind::Bell),
            event(0.5, EventKind::EndedEarly),
        ],
    );
    let saved = finalize(
        &journal,
        &dir.path().join("sits"),
        Some("2026-12-16T07:30:01-08:00".into()),
        None,
    )
    .unwrap();
    let session = Session::from_json(&fs::read(&saved).unwrap()).unwrap();
    assert!(session.streams.heart_rate.is_empty());
    assert_eq!(session.events.len(), 2);
}

#[test]
fn a_second_sit_in_the_same_minute_gets_its_own_file() {
    let dir = tempdir().unwrap();
    let sits = dir.path().join("sits");
    let first = finalize(
        &write_journal(&dir.path().join("journal"), "a", &[]),
        &sits,
        Some("end".into()),
        None,
    )
    .unwrap();
    let second = finalize(
        &write_journal(&dir.path().join("journal"), "b", &[]),
        &sits,
        Some("end".into()),
        None,
    )
    .unwrap();
    assert_eq!(
        first.file_name().unwrap(),
        "2026-12-16_0730_body-scan.pulse.json"
    );
    assert_eq!(
        second.file_name().unwrap(),
        "2026-12-16_0730_body-scan-2.pulse.json"
    );
}

#[test]
fn recovery_dates_the_end_from_the_last_entry() {
    assert_eq!(
        end_from_entries("2026-12-16T07:30:00-08:00", &[beat(1.0), beat(754.4)]).unwrap(),
        "2026-12-16T07:42:34-08:00"
    );
}

#[test]
fn finalize_without_an_end_time_uses_the_journal() {
    let dir = tempdir().unwrap();
    let journal = write_journal(&dir.path().join("journal"), "a", &[beat(1.0), beat(2.0)]);
    let saved = finalize(&journal, &dir.path().join("sits"), None, None).unwrap();
    let session = Session::from_json(&fs::read(&saved).unwrap()).unwrap();
    assert_eq!(session.ended_at, "2026-12-16T07:30:02-08:00");
}

#[test]
fn reading_a_journal_survives_a_crash_mid_line() {
    let dir = tempdir().unwrap();
    let journal = write_journal(dir.path(), "a", &[beat(1.0), beat(2.0)]);
    let mut file = OpenOptions::new().append(true).open(&journal).unwrap();
    file.write_all(br#"{"kind":"heartRate","at":3.0,"bp"#)
        .unwrap();
    let (_, entries) = read(&journal).unwrap();
    assert_eq!(entries.len(), 2);
}

#[test]
fn reading_a_garbage_journal_names_the_file() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("x.jsonl");
    fs::write(&path, "not json\n").unwrap();
    let err = read(&path).unwrap_err();
    assert!(format!("{err:#}").contains("x.jsonl"));
}

#[test]
fn unfinished_lists_only_journals() {
    let dir = tempdir().unwrap();
    fs::write(dir.path().join("a.jsonl"), "").unwrap();
    fs::write(dir.path().join("b.txt"), "").unwrap();
    assert_eq!(
        unfinished(dir.path()).unwrap(),
        vec![dir.path().join("a.jsonl")]
    );
    assert!(unfinished(&dir.path().join("missing")).unwrap().is_empty());
}

#[test]
fn finalize_keeps_the_in_breath_the_sit_was_recorded_with() {
    let dir = tempdir().unwrap();
    let header = Header {
        inhale: Some([0.0, -0.6, -0.8]),
        ..header("taught")
    };
    let mut journal = JournalWriter::create(&dir.path().join("journal"), &header).unwrap();
    journal.append(&beat(1.0)).unwrap();
    journal.flush().unwrap();
    let saved = finalize(
        journal.path(),
        &dir.path().join("sits"),
        Some("2026-12-16T07:50:00-08:00".into()),
        None,
    )
    .unwrap();
    let session = Session::from_json(&fs::read(&saved).unwrap()).unwrap();
    assert_eq!(session.inhale, Some([0.0, -0.6, -0.8]));
}

#[test]
fn a_rewrite_that_fails_leaves_no_temporary_file() {
    let dir = tempdir().unwrap();
    let target = dir.path().join("2026-12-16_0730_body-scan.pulse.json");
    fs::create_dir(&target).unwrap();
    fs::write(target.join("inside"), b"x").unwrap();

    assert!(rewrite(&target, b"{}").is_err());

    let names: Vec<_> = fs::read_dir(dir.path())
        .unwrap()
        .map(|entry| entry.unwrap().file_name())
        .collect();
    assert_eq!(names, vec![target.file_name().unwrap().to_owned()]);
}
