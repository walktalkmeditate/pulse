use pulse_core::analysis::beats::{Beat, BeatEvent, BeatStage};
use pulse_core::session::HeartRateSample;

fn sample(at: f64, rr_ms: &[f64]) -> HeartRateSample {
    HeartRateSample {
        at,
        bpm: 60,
        rr_ms: rr_ms.to_vec(),
        contact: Some(true),
    }
}

fn feed(stage: &mut BeatStage, rrs: &[f64]) -> Vec<BeatEvent> {
    let mut at = 0.0;
    let mut events = Vec::new();
    for &rr in rrs {
        at += rr / 1000.0;
        events.extend(stage.push(&sample(at, &[rr])));
    }
    events.extend(stage.end());
    events
}

fn beats(events: &[BeatEvent]) -> Vec<Beat> {
    events
        .iter()
        .filter_map(|e| match e {
            BeatEvent::Beat(b) => Some(*b),
            BeatEvent::RunEnded { .. } => None,
        })
        .collect()
}

#[test]
fn the_last_beat_of_the_first_packet_lands_on_its_arrival() {
    let mut stage = BeatStage::new();
    let mut events = stage.push(&sample(10.0, &[1000.0, 1000.0]));
    events.extend(stage.end());
    let times: Vec<f64> = beats(&events).iter().map(|b| b.at).collect();
    assert_eq!(times, vec![9.0, 10.0]);
}

#[test]
fn later_beats_follow_by_adding_intervals() {
    let mut stage = BeatStage::new();
    let mut events = stage.push(&sample(1.0, &[1000.0]));
    events.extend(stage.push(&sample(2.3, &[800.0, 900.0])));
    events.extend(stage.end());
    let times: Vec<f64> = beats(&events).iter().map(|b| b.at).collect();
    assert_eq!(times, vec![1.0, 1.8, 2.7]);
}

#[test]
fn beats_wait_for_a_long_enough_run_and_five_later_beats() {
    let mut stage = BeatStage::new();
    let mut emitted = Vec::new();
    for i in 1..=35 {
        emitted.push(beats(&stage.push(&sample(f64::from(i), &[1000.0]))).len());
    }
    assert_eq!(emitted[..29].iter().sum::<usize>(), 0);
    assert_eq!(emitted.iter().sum::<usize>(), 30);
}

#[test]
fn a_missed_beat_is_corrected_without_changing_the_count() {
    let mut rrs = vec![1000.0; 20];
    rrs[10] = 2000.0;
    let out = beats(&feed(&mut BeatStage::new(), &rrs));
    assert_eq!(out.len(), 20);
    assert!(out[10].corrected);
    assert_eq!(out[10].rr_ms, 1000.0);
    assert_eq!(out.iter().filter(|b| b.corrected).count(), 1);
}

#[test]
fn an_extra_beat_is_corrected() {
    let mut rrs = vec![1000.0; 20];
    rrs[10] = 500.0;
    let out = beats(&feed(&mut BeatStage::new(), &rrs));
    assert!(out[10].corrected);
    assert_eq!(out[10].rr_ms, 1000.0);
}

#[test]
fn impossible_intervals_are_always_corrected() {
    let mut rrs = vec![250.0; 20];
    rrs[10] = 250.0;
    let out = beats(&feed(&mut BeatStage::new(), &rrs));
    assert!(out.iter().all(|b| b.corrected));
}

#[test]
fn ordinary_variation_is_left_alone() {
    let rrs: Vec<f64> = (0..30)
        .map(|i| 1000.0 + 80.0 * (f64::from(i) * 0.7).sin())
        .collect();
    let out = beats(&feed(&mut BeatStage::new(), &rrs));
    assert!(out.iter().all(|b| !b.corrected));
}

