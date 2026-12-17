use std::f64::consts::{FRAC_PI_2, TAU};

use pulse_core::analysis::{BreathKind, Output};
use pulse_core::draw::{Drawing, Shape};
use pulse_core::scene::{BellStrike, Motion, Reveal, SEAL_SCALE, SceneKind, SceneState};
use pulse_core::seal::{BOUNDARY_RADIUS, Seal, SealInput};

const LINE_WIDTH: f64 = 1.5 / 400.0;

type Line = ((f64, f64), (f64, f64), f64);

fn meta() -> SealInput {
    SealInput::new("sit-1", "2026-12-17T06:40:00+09:00", "zazen")
}

fn corona() -> SceneState {
    let mut scene = SceneState::new(SceneKind::Corona, meta());
    scene.bell(0.0, BellStrike::Opening);
    scene
}

fn beats(scene: &mut SceneState, from: f64, rrs: &[f64]) -> f64 {
    let mut at = from;
    for &rr in rrs {
        at += rr / 1000.0;
        scene.push(
            at,
            &[Output::Beat {
                at,
                rr_ms: rr,
                corrected: false,
            }],
        );
        scene.raw_beat(at);
    }
    at
}

fn lines(drawing: &Drawing) -> Vec<Line> {
    drawing
        .shapes
        .iter()
        .filter_map(|s| match *s {
            Shape::Line {
                from,
                to,
                width,
                alpha,
            } if (width - LINE_WIDTH).abs() < 1e-12 => Some((from, to, alpha)),
            _ => None,
        })
        .collect()
}

fn radius((x, y): (f64, f64)) -> f64 {
    ((x - 0.5).powi(2) + (y - 0.5).powi(2)).sqrt()
}

fn length(line: &Line) -> f64 {
    radius(line.1) - radius(line.0)
}

fn bands(drawing: &Drawing) -> Vec<Shape> {
    drawing
        .shapes
        .iter()
        .copied()
        .filter(|s| matches!(s, Shape::Band { .. }))
        .collect()
}

fn full_rings(drawing: &Drawing) -> Vec<f64> {
    drawing
        .shapes
        .iter()
        .filter_map(|s| match *s {
            Shape::Arc {
                radius, start, end, ..
            } if end - start >= TAU => Some(radius),
            _ => None,
        })
        .collect()
}

#[test]
fn before_the_opening_bell_there_is_only_a_faint_still_circle() {
    let scene = SceneState::new(SceneKind::Corona, meta());
    let frame = scene.frame(5.0, Motion::Full);
    assert_eq!(frame, scene.frame(9.0, Motion::Full));
    assert_eq!(full_rings(&frame), vec![SEAL_SCALE * BOUNDARY_RADIUS]);
}

#[test]
fn the_opening_bell_ripples_out_to_become_the_boundary() {
    let scene = corona();
    let early = full_rings(&scene.frame(1.0, Motion::Full));
    assert_eq!(early.len(), 1);
    assert!((early[0] - SEAL_SCALE * BOUNDARY_RADIUS * 0.4).abs() < 1e-9);
    let after = scene.frame(3.0, Motion::Full);
    let seal = scene.seal_so_far(3.0);
    let Shape::Arc { radius, start, .. } = after.shapes[0] else {
        panic!("the seal's boundary comes first");
    };
    assert!((radius - SEAL_SCALE * BOUNDARY_RADIUS).abs() < 1e-9);
    assert!((start - (seal.start_angle + 0.07)).abs() < 1e-9);
}

#[test]
fn there_is_one_line_per_recent_beat_up_to_96() {
    let mut scene = corona();
    beats(&mut scene, 3.0, &[1000.0; 50]);
    assert_eq!(lines(&scene.frame(53.5, Motion::Full)).len(), 50);
    beats(&mut scene, 53.0, &[1000.0; 150]);
    assert_eq!(lines(&scene.frame(203.5, Motion::Full)).len(), 96);
}

