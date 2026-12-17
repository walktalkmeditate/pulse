use std::f64::consts::{FRAC_PI_2, TAU};

use pulse_core::analysis::{BreathKind, analyze};
use pulse_core::draw::{Rgb, Shape};
use pulse_core::palette::{Theme, paper, practice_ink};
use pulse_core::seal::{BOUNDARY_RADIUS, Seal, SealInput, Stroke, ring_secs, start_angle};
use pulse_core::sim::simulated_session;

fn input(duration: f64) -> SealInput {
    let mut input = SealInput::new("sit-1", "2026-12-17T06:40:00+09:00", "zazen");
    input.duration = duration;
    input
}

fn breathe(input: &mut SealInput, pairs: &[(f64, f64)]) {
    for &(inhale, exhale) in pairs {
        input.breaths.push((inhale, BreathKind::Inhale));
        input.breaths.push((exhale, BreathKind::Exhale));
    }
}

fn heart(input: &mut SealInput, from: f64, to: f64, bpm: f64) {
    let mut t = from;
    while t < to {
        input.heart_rate.push((t, bpm));
        t += 1.0;
    }
}

fn degrees(angle: f64) -> f64 {
    (angle + FRAC_PI_2).rem_euclid(TAU).to_degrees()
}

fn close(a: f64, b: f64) -> bool {
    (a - b).abs() < 1e-9
}

#[test]
fn one_dash_per_breath() {
    let mut sit = input(600.0);
    breathe(&mut sit, &[(10.0, 13.0), (18.0, 21.5), (26.0, 29.0)]);
    let seal = Seal::build(&sit);
    let dashes: Vec<(f64, f64)> = seal.marks.iter().map(|m| (m.start, m.end)).collect();
    assert_eq!(dashes, vec![(10.0, 13.0), (18.0, 21.5), (26.0, 29.0)]);
    assert!(
        seal.marks
            .iter()
            .all(|m| m.stroke == Stroke::Breath && m.ring == 0)
    );
}

#[test]
fn a_breath_that_crosses_into_the_next_five_minutes_continues_on_the_next_ring() {
    let mut sit = input(600.0);
    breathe(&mut sit, &[(298.0, 302.0)]);
    let seal = Seal::build(&sit);
    let marks: Vec<(usize, f64, f64)> = seal
        .marks
        .iter()
        .map(|m| (m.ring, m.start, m.end))
        .collect();
    assert_eq!(marks, vec![(0, 298.0, 300.0), (1, 300.0, 302.0)]);
    assert!(close(seal.angle(0, 300.0), seal.start_angle + TAU));
    assert!(close(seal.angle(1, 300.0), seal.start_angle));
}

#[test]
fn an_unfinished_in_breath_is_dropped_unless_live() {
    let mut sit = input(120.0);
    breathe(&mut sit, &[(10.0, 13.0)]);
    sit.breaths.push((20.0, BreathKind::Inhale));
    assert_eq!(Seal::build(&sit).marks.len(), 1);
    sit.open_at = Some(22.5);
    let live = Seal::build(&sit);
    assert_eq!(live.marks.len(), 2);
    assert_eq!((live.marks[1].start, live.marks[1].end), (20.0, 22.5));
}

#[test]
fn a_breath_across_a_gap_is_dropped_and_the_gap_is_blank() {
    let mut sit = input(600.0);
    breathe(&mut sit, &[(100.0, 104.0), (118.0, 125.0), (140.0, 144.0)]);
    sit.gaps.push((120.0, 135.0));
    let seal = Seal::build(&sit);
    let starts: Vec<f64> = seal.marks.iter().map(|m| m.start).collect();
    assert_eq!(starts, vec![100.0, 140.0]);
    assert!(
        seal.guides
            .iter()
            .all(|g| g.end <= 120.0 || g.start >= 135.0),
        "guides cross the gap: {:?}",
        seal.guides
    );
}

#[test]
fn a_heart_gap_keeps_breath_dashes_and_guide_rings() {
    let mut sit = input(600.0);
    breathe(&mut sit, &[(100.0, 104.0)]);
    sit.heart_gaps.push((90.0, 110.0));
    let seal = Seal::build(&sit);
    assert_eq!(seal.marks.len(), 1);
    assert!(
        seal.guides
            .iter()
            .any(|g| g.start <= 100.0 && g.end >= 110.0)
    );
}

