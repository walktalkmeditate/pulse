use std::f64::consts::TAU;

use pulse_core::analysis::beats::Beat;
use pulse_core::analysis::breath::{BreathKind, BreathOutput, BreathStage};

const HZ: f64 = 50.0;
const BREATH_HZ: f64 = 0.1;
const HEART_LAG_SECS: f64 = 5.0;

struct Chest {
    axis: [f64; 3],
    amplitude_mg: f64,
}

fn chest_sample(chest: &Chest, at: f64) -> [f64; 3] {
    let displacement = chest.amplitude_mg * (TAU * BREATH_HZ * at).sin();
    let gravity = [20.0, -990.0, 130.0];
    std::array::from_fn(|i| gravity[i] + chest.axis[i] * displacement)
}

fn heart_beats(seconds: f64, swing_bpm: f64) -> Vec<Beat> {
    let mut beats = Vec::new();
    let mut at = 0.0;
    while at < seconds {
        let bpm = 60.0 + swing_bpm * (TAU * BREATH_HZ * at).sin();
        let rr_ms = 60_000.0 / bpm;
        at += rr_ms / 1000.0;
        beats.push(Beat {
            at,
            rr_ms,
            corrected: false,
            run: 0,
        });
    }
    beats
}

fn run(
    chest: &Chest,
    seconds: f64,
    swing_bpm: f64,
    moving: impl Fn(f64) -> bool,
) -> Vec<BreathOutput> {
    drive(BreathStage::new(), chest, seconds, swing_bpm, moving, None)
}

fn drive(
    mut stage: BreathStage,
    chest: &Chest,
    seconds: f64,
    swing_bpm: f64,
    moving: impl Fn(f64) -> bool,
    reset_at: Option<f64>,
) -> Vec<BreathOutput> {
    let beats = heart_beats(seconds, swing_bpm);
    let mut next_beat = 0;
    let mut out = Vec::new();
    for n in 0..(seconds * HZ) as usize {
        let at = n as f64 / HZ;
        if reset_at == Some(at) {
            stage.reset();
        }
        out.extend(stage.push_sample(at, chest_sample(chest, at), moving(at)));
        while next_beat < beats.len() && beats[next_beat].at <= at - HEART_LAG_SECS {
            stage.push_beat(&beats[next_beat]);
            next_beat += 1;
        }
    }
    out
}

fn events(out: &[BreathOutput], kind: BreathKind, after: f64) -> Vec<f64> {
    out.iter()
        .filter_map(|o| match o {
            BreathOutput::Event { at, kind: k } if *k == kind && *at > after => Some(*at),
            _ => None,
        })
        .collect()
}

fn assert_on_true_inhales(inhales: &[f64]) {
    assert!(!inhales.is_empty());
    for &at in inhales {
        let cycles = at * BREATH_HZ - 0.75;
        let off_secs = (cycles - cycles.round()).abs() / BREATH_HZ;
        assert!(
            off_secs < 1.0,
            "inhale at {at} is {off_secs} s from a true low point"
        );
    }
}

fn assert_on_high_points(inhales: &[f64]) {
    assert!(!inhales.is_empty());
    for &at in inhales {
        let cycles = at * BREATH_HZ - 0.25;
        let off_secs = (cycles - cycles.round()).abs() / BREATH_HZ;
        assert!(off_secs < 1.0, "inhale at {at} should sit on a high point");
    }
}

const UPRIGHT: Chest = Chest {
    axis: [0.0, 0.0, 1.0],
    amplitude_mg: 15.0,
};

const INVERTED: Chest = Chest {
    axis: [0.0, 0.0, -1.0],
    amplitude_mg: 15.0,
};

#[test]
fn inhales_land_on_the_low_points_of_the_chest() {
    let out = run(&UPRIGHT, 120.0, 5.0, |_| false);
    let inhales = events(&out, BreathKind::Inhale, 20.0);
    assert_on_true_inhales(&inhales);
    assert!(
        (9..=11).contains(&inhales.len()),
        "{} inhales in 100 s",
        inhales.len()
    );
}

#[test]
fn inhales_and_exhales_alternate() {
    let out = run(&UPRIGHT, 120.0, 5.0, |_| false);
    let kinds: Vec<BreathKind> = out
        .iter()
        .filter_map(|o| match o {
            BreathOutput::Event { kind, .. } => Some(*kind),
            BreathOutput::Live { .. } => None,
        })
        .collect();
    assert!(kinds.windows(2).all(|w| w[0] != w[1]));
}

#[test]
fn the_live_signal_follows_the_chest_ten_times_a_second() {
    let out = run(&UPRIGHT, 120.0, 5.0, |_| false);
    let live: Vec<(f64, f64)> = out
        .iter()
        .filter_map(|o| match o {
            BreathOutput::Live { at, value } => Some((*at, *value)),
            BreathOutput::Event { .. } => None,
        })
        .filter(|(at, _)| *at > 40.0)
        .collect();
    assert!(
        (790..=810).contains(&live.len()),
        "{} live values in 80 s",
        live.len()
    );
    assert!(live.iter().all(|(_, v)| (-1.0..=1.0).contains(v)));
    let agreement: f64 = live
        .iter()
        .map(|&(at, v)| v * (TAU * BREATH_HZ * (at - 0.5)).sin())
        .sum::<f64>()
        / live.len() as f64;
    assert!(agreement > 0.3, "agreement {agreement}");
}

