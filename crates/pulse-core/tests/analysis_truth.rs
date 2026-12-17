//! The analysis checked against the simulator's ground truth.

use std::f64::consts::TAU;
use std::sync::OnceLock;

use pulse_core::analysis::summary::{Measure, Measures, Summary, median, settling_time};
use pulse_core::analysis::{Analysis, BreathKind, GapKind, Output, analyze};
use pulse_core::session::{AccFrame, Session};
use pulse_core::sim::body::{
    MOVEMENT_AT, MOVEMENT_SECS, breath_phase, breath_rate, heart_rate, rsa_amplitude,
};
use pulse_core::sim::simulated_session;

const DURATION: f64 = 1200.0;

fn twenty_minutes() -> &'static (Session, Analysis) {
    static SIT: OnceLock<(Session, Analysis)> = OnceLock::new();
    SIT.get_or_init(|| {
        let session = simulated_session(
            42,
            DURATION,
            "2026-12-16T07:30:00-08:00",
            "2026-12-16T07:50:00-08:00",
            "breath",
        );
        let analysis = analyze(&session);
        (session, analysis)
    })
}

fn measures() -> &'static Measures {
    &twenty_minutes().1.measures
}

fn outputs() -> &'static [Output] {
    &twenty_minutes().1.outputs
}

fn true_inhales(until: f64) -> Vec<f64> {
    let target = 1.5 * std::f64::consts::PI;
    let mut found = Vec::new();
    let mut previous = (breath_phase(0.0) - target).rem_euclid(TAU);
    let mut at = 0.0;
    while at < until {
        at += 0.001;
        let current = (breath_phase(at) - target).rem_euclid(TAU);
        if current < previous {
            found.push(at);
        }
        previous = current;
    }
    found
}

fn detected_inhales() -> Vec<f64> {
    outputs()
        .iter()
        .filter_map(|o| match o {
            Output::BreathEvent {
                at,
                kind: BreathKind::Inhale,
            } => Some(*at),
            _ => None,
        })
        .collect()
}

fn nearest(values: &[f64], at: f64) -> f64 {
    values
        .iter()
        .map(|v| (v - at).abs())
        .fold(f64::INFINITY, f64::min)
}

#[test]
fn settling_time_matches_the_simulated_body() {
    let truth: Vec<(f64, f64)> = (1..=DURATION as usize)
        .map(|t| (t as f64, heart_rate(t as f64)))
        .collect();
    let expected = settling_time(&truth, DURATION).value().unwrap();
    let measured = measures().settling_secs.value().unwrap();
    assert!(
        (measured - expected).abs() <= 30.0,
        "settled at {measured}, the body settles at {expected}"
    );
}

#[test]
fn breath_rate_matches_the_simulated_body() {
    let inhales = true_inhales(DURATION);
    let truth = median(
        &inhales
            .windows(2)
            .map(|w| breath_rate((w[0] + w[1]) / 2.0))
            .collect::<Vec<_>>(),
    )
    .unwrap();
    let measured = measures().breath_rate.value().unwrap();
    assert!(
        (measured - truth).abs() <= 0.5,
        "{measured} breaths/min, truth {truth}"
    );
}

#[test]
fn inhales_land_on_the_true_low_points() {
    let truth: Vec<f64> = true_inhales(DURATION)
        .into_iter()
        .filter(|&t| t > 60.0)
        .collect();
    let detected: Vec<f64> = detected_inhales()
        .into_iter()
        .filter(|&t| t > 60.0)
        .collect();
    for &at in &detected {
        assert!(
            nearest(&truth, at) <= 1.0,
            "inhale at {at} matches no true inhale"
        );
    }
    let found = truth
        .iter()
        .filter(|&&t| nearest(&detected, t) <= 1.0)
        .count();
    assert!(
        found as f64 >= 0.9 * truth.len() as f64,
        "found {found} of {} true inhales",
        truth.len()
    );
}

