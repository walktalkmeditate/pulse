use pulse_core::analysis::analyze;
use pulse_core::closely::ink_scroll;
use pulse_core::palette::{HANKO, Theme, practice_ink};
use pulse_core::reading::Reading;
use pulse_core::seal::{Seal, SealInput};
use pulse_core::sim::simulated_session;

const START: &str = "2026-12-17T06:40:00+09:00";

fn reading() -> Reading {
    let session = simulated_session(7, 1200.0, START, START, "zazen");
    let analysis = analyze(&session);
    let seal = Seal::build(&SealInput::from_analysis(&session, &analysis));
    Reading::from_analysis(&session, &analysis, &seal)
}

fn count(svg: &str, class: &str) -> usize {
    svg.matches(&format!(r#"class="{class}""#)).count()
}

#[test]
fn the_ink_scroll_is_drawn_in_the_practice_ink_for_each_theme() {
    let reading = reading();
    for theme in [Theme::Light, Theme::Dark] {
        let svg = ink_scroll(&reading, "zazen", theme).svg;
        assert!(
            svg.starts_with(r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 200">"#)
        );
        assert!(svg.contains(&practice_ink("zazen", theme).css()));
    }
}

#[test]
fn the_ink_scroll_runs_the_whole_sit_across_its_width() {
    let scale = ink_scroll(&reading(), "zazen", Theme::Light).scale;
    assert_eq!((scale.from, scale.to), (0.0, 1200.0));
    assert_eq!((scale.left, scale.right), (10.0, 990.0));
    assert_eq!(scale.x(600.0), 500.0);
}

#[test]
fn the_settling_point_gets_a_small_red_seal_and_no_settling_none() {
    let mut reading = reading();
    reading.settling = Some(337.0);
    let settled = ink_scroll(&reading, "zazen", Theme::Light).svg;
    assert_eq!(count(&settled, "settled"), 1);
    assert!(settled.contains(&HANKO.css()));
    reading.settling = None;
    let unsettled = ink_scroll(&reading, "zazen", Theme::Light).svg;
    assert_eq!(count(&unsettled, "settled"), 0);
    assert!(!unsettled.contains(&HANKO.css()));
}

#[test]
fn each_movement_leaves_a_fleck() {
    let mut reading = reading();
    reading.movements = vec![(100.0, 101.5), (700.0, 703.0)];
    assert_eq!(
        count(&ink_scroll(&reading, "zazen", Theme::Light).svg, "fleck"),
        2
    );
}

#[test]
fn lost_contact_breaks_the_heart_stroke() {
    let mut reading = reading();
    assert_eq!(
        count(&ink_scroll(&reading, "zazen", Theme::Light).svg, "heart"),
        1
    );
    reading.heart_gaps = vec![(500.0, 530.0)];
    reading.heart.retain(|&(t, _)| !(500.0..530.0).contains(&t));
    assert_eq!(
        count(&ink_scroll(&reading, "zazen", Theme::Light).svg, "heart"),
        2
    );
}

#[test]
fn a_low_signal_stretch_is_drawn_fainter() {
    let mut reading = reading();
    reading.low_signal = vec![(400.0, 460.0)];
    let svg = ink_scroll(&reading, "zazen", Theme::Light).svg;
    assert_eq!(count(&svg, "heart"), 3);
    assert_eq!(svg.matches(r#"fill-opacity="0.368""#).count(), 1);
}

#[test]
fn without_breath_data_there_is_no_wash() {
    let mut reading = reading();
    assert_eq!(
        count(&ink_scroll(&reading, "zazen", Theme::Light).svg, "wash"),
        1
    );
    reading.breath.clear();
    assert_eq!(
        count(&ink_scroll(&reading, "zazen", Theme::Light).svg, "wash"),
        0
    );
}

#[test]
fn the_same_reading_draws_the_same_scroll() {
    let reading = reading();
    assert_eq!(
        ink_scroll(&reading, "zazen", Theme::Dark),
        ink_scroll(&reading, "zazen", Theme::Dark)
    );
}
