use pulse_core::analysis::beats::Beat;
use pulse_core::analysis::hrv::{HrvEvent, HrvStage, root_mean_square, standard_deviation};

fn beat_train(rrs: &[f64], corrected: impl Fn(usize) -> bool) -> Vec<Beat> {
    let mut at = 0.0;
    rrs.iter()
        .enumerate()
        .map(|(i, &rr_ms)| {
            at += rr_ms / 1000.0;
            Beat {
                at,
                rr_ms,
                corrected: corrected(i),
                run: 0,
            }
        })
        .collect()
}

fn run(stage: &mut HrvStage, beats: &[Beat], duration: f64) -> Vec<HrvEvent> {
    let mut events: Vec<HrvEvent> = beats.iter().flat_map(|b| stage.push_beat(b)).collect();
    events.extend(stage.finish(duration));
    events
}

fn rmssd_points(events: &[HrvEvent]) -> Vec<(f64, Option<f64>)> {
    events
        .iter()
        .filter_map(|e| match e {
            HrvEvent::Rmssd { at, ms } => Some((*at, *ms)),
            _ => None,
        })
        .collect()
}

fn low_signal(events: &[HrvEvent]) -> Vec<(f64, f64)> {
    events
        .iter()
        .filter_map(|e| match e {
            HrvEvent::LowSignal { start, end } => Some((*start, *end)),
            _ => None,
        })
        .collect()
}

#[test]
fn rms_and_standard_deviation_are_exact() {
    assert_eq!(root_mean_square(&[3.0, -4.0]), (12.5_f64).sqrt());
    assert_eq!(
        standard_deviation(&[2.0, 4.0, 4.0, 4.0, 5.0, 5.0, 7.0, 9.0]),
        2.0
    );
}

#[test]
fn heart_rate_points_come_once_a_second_from_the_last_five_seconds() {
    let beats = beat_train(&[1000.0; 12], |_| false);
    let mut stage = HrvStage::new();
    let events = run(&mut stage, &beats, 12.0);
    let points: Vec<(f64, f64)> = events
        .iter()
        .filter_map(|e| match e {
            HrvEvent::HeartRate { at, bpm } => Some((*at, *bpm)),
            _ => None,
        })
        .collect();
    assert_eq!(points.first(), Some(&(1.0, 60.0)));
    assert_eq!(points.len(), 12);
    assert!(points.iter().all(|&(_, bpm)| bpm == 60.0));
}

#[test]
fn rmssd_needs_a_full_minute_of_one_run() {
    let rrs: Vec<f64> = (0..90)
        .map(|i| if i % 2 == 0 { 1000.0 } else { 1020.0 })
        .collect();
    let beats = beat_train(&rrs, |_| false);
    let points = rmssd_points(&run(&mut HrvStage::new(), &beats, 90.0));
    assert!(
        points
            .iter()
            .take_while(|(at, _)| *at < 60.0)
            .all(|(_, ms)| ms.is_none())
    );
    let full: Vec<f64> = points.iter().filter_map(|(_, ms)| *ms).collect();
    assert!(!full.is_empty());
    assert!(full.iter().all(|ms| (ms - 20.0).abs() < 1e-9));
}

#[test]
fn a_window_with_too_many_corrected_beats_is_low_signal() {
    let beats = beat_train(&[1000.0; 200], |i| (100..130).contains(&i));
    let events = run(&mut HrvStage::new(), &beats, 200.0);
    let stretches = low_signal(&events);
    assert_eq!(stretches.len(), 1);
    let (start, end) = stretches[0];
    assert!(start <= 101.0 && end >= 130.0, "stretch {start}..{end}");
    assert!(
        rmssd_points(&events)
            .iter()
            .any(|&(at, ms)| at == 130.0 && ms.is_none())
    );
}

#[test]
fn whole_sit_measures_skip_low_signal_and_need_a_clean_minute() {
    let mut stage = HrvStage::new();
    run(&mut stage, &beat_train(&[1000.0; 30], |_| false), 30.0);
    assert_eq!(stage.whole_sit(), None);

    let rrs: Vec<f64> = (0..120)
        .map(|i| if i % 2 == 0 { 1000.0 } else { 1010.0 })
        .collect();
    let mut stage = HrvStage::new();
    run(&mut stage, &beat_train(&rrs, |_| false), 125.0);
    let whole = stage.whole_sit().unwrap();
    assert!((whole.rmssd_ms - 10.0).abs() < 1e-9);
    assert!((whole.sdnn_ms - 5.0).abs() < 1e-9);
}

#[test]
fn measures_never_reach_across_a_gap() {
    let mut beats = beat_train(&[1000.0; 50], |_| false);
    let later: Vec<Beat> = beat_train(&[1000.0; 50], |_| false)
        .into_iter()
        .map(|b| Beat {
            at: b.at + 100.0,
            run: 1,
            ..b
        })
        .collect();
    beats.extend(later);
    let points = rmssd_points(&run(&mut HrvStage::new(), &beats, 150.0));
    assert!(points.iter().all(|(_, ms)| ms.is_none()));
}

#[test]
fn a_tiny_run_counts_as_low_signal() {
    let mut stage = HrvStage::new();
    let events = stage.end_run(5.0, 7.0, 3);
    let mut all = events;
    all.extend(stage.finish(10.0));
    assert_eq!(low_signal(&all), vec![(5.0, 7.0)]);
}

#[test]
fn heart_rate_points_weigh_time_not_beats() {
    let beats = beat_train(
        &[500.0, 1500.0, 500.0, 1500.0, 500.0, 1500.0, 500.0, 1500.0],
        |_| false,
    );
    let mut stage = HrvStage::new();
    run(&mut stage, &beats, 8.0);
    let (_, bpm) = stage
        .points()
        .iter()
        .copied()
        .find(|&(at, _)| at == 4.0)
        .unwrap();
    assert!((bpm - 60.0).abs() < 1e-9, "{bpm} bpm");
}
