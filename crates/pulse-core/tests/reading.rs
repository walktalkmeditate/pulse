use std::f64::consts::TAU;

use pulse_core::analysis::{Analysis, GapKind, Output, analyze};
use pulse_core::draw::point_at;
use pulse_core::reading::Reading;
use pulse_core::seal::{RingSpan, Seal, SealInput};
use pulse_core::session::Session;
use pulse_core::sim::simulated_session;

const START: &str = "2026-12-17T06:40:00+09:00";

fn sit() -> (Session, Analysis) {
    let session = simulated_session(7, 1200.0, START, START, "zazen");
    let analysis = analyze(&session);
    (session, analysis)
}

fn read(session: &Session, analysis: &Analysis) -> (Reading, Seal) {
    let seal = Seal::build(&SealInput::from_analysis(session, analysis));
    (Reading::from_analysis(session, analysis, &seal), seal)
}

/// The page's lookup: the nearest ring within its reach, and the time from the
/// angle, clockwise from the seal's start.
fn locate(spans: &[RingSpan], start_angle: f64, point: (f64, f64)) -> Option<(usize, f64)> {
    let (dx, dy) = (point.0 - 0.5, point.1 - 0.5);
    let distance = dx.hypot(dy);
    let (ring, span) = spans.iter().enumerate().min_by(|a, b| {
        (distance - a.1.radius)
            .abs()
            .total_cmp(&(distance - b.1.radius).abs())
    })?;
    if (distance - span.radius).abs() > span.reach {
        return None;
    }
    let turned = (dy.atan2(dx) - start_angle).rem_euclid(TAU);
    Some((ring, span.from + turned / TAU * (span.to - span.from)))
}

#[test]
fn each_breath_runs_its_inhale_then_its_exhale_until_the_next_one() {
    let (session, analysis) = sit();
    let (reading, _) = read(&session, &analysis);
    assert!(reading.breaths.len() > 100);
    for pair in reading.breaths.windows(2) {
        let (this, next) = (&pair[0], &pair[1]);
        assert!(this.inhale > 0.0);
        let exhale = this.exhale.expect("an exhale before the next breath");
        assert!((this.start + this.inhale + exhale - next.start).abs() < 1e-9);
    }
}

#[test]
fn the_last_breath_has_no_exhale_yet() {
    let (session, analysis) = sit();
    let (reading, _) = read(&session, &analysis);
    assert_eq!(reading.breaths.last().unwrap().exhale, None);
}

#[test]
fn a_gap_after_an_inhale_leaves_its_exhale_unknown() {
    let (session, mut analysis) = sit();
    let (before, _) = read(&session, &analysis);
    let breath = &before.breaths[10];
    let next = before.breaths[11].start;
    let exhale_from = breath.start + breath.inhale;
    analysis.outputs.push(Output::Gap {
        start: exhale_from + 0.2,
        end: next - 0.2,
        kind: GapKind::Motion,
    });
    let (after, _) = read(&session, &analysis);
    let same = after
        .breaths
        .iter()
        .find(|b| b.start == breath.start)
        .expect("the breath itself stays");
    assert_eq!(same.exhale, None);
}

#[test]
fn a_breath_is_in_step_when_its_middle_is() {
    let (session, analysis) = sit();
    let (reading, _) = read(&session, &analysis);
    let middle_in_step = |start: f64, inhale: f64| {
        let middle = start + inhale / 2.0;
        reading
            .in_step
            .iter()
            .any(|&(a, b)| middle >= a && middle <= b)
    };
    assert!(reading.breaths.iter().any(|b| b.in_step));
    for breath in &reading.breaths {
        assert_eq!(breath.in_step, middle_in_step(breath.start, breath.inhale));
    }
}

#[test]
fn heart_beats_and_breath_are_the_analysis_own() {
    let (session, analysis) = sit();
    let (reading, seal) = read(&session, &analysis);
    let count = |pick: fn(&Output) -> bool| analysis.outputs.iter().filter(|o| pick(o)).count();
    assert_eq!(
        reading.heart.len(),
        count(|o| matches!(o, Output::HeartRate { .. }))
    );
    assert_eq!(
        reading.beats.len(),
        count(|o| matches!(o, Output::Beat { .. }))
    );
    assert_eq!(
        reading.breath.len(),
        count(|o| matches!(o, Output::Breath { .. }))
    );
    assert_eq!(reading.duration, 1200.0);
    assert_eq!(reading.ring_secs, seal.ring_secs);
    assert_eq!(reading.settling, seal.settling);
    assert_eq!(reading.wobble, seal.wobble);
}

#[test]
fn ring_spans_say_where_each_ring_lies_and_which_minutes_it_holds() {
    let (session, analysis) = sit();
    let (_, seal) = read(&session, &analysis);
    let spans = seal.ring_spans();
    assert_eq!(spans.len(), 4);
    for (ring, span) in spans.iter().enumerate() {
        assert_eq!(span.radius, seal.radius(ring));
        assert_eq!(span.from, ring as f64 * 300.0);
        assert_eq!(span.to, (ring + 1) as f64 * 300.0);
        assert!((span.reach - (seal.radius(0) - seal.radius(1)) / 2.0).abs() < 1e-12);
    }
}

#[test]
fn every_mark_maps_back_to_its_ring_and_time() {
    let (session, analysis) = sit();
    let (_, seal) = read(&session, &analysis);
    let spans = seal.ring_spans();
    for mark in &seal.marks {
        let t = (mark.start + mark.end) / 2.0;
        let point = point_at(seal.radius(mark.ring), seal.angle(mark.ring, t));
        let (ring, at) = locate(&spans, seal.start_angle, point).expect("on a ring");
        assert_eq!(ring, mark.ring);
        assert!((at - t).abs() < 1e-6, "{at} vs {t}");
    }
}

#[test]
fn a_point_inside_the_rings_is_on_none() {
    let (session, analysis) = sit();
    let (_, seal) = read(&session, &analysis);
    let spans = seal.ring_spans();
    let near_center = point_at(0.05, 0.3);
    assert_eq!(locate(&spans, seal.start_angle, near_center), None);
}

#[test]
fn a_reading_survives_a_trip_through_json() {
    let (session, analysis) = sit();
    let (reading, _) = read(&session, &analysis);
    let json = serde_json::to_string(&reading).unwrap();
    assert!(json.contains("\"ringSecs\""));
    assert!(json.contains("\"rrMs\""));
    let back: Reading = serde_json::from_str(&json).unwrap();
    assert_eq!(back, reading);
}