#[test]
fn the_newest_beat_is_at_the_top_and_older_beats_run_clockwise() {
    let mut scene = corona();
    beats(&mut scene, 3.0, &[1000.0; 10]);
    let drawn = lines(&scene.frame(13.5, Motion::Full));
    let angle = |line: &Line| (line.0.1 - 0.5).atan2(line.0.0 - 0.5);
    assert!((angle(&drawn[0]) + FRAC_PI_2).abs() < 1e-9);
    assert!((angle(&drawn[1]) - (-FRAC_PI_2 + TAU / 96.0)).abs() < 1e-9);
    assert!(drawn[0].2 > drawn[9].2, "older lines are fainter");
}

#[test]
fn a_longer_beat_draws_a_longer_line() {
    let mut scene = corona();
    let end = beats(&mut scene, 3.0, &[900.0, 1100.0, 900.0, 1100.0]);
    let drawn = lines(&scene.frame(end + 1.0, Motion::Full));
    assert!(length(&drawn[0]) > length(&drawn[1]));
    assert!(length(&drawn[2]) > length(&drawn[3]));
}

#[test]
fn each_beat_pops_the_corona_and_the_pop_fades() {
    let mut scene = corona();
    let end = beats(&mut scene, 3.0, &[1000.0; 20]);
    let at_beat = lines(&scene.frame(end, Motion::Full));
    let later = lines(&scene.frame(end + 0.9, Motion::Full));
    assert!(length(&at_beat[0]) > length(&later[0]) + 0.02);
    let much_later = lines(&scene.frame(end + 1.0, Motion::Full));
    assert!((length(&later[0]) - length(&much_later[0])).abs() < 0.001);
}

#[test]
fn the_circle_swells_with_the_in_breath() {
    let mut scene = corona();
    let end = beats(&mut scene, 3.0, &[1000.0; 20]);
    scene.push(
        end,
        &[Output::Breath {
            at: end,
            value: 1.0,
        }],
    );
    let inhaled = radius(lines(&scene.frame(end + 0.9, Motion::Full))[0].0);
    scene.push(
        end,
        &[Output::Breath {
            at: end,
            value: -1.0,
        }],
    );
    let exhaled = radius(lines(&scene.frame(end + 0.9, Motion::Full))[0].0);
    assert!(inhaled > exhaled + 0.02);
}

#[test]
fn reduced_motion_has_no_pop_swell_or_ripples() {
    let mut scene = corona();
    let end = beats(&mut scene, 3.0, &[1000.0; 20]);
    scene.push(
        end,
        &[Output::Breath {
            at: end,
            value: 1.0,
        }],
    );
    scene.push(
        end,
        &[Output::Movement {
            start: end - 2.0,
            end: end - 1.0,
        }],
    );
    let now = lines(&scene.frame(end, Motion::Reduced));
    let later = lines(&scene.frame(end + 0.9, Motion::Reduced));
    assert_eq!(now, later);
    let seal_rings = full_rings(&scene.frame(end + 0.5, Motion::Reduced));
    assert!(
        seal_rings.iter().all(|&r| r < SEAL_SCALE * 0.5),
        "no ripple rings: {seal_rings:?}"
    );
}

#[test]
fn a_movement_sends_a_ripple_outward() {
    let mut scene = corona();
    let end = beats(&mut scene, 3.0, &[1000.0; 20]);
    scene.push(
        end,
        &[Output::Movement {
            start: end - 2.0,
            end: end - 1.0,
        }],
    );
    let outside = |frame: &Drawing| {
        full_rings(frame)
            .into_iter()
            .filter(|&r| r > SEAL_SCALE * BOUNDARY_RADIUS + 0.01)
            .count()
    };
    assert_eq!(outside(&scene.frame(end + 0.5, Motion::Full)), 1);
    assert_eq!(outside(&scene.frame(end + 2.0, Motion::Full)), 0);
}

#[test]
fn when_the_signal_is_lost_the_lines_relax_and_drift() {
    let mut scene = corona();
    let end = beats(
        &mut scene,
        3.0,
        &[900.0, 1100.0, 900.0, 1100.0, 900.0, 1100.0],
    );
    let quiet = lines(&scene.frame(end + 3.0 + 2.5, Motion::Full));
    assert!(quiet.iter().all(|line| (length(line) - 0.012).abs() < 1e-9));
    let later = lines(&scene.frame(end + 3.0 + 12.5, Motion::Full));
    assert_ne!(quiet[0].0, later[0].0, "the corona drifts on its own");
    let mut disconnected = corona();
    let end = beats(&mut disconnected, 3.0, &[900.0, 1100.0, 900.0, 1100.0]);
    disconnected.disconnected(end + 0.1);
    let relaxed = lines(&disconnected.frame(end + 2.2, Motion::Full));
    assert!(
        relaxed
            .iter()
            .all(|line| (length(line) - 0.012).abs() < 1e-9)
    );
}