#[test]
fn a_packet_without_contact_ends_the_run() {
    let mut stage = BeatStage::new();
    let mut events = Vec::new();
    for i in 1..=8 {
        events.extend(stage.push(&sample(f64::from(i), &[1000.0])));
    }
    events.extend(stage.push(&HeartRateSample {
        at: 9.0,
        bpm: 60,
        rr_ms: vec![1000.0],
        contact: Some(false),
    }));
    for i in 10..=17 {
        events.extend(stage.push(&sample(f64::from(i), &[1000.0])));
    }
    events.extend(stage.end());
    let ended: Vec<(f64, f64, usize)> = events
        .iter()
        .filter_map(|e| match e {
            BeatEvent::RunEnded { start, end, beats } => Some((*start, *end, *beats)),
            BeatEvent::Beat(_) => None,
        })
        .collect();
    assert_eq!(ended, vec![(1.0, 8.0, 8), (10.0, 17.0, 8)]);
    let out = beats(&events);
    assert!(out[..8].iter().all(|b| b.run == 0));
    assert!(out[8..].iter().all(|b| b.run == 1));
}

#[test]
fn a_long_silence_reanchors_into_a_new_run() {
    let mut stage = BeatStage::new();
    let mut events = Vec::new();
    for i in 1..=8 {
        events.extend(stage.push(&sample(f64::from(i), &[1000.0])));
    }
    events.extend(stage.push(&sample(20.0, &[1000.0])));
    events.extend(stage.end());
    let out = beats(&events);
    assert_eq!(out.last().unwrap().at, 20.0);
    assert_eq!(out.last().unwrap().run, 1);
}

#[test]
fn a_short_run_is_kept_uncorrected() {
    let out = beats(&feed(&mut BeatStage::new(), &[1000.0, 3000.0, 1000.0]));
    assert_eq!(out.len(), 3);
    assert!(out.iter().all(|b| !b.corrected));
}

fn swing(beats: usize, base_bpm: f64, swing_bpm: f64, beats_per_breath: f64) -> Vec<f64> {
    (0..beats)
        .map(|i| {
            let phase = std::f64::consts::TAU * i as f64 / beats_per_breath;
            60_000.0 / (base_bpm + swing_bpm * phase.sin())
        })
        .collect()
}

fn plain_rule_would_flag(rrs: &[f64]) -> bool {
    (0..rrs.len()).any(|k| {
        let lo = k.saturating_sub(5);
        let hi = (k + 5).min(rrs.len() - 1);
        let mut window = rrs[lo..=hi].to_vec();
        window.sort_by(f64::total_cmp);
        let median = window[window.len() / 2];
        (rrs[k] - median).abs() > 0.2 * median
    })
}

#[test]
fn a_strong_breathing_swing_is_not_mistaken_for_artifacts() {
    let rrs = swing(140, 70.0, 15.0, 7.0);
    assert!(plain_rule_would_flag(&rrs));
    let out = beats(&feed(&mut BeatStage::new(), &rrs));
    assert_eq!(out.iter().filter(|b| b.corrected).count(), 0);
}

#[test]
fn a_cluster_of_extra_detections_is_corrected() {
    let mut rrs = vec![1000.0; 30];
    rrs.extend([500.0; 4]);
    rrs.extend([1000.0; 30]);
    let out = beats(&feed(&mut BeatStage::new(), &rrs));
    assert!(out[30..34].iter().all(|b| b.corrected));
    assert_eq!(out.iter().filter(|b| b.corrected).count(), 4);
}

#[test]
fn a_cluster_is_corrected_even_during_a_swing() {
    let clean = swing(120, 60.0, 9.0, 10.0);
    let mut rrs = clean[..60].to_vec();
    for &rr in &clean[60..62] {
        rrs.extend([rr / 2.0, rr / 2.0]);
    }
    rrs.extend(&clean[62..]);
    let out = beats(&feed(&mut BeatStage::new(), &rrs));
    assert!(
        out[60..64].iter().all(|b| b.corrected),
        "{:?}",
        &out[58..66]
    );
}

#[test]
fn a_missed_beat_is_still_caught_during_a_strong_swing() {
    let mut rrs: Vec<f64> = (0..60)
        .map(|i| 60_000.0 / (60.0 + 9.0 * (std::f64::consts::TAU * f64::from(i) / 10.0).sin()))
        .collect();
    rrs[30] *= 2.0;
    let out = beats(&feed(&mut BeatStage::new(), &rrs));
    assert!(out[30].corrected);
    assert_eq!(out.iter().filter(|b| b.corrected).count(), 1);
}
