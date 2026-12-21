use std::fs;
use std::io::{Cursor, Read, Write};
use std::path::{Path, PathBuf};

use pulse::export::export_all;
use pulse::import::{ImportReport, Invalid, MAX_SIT_BYTES, Source, import};
use pulse::store;
use pulse_core::session::Session;
use pulse_core::sim::simulated_session;
use tempfile::tempdir;
use zip::ZipArchive;
use zip::write::{SimpleFileOptions, ZipWriter};

fn sit_bytes(seed: u64, started_at: &str, practice: &str) -> Vec<u8> {
    simulated_session(seed, 120.0, started_at, started_at, practice)
        .to_json()
        .unwrap()
}

fn zip_of(entries: &[(&str, &[u8])]) -> Vec<u8> {
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    for (name, bytes) in entries {
        zip.start_file(*name, SimpleFileOptions::default()).unwrap();
        zip.write_all(bytes).unwrap();
    }
    zip.finish().unwrap().into_inner()
}

fn put(dir: &Path, name: &str, bytes: &[u8]) -> PathBuf {
    let path = dir.join(name);
    fs::write(&path, bytes).unwrap();
    path
}

fn names_in(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(dir)
        .map(|listing| {
            listing
                .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
                .collect()
        })
        .unwrap_or_default();
    names.sort();
    names
}

fn sits_in(dir: &Path) -> Vec<String> {
    names_in(dir)
        .into_iter()
        .filter(|name| name.ends_with(".pulse.json"))
        .collect()
}

fn import_files(sits: &Path, paths: &[&Path]) -> anyhow::Result<ImportReport> {
    let labels: Vec<String> = paths
        .iter()
        .map(|p| p.file_name().unwrap().to_string_lossy().into_owned())
        .collect();
    let sources: Vec<Source> = paths
        .iter()
        .zip(&labels)
        .map(|(path, name)| Source { path, name })
        .collect();
    import(sits, &sources, MAX_SIT_BYTES)
}

fn invalid(name: &str, reason: &str) -> Invalid {
    Invalid {
        name: name.to_string(),
        reason: reason.to_string(),
    }
}

/// A zip whose central directory says `entry` holds `claimed` bytes.
fn claiming(mut zip: Vec<u8>, claimed: u32) -> Vec<u8> {
    let at = zip
        .windows(4)
        .position(|w| w == b"PK\x01\x02")
        .expect("a central directory");
    zip[at + 24..at + 28].copy_from_slice(&claimed.to_le_bytes());
    zip
}

#[test]
fn an_export_imported_into_an_empty_folder_gives_the_same_files() {
    let a = tempdir().unwrap();
    let b = tempdir().unwrap();
    let out = tempdir().unwrap();
    for (seed, day) in [(1, 14), (2, 15), (3, 16)] {
        store::save(
            a.path(),
            &simulated_session(
                seed,
                120.0,
                &format!("2026-12-{day}T07:30:00-08:00"),
                "",
                "breath",
            ),
        )
        .unwrap();
    }
    let zip = out.path().join("all.zip");
    export_all(a.path(), &zip).unwrap();
    let report = import_files(b.path(), &[&zip]).unwrap();
    assert_eq!(report.added, sits_in(a.path()));
    assert_eq!((report.skipped, report.invalid.len()), (0, 0));
    assert_eq!(sits_in(b.path()), sits_in(a.path()));
    for name in sits_in(a.path()) {
        assert_eq!(
            fs::read(b.path().join(&name)).unwrap(),
            fs::read(a.path().join(&name)).unwrap()
        );
    }
}

