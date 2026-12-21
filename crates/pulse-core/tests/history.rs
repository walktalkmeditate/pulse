use pulse_core::analysis::summary::{Measure, Summary};
use pulse_core::analysis::{GapKind, Output, analyze, session_duration};
use pulse_core::history::{Band, curve, portrait, summarize, weeks};
use pulse_core::seal::{Seal, SealInput};
use pulse_core::sim::simulated_session;

const START: &str = "2026-12-17T06:40:00+09:00";

fn measured(started_at: &str, value: f64) -> (String, Measure) {
    (started_at.to_string(), Measure::Measured(value))
}

#[test]
fn a_curve_is_forty_steps_of_thirty_seconds_of_heart_rate() {
    let session = simulated_session(7, 1200.0, START, START, "zazen");
    let analysis = analyze(&session);
    let steps = curve(&analysis, 1200.0);
    assert_eq!(steps.len(), 40);
    assert!(steps.iter().all(Option::is_some));
    let first: Vec<f64> = analysis
        .outputs
        .iter()
        .filter_map(|o| match *o {
            Output::HeartRate { at, bpm } if at < 30.0 => Some(bpm),
            _ => None,
        })
        .collect();
    let mean = first.iter().sum::<f64>() / first.len() as f64;
    assert!((steps[0].unwrap() - mean).abs() < 1e-9);
}

#[test]
fn a_sit_summarized_for_a_list_keeps_its_summary_seal_and_curve() {
    let session = simulated_session(7, 1200.0, START, START, "zazen");
    let analysis = analyze(&session);
    let duration = session_duration(&session);
    let summarized = summarize(&session);
    assert_eq!(
        summarized.summary,
        Summary::new(&session, analysis.measures.clone(), duration)
    );
    assert_eq!(
        summarized.seal,
        Seal::build(&SealInput::from_analysis(&session, &analysis))
    );
    assert_eq!(summarized.curve, curve(&analysis, duration));
}

#[test]
fn a_short_sit_curve_ends_where_the_sit_does() {
    let session = simulated_session(7, 600.0, START, START, "zazen");
    let steps = curve(&analyze(&session), 600.0);
    assert!(steps[..20].iter().all(Option::is_some));
    assert!(steps[20..].iter().all(Option::is_none));
}

#[test]
fn lost_contact_and_low_signal_leave_their_steps_blank() {
    let session = simulated_session(7, 1200.0, START, START, "zazen");
    let mut analysis = analyze(&session);
    analysis.outputs.push(Output::LowSignal {
        start: 60.0,
        end: 90.0,
    });
    analysis.outputs.push(Output::Gap {
        start: 120.0,
        end: 150.0,
        kind: GapKind::Heart,
    });
    let steps = curve(&analysis, 1200.0);
    assert_eq!(steps[2], None);
    assert_eq!(steps[4], None);
    assert!(steps[3].is_some());
}

#[test]
fn each_sit_lands_in_the_week_of_its_own_local_date() {
    let found = weeks(&[
        measured("2026-12-13T23:30:00-08:00", 300.0),
        measured("2026-12-14T06:00:00+09:00", 400.0),
        measured("2026-12-22T06:00:00+09:00", 500.0),
    ]);
    let starts: Vec<&str> = found.line[0].iter().map(|w| w.week.as_str()).collect();
    assert_eq!(starts, ["2026-12-07", "2026-12-14", "2026-12-21"]);
}

#[test]
fn the_line_runs_through_weekly_medians() {
    let found = weeks(&[
        measured("2026-11-02T07:00:00+09:00", 1.0),
        measured("2026-11-04T07:00:00+09:00", 9.0),
        measured("2026-11-08T07:00:00+09:00", 2.0),
        measured("2026-11-10T07:00:00+09:00", 4.0),
    ]);
    let points: Vec<(f64, usize)> = found.line[0].iter().map(|w| (w.median, w.count)).collect();
    assert_eq!(points, [(2.0, 3), (4.0, 1)]);
    assert_eq!(found.dots.len(), 4);
}

#[test]
fn two_empty_weeks_in_a_row_break_the_line() {
    let found = weeks(&[
        measured("2026-11-02T07:00:00+09:00", 1.0),
        measured("2026-11-09T07:00:00+09:00", 1.0),
        measured("2026-11-23T07:00:00+09:00", 1.0),
        measured("2026-12-14T07:00:00+09:00", 1.0),
    ]);
    let runs: Vec<Vec<&str>> = found
        .line
        .iter()
        .map(|run| run.iter().map(|w| w.week.as_str()).collect())
        .collect();
    assert_eq!(
        runs,
        [
            vec!["2026-11-02", "2026-11-09", "2026-11-23"],
            vec!["2026-12-14"]
        ]
    );
}

#[test]
fn fewer_than_two_weeks_draw_no_line() {
    let found = weeks(&[
        measured("2026-11-02T07:00:00+09:00", 1.0),
        measured("2026-11-03T07:00:00+09:00", 2.0),
    ]);
    assert!(found.line.is_empty());
    assert_eq!(found.dots.len(), 2);
}

#[test]
fn sits_without_the_measure_are_listed_by_kind() {
    let found = weeks(&[
        measured("2026-11-02T07:00:00+09:00", 1.0),
        ("2026-11-03T07:00:00+09:00".into(), Measure::NoSettlingPoint),
        ("2026-11-04T07:00:00+09:00".into(), Measure::TooShort),
    ]);
    assert_eq!(found.dots.len(), 1);
    let kinds: Vec<Measure> = found.missing.iter().map(|m| m.kind).collect();
    assert_eq!(kinds, [Measure::NoSettlingPoint, Measure::TooShort]);
    let json = serde_json::to_string(&found).unwrap();
    assert!(json.contains(
        r#""missing":[{"startedAt":"2026-11-03T07:00:00+09:00","kind":"noSettlingPoint"}"#
    ));
    assert!(json.contains(r#""dots":[{"startedAt":"2026-11-02T07:00:00+09:00","value":1.0}]"#));
}

#[test]
fn a_portrait_step_needs_three_sits() {
    let two = vec![vec![Some(60.0)], vec![Some(62.0)]];
    assert_eq!(portrait(&two)[0], None);
    let three = vec![vec![Some(60.0)], vec![Some(62.0)], vec![Some(64.0)]];
    assert!(portrait(&three)[0].is_some());
    let blank = vec![
        vec![Some(60.0)],
        vec![None],
        vec![Some(64.0)],
        vec![Some(66.0)],
    ];
    assert_eq!(
        portrait(&blank)[0],
        Some(Band {
            median: 64.0,
            low: 62.0,
            high: 65.0
        })
    );
}

#[test]
fn the_band_is_the_median_and_the_middle_half() {
    let curves: Vec<Vec<Option<f64>>> = [60.0, 62.0, 64.0, 70.0]
        .iter()
        .map(|&v| vec![Some(v)])
        .collect();
    assert_eq!(
        portrait(&curves)[0],
        Some(Band {
            median: 63.0,
            low: 61.5,
            high: 65.5
        })
    );
}

#[test]
fn a_portrait_has_a_step_for_every_step_of_the_curves() {
    let curves = vec![vec![Some(60.0); 40]; 3];
    assert_eq!(portrait(&curves).len(), 40);
    assert!(portrait(&[]).is_empty());
}
