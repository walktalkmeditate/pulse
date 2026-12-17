use std::fs;

use pulse::diagnostics::{Diagnostics, to_hex};
use pulse::paths::Layout;
use tempfile::tempdir;

fn layout(root: &std::path::Path) -> Layout {
    Layout::new(&root.join("config"), &root.join("data"))
}

#[test]
fn hex_is_lowercase_and_unseparated() {
    assert_eq!(to_hex(&[0x16, 0x3C, 0x00, 0xFF]), "163c00ff");
}

#[test]
fn the_raw_log_writes_one_json_line_per_packet() {
    let dir = tempdir().unwrap();
    let layout = layout(dir.path());
    let mut diag = Diagnostics::open(&layout, "sit1", false, true).unwrap();
    diag.raw(1.25, "hr", &[0x16, 0x3c, 0x00, 0x04]);
    assert!(diag.finish().is_empty());
    assert_eq!(
        fs::read_to_string(layout.raw.join("sit1.jsonl")).unwrap(),
        "{\"at\":1.25,\"source\":\"hr\",\"hex\":\"163c0004\"}\n"
    );
}

#[test]
fn the_verbose_log_is_written_only_when_asked() {
    let dir = tempdir().unwrap();
    let layout = layout(dir.path());
    let mut quiet = Diagnostics::open(&layout, "sit1", false, false).unwrap();
    quiet.line("hello");
    assert!(quiet.finish().is_empty());
    assert!(!layout.logs.exists());

    let mut verbose = Diagnostics::open(&layout, "sit2", true, false).unwrap();
    verbose.line("hello");
    assert!(verbose.finish().is_empty());
    assert_eq!(
        fs::read_to_string(layout.logs.join("sit2.log")).unwrap(),
        "hello\n"
    );
}