#[test]
fn swing_matches_the_simulated_body() {
    let inhales = true_inhales(DURATION);
    let truth = median(
        &inhales
            .windows(2)
            .map(|w| 2.0 * rsa_amplitude((w[0] + w[1]) / 2.0))
            .collect::<Vec<_>>(),
    )
    .unwrap();
    let measured = measures().swing_bpm.value().unwrap();
    assert!(
        (measured - truth).abs() <= 0.3 * truth,
        "swing {measured}, truth {truth}"
    );
}

#[test]
fn the_settled_half_is_mostly_in_step() {
    let in_step_second_half: f64 = outputs()
        .iter()
        .filter_map(|o| match o {
            Output::InStep { start, end } => Some((start.max(DURATION / 2.0), end.min(DURATION))),
            _ => None,
        })
        .map(|(s, e)| (e - s).max(0.0))
        .sum();
    assert!(
        in_step_second_half >= 0.5 * DURATION / 2.0,
        "{in_step_second_half} s in step"
    );
}

#[test]
fn the_fidget_is_the_only_movement() {
    let spans: Vec<(f64, f64)> = outputs()
        .iter()
        .filter_map(|o| match o {
            Output::Movement { start, end } => Some((*start, *end)),
            _ => None,
        })
        .collect();
    assert_eq!(spans.len(), 1, "{spans:?}");
    let (start, end) = spans[0];
    assert!(start <= MOVEMENT_AT + 0.2 && end >= MOVEMENT_AT);
    assert!((end - (MOVEMENT_AT + MOVEMENT_SECS)).abs() <= 2.0);
}

#[test]
fn a_clean_simulated_sit_has_no_low_signal_and_plausible_hrv() {
    let m = measures();
    assert_eq!(m.low_signal_secs, 0.0);
    assert!(
        m.corrected_percent < 1.0,
        "{}% corrected",
        m.corrected_percent
    );
    assert!(matches!(m.rmssd_ms, Measure::Measured(v) if v > 5.0 && v < 200.0));
    assert!(matches!(m.sdnn_ms, Measure::Measured(v) if v > 5.0 && v < 300.0));
    assert!(matches!(m.mean_heart_rate, Measure::Measured(v) if (60.0..70.0).contains(&v)));
    assert!(matches!(m.plateau_heart_rate, Measure::Measured(v) if (59.0..63.0).contains(&v)));
    assert_eq!(twenty_minutes().1.skipped, 0);
}

#[test]
fn a_heartbeat_only_sit_has_no_breath_data() {
    let mut session = twenty_minutes().0.clone();
    session.streams.accelerometer = None;
    let m = analyze(&session).measures;
    assert_eq!(m.breath_rate, Measure::NoBreathData);
    assert_eq!(m.swing_bpm, Measure::NoBreathData);
    assert_eq!(m.movement_count, 0);
    assert!(matches!(m.settling_secs, Measure::Measured(_)));
}

#[test]
fn a_two_minute_sit_is_too_short_to_settle() {
    let session = simulated_session(
        7,
        120.0,
        "2026-12-16T07:30:00-08:00",
        "2026-12-16T07:32:00-08:00",
        "breath",
    );
    let m = analyze(&session).measures;
    assert_eq!(m.settling_secs, Measure::TooShort);
    assert!(matches!(m.rmssd_ms, Measure::Measured(_)));
}

fn split_into_single_samples(frames: &[AccFrame]) -> Vec<AccFrame> {
    frames
        .iter()
        .flat_map(|frame| {
            let (samples, _) = frame.xyz.as_chunks::<3>();
            let count = samples.len();
            samples.iter().enumerate().map(move |(i, xyz)| {
                let back = (count - 1 - i) as u64;
                AccFrame {
                    device_time: frame.device_time - back * 20_000_000,
                    at: frame.at - back as f64 / 50.0,
                    xyz: xyz.to_vec(),
                }
            })
        })
        .collect()
}