#[test]
fn a_heart_gap_breaks_heart_only_arcs() {
    let mut sit = input(300.0);
    heart(&mut sit, 0.0, 300.0, 60.0);
    sit.heart_gaps.push((100.0, 150.0));
    let seal = Seal::build(&sit);
    let spans: Vec<(f64, f64)> = seal.marks.iter().map(|m| (m.start, m.end)).collect();
    assert_eq!(spans, vec![(0.0, 100.0), (150.0, 300.0)]);
}

#[test]
fn breaths_recorded_while_contact_was_lost_stay_on_the_seal() {
    let mut session = simulated_session(
        7,
        1200.0,
        "2026-12-17T06:40:00+09:00",
        "2026-12-17T07:00:00+09:00",
        "zazen",
    );
    session
        .streams
        .heart_rate
        .retain(|s| s.at < 600.0 || s.at > 660.0);
    let seal = Seal::build(&SealInput::from_analysis(&session, &analyze(&session)));
    assert!(
        seal.marks.iter().any(|m| m.start > 605.0 && m.end < 655.0),
        "no dashes while contact was lost"
    );
    assert!(
        seal.guides
            .iter()
            .any(|g| g.start <= 605.0 && g.end >= 655.0)
    );
}

#[test]
fn low_signal_keeps_breath_dashes_and_guide_rings() {
    let mut sit = input(600.0);
    breathe(&mut sit, &[(100.0, 104.0)]);
    sit.low_signal.push((90.0, 110.0));
    let seal = Seal::build(&sit);
    assert_eq!(seal.marks.len(), 1);
    assert!(
        seal.guides
            .iter()
            .any(|g| g.start <= 100.0 && g.end >= 110.0)
    );
}

#[test]
fn rings_are_five_minutes_up_to_an_hour() {
    for (duration, secs, rings) in [
        (0.0, 300.0, 1),
        (90.0, 300.0, 1),
        (1200.0, 300.0, 4),
        (1260.0, 300.0, 5),
        (3600.0, 300.0, 12),
        (3660.0, 600.0, 7),
        (7200.0, 600.0, 12),
        (7300.0, 1200.0, 7),
        (14_400.0, 1200.0, 12),
    ] {
        assert_eq!(ring_secs(duration), secs, "{duration} s");
        assert_eq!(Seal::build(&input(duration)).rings(), rings, "{duration} s");
    }
}

#[test]
fn a_bell_that_rings_a_tick_late_adds_no_ring() {
    for (duration, secs, rings) in [
        (300.04, 300.0, 1),
        (1200.04, 300.0, 4),
        (3600.04, 300.0, 12),
        (7200.04, 600.0, 12),
    ] {
        assert_eq!(ring_secs(duration), secs, "{duration} s");
        assert_eq!(Seal::build(&input(duration)).rings(), rings, "{duration} s");
    }
}

fn planned(minutes: f64, now: f64) -> Seal {
    let mut sit = input(now);
    sit.planned = Some(minutes * 60.0);
    breathe(&mut sit, &[(now - 20.0, now - 16.0)]);
    Seal::build(&sit)
}

#[test]
fn a_timed_sit_keeps_its_rings_still_as_it_grows() {
    let early = planned(40.0, 21.0 * 60.0);
    let late = planned(40.0, 36.0 * 60.0);
    assert_eq!(early.rings(), 8);
    assert_eq!(late.rings(), 8);
    for ring in 0..8 {
        assert!(close(early.radius(ring), late.radius(ring)), "ring {ring}");
    }
    assert!(early.guides.iter().all(|guide| guide.end <= 21.0 * 60.0));
}

#[test]
fn a_timed_sit_over_an_hour_has_ten_minute_rings_from_the_start() {
    let seal = planned(90.0, 10.0 * 60.0);
    assert_eq!(seal.ring_secs, 600.0);
    assert_eq!(seal.rings(), 9);
}

#[test]
fn rings_shrink_inward_and_stay_clear_of_the_caption() {
    let seal = Seal::build(&input(3600.0));
    assert!(seal.radius(0) < BOUNDARY_RADIUS);
    for ring in 1..seal.rings() {
        assert!(seal.radius(ring) < seal.radius(ring - 1));
    }
    assert!(seal.radius(seal.rings() - 1) >= 0.215 - 1e-9);
}

