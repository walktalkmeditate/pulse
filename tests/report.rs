use std::path::{Path, PathBuf};

use pulse::export::Exported;
use pulse::import::{ImportReport, Invalid};
use pulse::report::{
    after_save, clock, details, exported_all_line, exported_one_line, import_lines, list_line,
    size_text,
};
use pulse_core::analysis::summary::{ANALYSIS_VERSION, Measure, Measures, Summary};
use pulse_core::sim::simulated_session;

fn measures() -> Measures {
    Measures {
        mean_heart_rate: Measure::Measured(64.2),
        plateau_heart_rate: Measure::Measured(60.4),
        rmssd_ms: Measure::Measured(48.3),
        sdnn_ms: Measure::Measured(61.7),
        breath_rate: Measure::Measured(6.84),
        swing_bpm: Measure::Measured(9.2),
        settling_secs: Measure::Measured(330.0),
        movement_count: 2,
        corrected_percent: 1.23,
        low_signal_secs: 0.0,
        in_step_count: 3,
        in_step_secs: 250.0,
    }
}

fn summary(measures: Measures) -> Summary {
    Summary {
        analysis_version: ANALYSIS_VERSION,
        started_at: "2026-12-16T07:30:00-08:00".into(),
        practice: "metta".into(),
        duration_secs: 1200.0,
        measures,
    }
}

#[test]
fn clocks_read_as_minutes_or_hours() {
    assert_eq!(clock(330.0), "5:30");
    assert_eq!(clock(59.6), "1:00");
    assert_eq!(clock(3725.0), "1:02:05");
}

#[test]
fn a_list_line_shows_when_what_and_the_key_measures() {
    assert_eq!(
        list_line(&summary(measures())),
        "2026-12-16 07:30  metta         20 min  settled 5:30  6.8 breaths/min  swing 9 bpm"
    );
}

#[test]
fn missing_measures_say_so_in_plain_words() {
    let mut m = measures();
    m.settling_secs = Measure::NoSettlingPoint;
    m.breath_rate = Measure::NoBreathData;
    m.swing_bpm = Measure::NoBreathData;
    assert_eq!(
        list_line(&summary(m)),
        "2026-12-16 07:30  metta         20 min  no settling point  no breath data"
    );
}

#[test]
fn details_explain_each_measure() {
    let mut session = simulated_session(1, 60.0, "2026-12-16T07:30:00-08:00", "x", "metta");
    session.note = Some("restless first ten minutes".into());
    let lines = details(&session, &summary(measures()));
    assert_eq!(
        lines[0],
        "metta · Wednesday 16 December 2026, 7:30 am · 20 min"
    );
    assert_eq!(lines[1], "\"restless first ten minutes\"");
    assert_eq!(lines[2], "");
    assert_eq!(
        lines[3],
        "heart rate        64 bpm on average, settling to 60"
    );
    assert_eq!(
        lines[4],
        "settling time     5:30   when your heart rate came within 3 bpm of where it settled"
    );
    assert_eq!(
        lines[7],
        "in step           3 stretches, 4:10 in total   breaths where heart and breath moved together"
    );
    assert_eq!(lines[10], "movement          2 moments");
    assert_eq!(
        lines[11],
        "signal            1.2% of beats corrected; no low-signal stretches"
    );
}

#[test]
fn details_never_print_a_missing_measure_as_a_number() {
    let session = simulated_session(1, 60.0, "2026-12-16T07:30:00-08:00", "x", "metta");
    let mut m = measures();
    m.breath_rate = Measure::NoBreathData;
    m.swing_bpm = Measure::NoBreathData;
    m.rmssd_ms = Measure::TooShort;
    m.settling_secs = Measure::TooShort;
    let lines = details(&session, &summary(m)).join("\n");
    assert!(
        lines.contains("settling time     too short to say   needs a sit of at least 5 minutes")
    );
    assert!(lines.contains("breathing         no breath data"));
    assert!(lines.contains("HRV (RMSSD)       too short to say"));
    assert!(lines.contains("movement          no movement data"));
}