fn rank(output: &Output) -> (u8, f64) {
    match output {
        Output::Beat { at, .. } => (0, *at),
        Output::HeartRate { at, .. } => (1, *at),
        Output::Rmssd { at, .. } => (2, *at),
        Output::LowSignal { start, .. } => (3, *start),
        Output::Breath { at, .. } => (4, *at),
        Output::BreathEvent { at, .. } => (5, *at),
        Output::Movement { start, .. } => (6, *start),
        Output::Swing { start, .. } => (7, *start),
        Output::InStep { start, .. } => (8, *start),
        Output::Gap { start, .. } => (9, *start),
    }
}

fn by_kind_and_time(outputs: &[Output]) -> Vec<Output> {
    let mut sorted = outputs.to_vec();
    sorted.sort_by(|a, b| {
        let (ra, ta) = rank(a);
        let (rb, tb) = rank(b);
        ra.cmp(&rb).then(ta.total_cmp(&tb))
    });
    sorted
}

#[test]
fn splitting_accelerometer_frames_changes_nothing() {
    let (session, whole) = twenty_minutes();
    let mut split = session.clone();
    if let Some(acc) = split.streams.accelerometer.as_mut() {
        acc.frames = split_into_single_samples(&acc.frames);
    }
    let pieces = analyze(&split);
    assert_eq!(pieces.measures, whole.measures);
    assert_eq!(
        by_kind_and_time(&pieces.outputs),
        by_kind_and_time(&whole.outputs)
    );
}

#[test]
fn analyzing_twice_gives_the_same_answer() {
    let (session, first) = twenty_minutes();
    assert_eq!(&analyze(session), first);
}

#[test]
fn the_summary_carries_the_version_and_the_sit() {
    let (session, analysis) = twenty_minutes();
    let summary = Summary::new(session, analysis.measures.clone(), DURATION);
    let json = serde_json::to_value(&summary).unwrap();
    assert_eq!(json["analysisVersion"], 2);
    assert_eq!(json["practice"], "breath");
    assert_eq!(json["durationSecs"], 1200.0);
    assert!(json["settlingSecs"]["measured"].is_number());
    let back: Summary = serde_json::from_value(json).unwrap();
    assert_eq!(back, summary);
}

#[test]
fn a_disconnect_gap_is_never_bridged() {
    use pulse_core::session::{Event, EventKind};
    let (gap_start, gap_end) = (500.0, 560.0);
    let mut session = twenty_minutes().0.clone();
    let outside = |at: f64| at < gap_start || at > gap_end;
    session.streams.heart_rate.retain(|s| outside(s.at));
    if let Some(acc) = session.streams.accelerometer.as_mut() {
        acc.frames.retain(|f| outside(f.at));
    }
    session.events.push(Event {
        at: gap_start,
        kind: EventKind::Disconnected,
    });
    session.events.push(Event {
        at: gap_end,
        kind: EventKind::Reconnected,
    });
    let analysis = analyze(&session);
    for output in &analysis.outputs {
        match *output {
            Output::Swing { start, end, .. } | Output::InStep { start, end } => {
                assert!(
                    end <= gap_start || start >= gap_end,
                    "{output:?} bridges the gap"
                );
            }
            Output::Rmssd { at, ms: Some(_) } => {
                assert!(
                    at <= gap_start || at - 60.0 >= gap_end - 2.0,
                    "RMSSD at {at} spans the gap"
                );
            }
            _ => {}
        }
    }
    assert!(matches!(
        analysis.measures.settling_secs,
        Measure::Measured(_)
    ));
    assert!(matches!(
        analysis.measures.breath_rate,
        Measure::Measured(_)
    ));
}

fn gaps(outputs: &[Output]) -> Vec<(f64, f64)> {
    outputs
        .iter()
        .filter_map(|o| match *o {
            Output::Gap { start, end, .. } => Some((start, end)),
            _ => None,
        })
        .collect()
}