#[test]
fn rings_start_where_the_hour_hand_was() {
    assert!((degrees(start_angle("2026-12-17T06:40:00+09:00")) - 200.0).abs() < 1e-9);
    assert!((degrees(start_angle("2026-12-17T21:10:00-08:00")) - 275.0).abs() < 1e-9);
    assert!(degrees(start_angle("2026-12-17T12:00:00Z")).abs() < 1e-9);
    assert!((degrees(start_angle("2026-12-17T06:40:59.750+09:00")) - 200.0).abs() < 1e-9);
    assert!(close(start_angle("not a time"), -FRAC_PI_2));
    assert!(close(start_angle("2026-12-17T25:00:00Z"), -FRAC_PI_2));
}

#[test]
fn the_boundary_opens_where_the_sit_began() {
    let seal = Seal::build(&input(600.0));
    let Shape::Arc {
        radius, start, end, ..
    } = seal.drawing().shapes[0]
    else {
        panic!("the boundary comes first");
    };
    assert!(close(radius, BOUNDARY_RADIUS));
    assert!(close(start, seal.start_angle + 0.07));
    assert!(close(end, seal.start_angle + TAU - 0.07));
}

#[test]
fn rings_are_heavier_where_the_heart_was_faster() {
    let mut sit = input(900.0);
    heart(&mut sit, 0.0, 300.0, 70.0);
    heart(&mut sit, 300.0, 600.0, 60.0);
    heart(&mut sit, 600.0, 900.0, 62.0);
    let seal = Seal::build(&sit);
    assert!(close(seal.weights[0], 1.0));
    assert!(close(seal.weights[1], 0.0));
    assert!(close(seal.weights[2], 0.2));
}

#[test]
fn a_steady_heart_keeps_the_rings_even() {
    let mut sit = input(900.0);
    heart(&mut sit, 0.0, 300.0, 60.0);
    heart(&mut sit, 300.0, 600.0, 61.0);
    heart(&mut sit, 600.0, 900.0, 60.0);
    let seal = Seal::build(&sit);
    assert!(close(seal.weights[1], 1.0 / 8.0));
    assert!(close(seal.weights[0], 0.0) && close(seal.weights[2], 0.0));
}

#[test]
fn low_signal_heart_rate_is_left_out_of_the_ring_weight() {
    let mut sit = input(600.0);
    heart(&mut sit, 0.0, 280.0, 60.0);
    heart(&mut sit, 280.0, 300.0, 120.0);
    heart(&mut sit, 300.0, 600.0, 68.0);
    sit.low_signal.push((280.0, 300.0));
    let seal = Seal::build(&sit);
    assert!(close(seal.weights[0], 0.0));
    assert!(close(seal.weights[1], 1.0));
}

#[test]
fn breaths_in_step_are_drawn_bold() {
    let mut sit = input(600.0);
    heart(&mut sit, 0.0, 600.0, 60.0);
    breathe(&mut sit, &[(10.0, 13.0), (50.0, 53.0)]);
    sit.in_step.push((40.0, 80.0));
    let seal = Seal::build(&sit);
    assert_eq!(seal.marks[0].stroke, Stroke::Breath);
    assert_eq!(seal.marks[1].stroke, Stroke::InStep);
    assert!(seal.mark_width(&seal.marks[1]) > seal.mark_width(&seal.marks[0]));
    let shapes = seal.drawing().shapes;
    let dash_alphas: Vec<f64> = shapes[shapes.len() - 2..]
        .iter()
        .map(|s| match *s {
            Shape::Arc { alpha, .. } => alpha,
            _ => panic!("dashes are arcs"),
        })
        .collect();
    assert_eq!(dash_alphas, vec![0.72, 1.0]);
}

