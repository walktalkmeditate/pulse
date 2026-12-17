use pulse_core::analysis::analyze;
use pulse_core::closely::{braid, ink_scroll, poincare};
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

fn breaths_within(reading: &Reading, from: f64, to: f64) -> Vec<bool> {
    reading
        .breaths
        .iter()
        .filter(|b| b.start < to && b.start + b.inhale > from)
        .map(|b| b.in_step)
        .collect()
}

#[test]
fn the_braid_runs_ten_units_a_second_across_its_stretch() {
    let picture = braid(&reading(), "zazen", Theme::Light, 300.0, 390.0);
    assert!(picture.svg.contains(r#"viewBox="0 0 900 200""#));
    let scale = picture.scale;
    assert_eq!(
        (scale.from, scale.to, scale.left, scale.right),
        (300.0, 390.0, 0.0, 900.0)
    );
}

#[test]
fn each_breath_in_the_stretch_is_a_dash_bold_when_in_step() {
    let reading = reading();
    let svg = braid(&reading, "zazen", Theme::Light, 300.0, 390.0).svg;
    let expected = breaths_within(&reading, 300.0, 390.0);
    assert_eq!(count(&svg, "dash"), expected.len());
    let bold = expected.iter().filter(|&&in_step| in_step).count();
    assert!(bold > 0);
    assert_eq!(
        svg.matches(r#"class="dash" stroke-width="6.525""#).count(),
        bold
    );
}

#[test]
fn the_heart_is_one_thread_woven_over_and_under_the_dashes() {
    let reading = reading();
    let svg = braid(&reading, "zazen", Theme::Light, 300.0, 390.0).svg;
    let dashes = breaths_within(&reading, 300.0, 390.0).len();
    assert_eq!(count(&svg, "thread"), 1);
    assert_eq!(count(&svg, "over"), dashes.div_ceil(2));
}

fn thread_heights(svg: &str) -> Vec<f64> {
    let start =
        svg.find(r#"class="thread" d=""#).expect("a thread") + r#"class="thread" d=""#.len();
    let d = &svg[start..start + svg[start..].find('"').unwrap()];
    let numbers: Vec<f64> = d
        .split([' ', 'M', 'C'])
        .filter_map(|n| n.parse().ok())
        .collect();
    numbers.chunks(2).map(|p| p[1]).collect()
}

#[test]
fn the_thread_swings_across_the_dashes_even_while_the_heart_settles() {
    let mut reading = reading();
    for beat in &mut reading.beats {
        let falling = 20.0 * (1.0 - (beat.at / 90.0).min(1.0));
        beat.rr_ms = 60_000.0 / (60_000.0 / beat.rr_ms + falling);
    }
    let svg = braid(&reading, "zazen", Theme::Light, 0.0, 90.0).svg;
    let heights = thread_heights(&svg);
    let crossings = heights
        .windows(2)
        .filter(|w| (w[0] - 100.0).signum() != (w[1] - 100.0).signum())
        .count();
    assert!(crossings >= 10, "{crossings}");
}

#[test]
fn lost_contact_breaks_the_thread() {
    let mut reading = reading();
    reading.heart_gaps = vec![(330.0, 350.0)];
    reading.beats.retain(|b| !(330.0..350.0).contains(&b.at));
    assert_eq!(
        count(
            &braid(&reading, "zazen", Theme::Light, 300.0, 390.0).svg,
            "thread"
        ),
        2
    );
}

#[test]
fn without_breath_the_braid_is_the_thread_alone() {
    let mut reading = reading();
    reading.breaths.clear();
    let svg = braid(&reading, "zazen", Theme::Light, 300.0, 390.0).svg;
    assert_eq!(count(&svg, "dash"), 0);
    assert_eq!(count(&svg, "thread"), 1);
}

#[test]
fn a_stretch_never_runs_past_the_sit() {
    let scale = braid(&reading(), "zazen", Theme::Light, -50.0, 2000.0).scale;
    assert_eq!((scale.from, scale.to), (0.0, 1200.0));
}

fn pairs(reading: &Reading) -> Vec<(f64, bool)> {
    reading
        .beats
        .windows(2)
        .filter(|w| !w[0].corrected && !w[1].corrected && w[1].at - w[0].at <= 3.0)
        .filter(|w| {
            !reading
                .low_signal
                .iter()
                .any(|&(a, b)| (w[0].at >= a && w[0].at <= b) || (w[1].at >= a && w[1].at <= b))
        })
        .map(|w| (w[0].at, (300.0..=390.0).contains(&w[0].at)))
        .collect()
}

#[test]
fn the_cloud_plots_each_beat_against_the_next_with_the_stretch_dark() {
    let reading = reading();
    let cloud = poincare(&reading, "zazen", Theme::Light, 300.0, 390.0);
    let expected = pairs(&reading);
    let dark = expected.iter().filter(|p| p.1).count();
    assert!(dark > 0);
    assert_eq!(count(&cloud.svg, "beat"), dark);
    assert_eq!(count(&cloud.svg, "beat-faint"), expected.len() - dark);
    assert_eq!(count(&cloud.svg, "diagonal"), 1);
}

#[test]
fn corrected_and_low_signal_beats_are_left_out_of_the_cloud() {
    let mut reading = reading();
    let all = pairs(&reading).len();
    reading.beats[40].corrected = true;
    reading.low_signal = vec![(600.0, 660.0)];
    let svg = poincare(&reading, "zazen", Theme::Light, 300.0, 390.0).svg;
    let left = count(&svg, "beat") + count(&svg, "beat-faint");
    assert_eq!(left, pairs(&reading).len());
    assert!(left < all - 2);
}

#[test]
fn both_axes_share_a_padded_range() {
    let reading = reading();
    let (low, high) = poincare(&reading, "zazen", Theme::Light, 0.0, 1200.0)
        .range
        .expect("a range");
    let intervals = reading.beats.iter().map(|b| b.rr_ms);
    let (shortest, longest) =
        intervals.fold((f64::MAX, f64::MIN), |(a, b), v| (a.min(v), b.max(v)));
    assert!(low < shortest && high > longest);
    assert!(low > shortest - 0.06 * (longest - shortest));
}

#[test]
fn without_beats_the_cloud_has_no_range() {
    let mut reading = reading();
    reading.beats.clear();
    let cloud = poincare(&reading, "zazen", Theme::Light, 0.0, 1200.0);
    assert_eq!(cloud.range, None);
    assert_eq!(count(&cloud.svg, "beat"), 0);
}

#[test]
fn an_hours_long_sit_draws_with_ten_minute_rings() {
    let session = simulated_session(5, 7200.0, START, START, "zazen");
    let analysis = analyze(&session);
    let seal = Seal::build(&SealInput::from_analysis(&session, &analysis));
    let reading = Reading::from_analysis(&session, &analysis, &seal);
    assert_eq!(reading.ring_secs, 600.0);
    let scroll = ink_scroll(&reading, "zazen", Theme::Light);
    assert_eq!(scroll.scale.to, 7200.0);
    let start = scroll.svg.find(r#"class="heart" d=""#).unwrap();
    let points = scroll.svg[start..]
        .split('"')
        .nth(3)
        .unwrap()
        .matches('L')
        .count();
    assert!(points <= 2 * 1501, "{points}");
    let stretch = braid(&reading, "zazen", Theme::Light, 600.0, 1200.0);
    assert!(stretch.svg.contains(r#"viewBox="0 0 6000 200""#));
}
