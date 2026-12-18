use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};

use pulse::export::{destination, export_all, export_one, zip_name};
use pulse::store;
use pulse_core::sim::simulated_session;
use tempfile::tempdir;

fn save_sit(dir: &Path, seed: u64, started_at: &str) -> PathBuf {
    store::save(
        dir,
        &simulated_session(seed, 120.0, started_at, started_at, "breath"),
    )
    .unwrap()
}

fn entries(zip: &Path) -> Vec<(String, Vec<u8>)> {
    let mut archive = zip::ZipArchive::new(fs::File::open(zip).unwrap()).unwrap();
    let mut out = Vec::new();
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).unwrap();
        let mut bytes = Vec::new();
        entry.read_to_end(&mut bytes).unwrap();
        out.push((entry.name().unwrap().to_string(), bytes));
    }
    out.sort();
    out
}

fn files_in(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(dir)
        .unwrap()
        .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    names.sort();
    names
}

#[test]
fn an_export_holds_every_sit_under_sits_byte_for_byte() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    let saved = [
        save_sit(sits.path(), 1, "2026-12-14T07:30:00-08:00"),
        save_sit(sits.path(), 2, "2026-12-15T07:30:00-08:00"),
        save_sit(sits.path(), 3, "2026-12-16T07:30:00-08:00"),
    ];
    let dest = out.path().join("all.zip");
    let exported = export_all(sits.path(), &dest).unwrap().expect("an export");
    assert_eq!(exported.count, 3);
    assert_eq!(exported.path, dest);
    assert_eq!(exported.bytes, fs::metadata(&dest).unwrap().len());
    let expected: Vec<(String, Vec<u8>)> = saved
        .iter()
        .map(|path| {
            let name = path.file_name().unwrap().to_string_lossy();
            (format!("sits/{name}"), fs::read(path).unwrap())
        })
        .collect();
    assert_eq!(entries(&dest), expected);
}

#[test]
fn the_index_hidden_files_and_other_files_stay_out_and_unreadable_sits_go_in() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    save_sit(sits.path(), 1, "2026-12-14T07:30:00-08:00");
    pulse::index::refresh(sits.path()).unwrap();
    fs::write(sits.path().join(".hidden.pulse.json"), b"{}").unwrap();
    fs::write(sits.path().join("notes.txt"), b"hello").unwrap();
    fs::write(sits.path().join("broken.pulse.json"), b"{}").unwrap();
    let dest = out.path().join("all.zip");
    export_all(sits.path(), &dest).unwrap();
    let names: Vec<String> = entries(&dest).into_iter().map(|(name, _)| name).collect();
    assert_eq!(
        names,
        [
            "sits/2026-12-14_0730_breath.pulse.json",
            "sits/broken.pulse.json"
        ]
    );
}

#[test]
fn no_sits_export_nothing() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    let dest = out.path().join("all.zip");
    assert!(export_all(sits.path(), &dest).unwrap().is_none());
    assert!(
        export_all(&sits.path().join("missing"), &dest)
            .unwrap()
            .is_none()
    );
    assert!(files_in(out.path()).is_empty());
}

#[test]
fn the_zip_is_named_for_the_day() {
    assert_eq!(zip_name("2026-12-17"), "pulse-sits-2026-12-17.zip");
}

#[test]
fn an_export_goes_to_the_current_folder_a_given_folder_or_a_given_name() {
    let cwd = tempdir().unwrap();
    let elsewhere = tempdir().unwrap();
    let name = "pulse-sits-2026-12-17.zip";
    assert_eq!(destination(None, cwd.path(), name), cwd.path().join(name));
    assert_eq!(
        destination(Some(elsewhere.path()), cwd.path(), name),
        elsewhere.path().join(name)
    );
    let chosen = elsewhere.path().join("mine.zip");
    assert_eq!(destination(Some(&chosen), cwd.path(), name), chosen);
}

#[test]
fn an_export_never_overwrites_a_file() {
    let cwd = tempdir().unwrap();
    let name = "pulse-sits-2026-12-17.zip";
    fs::write(cwd.path().join(name), b"older").unwrap();
    assert_eq!(
        destination(None, cwd.path(), name),
        cwd.path().join("pulse-sits-2026-12-17-2.zip")
    );
    fs::write(cwd.path().join("pulse-sits-2026-12-17-2.zip"), b"older").unwrap();
    assert_eq!(
        destination(None, cwd.path(), name),
        cwd.path().join("pulse-sits-2026-12-17-3.zip")
    );
    let session = "2026-12-14_0730_breath.pulse.json";
    fs::write(cwd.path().join(session), b"older").unwrap();
    assert_eq!(
        destination(None, cwd.path(), session),
        cwd.path().join("2026-12-14_0730_breath-2.pulse.json")
    );
}

#[test]
fn one_sit_is_exported_as_its_own_file() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    let path = save_sit(sits.path(), 1, "2026-12-14T07:30:00-08:00");
    let dest = out.path().join("2026-12-14_0730_breath.pulse.json");
    let exported = export_one(&path, &dest).unwrap();
    assert_eq!(exported.count, 1);
    assert_eq!(fs::read(&dest).unwrap(), fs::read(&path).unwrap());
    assert_eq!(files_in(out.path()), ["2026-12-14_0730_breath.pulse.json"]);
}

#[test]
fn a_failed_export_leaves_nothing_that_looks_complete() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    save_sit(sits.path(), 1, "2026-12-14T07:30:00-08:00");
    fs::create_dir(sits.path().join("z-folder.pulse.json")).unwrap();
    let dest = out.path().join("all.zip");
    let err = export_all(sits.path(), &dest).unwrap_err();
    assert!(
        format!("{err:#}").contains("z-folder.pulse.json"),
        "{err:#}"
    );
    assert!(files_in(out.path()).is_empty());
    let missing = out.path().join("no-such-folder").join("all.zip");
    let err = export_all(sits.path(), &missing).unwrap_err();
    assert!(format!("{err:#}").contains("no-such-folder"), "{err:#}");
}

#[test]
fn a_failed_export_says_why_even_when_its_unfinished_file_will_not_go() {
    let sits = tempdir().unwrap();
    let out = tempdir().unwrap();
    save_sit(sits.path(), 1, "2026-12-14T07:30:00-08:00");
    let part = out.path().join(".all.zip.part");
    fs::create_dir(&part).unwrap();
    fs::write(part.join("inside"), b"").unwrap();
    let err = export_all(sits.path(), &out.path().join("all.zip")).unwrap_err();
    let said = format!("{err:#}");
    assert!(said.contains("couldn't export to"), "{said}");
    assert!(said.contains("Is a directory"), "{said}");
    assert!(said.contains("couldn't remove the unfinished"), "{said}");
}