#[test]
fn the_settling_line_crosses_out_from_its_ring() {
    let mut sit = input(1200.0);
    sit.settling = Some(352.0);
    let seal = Seal::build(&sit);
    let lines: Vec<Shape> = seal
        .drawing()
        .shapes
        .into_iter()
        .filter(|s| matches!(s, Shape::Line { .. }))
        .collect();
    assert_eq!(lines.len(), 1);
    let Shape::Line { from, to, .. } = lines[0] else {
        unreachable!()
    };
    let radius = |(x, y): (f64, f64)| ((x - 0.5).powi(2) + (y - 0.5).powi(2)).sqrt();
    assert!(close(radius(from), seal.radius(1) - 0.025));
    assert!(close(radius(to), 0.485));
    let half = seal.drawing_partial(0.5);
    let Some(Shape::Line { to: half_to, .. }) = half
        .shapes
        .iter()
        .copied()
        .find(|s| matches!(s, Shape::Line { .. }))
    else {
        panic!("half-drawn settling line")
    };
    assert!(radius(half_to) < radius(to) && radius(half_to) > radius(from));
    assert!(
        !seal
            .drawing_partial(0.0)
            .shapes
            .iter()
            .any(|s| matches!(s, Shape::Line { .. }))
    );
}

#[test]
fn each_movement_is_a_dot_beside_its_ring() {
    let mut sit = input(1200.0);
    sit.movements.push((420.0, 421.5));
    sit.movements.push((900.0, 901.0));
    let seal = Seal::build(&sit);
    assert_eq!(seal.movements, vec![420.0, 900.0]);
    let dots = seal
        .drawing()
        .shapes
        .iter()
        .filter(|s| matches!(s, Shape::Dot { .. }))
        .count();
    assert_eq!(dots, 2);
}

#[test]
fn a_sit_without_breath_data_gets_solid_heart_arcs() {
    let mut sit = input(600.0);
    heart(&mut sit, 0.0, 600.0, 60.0);
    sit.low_signal.push((100.0, 150.0));
    let seal = Seal::build(&sit);
    assert!(seal.marks.iter().all(|m| m.stroke == Stroke::Heart));
    let spans: Vec<(usize, f64, f64)> = seal
        .marks
        .iter()
        .map(|m| (m.ring, m.start, m.end))
        .collect();
    assert_eq!(
        spans,
        vec![(0, 0.0, 100.0), (0, 150.0, 300.0), (1, 300.0, 600.0)]
    );
    assert!(
        seal.guides
            .iter()
            .all(|g| g.end <= 100.0 || g.start >= 150.0)
    );
}

#[test]
fn a_sit_without_heart_data_shows_only_its_rings() {
    let seal = Seal::build(&input(600.0));
    assert!(seal.marks.is_empty());
    assert!(seal.settling.is_none());
    assert_eq!(seal.weights, vec![0.08, 0.08]);
    assert_eq!(seal.guides.len(), 2);
}

#[test]
fn the_caption_travels_with_the_seal() {
    let mut sit = input(1170.0);
    sit.note = Some("rain on the roof".into());
    let seal = Seal::build(&sit);
    assert_eq!(seal.caption.minutes, 20);
    assert_eq!(seal.caption.practice, "zazen");
    assert_eq!(seal.caption.started_at, "2026-12-17T06:40:00+09:00");
    assert_eq!(seal.caption.note.as_deref(), Some("rain on the roof"));
}

#[test]
fn a_simulated_sit_has_a_dash_for_every_detected_breath() {
    let session = simulated_session(
        7,
        1200.0,
        "2026-12-17T06:40:00+09:00",
        "2026-12-17T07:00:00+09:00",
        "zazen",
    );
    let analysis = analyze(&session);
    let input = SealInput::from_analysis(&session, &analysis);
    let seal = Seal::build(&input);
    let mut inhale = None;
    let mut expected = Vec::new();
    for &(at, kind) in &input.breaths {
        match kind {
            BreathKind::Inhale => inhale = Some(at),
            BreathKind::Exhale => {
                if let Some(start) = inhale.take() {
                    expected.push(start);
                }
            }
        }
    }
    assert!(expected.len() > 100);
    for start in expected {
        assert!(
            seal.marks.iter().any(|m| m.start == start),
            "no dash at {start}"
        );
    }
    assert_eq!(seal.rings(), 4);
    assert!(
        seal.weights[0] > seal.weights[3],
        "the first five minutes run faster"
    );
    assert!(seal.settling.is_some());
    assert_eq!(seal.movements.len(), 1);
}

