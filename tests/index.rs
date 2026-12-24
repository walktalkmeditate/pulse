use std::fs;
use std::path::{Path, PathBuf};

use pulse::index::{INDEX_FILE, Index, find_sit, pending, refresh};
use pulse::store;
use pulse_core::analysis::summary::ANALYSIS_VERSION;
use pulse_core::analysis::{analyze, session_duration};
use pulse_core::history::curve;
use pulse_core::seal::{Seal, SealInput};
use pulse_core::session::Session;
use pulse_core::sim::simulated_session;
use tempfile::tempdir;

fn save_sit(dir: &Path, seed: u64, started_at: &str) -> PathBuf {
    store::save(
        dir,
        &simulated_session(seed, 120.0, started_at, started_at, "breath"),
    )
    .unwrap()
}

fn read_index(dir: &Path) -> Index {
    serde_json::from_slice(&fs::read(dir.join(INDEX_FILE)).unwrap()).unwrap()
}

fn write_index(dir: &Path, index: &Index) {
    fs::write(dir.join(INDEX_FILE), serde_json::to_vec(index).unwrap()).unwrap();
}

#[test]
fn a_missing_folder_lists_nothing_and_writes_nothing() {
    let dir = tempdir().unwrap();
    let sits = dir.path().join("sits");
    let listing = refresh(&sits).unwrap();
    assert!(listing.entries.is_empty());
    assert!(!sits.exists());
}

#[test]
fn new_sits_are_analyzed_and_listed_newest_first() {
    let dir = tempdir().unwrap();
    save_sit(dir.path(), 1, "2026-12-15T07:30:00-08:00");
    save_sit(dir.path(), 2, "2026-12-16T07:30:00-08:00");
    let listing = refresh(dir.path()).unwrap();
    let files: Vec<&str> = listing.entries.iter().map(|e| e.file.as_str()).collect();
    assert_eq!(
        files,
        vec![
            "2026-12-16_0730_breath.pulse.json",
            "2026-12-15_0730_breath.pulse.json"
        ]
    );
    assert_eq!(read_index(dir.path()).sits.len(), 2);
}

#[test]
fn sits_are_listed_by_when_they_started_not_by_file_name() {
    let dir = tempdir().unwrap();
    let older = save_sit(dir.path(), 1, "2026-12-15T07:30:00-08:00");
    fs::rename(&older, dir.path().join("kyoto-retreat.pulse.json")).unwrap();
    save_sit(dir.path(), 2, "2026-12-16T07:30:00-08:00");
    let listing = refresh(dir.path()).unwrap();
    let files: Vec<&str> = listing.entries.iter().map(|e| e.file.as_str()).collect();
    assert_eq!(
        files,
        vec![
            "2026-12-16_0730_breath.pulse.json",
            "kyoto-retreat.pulse.json"
        ]
    );
}

#[test]
fn a_second_sit_in_the_same_minute_lists_first() {
    let dir = tempdir().unwrap();
    save_sit(dir.path(), 1, "2026-12-16T07:30:05-08:00");
    save_sit(dir.path(), 2, "2026-12-16T07:30:40-08:00");
    let listing = refresh(dir.path()).unwrap();
    let files: Vec<&str> = listing.entries.iter().map(|e| e.file.as_str()).collect();
    assert_eq!(
        files,
        vec![
            "2026-12-16_0730_breath-2.pulse.json",
            "2026-12-16_0730_breath.pulse.json"
        ]
    );
}

#[test]
fn unchanged_sits_come_from_the_index() {
    let dir = tempdir().unwrap();
    save_sit(dir.path(), 1, "2026-12-16T07:30:00-08:00");
    refresh(dir.path()).unwrap();
    let mut index = read_index(dir.path());
    index.sits[0].summary.practice = "from the cache".into();
    write_index(dir.path(), &index);
    let listing = refresh(dir.path()).unwrap();
    assert_eq!(listing.entries[0].summary.practice, "from the cache");
}

#[test]
fn a_changed_file_is_analyzed_again() {
    let dir = tempdir().unwrap();
    let path = save_sit(dir.path(), 1, "2026-12-16T07:30:00-08:00");
    refresh(dir.path()).unwrap();
    let mut index = read_index(dir.path());
    index.sits[0].summary.practice = "stale".into();
    write_index(dir.path(), &index);
    let longer = simulated_session(1, 180.0, "2026-12-16T07:30:00-08:00", "x", "breath");
    fs::write(&path, longer.to_json().unwrap()).unwrap();
    let listing = refresh(dir.path()).unwrap();
    assert_eq!(listing.entries[0].summary.practice, "breath");
    assert_eq!(listing.entries[0].summary.duration_secs, 180.0);
}

