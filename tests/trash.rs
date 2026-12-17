use std::fs;
use std::path::Path;

use pulse::paths::Layout;
use pulse::store::{restore, save, trash, trashed};
use pulse_core::sim::simulated_session;
use tempfile::tempdir;

const NAME: &str = "2026-12-16_0730_breath.pulse.json";

fn save_sit(sits: &Path, seed: u64) -> String {
    let start = "2026-12-16T07:30:00-08:00";
    let path = save(sits, &simulated_session(seed, 60.0, start, start, "breath")).unwrap();
    path.file_name().unwrap().to_string_lossy().into_owned()
}

#[test]
fn the_trash_sits_beside_the_sits() {
    let layout = Layout::new(Path::new("/config"), Path::new("/data"));
    assert_eq!(layout.trash, Path::new("/data/trash"));
    assert_eq!(layout.simulated().trash, Path::new("/data/simulated/trash"));
}

#[test]
fn trashing_moves_the_sit_into_the_trash_folder() {
    let dir = tempdir().unwrap();
    let (sits, bin) = (dir.path().join("sits"), dir.path().join("trash"));
    let name = save_sit(&sits, 1);
    assert_eq!(trash(&sits, &bin, &name).unwrap(), NAME);
    assert!(!sits.join(NAME).exists());
    assert!(bin.join(NAME).is_file());
    assert_eq!(trashed(&bin).unwrap(), vec![NAME.to_string()]);
}

#[test]
fn a_name_already_in_the_trash_gets_its_own() {
    let dir = tempdir().unwrap();
    let (sits, bin) = (dir.path().join("sits"), dir.path().join("trash"));
    let first = save_sit(&sits, 1);
    trash(&sits, &bin, &first).unwrap();
    let second = save_sit(&sits, 2);
    assert_eq!(second, NAME);
    assert_eq!(
        trash(&sits, &bin, &second).unwrap(),
        "2026-12-16_0730_breath-2.pulse.json"
    );
    assert_eq!(trashed(&bin).unwrap().len(), 2);
}

#[test]
fn restoring_brings_a_sit_back_and_keeps_both_on_a_collision() {
    let dir = tempdir().unwrap();
    let (sits, bin) = (dir.path().join("sits"), dir.path().join("trash"));
    let name = save_sit(&sits, 1);
    let original = fs::read(sits.join(&name)).unwrap();
    let in_trash = trash(&sits, &bin, &name).unwrap();
    save_sit(&sits, 2);
    let back = restore(&bin, &sits, &in_trash).unwrap();
    assert_eq!(back, "2026-12-16_0730_breath-2.pulse.json");
    assert_eq!(fs::read(sits.join(&back)).unwrap(), original);
    assert!(sits.join(NAME).is_file());
    assert!(trashed(&bin).unwrap().is_empty());
}

#[test]
fn names_that_could_leave_the_folder_are_refused() {
    let dir = tempdir().unwrap();
    let (sits, bin) = (dir.path().join("sits"), dir.path().join("trash"));
    save_sit(&sits, 1);
    fs::write(dir.path().join("outside.pulse.json"), b"{}").unwrap();
    for name in [
        "../outside.pulse.json",
        "sub/x.pulse.json",
        "sub\\x.pulse.json",
        "..",
        ".hidden.pulse.json",
        "index.json",
        "",
    ] {
        assert!(trash(&sits, &bin, name).is_err(), "{name:?} was trashed");
        assert!(restore(&bin, &sits, name).is_err(), "{name:?} was restored");
    }
    assert!(dir.path().join("outside.pulse.json").is_file());
    assert!(sits.join(NAME).is_file());
}

#[test]
fn a_sit_that_is_not_there_says_so() {
    let dir = tempdir().unwrap();
    let (sits, bin) = (dir.path().join("sits"), dir.path().join("trash"));
    let err = trash(&sits, &bin, NAME).unwrap_err();
    assert!(format!("{err:#}").contains("no sit called"), "{err:#}");
    assert!(
        trashed(&bin).unwrap().is_empty(),
        "a missing trash is empty"
    );
}
