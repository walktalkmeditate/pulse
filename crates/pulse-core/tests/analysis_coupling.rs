use std::f64::consts::TAU;

use pulse_core::analysis::beats::Beat;
use pulse_core::analysis::breath::BreathKind;
use pulse_core::analysis::coupling::{Context, CouplingOutput, CouplingStage};

fn beats(seconds: f64, swing_bpm: f64, period: f64) -> Vec<Beat> {
    let mut out = Vec::new();
    let mut at = 0.0;
    while at < seconds {
        let bpm = 60.0 + swing_bpm * (TAU * at / period).sin();
        let rr_ms = 60_000.0 / bpm;
        at += rr_ms / 1000.0;
        out.push(Beat {
            at,
            rr_ms,
            corrected: false,
            run: 0,
        });
    }
    out
}

fn run(
    inhales: &[f64],
    swing_bpm: f64,
    period: f64,
    context: Context<'_>,
) -> (CouplingStage, Vec<CouplingOutput>) {
    let mut stage = CouplingStage::new();
    for beat in beats(
        inhales.last().copied().unwrap_or(0.0) + 5.0,
        swing_bpm,
        period,
    ) {
        stage.push_beat(&beat);
    }
    for &at in inhales {
        stage.push_event(at, BreathKind::Inhale);
        stage.push_event(at + period / 2.0, BreathKind::Exhale);
    }
    let out = stage.finish(context);
    (stage, out)
}

fn swings(out: &[CouplingOutput]) -> Vec<f64> {
    out.iter()
        .filter_map(|o| match o {
            CouplingOutput::Swing { bpm, .. } => Some(*bpm),
            CouplingOutput::InStep { .. } => None,
        })
        .collect()
}

fn in_steps(out: &[CouplingOutput]) -> Vec<(f64, f64)> {
    out.iter()
        .filter_map(|o| match o {
            CouplingOutput::InStep { start, end } => Some((*start, *end)),
            CouplingOutput::Swing { .. } => None,
        })
        .collect()
}

fn every(period: f64, count: usize, offset: f64) -> Vec<f64> {
    (0..count).map(|i| offset + period * i as f64).collect()
}

#[test]
fn each_cycle_gets_the_swing_of_its_heart_rate() {
    let (stage, out) = run(&every(10.0, 7, 7.5), 5.0, 10.0, Context::default());
    let swings = swings(&out);
    assert_eq!(swings.len(), 6);
    assert!(
        swings.iter().all(|s| (8.0..=10.5).contains(s)),
        "{swings:?}"
    );
    assert_eq!(stage.rates(), &[6.0; 6]);
}

#[test]
fn steady_breaths_with_a_clear_swing_are_in_step() {
    let (_, out) = run(&every(10.0, 7, 7.5), 5.0, 10.0, Context::default());
    assert_eq!(in_steps(&out), vec![(7.5, 67.5)]);
}

#[test]
fn a_flat_heart_is_never_in_step() {
    let (_, out) = run(&every(10.0, 7, 7.5), 0.0, 10.0, Context::default());
    assert!(in_steps(&out).is_empty());
}

#[test]
fn three_steady_breaths_are_not_enough() {
    let (_, out) = run(&every(10.0, 4, 7.5), 5.0, 10.0, Context::default());
    assert!(in_steps(&out).is_empty());
}

#[test]
fn an_uneven_breath_breaks_the_run() {
    let inhales = [7.5, 17.5, 27.5, 37.5, 47.5, 62.5, 72.5, 82.5, 92.5, 102.5];
    let (_, out) = run(&inhales, 5.0, 10.0, Context::default());
    assert_eq!(in_steps(&out), vec![(7.5, 47.5), (62.5, 102.5)]);
}

#[test]
fn cycles_across_movement_or_gaps_are_left_out() {
    let movements = [(30.0, 31.0)];
    let gaps = [(50.0, 52.0)];
    let context = Context {
        movements: &movements,
        gaps: &gaps,
        heart_gaps: &[],
        low_signal: &[],
    };
    let (stage, _) = run(&every(10.0, 7, 7.5), 5.0, 10.0, context);
    assert_eq!(stage.rates().len(), 4);
}

#[test]
fn low_signal_keeps_the_breath_but_not_the_swing() {
    let low = [(30.0, 31.0)];
    let context = Context {
        movements: &[],
        gaps: &[],
        heart_gaps: &[],
        low_signal: &low,
    };
    let (stage, out) = run(&every(10.0, 7, 7.5), 5.0, 10.0, context);
    assert_eq!(stage.rates().len(), 6);
    assert_eq!(swings(&out).len(), 5);
}

#[test]
fn impossible_cycles_are_rejected() {
    let (stage, _) = run(&[5.0, 5.5, 50.0, 60.0], 5.0, 10.0, Context::default());
    assert_eq!(stage.rates(), &[6.0]);
}

#[test]
fn a_breath_of_thirty_seconds_is_counted() {
    let (stage, _) = run(&[5.0, 35.0, 65.0], 5.0, 10.0, Context::default());
    assert_eq!(stage.rates(), &[2.0, 2.0]);
}

#[test]
fn a_heart_gap_keeps_the_breath_but_not_the_swing() {
    let heart_gaps = [(30.0, 31.0)];
    let context = Context {
        movements: &[],
        gaps: &[],
        heart_gaps: &heart_gaps,
        low_signal: &[],
    };
    let (stage, out) = run(&every(10.0, 7, 7.5), 5.0, 10.0, context);
    assert_eq!((stage.rates().len(), swings(&out).len()), (6, 5));
}

#[test]
fn cycles_wait_for_the_watermark() {
    let mut stage = CouplingStage::new();
    for beat in beats(40.0, 5.0, 10.0) {
        stage.push_beat(&beat);
    }
    stage.push_event(7.5, BreathKind::Inhale);
    stage.push_event(17.5, BreathKind::Inhale);
    assert!(stage.advance(17.0, Context::default()).is_empty());
    assert_eq!(swings(&stage.advance(18.0, Context::default())).len(), 1);
}
