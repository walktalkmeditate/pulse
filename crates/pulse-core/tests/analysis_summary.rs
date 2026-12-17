use pulse_core::analysis::summary::{
    ANALYSIS_VERSION, Measure, Measures, Summary, clock, median, rows, settling_time,
};

fn points(duration: usize, bpm: impl Fn(f64) -> f64) -> Vec<(f64, f64)> {
    (1..=duration).map(|t| (t as f64, bpm(t as f64))).collect()
}

#[test]
fn medians_handle_odd_even_and_empty() {
    assert_eq!(median(&[3.0, 1.0, 2.0]), Some(2.0));
    assert_eq!(median(&[4.0, 1.0, 3.0, 2.0]), Some(2.5));
    assert_eq!(median(&[]), None);
}

#[test]
fn a_heart_that_eases_down_settles_when_its_average_reaches_the_band() {
    let pts = points(1200, |t| if t < 300.0 { 80.0 } else { 60.0 });
    assert_eq!(settling_time(&pts, 1200.0), Measure::Measured(350.0));
}

#[test]
fn a_heart_that_keeps_wandering_never_settles() {
    let pts = points(1200, |t| {
        60.0 + 10.0 * (std::f64::consts::TAU * t / 300.0).sin()
    });
    assert_eq!(settling_time(&pts, 1200.0), Measure::NoSettlingPoint);
}

#[test]
fn a_sit_under_five_minutes_is_too_short() {
    let pts = points(240, |_| 60.0);
    assert_eq!(settling_time(&pts, 240.0), Measure::TooShort);
}

#[test]
fn the_two_minute_hold_must_fit_inside_the_sit() {
    let pts = points(600, |t| if t < 450.0 { 80.0 } else { 60.0 });
    assert_eq!(settling_time(&pts, 600.0), Measure::NoSettlingPoint);
}

#[test]
fn measures_serialize_as_explicit_words() {
    assert_eq!(
        serde_json::to_value(Measure::Measured(48.5)).unwrap(),
        serde_json::json!({"measured": 48.5})
    );
    assert_eq!(
        serde_json::to_value(Measure::TooShort).unwrap(),
        serde_json::json!("tooShort")
    );
    assert_eq!(
        serde_json::to_value(Measure::NoBreathData).unwrap(),
        serde_json::json!("noBreathData")
    );
    assert_eq!(
        serde_json::to_value(Measure::NoSettlingPoint).unwrap(),
        serde_json::json!("noSettlingPoint")
    );
}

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

fn texts(summary: &Summary) -> Vec<(String, String, String)> {
    rows(summary)
        .into_iter()
        .map(|row| (row.label, row.value, row.explanation))
        .collect()
}

#[test]
fn clocks_read_as_minutes_or_hours() {
    assert_eq!(clock(330.0), "5:30");
    assert_eq!(clock(3725.0), "1:02:05");
}

#[test]
fn each_row_pairs_a_value_with_its_plain_explanation() {
    let got = texts(&summary(measures()));
    let labels: Vec<&str> = got.iter().map(|(label, _, _)| label.as_str()).collect();
    assert_eq!(
        labels,
        [
            "heart rate",
            "settling time",
            "breathing",
            "heart and breath",
            "in step",
            "HRV (RMSSD)",
            "HRV (SDNN)",
            "movement",
            "signal",
        ]
    );
    assert_eq!(
        got[0],
        (
            "heart rate".into(),
            "64 bpm on average, settling to 60".into(),
            String::new()
        )
    );
    assert_eq!(got[1].1, "5:30");
    assert_eq!(
        got[1].2,
        "when your heart rate came within 3 bpm of where it settled"
    );
    assert_eq!(got[4].1, "3 stretches, 4:10 in total");
    assert_eq!(got[7].1, "2 moments");
    assert_eq!(got[8].1, "1.2% of beats corrected; no low-signal stretches");
}

#[test]
fn a_missing_measure_is_never_a_number() {
    let mut m = measures();
    m.breath_rate = Measure::NoBreathData;
    m.swing_bpm = Measure::NoBreathData;
    m.rmssd_ms = Measure::TooShort;
    m.settling_secs = Measure::NoSettlingPoint;
    let got = texts(&summary(m));
    assert_eq!(
        (got[1].1.as_str(), got[1].2.as_str()),
        (
            "no settling point",
            "your heart rate never held within 3 bpm of where it ended up"
        )
    );
    assert_eq!(
        (got[2].1.as_str(), got[2].2.as_str()),
        ("no breath data", "this sit has no chest movement recording")
    );
    assert_eq!(got[5].1, "too short to say");
    assert_eq!(got[7].1, "no movement data");
}

#[test]
fn rows_serialize_for_the_page() {
    let json = serde_json::to_value(rows(&summary(measures()))).unwrap();
    assert_eq!(json[1]["label"], "settling time");
    assert_eq!(json[1]["value"], "5:30");
    assert!(json[1]["explanation"].is_string());
}