#[test]
fn the_same_sit_always_gives_the_same_seal() {
    let session = simulated_session(
        3,
        600.0,
        "2026-12-17T06:40:00+09:00",
        "2026-12-17T06:50:00+09:00",
        "metta",
    );
    let analysis = analyze(&session);
    let a = Seal::build(&SealInput::from_analysis(&session, &analysis));
    let b = Seal::build(&SealInput::from_analysis(&session, &analysis));
    assert_eq!(a, b);
    let mut other = session.clone();
    other.id = "another".into();
    let c = Seal::build(&SealInput::from_analysis(&other, &analysis));
    assert_ne!(a.wobble.seed, c.wobble.seed);
}

#[test]
fn practices_take_pilgrim_inks_on_pilgrim_paper() {
    assert_eq!(practice_ink("zazen", Theme::Dark), Rgb::hex(0xC8A87A));
    assert_eq!(practice_ink("breath", Theme::Light), Rgb::hex(0x3E7F78));
    assert_eq!(paper(Theme::Dark), Rgb::hex(0x12161D));
    assert_eq!(paper(Theme::Light), Rgb::hex(0xF3F1EB));
}

#[test]
fn the_named_practices_keep_their_own_inks() {
    for (name, light) in [
        ("zazen", 0x7A5C36),
        ("breath", 0x3E7F78),
        ("metta", 0x9A6420),
        ("body-scan", 0x1B3A4B),
        ("open-awareness", 0x56656E),
    ] {
        assert_eq!(practice_ink(name, Theme::Light), Rgb::hex(light));
    }
}

#[test]
fn other_practices_take_one_of_six_more_inks_by_name() {
    assert_eq!(
        practice_ink("my own thing", Theme::Light),
        Rgb::hex(0x8A4A2E)
    );
    assert_eq!(
        practice_ink("my own thing", Theme::Dark),
        Rgb::hex(0xE0A585)
    );
    assert_eq!(practice_ink("walking", Theme::Light), Rgb::hex(0x2F5A45));
    assert_eq!(practice_ink("yoga nidra", Theme::Light), Rgb::hex(0x6B3F5E));
    assert_eq!(practice_ink("tonglen", Theme::Dark), Rgb::hex(0xB7C48A));
}

fn simulated_seal() -> Seal {
    let start = "2026-12-17T06:40:00+09:00";
    let mut session = simulated_session(7, 1200.0, start, start, "zazen");
    session.note = Some("rain on the roof".to_string());
    Seal::build(&SealInput::from_analysis(&session, &analyze(&session)))
}

#[test]
fn the_legend_runs_from_just_after_the_gap_outside_the_settling_line() {
    let seal = simulated_seal();
    let legend = seal.legend();
    assert!(close(legend.start, seal.start_angle + 0.07));
    assert!(close(legend.sweep, TAU - 0.14));
    assert!(close(legend.radius, 0.494));
    let reach = seal
        .drawing()
        .shapes
        .iter()
        .filter_map(|s| match *s {
            Shape::Line { from, to, .. } => Some(
                (from.0 - 0.5)
                    .hypot(from.1 - 0.5)
                    .max((to.0 - 0.5).hypot(to.1 - 0.5)),
            ),
            _ => None,
        })
        .fold(0.0, f64::max);
    assert!(reach > 0.0, "the simulated sit has a settling line");
    assert!(legend.radius > reach);
}

#[test]
fn seals_round_trip_through_json() {
    let mut seal = simulated_seal();
    seal.wobble.seed = u64::MAX - 7;
    let json = serde_json::to_string(&seal).unwrap();
    assert!(
        json.contains(r#""seed":"18446744073709551608""#),
        "{}",
        &json[..200]
    );
    assert!(json.contains(r#""ringSecs":"#) && json.contains(r#""startAngle":"#));
    assert!(json.contains(r#""stroke":"inStep""#) || json.contains(r#""stroke":"breath""#));
    let back: Seal = serde_json::from_str(&json).unwrap();
    assert_eq!(back, seal);
}

#[test]
fn the_legend_is_json_too() {
    let json = serde_json::to_value(simulated_seal().legend()).unwrap();
    assert!(json["radius"].is_f64() && json["start"].is_f64() && json["sweep"].is_f64());
}
