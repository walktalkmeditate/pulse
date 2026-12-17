use pulse_core::analysis::summary::{Measure, median, settling_time};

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
