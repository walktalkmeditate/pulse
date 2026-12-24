//! The score that compares pulse's breaths with breaths a sitter marked.

use std::f64::consts::TAU;

use pulse_core::analysis::agreement::{Agreement, MarkedSit, Score, agreement};
use pulse_core::analysis::{BreathKind, Output, analyze};
use pulse_core::session::{Event, EventKind, Session};
use pulse_core::sim::body::breath_phase;
use pulse_core::sim::simulated_session;

fn every(start: f64, step: f64, end: f64) -> Vec<f64> {
    (0..)
        .map(|i| start + f64::from(i) * step)
        .take_while(|&t| t < end)
        .collect()
}

fn true_inhales(until: f64) -> Vec<f64> {
    phase_crossings(1.5 * std::f64::consts::PI, until)
}

fn true_exhales(until: f64) -> Vec<f64> {
    phase_crossings(0.5 * std::f64::consts::PI, until)
}

fn phase_crossings(target: f64, until: f64) -> Vec<f64> {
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

fn inhales(session: &Session) -> Vec<f64> {
    analyze(session)
        .outputs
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

fn ten_minutes() -> Session {
    simulated_session(
        42,
        600.0,
        "2026-12-16T07:30:00-08:00",
        "2026-12-16T07:40:00-08:00",
        "breath",
    )
}

#[test]
fn marks_a_steady_moment_behind_each_inhale_all_match() {
    let inhales = every(60.0, 10.0, 300.0);
    let marks: Vec<f64> = inhales.iter().map(|t| t + 0.6).collect();
    let scored = agreement(&inhales, &marks, &[], &[]);
    assert_eq!(
        (scored.matched, scored.missed(), scored.extra()),
        (24, 0, 0)
    );
}

#[test]
fn a_breath_counted_twice_and_a_breath_missed_are_told_apart() {
    let scored = agreement(&[100.3, 105.0], &[100.0, 110.0], &[], &[]);
    assert_eq!((scored.matched, scored.missed(), scored.extra()), (1, 1, 1));
}

#[test]
fn marks_out_of_order_are_paired_in_order() {
    let scored = agreement(&[60.2, 70.1, 80.3], &[70.0, 60.0, 80.0], &[], &[]);
    assert_eq!(scored.matched, 3);
}

#[test]
fn nothing_in_the_first_minute_is_scored() {
    let scored = agreement(&[15.0], &[10.0, 20.0, 30.0], &[], &[]);
    assert_eq!(
        (
            scored.marks,
            scored.inhales,
            scored.matched_share(),
            scored.extra_share()
        ),
        (0, 0, None, None)
    );
}

#[test]
fn the_marked_rate_leaves_out_gaps_too_short_or_long_to_be_breaths() {
    let scored = agreement(&[], &[0.0, 1.0, 2.0, 3.0, 13.0, 23.0, 33.0, 60.0], &[], &[]);
    assert_eq!(scored.marked_rate, Some(6.0));
}

#[test]
fn the_marked_rate_leaves_out_gaps_a_movement_overlaps() {
    let scored = agreement(
        &[],
        &[0.0, 4.0, 8.0, 12.0, 22.0, 32.0, 42.0],
        &[(1.0, 11.0)],
        &[],
    );
    assert_eq!(scored.marked_rate, Some(6.0));
}

#[test]
fn too_few_marked_breaths_give_no_rate() {
    assert_eq!(
        agreement(&[], &[0.0, 10.0, 20.0], &[], &[]).marked_rate,
        None
    );
}

#[test]
fn a_marked_sit_replays_the_breaths_of_the_sit_it_came_from() {
    let sit = ten_minutes();
    let marked = MarkedSit::from_session(&sit, Vec::new()).unwrap();
    assert_eq!(inhales(&marked.session()), inhales(&sit));
}

#[test]
fn a_sit_without_motion_makes_no_marked_sit() {
    let mut sit = ten_minutes();
    sit.streams.accelerometer = None;
    assert!(MarkedSit::from_session(&sit, Vec::new()).is_none());
}

fn score(marks: usize, inhales: usize, matched: usize, rates: (f64, f64)) -> Score {
    Score {
        agreement: Agreement {
            marks,
            inhales,
            matched,
            marked_rate: Some(rates.0),
        },
        pulse_rate: Some(rates.1),
        left_out: Vec::new(),
    }
}

#[test]
fn a_sit_whose_breaths_agree_meets_the_bar() {
    assert!(score(50, 52, 47, (6.0, 6.4)).meets_bar());
}

#[test]
fn a_sit_counted_twice_misses_the_bar() {
    assert!(!score(50, 100, 50, (6.0, 12.0)).meets_bar());
}

#[test]
fn a_sit_with_no_marks_misses_the_bar() {
    assert!(!score(0, 40, 0, (6.0, 6.0)).meets_bar());
}

#[test]
fn a_simulated_sit_marked_at_its_true_inhales_meets_the_bar() {
    let marked = MarkedSit::from_session(&ten_minutes(), true_inhales(600.0)).unwrap();
    let score = marked.score();
    assert!(score.meets_bar(), "{score:?}");
}

#[test]
fn marks_and_inhales_inside_an_unmarked_stretch_arent_scored() {
    let scored = agreement(
        &[100.2, 150.0, 200.3],
        &[100.0, 200.0],
        &[],
        &[(110.0, 190.0)],
    );
    assert_eq!((scored.marks, scored.inhales, scored.matched), (2, 2, 2));
}

#[test]
fn the_marked_rate_leaves_out_gaps_across_an_unmarked_stretch() {
    let scored = agreement(
        &[],
        &[0.0, 4.0, 8.0, 12.0, 22.0, 32.0, 42.0],
        &[],
        &[(1.0, 11.0)],
    );
    assert_eq!(scored.marked_rate, Some(6.0));
}

#[test]
fn a_marked_sit_keeps_its_unmarked_stretches() {
    let mut marked = MarkedSit::from_session(&ten_minutes(), vec![70.0]).unwrap();
    marked.unmarked = vec![(189.5, 291.0)];
    let back: MarkedSit = serde_json::from_str(&serde_json::to_string(&marked).unwrap()).unwrap();
    assert_eq!(back.unmarked, vec![(189.5, 291.0)]);
}

#[test]
fn an_inhale_just_before_the_mark_ending_an_unmarked_stretch_is_still_paired() {
    let scored = agreement(&[99.5, 199.5], &[100.0, 200.0], &[], &[(100.0, 200.0)]);
    assert_eq!(scored.matched, 2);
}

#[test]
fn a_heart_gap_is_left_out_as_pulse_leaves_it_out_of_its_own_rate() {
    let mut sit = ten_minutes();
    sit.streams
        .heart_rate
        .retain(|sample| !(200.0..260.0).contains(&sample.at));
    let score = MarkedSit::from_session(&sit, true_inhales(600.0))
        .unwrap()
        .score();
    assert!(
        score.left_out.iter().any(|&(s, e)| s < 230.0 && e > 230.0),
        "{:?}",
        score.left_out
    );
}

#[test]
fn a_sit_whose_motion_never_arrived_makes_no_marked_sit() {
    let mut sit = ten_minutes();
    sit.streams.accelerometer.as_mut().unwrap().frames.clear();
    assert!(MarkedSit::from_session(&sit, Vec::new()).is_none());
}

#[test]
fn a_marked_sit_replays_a_disconnect_as_the_sit_had_it() {
    let mut sit = ten_minutes();
    sit.events.push(Event {
        at: 300.0,
        kind: EventKind::Disconnected,
    });
    sit.events.push(Event {
        at: 312.0,
        kind: EventKind::Reconnected,
    });
    sit.events.sort_by(|a, b| a.at.total_cmp(&b.at));
    for sample in sit.streams.heart_rate.iter_mut() {
        if (300.0..312.0).contains(&sample.at) {
            sample.rr_ms.clear();
        }
    }
    let marked = MarkedSit::from_session(&sit, Vec::new()).unwrap();
    assert_eq!(analyze(&marked.session()).outputs, analyze(&sit).outputs);
}

#[test]
fn a_marked_sit_keeps_no_strap_clock_time() {
    let marked = MarkedSit::from_session(&ten_minutes(), Vec::new()).unwrap();
    let earliest = marked
        .accelerometer
        .frames
        .iter()
        .map(|f| f.device_time)
        .min();
    assert_eq!(earliest, Some(0));
}

#[test]
fn an_inhale_up_to_three_seconds_before_a_mark_is_its_breath() {
    assert_eq!(agreement(&[97.5], &[100.0], &[], &[]).matched, 1);
}

#[test]
fn an_inhale_more_than_a_second_after_a_mark_is_another_breath() {
    assert_eq!(agreement(&[101.5], &[100.0], &[], &[]).matched, 0);
}

fn dot(a: [f64; 3], b: [f64; 3]) -> f64 {
    a.iter().zip(&b).map(|(x, y)| x * y).sum()
}

/// A sitter's mark comes a moment after the breath it marks.
const REACTION_SECS: f64 = 1.0;

fn marked_at(breaths: Vec<f64>) -> MarkedSit {
    let marks = breaths.into_iter().map(|at| at + REACTION_SECS).collect();
    MarkedSit::from_session(&ten_minutes(), marks).expect("the simulated sit has motion")
}

#[test]
fn marks_on_the_out_breaths_teach_the_opposite_way_to_marks_on_the_in_breaths() {
    let breathing_in = marked_at(true_inhales(600.0))
        .learn_inhale()
        .expect("in-breaths teach");
    let breathing_out = marked_at(true_exhales(600.0))
        .learn_inhale()
        .expect("out-breaths teach");
    assert!(
        dot(breathing_in, breathing_out) < -0.9,
        "{breathing_in:?} vs {breathing_out:?}"
    );
}

#[test]
fn a_taught_direction_is_a_unit_vector() {
    let inhale = marked_at(true_inhales(600.0))
        .learn_inhale()
        .expect("in-breaths teach");
    assert!((dot(inhale, inhale) - 1.0).abs() < 1e-9, "{inhale:?}");
}

#[test]
fn a_sit_read_with_the_direction_its_marks_teach_meets_the_bar() {
    let sit = marked_at(true_inhales(600.0));
    let inhale = sit.learn_inhale().expect("in-breaths teach");
    assert!(sit.score_with(Some(inhale)).meets_bar());
}

#[test]
fn a_sit_read_with_the_opposite_direction_finds_its_out_breaths_instead() {
    let sit = marked_at(true_inhales(600.0));
    let inhale = sit.learn_inhale().expect("in-breaths teach");
    let backwards = sit.score_with(Some(inhale.map(|x| -x))).agreement;
    assert!(
        backwards.matched_share().unwrap_or(0.0) < 0.5,
        "{backwards:?}"
    );
}

#[test]
fn fewer_than_eight_marks_teach_nothing() {
    let seven = true_inhales(600.0).into_iter().take(7).collect();
    assert_eq!(marked_at(seven).learn_inhale(), None);
}

#[test]
fn marks_that_disagree_teach_nothing() {
    let mut mixed: Vec<f64> = true_inhales(600.0).into_iter().step_by(2).collect();
    mixed.extend(true_exhales(600.0).into_iter().skip(1).step_by(2));
    mixed.sort_by(f64::total_cmp);
    assert_eq!(marked_at(mixed).learn_inhale(), None);
}