#[test]
fn a_zip_written_by_the_page_imports_byte_for_byte() {
    let zip = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/browser-export.zip");
    let dir = tempdir().unwrap();
    let report = import_files(dir.path(), &[&zip]).unwrap();
    assert_eq!(
        report.added,
        [
            "2026-12-15_0530_metta.pulse.json",
            "2026-12-16_2110_breath.pulse.json",
            "2026-12-17_0640_zazen.pulse.json",
        ]
    );
    assert_eq!((report.skipped, report.invalid.len()), (0, 0));
    let mut archive = ZipArchive::new(fs::File::open(&zip).unwrap()).unwrap();
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).unwrap();
        let name = entry
            .name()
            .unwrap()
            .trim_start_matches("sits/")
            .to_string();
        let mut bytes = Vec::new();
        entry.read_to_end(&mut bytes).unwrap();
        assert_eq!(fs::read(dir.path().join(name)).unwrap(), bytes);
    }
}

#[test]
fn importing_the_same_sits_again_adds_nothing() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    let zip = put(
        out.path(),
        "sits.zip",
        &zip_of(&[
            (
                "sits/a.pulse.json",
                &sit_bytes(1, "2026-12-14T07:30:00-08:00", "zazen"),
            ),
            (
                "sits/b.pulse.json",
                &sit_bytes(2, "2026-12-15T07:30:00-08:00", "zazen"),
            ),
        ]),
    );
    import_files(sits.path(), &[&zip]).unwrap();
    let again = import_files(sits.path(), &[&zip]).unwrap();
    assert!(again.added.is_empty());
    assert_eq!(again.skipped, 2);
    assert_eq!(sits_in(sits.path()).len(), 2);
}

#[test]
fn a_session_file_imports_by_itself_under_its_own_name() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    let file = put(
        out.path(),
        "whatever.pulse.json",
        &sit_bytes(1, "2026-12-14T07:30:00-08:00", "Body Scan"),
    );
    let report = import_files(sits.path(), &[&file]).unwrap();
    assert_eq!(report.added, ["2026-12-14_0730_body-scan.pulse.json"]);
}

#[test]
fn entry_names_never_choose_where_a_sit_is_written() {
    let parent = tempdir().unwrap();
    let sits = parent.path().join("sits");
    let zip = put(
        parent.path(),
        "hostile.zip",
        &zip_of(&[
            (
                "../../evil.pulse.json",
                &sit_bytes(1, "2026-12-14T07:30:00-08:00", "zazen"),
            ),
            (
                "/abs/x.pulse.json",
                &sit_bytes(2, "2026-12-15T07:30:00-08:00", "../../etc"),
            ),
            (
                "__MACOSX/sits/._a.pulse.json",
                b"\x00\x05\x16\x07 resource fork",
            ),
            ("sits/._b.pulse.json", b"\x00\x05\x16\x07 resource fork"),
            ("notes.txt", b"hello"),
            ("sits/", b""),
        ]),
    );
    let report = import_files(&sits, &[&zip]).unwrap();
    assert_eq!(
        report.added,
        [
            "2026-12-14_0730_zazen.pulse.json",
            "2026-12-15_0730_etc.pulse.json"
        ]
    );
    assert!(report.invalid.is_empty());
    assert_eq!(names_in(&sits), report.added);
    assert_eq!(names_in(parent.path()), ["hostile.zip", "sits"]);
}

#[test]
fn a_file_is_read_by_what_it_holds_not_what_it_is_called() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    let zip_called_json = put(
        out.path(),
        "backup.json",
        &zip_of(&[(
            "sits/a.pulse.json",
            &sit_bytes(1, "2026-12-14T07:30:00-08:00", "zazen"),
        )]),
    );
    let session_called_zip = put(
        out.path(),
        "sit.zip",
        &sit_bytes(2, "2026-12-15T07:30:00-08:00", "zazen"),
    );
    let report = import_files(sits.path(), &[&zip_called_json, &session_called_zip]).unwrap();
    assert_eq!(report.added.len(), 2);
}

#[test]
fn an_entry_larger_than_a_sit_can_be_is_refused() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    let zip = put(
        out.path(),
        "big.zip",
        &zip_of(&[("sits/big.pulse.json", &vec![b' '; 2000])]),
    );
    let sources = [Source {
        path: &zip,
        name: "big.zip",
    }];
    let report = import(sits.path(), &sources, 1000).unwrap();
    assert_eq!(
        report.invalid,
        [invalid("sits/big.pulse.json", "too large to be a sit")]
    );
}