#[test]
fn an_index_from_another_analysis_version_is_rebuilt() {
    let dir = tempdir().unwrap();
    save_sit(dir.path(), 1, "2026-12-16T07:30:00-08:00");
    refresh(dir.path()).unwrap();
    let mut index = read_index(dir.path());
    index.analysis_version = 0;
    index.sits[0].summary.practice = "old analysis".into();
    write_index(dir.path(), &index);
    let listing = refresh(dir.path()).unwrap();
    assert_eq!(listing.entries[0].summary.practice, "breath");
}

#[test]
fn deleted_sits_leave_the_index() {
    let dir = tempdir().unwrap();
    let path = save_sit(dir.path(), 1, "2026-12-16T07:30:00-08:00");
    refresh(dir.path()).unwrap();
    fs::remove_file(path).unwrap();
    assert!(refresh(dir.path()).unwrap().entries.is_empty());
    assert!(read_index(dir.path()).sits.is_empty());
}

#[test]
fn an_unreadable_sit_is_reported_and_the_rest_still_list() {
    let dir = tempdir().unwrap();
    save_sit(dir.path(), 1, "2026-12-16T07:30:00-08:00");
    fs::write(
        dir.path().join("2026-12-17_0730_broken.pulse.json"),
        "not json",
    )
    .unwrap();
    let listing = refresh(dir.path()).unwrap();
    assert_eq!(listing.entries.len(), 1);
    assert_eq!(listing.problems.len(), 1);
    assert!(listing.problems[0].starts_with("2026-12-17_0730_broken.pulse.json: "));
}

#[test]
fn sits_can_be_found_by_last_name_or_path() {
    let dir = tempdir().unwrap();
    save_sit(dir.path(), 1, "2026-12-15T07:30:00-08:00");
    let newest = save_sit(dir.path(), 2, "2026-12-16T07:30:00-08:00");
    let listing = refresh(dir.path()).unwrap();
    assert_eq!(find_sit("last", dir.path(), &listing).unwrap(), newest);
    assert_eq!(
        find_sit("2026-12-16_0730_breath", dir.path(), &listing).unwrap(),
        newest
    );
    assert_eq!(
        find_sit(newest.to_str().unwrap(), dir.path(), &listing).unwrap(),
        newest
    );
    assert!(find_sit("nope", dir.path(), &listing).is_err());
}

#[test]
fn last_with_no_sits_says_so() {
    let dir = tempdir().unwrap();
    let listing = refresh(dir.path()).unwrap();
    let err = find_sit("last", dir.path(), &listing).unwrap_err();
    assert!(err.to_string().contains("no sits yet"));
}

#[test]
fn every_entry_carries_the_seal_its_session_draws() {
    let dir = tempdir().unwrap();
    let path = save_sit(dir.path(), 3, "2026-12-16T07:30:00-08:00");
    let listing = refresh(dir.path()).unwrap();
    let session = Session::from_json(&fs::read(path).unwrap()).unwrap();
    let drawn = Seal::build(&SealInput::from_analysis(&session, &analyze(&session)));
    assert_eq!(listing.entries[0].seal, drawn);
    assert_eq!(read_index(dir.path()).sits[0].seal, drawn);
}

#[test]
fn an_index_from_before_seals_is_rebuilt_with_them() {
    let dir = tempdir().unwrap();
    save_sit(dir.path(), 1, "2026-12-16T07:30:00-08:00");
    refresh(dir.path()).unwrap();
    let mut old: serde_json::Value =
        serde_json::from_slice(&fs::read(dir.path().join(INDEX_FILE)).unwrap()).unwrap();
    old["analysisVersion"] = 1.into();
    for sit in old["sits"].as_array_mut().unwrap() {
        sit.as_object_mut().unwrap().remove("seal");
    }
    fs::write(dir.path().join(INDEX_FILE), old.to_string()).unwrap();
    let listing = refresh(dir.path()).unwrap();
    assert!(!listing.entries[0].seal.marks.is_empty());
    assert_eq!(read_index(dir.path()).analysis_version, ANALYSIS_VERSION);
}

#[test]
fn every_entry_carries_its_first_twenty_minutes() {
    let dir = tempdir().unwrap();
    let path = save_sit(dir.path(), 3, "2026-12-16T07:30:00-08:00");
    let listing = refresh(dir.path()).unwrap();
    let session = Session::from_json(&fs::read(path).unwrap()).unwrap();
    let expected = curve(&analyze(&session), session_duration(&session));
    assert_eq!(expected.len(), 40);
    assert_eq!(listing.entries[0].curve, expected);
    assert_eq!(read_index(dir.path()).sits[0].curve, expected);
}