fn with_disconnect(gap_start: f64, gap_end: Option<f64>) -> Session {
    use pulse_core::session::{Event, EventKind};
    let mut session = twenty_minutes().0.clone();
    let outside = |at: f64| at < gap_start || gap_end.is_some_and(|end| at > end);
    session.streams.heart_rate.retain(|s| outside(s.at));
    if let Some(acc) = session.streams.accelerometer.as_mut() {
        acc.frames.retain(|f| outside(f.at));
    }
    session.events.push(Event {
        at: gap_start,
        kind: EventKind::Disconnected,
    });
    if let Some(end) = gap_end {
        session.events.push(Event {
            at: end,
            kind: EventKind::Reconnected,
        });
    }
    session.events.sort_by(|a, b| a.at.total_cmp(&b.at));
    session
}

fn gaps_of(outputs: &[Output], wanted: GapKind) -> Vec<(f64, f64)> {
    outputs
        .iter()
        .filter_map(|o| match *o {
            Output::Gap { start, end, kind } if kind == wanted => Some((start, end)),
            _ => None,
        })
        .collect()
}

fn without_heart(from: f64, to: f64) -> Session {
    let mut session = twenty_minutes().0.clone();
    session
        .streams
        .heart_rate
        .retain(|s| s.at < from || s.at > to);
    session
}

#[test]
fn lost_contact_is_a_heart_gap_while_the_chest_keeps_moving() {
    let analysis = analyze(&without_heart(600.0, 660.0));
    let heart = gaps_of(&analysis.outputs, GapKind::Heart);
    assert!(
        heart.iter().any(|&(start, end)| (595.0..=600.0).contains(&start) && (660.0..=665.0).contains(&end)),
        "heart gaps: {heart:?}"
    );
    assert_eq!(gaps_of(&analysis.outputs, GapKind::Motion), vec![]);
}

#[test]
fn a_heart_that_returns_near_the_end_leaves_no_gap_to_the_end() {
    let analysis = analyze(&without_heart(1150.0, 1180.0));
    let found = gaps(&analysis.outputs);
    assert!(
        found.iter().all(|&(_, end)| end < DURATION),
        "gaps: {found:?}"
    );
    assert_eq!(found.len(), 1, "gaps: {found:?}");
}

#[test]
fn a_disconnect_is_a_motion_gap_too() {
    let analysis = analyze(&with_disconnect(500.0, Some(560.0)));
    assert_eq!(gaps_of(&analysis.outputs, GapKind::Motion).len(), 1);
    assert_eq!(gaps_of(&analysis.outputs, GapKind::Heart).len(), 1);
    let never = analyze(&with_disconnect(1100.0, None));
    assert!(
        gaps_of(&never.outputs, GapKind::Motion)
            .iter()
            .any(|&(_, end)| end == DURATION),
        "the chest's silence runs to the end too"
    );
}

#[test]
fn a_clean_sit_reports_no_gaps() {
    assert_eq!(gaps(outputs()), vec![]);
}

#[test]
fn a_disconnect_is_reported_as_a_gap() {
    let analysis = analyze(&with_disconnect(500.0, Some(560.0)));
    let found = gaps(&analysis.outputs);
    assert!(!found.is_empty(), "no gap reported");
    for (start, end) in &found {
        assert!((490.0..=500.0).contains(start), "gap starts at {start}");
        assert!((555.0..=565.0).contains(end), "gap ends at {end}");
    }
}

#[test]
fn a_disconnect_that_never_recovers_is_a_gap_to_the_end() {
    let session = with_disconnect(1100.0, None);
    let analysis = analyze(&session);
    let found = gaps(&analysis.outputs);
    assert!(
        found
            .iter()
            .any(|&(start, end)| (1090.0..=1100.0).contains(&start) && end == DURATION),
        "gaps: {found:?}"
    );
}

