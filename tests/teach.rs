use std::fs;
use std::path::{Path, PathBuf};

use pulse::config::State;
use pulse::teach::{Taught, teach};
use pulse_core::analysis::agreement::MarkedSit;
use pulse_core::session::Session;
use tempfile::tempdir;

const STRAP: &str = "A1B2C3D4";

fn natural() -> MarkedSit {
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/crates/pulse-core/tests/fixtures/breath/natural.json"
    );
    serde_json::from_slice(&fs::read(path).unwrap()).unwrap()
}

fn write_sit(sits: &Path, name: &str, strap: &str, inhale: Option<[f64; 3]>) -> PathBuf {
    let mut session = natural().session();
    session.device.id = strap.into();
    session.inhale = inhale;
    fs::create_dir_all(sits).unwrap();
    let path = sits.join(name);
    fs::write(&path, session.to_json().unwrap()).unwrap();
    path
}

fn write_marks(dir: &Path, marks: &[f64]) -> PathBuf {
    let path = dir.join("marks.jsonl");
    let lines: String = marks
        .iter()
        .map(|at| format!("{{\"at\":{at}}}\n"))
        .collect();
    fs::write(&path, lines).unwrap();
    path
}

fn inhale_in(path: &Path) -> Option<[f64; 3]> {
    Session::from_json(&fs::read(path).unwrap()).unwrap().inhale
}

#[test]
fn teaching_records_the_direction_in_the_sit_and_with_the_strap() {
    let dir = tempdir().unwrap();
    let sits = dir.path().join("sits");
    let sit = write_sit(&sits, "2026-12-24_1423_breath.pulse.json", STRAP, None);
    let marks = write_marks(dir.path(), &natural().marks);
    let mut state = State::default();

    let taught = teach(&sit, &marks, &sits, &mut state).unwrap();

    assert_eq!(
        taught,
        Some(Taught {
            marks: natural().marks.len(),
            earlier_sits: 0,
            unwritten: Vec::new(),
        })
    );
    assert!(state.inhale.is_some());
    assert_eq!(inhale_in(&sit), state.inhale);
}

#[test]
fn too_few_marks_teach_nothing_and_change_nothing() {
    let dir = tempdir().unwrap();
    let sits = dir.path().join("sits");
    let sit = write_sit(&sits, "2026-12-24_1423_breath.pulse.json", STRAP, None);
    let before = fs::read(&sit).unwrap();
    let marks = write_marks(dir.path(), &natural().marks[..5]);
    let mut state = State::default();

    assert_eq!(teach(&sit, &marks, &sits, &mut state).unwrap(), None);
    assert_eq!(state, State::default());
    assert_eq!(fs::read(&sit).unwrap(), before);
}

#[test]
fn teaching_reaches_only_earlier_sits_from_the_same_strap_that_lack_a_direction() {
    let dir = tempdir().unwrap();
    let sits = dir.path().join("sits");
    let sit = write_sit(&sits, "2026-12-24_1423_breath.pulse.json", STRAP, None);
    let earlier = write_sit(&sits, "2026-12-20_0700_breath.pulse.json", STRAP, None);
    let other_strap = write_sit(&sits, "2026-12-21_0700_breath.pulse.json", "E5F6A7B8", None);
    let already = write_sit(
        &sits,
        "2026-12-22_0700_breath.pulse.json",
        STRAP,
        Some([1.0, 0.0, 0.0]),
    );
    let untouched = [fs::read(&other_strap).unwrap(), fs::read(&already).unwrap()];
    let marks = write_marks(dir.path(), &natural().marks);
    let mut state = State::default();

    let taught = teach(&sit, &marks, &sits, &mut state).unwrap().unwrap();

    assert_eq!(taught.earlier_sits, 1);
    assert_eq!(inhale_in(&earlier), state.inhale);
    assert_eq!(fs::read(&other_strap).unwrap(), untouched[0]);
    assert_eq!(fs::read(&already).unwrap(), untouched[1]);
}

#[test]
fn an_earlier_sit_gains_only_the_direction() {
    let dir = tempdir().unwrap();
    let sits = dir.path().join("sits");
    let sit = write_sit(&sits, "2026-12-24_1423_breath.pulse.json", STRAP, None);
    let earlier = write_sit(&sits, "2026-12-20_0700_breath.pulse.json", STRAP, None);
    let before = fs::read(&earlier).unwrap();
    let marks = write_marks(dir.path(), &natural().marks);

    teach(&sit, &marks, &sits, &mut State::default())
        .unwrap()
        .unwrap();

    let after = fs::read(&earlier).unwrap();
    let kept = &before[..before.len() - 1];
    assert!(after.starts_with(kept), "the rest of the sit changed");
    let added = String::from_utf8(after[kept.len()..].to_vec()).unwrap();
    assert!(
        added.starts_with(",\"inhale\":[") && added.ends_with("]}"),
        "{added}"
    );
}