#[test]
fn a_rotated_strap_finds_the_same_breaths() {
    let s = std::f64::consts::FRAC_1_SQRT_2;
    let rotated = Chest {
        axis: [s, s, 0.0],
        amplitude_mg: 15.0,
    };
    assert_on_true_inhales(&events(
        &run(&rotated, 120.0, 5.0, |_| false),
        BreathKind::Inhale,
        20.0,
    ));
}

#[test]
fn an_upside_down_strap_is_set_right_by_the_heart() {
    let inverted = Chest {
        axis: [0.0, 0.0, -1.0],
        amplitude_mg: 15.0,
    };
    let out = run(&inverted, 240.0, 5.0, |_| false);
    assert_on_true_inhales(&events(&out, BreathKind::Inhale, 90.0));
}

#[test]
fn nothing_is_detected_while_moving() {
    let out = run(&UPRIGHT, 120.0, 5.0, |at| (60.0..80.0).contains(&at));
    assert!(
        events(&out, BreathKind::Inhale, 0.0)
            .iter()
            .chain(&events(&out, BreathKind::Exhale, 0.0))
            .all(|&at| !(60.5..80.0).contains(&at))
    );
}

#[test]
fn nothing_comes_out_during_the_first_ten_seconds() {
    let out = run(&UPRIGHT, 9.5, 5.0, |_| false);
    assert!(out.is_empty());
}

#[test]
fn without_a_heart_swing_an_upside_down_strap_stays_upside_down() {
    let inhales = events(
        &run(&INVERTED, 240.0, 0.0, |_| false),
        BreathKind::Inhale,
        90.0,
    );
    assert_on_high_points(&inhales);
}

#[test]
fn a_taught_direction_sets_an_upside_down_strap_right_without_the_heart() {
    let taught = BreathStage::with_inhale(Some([0.0, 0.0, -1.0]));
    let out = drive(taught, &INVERTED, 240.0, 0.0, |_| false, None);
    assert_on_true_inhales(&events(&out, BreathKind::Inhale, 30.0));
}

#[test]
fn a_taught_direction_outweighs_the_heart() {
    let taught_backwards = BreathStage::with_inhale(Some([0.0, 0.0, 1.0]));
    let out = drive(taught_backwards, &INVERTED, 240.0, 5.0, |_| false, None);
    assert_on_high_points(&events(&out, BreathKind::Inhale, 90.0));
}

#[test]
fn a_taught_direction_of_nothing_is_no_direction() {
    let taught = BreathStage::with_inhale(Some([0.0, 0.0, 0.0]));
    let out = drive(taught, &UPRIGHT, 120.0, 5.0, |_| false, None);
    assert_on_true_inhales(&events(&out, BreathKind::Inhale, 20.0));
}

#[test]
fn a_taught_direction_survives_a_reset() {
    let taught_backwards = BreathStage::with_inhale(Some([0.0, 0.0, 1.0]));
    let out = drive(
        taught_backwards,
        &INVERTED,
        360.0,
        5.0,
        |_| false,
        Some(120.0),
    );
    assert_on_high_points(&events(&out, BreathKind::Inhale, 210.0));
}

fn noise(state: &mut u64) -> f64 {
    *state = state
        .wrapping_mul(6_364_136_223_846_793_005)
        .wrapping_add(1_442_695_040_888_963_407);
    let unit = (*state >> 11) as f64 / (1u64 << 53) as f64;
    (unit - 0.5) * 2.0 * 3.0_f64.sqrt() * 3.0
}

#[test]
fn a_still_chest_with_noise_and_slow_drift_produces_no_breaths() {
    for wander_hz in [0.1, 0.25] {
        let mut stage = BreathStage::new();
        let mut state = 7_u64;
        let mut out = Vec::new();
        for n in 0..(240.0 * HZ) as usize {
            let at = n as f64 / HZ;
            let wander = 2.0 * (TAU * wander_hz * at).sin();
            let xyz = [
                20.0 + noise(&mut state),
                -990.0 + noise(&mut state),
                130.0 + wander + noise(&mut state),
            ];
            out.extend(stage.push_sample(at, xyz, false));
        }
        assert!(out.iter().any(|o| matches!(o, BreathOutput::Live { .. })));
        let events = out
            .iter()
            .filter(|o| matches!(o, BreathOutput::Event { .. }))
            .count();
        assert_eq!(
            events, 0,
            "{events} phantom breath events with {wander_hz} Hz drift"
        );
    }
}

#[test]
fn heartbeat_vibration_on_another_axis_does_not_take_over_the_breath() {
    let mut stage = BreathStage::new();
    let mut out = Vec::new();
    for n in 0..(240.0 * HZ) as usize {
        let at = n as f64 / HZ;
        let breath = 6.0 * (TAU * BREATH_HZ * at).sin();
        let since_beat = at % 0.9;
        let thump = if since_beat < 0.1 {
            40.0 * (TAU * 8.0 * since_beat).sin()
        } else {
            0.0
        };
        out.extend(stage.push_sample(at, [20.0, -990.0 + breath, 130.0 + thump], false));
    }
    let inhales = events(&out, BreathKind::Inhale, 60.0);
    assert_on_true_inhales(&inhales);
    assert!(
        (17..=19).contains(&inhales.len()),
        "{} inhales in 180 s",
        inhales.len()
    );
}
