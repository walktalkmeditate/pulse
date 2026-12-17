use pulse::index;
use pulse::store;
use pulse::term::caps::{Caps, ColorDepth, Graphics};
use pulse::wall::{self, TILE_COLS, columns, render, short_date, still, summary_cols};
use pulse_core::sim::simulated_session;
use tempfile::tempdir;

fn braille() -> Caps {
    Caps {
        graphics: Graphics::Braille,
        color: ColorDepth::None,
        reduce_motion: false,
    }
}

fn save_sits(dir: &std::path::Path, starts: &[&str]) {
    for (i, start) in starts.iter().enumerate() {
        let session = simulated_session(i as u64 + 1, 300.0, start, start, "zazen");
        store::save(dir, &session).unwrap();
    }
}

#[test]
fn tiles_fit_the_terminal_width() {
    assert_eq!(columns(80), 4);
    assert_eq!(columns(78), 4);
    assert_eq!(columns(77), 3);
    assert_eq!(columns(10), 1);
}

#[test]
fn dates_are_short_under_each_seal() {
    assert_eq!(
        short_date("2026-12-17T06:40:00+09:00"),
        "Thu 17 Dec · 6:40 am"
    );
    assert_eq!(
        short_date("2026-12-16T21:10:00-08:00"),
        "Wed 16 Dec · 9:10 pm"
    );
    assert_eq!(short_date("whenever"), "whenever");
}

#[test]
fn the_wall_shows_the_newest_sits_first_and_skips_unreadable_files() {
    let dir = tempdir().unwrap();
    save_sits(
        dir.path(),
        &[
            "2026-12-15T06:40:00+09:00",
            "2026-12-16T06:40:00+09:00",
            "2026-12-17T06:40:00+09:00",
        ],
    );
    let listing = index::refresh(dir.path()).unwrap();
    let (tiles, problems) = wall::load(dir.path(), &listing, 2);
    assert!(problems.is_empty());
    let dates: Vec<&str> = tiles.iter().map(|t| t.date.as_str()).collect();
    assert_eq!(dates, vec!["Thu 17 Dec · 6:40 am", "Wed 16 Dec · 6:40 am"]);
    assert_eq!(tiles[0].line, "Thu 17 Dec · 6:40 am  zazen  5 min");

    std::fs::remove_file(dir.path().join(&listing.entries[0].file)).unwrap();
    let (tiles, problems) = wall::load(dir.path(), &listing, 24);
    assert_eq!(tiles.len(), 2);
    assert_eq!(problems.len(), 1);
}

#[test]
fn a_braille_wall_prints_rows_of_seals_with_their_dates() {
    let dir = tempdir().unwrap();
    let starts: Vec<String> = (10..15)
        .map(|day| format!("2026-12-{day}T06:40:00+09:00"))
        .collect();
    let refs: Vec<&str> = starts.iter().map(String::as_str).collect();
    save_sits(dir.path(), &refs);
    let listing = index::refresh(dir.path()).unwrap();
    let (tiles, _) = wall::load(dir.path(), &listing, 24);
    let out = render(&braille(), &tiles, 80);
    let lines: Vec<&str> = out.split("\r\n").collect();
    let label_lines: Vec<&&str> = lines.iter().filter(|l| l.contains("Dec ·")).collect();
    assert_eq!(
        label_lines.len(),
        2,
        "five seals make two rows of four and one"
    );
    assert_eq!(label_lines[0].matches("Dec ·").count(), 4);
    assert_eq!(label_lines[1].matches("Dec ·").count(), 1);
    let first_row: Vec<&&str> = lines.iter().take_while(|l| !l.contains("Dec ·")).collect();
    assert_eq!(first_row.len(), usize::from(TILE_COLS / 2));
    assert!(first_row.iter().all(|l| l.chars().count() <= 78));
    assert!(out.chars().any(|c| ('\u{2801}'..='\u{28FF}').contains(&c)));
}

#[test]
fn the_summary_seal_is_a_small_still() {
    let session = simulated_session(
        3,
        600.0,
        "2026-12-17T06:40:00+09:00",
        "2026-12-17T06:50:00+09:00",
        "metta",
    );
    let tile = wall::tile(&session);
    let out = still(&braille(), &tile.seal, 24);
    let lines: Vec<&str> = out.trim_end_matches("\r\n").split("\r\n").collect();
    assert_eq!(lines.len(), 12);
    assert!(lines.iter().all(|l| l.chars().count() == 24));
}

#[test]
fn the_summary_seal_fits_a_narrow_terminal() {
    assert_eq!(summary_cols(80), 24);
    assert_eq!(summary_cols(20), 20);
    assert_eq!(summary_cols(19), 18);
    assert_eq!(summary_cols(1), 2);
}

#[test]
fn a_sit_under_a_minute_reads_as_under_a_minute() {
    let session = simulated_session(
        4,
        25.0,
        "2026-12-17T06:40:00+09:00",
        "2026-12-17T06:40:25+09:00",
        "zazen",
    );
    assert_eq!(
        wall::tile(&session).line,
        "Thu 17 Dec · 6:40 am  zazen  <1 min"
    );
}

#[test]
fn piped_output_is_plain_text() {
    let home = tempdir().unwrap();
    let sits = home.path().join("data/pulse/simulated/sits");
    std::fs::create_dir_all(&sits).unwrap();
    save_sits(
        &sits,
        &["2026-12-16T06:40:00+09:00", "2026-12-17T06:40:00+09:00"],
    );
    let run = |args: &[&str]| {
        let output = std::process::Command::new(env!("CARGO_BIN_EXE_pulse"))
            .args(args)
            .env("HOME", home.path())
            .env("XDG_DATA_HOME", home.path().join("data"))
            .env("XDG_CONFIG_HOME", home.path().join("config"))
            .env("TERM", "xterm-kitty")
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "{args:?}: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        String::from_utf8(output.stdout).unwrap()
    };
    let wall = run(&["wall", "--simulated"]);
    assert_eq!(
        wall.lines().collect::<Vec<_>>(),
        vec![
            "Thu 17 Dec · 6:40 am  zazen  5 min",
            "Wed 16 Dec · 6:40 am  zazen  5 min"
        ]
    );
    let summary = run(&["summary", "last", "--simulated"]);
    assert!(summary.contains("zazen"));
    assert!(!summary.contains('\x1b'), "no image escapes when piped");
}
