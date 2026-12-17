use pulse::report::{after_save, clock, details, list_line};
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
