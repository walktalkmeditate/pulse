//! The bar pulse's breaths hold on the author's marked sits, each read with the
//! in-breath direction another sit's marks taught, as `pulse sit --teach` would.

use pulse_core::analysis::agreement::{MarkedSit, RATE_BAR, Score};

fn fixture(name: &str) -> MarkedSit {
    let path = format!(
        "{}/tests/fixtures/breath/{name}.json",
        env!("CARGO_MANIFEST_DIR")
    );
    let bytes = std::fs::read(&path).unwrap_or_else(|err| panic!("couldn't read {path}: {err}"));
    serde_json::from_slice(&bytes)
        .unwrap_or_else(|err| panic!("{name} isn't a breath fixture: {err}"))
}

fn taught(name: &str, teacher: &str) -> Score {
    let inhale = fixture(teacher)
        .learn_inhale()
        .unwrap_or_else(|| panic!("{teacher}'s marks teach no direction"));
    fixture(name).score_with(Some(inhale))
}

#[test]
fn a_natural_sit_meets_the_bar() {
    let score = taught("natural", "shifting");
    assert!(score.meets_bar(), "{score:?}");
}

/// Whether the sit's breaths hold a floor below the bar: the rate as close, at least
/// `matched` of the marks matched, and at most `extra` of the inhales unmatched.
fn holds_floor(score: &Score, matched: f64, extra: f64) -> bool {
    let a = &score.agreement;
    let rate = match (score.pulse_rate, a.marked_rate) {
        (Some(pulse), Some(marked)) => (pulse - marked).abs() <= RATE_BAR,
        _ => false,
    };
    rate && a.matched_share().is_some_and(|share| share >= matched)
        && a.extra_share().is_some_and(|share| share <= extra)
}

#[test]
fn a_slow_sit_holds_its_floor() {
    let score = taught("slow", "natural");
    assert!(holds_floor(&score, 0.85, 0.15), "{score:?}");
}

#[test]
fn a_sit_with_shifts_in_posture_holds_its_floor() {
    let score = taught("shifting", "slow");
    assert!(holds_floor(&score, 0.75, 0.15), "{score:?}");
}