#[test]
fn an_earlier_sit_with_a_field_pulse_doesnt_know_is_left_as_it_was() {
    let dir = tempdir().unwrap();
    let sits = dir.path().join("sits");
    let sit = write_sit(&sits, "2026-12-24_1423_breath.pulse.json", STRAP, None);
    let earlier = write_sit(&sits, "2026-12-20_0700_breath.pulse.json", STRAP, None);
    let annotated = [
        b"{\"location\":\"porch\",".as_slice(),
        &fs::read(&earlier).unwrap()[1..],
    ]
    .concat();
    fs::write(&earlier, &annotated).unwrap();
    let marks = write_marks(dir.path(), &natural().marks);

    let taught = teach(&sit, &marks, &sits, &mut State::default())
        .unwrap()
        .unwrap();

    assert_eq!(taught.earlier_sits, 0);
    assert_eq!(fs::read(&earlier).unwrap(), annotated);
}

#[test]
fn an_earlier_sit_that_cant_be_rewritten_doesnt_undo_the_teaching() {
    let dir = tempdir().unwrap();
    let sits = dir.path().join("sits");
    let sit = write_sit(&sits, "2026-12-24_1423_breath.pulse.json", STRAP, None);
    let earlier = write_sit(&sits, "2026-12-20_0700_breath.pulse.json", STRAP, None);
    fs::create_dir(sits.join(".2026-12-20_0700_breath.pulse.json.tmp")).unwrap();
    let marks = write_marks(dir.path(), &natural().marks);
    let mut state = State::default();

    let taught = teach(&sit, &marks, &sits, &mut state).unwrap().unwrap();

    assert_eq!((taught.earlier_sits, taught.unwritten.len()), (0, 1));
    assert!(state.inhale.is_some());
    assert_eq!(inhale_in(&sit), state.inhale);
    assert_eq!(inhale_in(&earlier), None);
}

#[test]
fn teaching_again_replaces_the_direction_the_teaching_sit_was_recorded_with() {
    let dir = tempdir().unwrap();
    let sits = dir.path().join("sits");
    let sit = write_sit(
        &sits,
        "2026-12-24_1423_breath.pulse.json",
        STRAP,
        Some([1.0, 0.0, 0.0]),
    );
    let marks = write_marks(dir.path(), &natural().marks);
    let mut state = State {
        inhale: Some([1.0, 0.0, 0.0]),
        ..State::default()
    };

    teach(&sit, &marks, &sits, &mut state).unwrap().unwrap();

    assert_ne!(state.inhale, Some([1.0, 0.0, 0.0]));
    assert_eq!(inhale_in(&sit), state.inhale);
}

#[test]
fn rewriting_a_sit_leaves_no_temporary_file() {
    let dir = tempdir().unwrap();
    let sits = dir.path().join("sits");
    let sit = write_sit(&sits, "2026-12-24_1423_breath.pulse.json", STRAP, None);
    let marks = write_marks(dir.path(), &natural().marks);

    teach(&sit, &marks, &sits, &mut State::default())
        .unwrap()
        .unwrap();

    let names: Vec<String> = fs::read_dir(&sits)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    assert_eq!(names, vec!["2026-12-24_1423_breath.pulse.json".to_string()]);
}

#[test]
fn a_sit_without_motion_teaches_nothing() {
    let dir = tempdir().unwrap();
    let sits = dir.path().join("sits");
    let sit = write_sit(&sits, "2026-12-24_1423_breath.pulse.json", STRAP, None);
    let mut session = Session::from_json(&fs::read(&sit).unwrap()).unwrap();
    session.streams.accelerometer = None;
    fs::write(&sit, session.to_json().unwrap()).unwrap();
    let before = fs::read(&sit).unwrap();
    let marks = write_marks(dir.path(), &natural().marks);
    let mut state = State::default();

    assert_eq!(teach(&sit, &marks, &sits, &mut state).unwrap(), None);
    assert_eq!(state, State::default());
    assert_eq!(fs::read(&sit).unwrap(), before);
}

#[test]
fn teaching_passes_over_a_file_that_isnt_a_sit() {
    let dir = tempdir().unwrap();
    let sits = dir.path().join("sits");
    let sit = write_sit(&sits, "2026-12-24_1423_breath.pulse.json", STRAP, None);
    let stray = sits.join("2026-12-19_0700_breath.pulse.json");
    fs::write(&stray, b"not a sit").unwrap();
    let marks = write_marks(dir.path(), &natural().marks);

    let taught = teach(&sit, &marks, &sits, &mut State::default()).unwrap();

    assert_eq!(taught.map(|taught| taught.earlier_sits), Some(0));
    assert_eq!(fs::read(&stray).unwrap(), b"not a sit");
}