fn starts(drawing: &Drawing) -> Vec<(f64, f64)> {
    lines(drawing).iter().map(|line| line.0).collect()
}

fn farthest(a: &[(f64, f64)], b: &[(f64, f64)]) -> f64 {
    assert_eq!(a.len(), b.len());
    a.iter()
        .zip(b)
        .map(|(p, q)| (p.0 - q.0).hypot(p.1 - q.1))
        .fold(0.0, f64::max)
}

fn lost_for_five_seconds() -> (SceneState, f64) {
    let mut scene = corona();
    let end = beats(
        &mut scene,
        3.0,
        &[900.0, 1100.0, 900.0, 1100.0, 900.0, 1100.0],
    );
    (scene, end + 3.0 + 5.0)
}

#[test]
fn when_the_heart_returns_the_lines_grow_back_gently() {
    let (mut scene, back) = lost_for_five_seconds();
    scene.raw_beat(back);
    let just_after = lines(&scene.frame(back + 0.05, Motion::Reduced));
    assert!(
        just_after.iter().all(|line| length(line) < 0.012 + 0.003),
        "the lines sprang back in one frame"
    );
    let settled = lines(&scene.frame(back + 2.5, Motion::Reduced));
    assert!(settled.iter().any(|line| length(line) > 0.03));
}

#[test]
fn when_the_heart_returns_the_corona_stays_where_it_drifted() {
    let (mut scene, back) = lost_for_five_seconds();
    let drifted = starts(&scene.frame(back - 0.01, Motion::Full));
    scene.raw_beat(back);
    let returned = starts(&scene.frame(back + 0.05, Motion::Full));
    assert!(farthest(&drifted, &returned) < 0.002);
}

#[test]
fn a_disconnect_lasts_until_the_heart_returns() {
    let mut scene = corona();
    let end = beats(&mut scene, 3.0, &[900.0, 1100.0, 900.0, 1100.0]);
    scene.disconnected(end + 0.1);
    let back = end + 9.0;
    let drifted = starts(&scene.frame(back - 0.01, Motion::Full));
    scene.raw_beat(back);
    let returned = starts(&scene.frame(back + 0.05, Motion::Full));
    assert!(farthest(&drifted, &returned) < 0.002);
    let settled = lines(&scene.frame(back + 2.5, Motion::Reduced));
    assert!(settled.iter().any(|line| length(line) > 0.03));
}

#[test]
fn a_disconnect_during_a_quiet_spell_continues_it() {
    let (mut scene, later) = lost_for_five_seconds();
    let quiet = scene.frame(later, Motion::Full);
    scene.disconnected(later);
    let disconnected = scene.frame(later + 0.05, Motion::Full);
    assert!(farthest(&starts(&quiet), &starts(&disconnected)) < 0.002);
    assert!(
        lines(&disconnected)
            .iter()
            .all(|line| (length(line) - 0.012).abs() < 1e-9)
    );
}

#[test]
fn the_corona_never_responds_to_being_in_step() {
    let mut plain = corona();
    let end = beats(
        &mut plain,
        3.0,
        &[950.0, 1050.0, 980.0, 1020.0, 1000.0, 990.0],
    );
    let mut in_step = plain.clone();
    in_step.push(end, &[Output::InStep { start: 3.0, end }]);
    in_step.push(
        end,
        &[Output::Swing {
            start: 3.0,
            end,
            bpm: 12.0,
        }],
    );
    for now in [end, end + 0.1, end + 0.5] {
        let a = plain.frame(now, Motion::Full);
        let b = in_step.frame(now, Motion::Full);
        assert_eq!(lines(&a), lines(&b));
        assert_eq!(bands(&a), bands(&b));
    }
}

