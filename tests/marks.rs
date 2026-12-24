use pulse::marks::{MarkWriter, read_marks};
use tempfile::tempdir;

#[test]
fn each_mark_is_kept_as_it_is_made_in_a_folder_made_on_first_use() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("marks").join("sit-1.jsonl");
    let mut writer = MarkWriter::new(path.clone());
    writer.mark(12.5).unwrap();
    let after_one = read_marks(&path).unwrap();
    writer.mark(17.25).unwrap();
    assert_eq!(
        (after_one, read_marks(&path).unwrap()),
        (vec![12.5], vec![12.5, 17.25])
    );
}

#[test]
fn a_held_key_makes_one_mark() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("sit.jsonl");
    let mut writer = MarkWriter::new(path.clone());
    writer.mark(30.0).unwrap();
    for i in 0..=30 {
        writer.mark(30.66 + f64::from(i) * 0.03).unwrap();
    }
    writer.mark(34.0).unwrap();
    assert_eq!(read_marks(&path).unwrap(), vec![30.0, 34.0]);
}

#[test]
fn a_line_that_isnt_a_mark_is_named() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("sit.jsonl");
    std::fs::write(&path, "{\"at\":1.0}\nnot a mark\n").unwrap();
    let err = read_marks(&path).unwrap_err();
    assert!(format!("{err:#}").contains("\"not a mark\""), "{err:#}");
}