#[test]
fn a_saved_sit_points_to_pulse_open() {
    assert_eq!(after_save(false), "look at it with `pulse open`");
    assert_eq!(after_save(true), "look at it with `pulse open --simulated`");
}

fn exported(path: &str, count: usize, bytes: u64) -> Exported {
    Exported {
        path: PathBuf::from(path),
        count,
        bytes,
    }
}

#[test]
fn an_export_of_every_sit_says_how_many_went_where() {
    let cwd = Path::new("/home/me");
    assert_eq!(
        exported_all_line(
            &exported("/home/me/pulse-sits-2026-12-17.zip", 214, 612_400_000),
            cwd
        ),
        "exported 214 sits to pulse-sits-2026-12-17.zip (612 MB)"
    );
    assert_eq!(
        exported_all_line(
            &exported("/backups/pulse-sits-2026-12-17.zip", 1, 900_000),
            cwd
        ),
        "exported 1 sit to /backups/pulse-sits-2026-12-17.zip (900 KB)"
    );
}

#[test]
fn an_export_of_one_sit_names_it() {
    let cwd = Path::new("/home/me");
    assert_eq!(
        exported_one_line(
            "2026-12-17_0640_zazen.pulse.json",
            &exported("/home/me/2026-12-17_0640_zazen-2.pulse.json", 1, 3_100_000),
            cwd
        ),
        "exported 2026-12-17_0640_zazen.pulse.json to 2026-12-17_0640_zazen-2.pulse.json (3 MB)"
    );
}

#[test]
fn sizes_read_in_kilobytes_megabytes_or_gigabytes() {
    assert_eq!(size_text(1_234), "2 KB");
    assert_eq!(size_text(999_999), "1000 KB");
    assert_eq!(size_text(3_100_000), "3 MB");
    assert_eq!(size_text(2_500_000_000), "2.5 GB");
}

fn report(added: usize, skipped: usize, invalid: &[(&str, &str)]) -> ImportReport {
    ImportReport {
        added: (0..added).map(|i| format!("{i}.pulse.json")).collect(),
        skipped,
        invalid: invalid
            .iter()
            .map(|&(name, reason)| Invalid {
                name: name.into(),
                reason: reason.into(),
            })
            .collect(),
    }
}

#[test]
fn an_import_says_what_was_added_skipped_and_unreadable() {
    assert_eq!(
        import_lines(&report(
            12,
            3,
            &[(
                "2026-11-03_0700_zazen.pulse.json",
                "made by a newer pulse; update to open it"
            )]
        )),
        [
            "added 12 sits · 3 were already here",
            "couldn't read 1:",
            "  2026-11-03_0700_zazen.pulse.json: made by a newer pulse; update to open it",
        ]
    );
}

#[test]
fn an_import_counts_in_plain_words() {
    assert_eq!(
        import_lines(&report(1, 1, &[])),
        ["added 1 sit · 1 was already here"]
    );
    assert_eq!(import_lines(&report(3, 0, &[])), ["added 3 sits"]);
    assert_eq!(
        import_lines(&report(0, 2, &[])),
        ["nothing new to add · 2 were already here"]
    );
    assert_eq!(import_lines(&report(0, 0, &[])), ["nothing new to add"]);
}

#[test]
fn names_from_a_zip_reach_the_terminal_as_text() {
    let lines = import_lines(&report(
        0,
        0,
        &[(
            "sits/\x1b[31mRED\x1b[0m\x07.pulse.json",
            "bad\x1b]0;title\x07",
        )],
    ));
    assert!(
        lines.iter().all(|line| !line.chars().any(char::is_control)),
        "{lines:?}"
    );
    assert_eq!(
        lines[2],
        "  sits/\\u{1b}[31mRED\\u{1b}[0m\\u{7}.pulse.json: bad\\u{1b}]0;title\\u{7}"
    );
}
