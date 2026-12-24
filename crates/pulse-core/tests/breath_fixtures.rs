//! The bar pulse's breaths hold on the author's marked sits, each read with the
//! in-breath direction another sit's marks taught, as `pulse sit --teach` would.

use pulse_core::analysis::agreement::{MarkedSit, Score};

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