#[test]
fn an_entry_holding_more_than_it_claims_is_refused() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    let zip = put(
        out.path(),
        "liar.zip",
        &claiming(zip_of(&[("sits/liar.pulse.json", &vec![b' '; 2000])]), 10),
    );
    let sources = [Source {
        path: &zip,
        name: "liar.zip",
    }];
    let report = import(sits.path(), &sources, 1000).unwrap();
    assert!(report.added.is_empty());
    assert_eq!(
        report.invalid,
        [invalid("sits/liar.pulse.json", "too large to be a sit")]
    );
}

#[test]
fn an_entry_claiming_more_than_a_sit_can_be_is_refused_unread() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    let two_gigabytes = 2 * 1024 * 1024 * 1024;
    let zip = put(
        out.path(),
        "bomb.zip",
        &claiming(zip_of(&[("sits/bomb.pulse.json", b"{}")]), two_gigabytes),
    );
    let sources = [Source {
        path: &zip,
        name: "bomb.zip",
    }];
    let report = import(sits.path(), &sources, MAX_SIT_BYTES).unwrap();
    assert_eq!(
        report.invalid,
        [invalid("sits/bomb.pulse.json", "too large to be a sit")]
    );
}

#[test]
fn a_session_file_larger_than_a_sit_can_be_is_refused() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    let file = put(out.path(), "big.pulse.json", &vec![b' '; 2000]);
    let sources = [Source {
        path: &file,
        name: "big.pulse.json",
    }];
    let report = import(sits.path(), &sources, 1000).unwrap();
    assert_eq!(
        report.invalid,
        [invalid("big.pulse.json", "too large to be a sit")]
    );
}

#[test]
fn files_that_cannot_be_read_are_listed_and_the_rest_import() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    let newer = String::from_utf8(sit_bytes(2, "2026-12-15T07:30:00-08:00", "zazen"))
        .unwrap()
        .replacen("\"version\":1", "\"version\":99", 1);
    let mut no_time: Session =
        simulated_session(3, 120.0, "2026-12-16T07:30:00-08:00", "", "zazen");
    no_time.started_at = "someday".into();
    let zip = put(
        out.path(),
        "mixed.zip",
        &zip_of(&[
            (
                "sits/good.pulse.json",
                &sit_bytes(1, "2026-12-14T07:30:00-08:00", "zazen"),
            ),
            ("sits/newer.pulse.json", newer.as_bytes()),
            ("sits/other.pulse.json", b"{\"hello\": 1}"),
            ("sits/no-time.pulse.json", &no_time.to_json().unwrap()),
        ]),
    );
    let report = import_files(sits.path(), &[&zip]).unwrap();
    assert_eq!(report.added, ["2026-12-14_0730_zazen.pulse.json"]);
    assert_eq!(
        report.invalid,
        [
            invalid(
                "sits/newer.pulse.json",
                "made by a newer pulse; update to open it"
            ),
            invalid("sits/other.pulse.json", "not a pulse session file"),
            invalid(
                "sits/no-time.pulse.json",
                &pulse_core::session::file_name("someday", "zazen")
                    .unwrap_err()
                    .to_string()
            ),
        ]
    );
}

#[test]
fn a_broken_zip_is_listed_and_adds_nothing() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    let mut broken = zip_of(&[(
        "sits/a.pulse.json",
        &sit_bytes(1, "2026-12-14T07:30:00-08:00", "zazen"),
    )]);
    broken.truncate(broken.len() / 2);
    let zip = put(out.path(), "broken.zip", &broken);
    let report = import_files(sits.path(), &[&zip]).unwrap();
    assert!(report.added.is_empty());
    assert_eq!(report.invalid.len(), 1);
    assert_eq!(report.invalid[0].name, "broken.zip");
    assert!(
        report.invalid[0]
            .reason
            .starts_with("not a zip pulse can open ("),
        "{}",
        report.invalid[0].reason
    );
    assert!(sits_in(sits.path()).is_empty());
}

