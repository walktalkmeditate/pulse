use std::f64::consts::TAU;

use pulse_core::analysis::movement::MovementStage;

const HZ: f64 = 50.0;

fn run(seconds: f64, bursts: &[(f64, f64)]) -> Vec<(f64, f64)> {
    let mut stage = MovementStage::new();
    let mut spans = Vec::new();
    let samples = (seconds * HZ) as usize;
    for n in 0..samples {
        let at = n as f64 / HZ;
        let breath = 15.0 * (TAU * 0.1 * at).sin();
        let burst = if bursts.iter().any(|&(s, e)| at >= s && at < e) {
            150.0 * (TAU * 3.0 * at).sin()
        } else {
            0.0
        };
        spans.extend(stage.push(at, [20.0, -990.0 + burst, 130.0 + breath]));
    }
    spans.extend(stage.finish());
    spans
}

#[test]
fn breathing_alone_is_not_movement() {
    assert!(run(120.0, &[]).is_empty());
}

#[test]
fn a_fidget_becomes_one_span() {
    let spans = run(120.0, &[(60.0, 61.5)]);
    assert_eq!(spans.len(), 1);
    let (start, end) = spans[0];
    assert!((60.0..60.2).contains(&start), "start {start}");
    assert!((61.2..=61.5).contains(&end), "end {end}");
}

#[test]
fn a_twitch_shorter_than_a_fifth_of_a_second_is_ignored() {
    assert!(run(120.0, &[(60.0, 60.1)]).is_empty());
}

#[test]
fn movements_less_than_two_seconds_apart_merge() {
    let spans = run(120.0, &[(60.0, 61.0), (62.5, 63.5)]);
    assert_eq!(spans.len(), 1);
    assert!(spans[0].1 > 63.0);
}

#[test]
fn movements_further_apart_stay_separate() {
    assert_eq!(run(120.0, &[(60.0, 61.0), (70.0, 71.0)]).len(), 2);
}

fn breathing(seconds: f64, amplitude_mg: f64, breath_hz: f64) -> Vec<(f64, f64)> {
    let mut stage = MovementStage::new();
    let mut spans = Vec::new();
    for n in 0..(seconds * HZ) as usize {
        let at = n as f64 / HZ;
        let chest = amplitude_mg * (TAU * breath_hz * at).sin();
        spans.extend(stage.push(at, [20.0, -990.0, 130.0 + chest]));
    }
    spans.extend(stage.finish());
    spans
}

#[test]
fn deep_breathing_is_not_movement() {
    assert!(breathing(300.0, 90.0, 0.1).is_empty());
    assert!(breathing(300.0, 60.0, 0.2).is_empty());
}