#[test]
fn an_index_from_before_curves_is_rebuilt_with_them() {
    let dir = tempdir().unwrap();
    save_sit(dir.path(), 1, "2026-12-16T07:30:00-08:00");
    refresh(dir.path()).unwrap();
    let mut old: serde_json::Value =
        serde_json::from_slice(&fs::read(dir.path().join(INDEX_FILE)).unwrap()).unwrap();
    for sit in old["sits"].as_array_mut().unwrap() {
        sit.as_object_mut().unwrap().remove("curve");
    }
    fs::write(dir.path().join(INDEX_FILE), old.to_string()).unwrap();
    let listing = refresh(dir.path()).unwrap();
    assert_eq!(listing.entries[0].curve.len(), 40);
    assert_eq!(read_index(dir.path()).sits[0].curve.len(), 40);
}

#[test]
fn every_entry_carries_its_sits_id() {
    let dir = tempdir().unwrap();
    let path = save_sit(dir.path(), 3, "2026-12-16T07:30:00-08:00");
    let listing = refresh(dir.path()).unwrap();
    let session = Session::from_json(&fs::read(path).unwrap()).unwrap();
    assert_eq!(listing.entries[0].id, session.id);
    assert_eq!(read_index(dir.path()).sits[0].id, session.id);
}

#[test]
fn an_index_from_before_ids_is_rebuilt_with_them() {
    let dir = tempdir().unwrap();
    let path = save_sit(dir.path(), 1, "2026-12-16T07:30:00-08:00");
    refresh(dir.path()).unwrap();
    let mut old: serde_json::Value =
        serde_json::from_slice(&fs::read(dir.path().join(INDEX_FILE)).unwrap()).unwrap();
    for sit in old["sits"].as_array_mut().unwrap() {
        sit.as_object_mut().unwrap().remove("id");
    }
    fs::write(dir.path().join(INDEX_FILE), old.to_string()).unwrap();
    let session = Session::from_json(&fs::read(path).unwrap()).unwrap();
    assert_eq!(refresh(dir.path()).unwrap().entries[0].id, session.id);
    assert_eq!(read_index(dir.path()).sits[0].id, session.id);
}

#[test]
fn pending_counts_the_sits_a_refresh_will_read() {
    let dir = tempdir().unwrap();
    assert_eq!(pending(&dir.path().join("missing")).unwrap(), 0);
    let path = save_sit(dir.path(), 1, "2026-12-15T07:30:00-08:00");
    save_sit(dir.path(), 2, "2026-12-16T07:30:00-08:00");
    assert_eq!(pending(dir.path()).unwrap(), 2);
    refresh(dir.path()).unwrap();
    assert_eq!(pending(dir.path()).unwrap(), 0);
    let longer = simulated_session(1, 180.0, "2026-12-15T07:30:00-08:00", "x", "breath");
    fs::write(&path, longer.to_json().unwrap()).unwrap();
    assert_eq!(pending(dir.path()).unwrap(), 1);
}

#[test]
fn refreshes_running_at_once_all_succeed() {
    let dir = tempdir().unwrap();
    for (seed, day) in [(1, 14), (2, 15), (3, 16)] {
        save_sit(dir.path(), seed, &format!("2026-12-{day}T07:30:00-08:00"));
    }
    for _ in 0..10 {
        let _ = fs::remove_file(dir.path().join(INDEX_FILE));
        let failures: Vec<String> = std::thread::scope(|scope| {
            let runs: Vec<_> = (0..8)
                .map(|_| scope.spawn(|| refresh(dir.path())))
                .collect();
            runs.into_iter()
                .filter_map(|run| run.join().unwrap().err().map(|err| format!("{err:#}")))
                .collect()
        });
        assert!(failures.is_empty(), "{failures:?}");
    }
    assert_eq!(read_index(dir.path()).sits.len(), 3);
}

#[test]
fn an_unchanged_folder_is_not_rewritten() {
    let dir = tempdir().unwrap();
    save_sit(dir.path(), 1, "2026-12-16T07:30:00-08:00");
    refresh(dir.path()).unwrap();
    let index = dir.path().join(INDEX_FILE);
    let before = fs::metadata(&index).unwrap().modified().unwrap();
    std::thread::sleep(std::time::Duration::from_millis(20));
    refresh(dir.path()).unwrap();
    assert_eq!(fs::metadata(&index).unwrap().modified().unwrap(), before);
}