#[test]
fn a_sit_that_appears_twice_is_added_once() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    let bytes = sit_bytes(1, "2026-12-14T07:30:00-08:00", "zazen");
    let zip = put(
        out.path(),
        "twice.zip",
        &zip_of(&[("sits/a.pulse.json", &bytes), ("copy/a.pulse.json", &bytes)]),
    );
    let report = import_files(sits.path(), &[&zip]).unwrap();
    assert_eq!(report.added.len(), 1);
    assert_eq!(report.skipped, 1);
}

#[test]
fn a_missing_path_stops_the_import_before_anything_is_written() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    let good = put(
        out.path(),
        "good.pulse.json",
        &sit_bytes(1, "2026-12-14T07:30:00-08:00", "zazen"),
    );
    let missing = out.path().join("missing.zip");
    let err = import_files(sits.path(), &[&good, &missing]).unwrap_err();
    assert!(format!("{err:#}").contains("missing.zip"), "{err:#}");
    assert!(sits_in(sits.path()).is_empty());
}

#[cfg(unix)]
#[test]
fn a_failed_write_says_what_was_added_and_leaves_no_temporary_file() {
    use std::os::unix::fs::PermissionsExt;
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    let good = put(
        out.path(),
        "good.pulse.json",
        &sit_bytes(1, "2026-12-14T07:30:00-08:00", "zazen"),
    );
    pulse::index::refresh(sits.path()).unwrap();
    fs::set_permissions(sits.path(), fs::Permissions::from_mode(0o555)).unwrap();
    let result = import_files(sits.path(), &[&good]);
    fs::set_permissions(sits.path(), fs::Permissions::from_mode(0o755)).unwrap();
    let err = result.unwrap_err();
    assert!(
        format!("{err:#}").contains("after adding 0 sits"),
        "{err:#}"
    );
    assert!(
        names_in(sits.path())
            .iter()
            .all(|name| !name.ends_with(".tmp"))
    );
}

#[cfg(unix)]
#[test]
fn a_disk_that_fills_partway_keeps_what_was_added_and_says_so() {
    let home = tempdir().unwrap();
    let out = tempdir().unwrap();
    let sit = |seed, day, seconds| {
        let start = format!("2026-12-{day}T07:30:00-08:00");
        simulated_session(seed, seconds, &start, &start, "zazen")
            .to_json()
            .unwrap()
    };
    let small = put(out.path(), "small.pulse.json", &sit(1, 14, 120.0));
    let large = put(out.path(), "large.pulse.json", &sit(2, 15, 2400.0));
    let after = put(out.path(), "after.pulse.json", &sit(3, 16, 120.0));
    let one_megabyte_files = "trap '' XFSZ; ulimit -f 2048; exec \"$0\" \"$@\"";
    let output = std::process::Command::new("sh")
        .args(["-c", one_megabyte_files, env!("CARGO_BIN_EXE_pulse")])
        .args(["import", "--simulated"])
        .args([&small, &large, &after])
        .env("HOME", home.path())
        .env("XDG_DATA_HOME", home.path().join("data"))
        .env("XDG_CONFIG_HOME", home.path().join("config"))
        .output()
        .unwrap();
    let said = String::from_utf8_lossy(&output.stderr);
    assert!(!output.status.success(), "{said}");
    assert!(
        said.contains("after adding 1 sit (2026-12-14_0730_zazen.pulse.json)"),
        "{said}"
    );
    assert!(said.contains("File too large"), "{said}");
    assert_eq!(
        names_in(&home.path().join("data/pulse/simulated/sits")),
        ["2026-12-14_0730_zazen.pulse.json"]
    );
}

#[test]
fn a_very_long_practice_imports_under_a_shortened_name() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    let file = put(
        out.path(),
        "long.pulse.json",
        &sit_bytes(1, "2026-12-14T07:30:00-08:00", &"a".repeat(300)),
    );
    let report = import_files(sits.path(), &[&file]).unwrap();
    assert_eq!(
        report.added,
        [format!("2026-12-14_0730_{}.pulse.json", "a".repeat(48))]
    );
}