#[test]
fn gaps_are_the_same_however_the_frames_are_split() {
    let session = with_disconnect(500.0, Some(560.0));
    let mut split = session.clone();
    if let Some(acc) = split.streams.accelerometer.as_mut() {
        acc.frames = split_into_single_samples(&acc.frames);
    }
    assert_eq!(
        gaps(&by_kind_and_time(&analyze(&split).outputs)),
        gaps(&by_kind_and_time(&analyze(&session).outputs))
    );
}

#[test]
fn duplicate_frames_are_skipped_not_fatal() {
    let (session, original) = twenty_minutes();
    let mut doubled = session.clone();
    if let Some(acc) = doubled.streams.accelerometer.as_mut() {
        let copy = acc.frames[100].clone();
        acc.frames.insert(101, copy);
    }
    let analysis = analyze(&doubled);
    assert_eq!(analysis.skipped, 36);
    assert_eq!(analysis.measures, original.measures);
}

#[test]
fn a_sit_that_ends_before_any_data_reports_nothing_measured() {
    use pulse_core::session::{Event, EventKind};
    let mut session = twenty_minutes().0.clone();
    session.streams.heart_rate.clear();
    if let Some(acc) = session.streams.accelerometer.as_mut() {
        acc.frames.clear();
    }
    session.events = vec![
        Event {
            at: 0.0,
            kind: EventKind::Bell,
        },
        Event {
            at: 0.5,
            kind: EventKind::EndedEarly,
        },
    ];
    let m = analyze(&session).measures;
    assert_eq!(m.mean_heart_rate, Measure::TooShort);
    assert_eq!(m.rmssd_ms, Measure::TooShort);
    assert_eq!(m.settling_secs, Measure::TooShort);
    assert_eq!(m.breath_rate, Measure::NoBreathData);
    assert_eq!(m.corrected_percent, 0.0);
    assert_eq!(m.movement_count, 0);
}

#[test]
fn swing_and_in_step_never_overlap_low_signal() {
    let mut session = twenty_minutes().0.clone();
    for sample in session
        .streams
        .heart_rate
        .iter_mut()
        .filter(|s| (600.0..720.0).contains(&s.at))
    {
        sample.rr_ms = vec![250.0; 4];
    }
    let analysis = analyze(&session);
    let stretches: Vec<(f64, f64)> = analysis
        .outputs
        .iter()
        .filter_map(|o| match o {
            Output::LowSignal { start, end } => Some((*start, *end)),
            _ => None,
        })
        .collect();
    assert!(!stretches.is_empty());
    for output in &analysis.outputs {
        if let Output::Swing { start, end, .. } | Output::InStep { start, end } = *output {
            for &(s, e) in &stretches {
                assert!(
                    end <= s || start >= e,
                    "{output:?} overlaps low signal {s}..{e}"
                );
            }
        }
    }
}

#[test]
fn duplicate_heart_rate_packets_are_skipped_not_counted_twice() {
    let (session, original) = twenty_minutes();
    let mut doubled = session.clone();
    let copy = doubled.streams.heart_rate[300].clone();
    doubled.streams.heart_rate.insert(301, copy);
    let analysis = analyze(&doubled);
    assert_eq!(analysis.skipped, 1);
    assert_eq!(analysis.measures, original.measures);
}

#[test]
fn an_absurd_timestamp_is_skipped_instead_of_stalling() {
    let (session, original) = twenty_minutes();
    let mut corrupt = session.clone();
    let mut wild = corrupt.streams.heart_rate[10].clone();
    wild.at = 1e12;
    corrupt.streams.heart_rate.push(wild);
    let started = std::time::Instant::now();
    let analysis = analyze(&corrupt);
    assert!(started.elapsed().as_secs() < 30);
    assert_eq!(analysis.skipped, 1);
    assert_eq!(analysis.measures, original.measures);
}