#[test]
fn the_seal_writes_itself_one_breath_at_a_time() {
    let mut scene = corona();
    beats(&mut scene, 3.0, &[1000.0; 20]);
    scene.push(
        30.0,
        &[Output::BreathEvent {
            at: 30.0,
            kind: BreathKind::Inhale,
        }],
    );
    let open = scene.seal_so_far(32.0);
    assert_eq!((open.marks[0].start, open.marks[0].end), (30.0, 32.0));
    let longer = scene.seal_so_far(33.0);
    assert_eq!(longer.marks[0].end, 33.0);
    scene.push(
        34.0,
        &[Output::BreathEvent {
            at: 33.5,
            kind: BreathKind::Exhale,
        }],
    );
    assert_eq!(scene.seal_so_far(36.0).marks[0].end, 33.5);
    assert!(scene.seal_so_far(36.0).settling.is_none());
}

#[test]
fn frames_are_deterministic() {
    let mut scene = corona();
    let end = beats(&mut scene, 3.0, &[950.0, 1050.0, 980.0]);
    assert_eq!(
        scene.frame(end + 0.05, Motion::Full),
        scene.frame(end + 0.05, Motion::Full)
    );
}

fn finished() -> (SceneState, Seal) {
    let mut scene = corona();
    let end = beats(&mut scene, 3.0, &[1000.0; 30]);
    scene.bell(end, BellStrike::Closing);
    let mut input = meta();
    input.duration = end;
    input.heart_rate = vec![(10.0, 60.0), (20.0, 61.0)];
    input.settling = Some(20.0);
    (scene, Seal::build(&input))
}

fn settling_lines(drawing: &Drawing) -> usize {
    drawing
        .shapes
        .iter()
        .filter(|s| matches!(s, Shape::Line { width, .. } if (width - 1.0 / 300.0 * SEAL_SCALE).abs() < 1e-6 || (width - 1.0 / 300.0).abs() < 1e-6))
        .count()
}

#[test]
fn the_corona_reveal_fades_the_lines_then_stamps_the_settling_line() {
    let (scene, seal) = finished();
    let Reveal::Drawing(start) = scene.reveal(&seal, 0.1, Motion::Full) else {
        panic!("the corona reveal is a drawing")
    };
    assert!(!lines(&start).is_empty());
    assert_eq!(settling_lines(&start), 0);
    let Reveal::Drawing(stamping) = scene.reveal(&seal, 1.9, Motion::Full) else {
        panic!("the corona reveal is a drawing")
    };
    assert!(lines(&stamping).is_empty());
    assert_eq!(settling_lines(&stamping), 1);
}

#[test]
fn the_corona_reveal_ends_on_the_finished_seal_at_full_size() {
    let (scene, seal) = finished();
    let total = scene.reveal_secs(Motion::Full);
    assert!((total - 3.1).abs() < 1e-9);
    assert_eq!(
        scene.reveal(&seal, total, Motion::Full),
        Reveal::Drawing(seal.drawing())
    );
}

#[test]
fn the_darkroom_reveal_develops_the_seal_over_eight_seconds() {
    let mut scene = SceneState::new(SceneKind::Darkroom, meta());
    scene.bell(0.0, BellStrike::Opening);
    let (_, seal) = finished();
    assert_eq!(scene.reveal_secs(Motion::Full), 8.0);
    assert_eq!(
        scene.reveal(&seal, 4.0, Motion::Full),
        Reveal::Develop {
            seal: seal.drawing(),
            t: 0.5
        }
    );
    assert_eq!(scene.frame(30.0, Motion::Full), Drawing::default());
}

#[test]
fn reduced_motion_reveals_the_seal_at_once() {
    let (scene, seal) = finished();
    assert_eq!(scene.reveal_secs(Motion::Reduced), 0.0);
    assert_eq!(
        scene.reveal(&seal, 0.0, Motion::Reduced),
        Reveal::Drawing(seal.drawing())
    );
    let darkroom = SceneState::new(SceneKind::Darkroom, meta());
    assert_eq!(
        darkroom.reveal(&seal, 0.0, Motion::Reduced),
        Reveal::Develop {
            seal: seal.drawing(),
            t: 1.0
        }
    );
}
