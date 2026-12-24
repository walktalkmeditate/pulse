//! Prints how pulse's breaths agree with each breath fixture's marks, for
//! tuning breath detection against real sits: once as pulse guesses the
//! in-breath direction itself, and once taught it by the next fixture's marks,
//! as `pulse sit --teach` would.
//!
//! cargo run -p pilgrim-pulse-core --example breath_score

use std::fs;
use std::path::{Path, PathBuf};

use pulse_core::analysis::agreement::{MarkedSit, Score};

fn fixtures(folder: &Path) -> Vec<PathBuf> {
    let mut paths: Vec<PathBuf> = fs::read_dir(folder)
        .map(|entries| {
            entries
                .filter_map(|entry| entry.ok().map(|entry| entry.path()))
                .filter(|path| path.extension().is_some_and(|ext| ext == "json"))
                .collect()
        })
        .unwrap_or_default();
    paths.sort();
    paths
}

fn name(path: &Path) -> String {
    path.file_stem()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned()
}

fn load(path: &Path) -> MarkedSit {
    let name = name(path);
    let bytes = fs::read(path).unwrap_or_else(|err| panic!("couldn't read {name}: {err}"));
    serde_json::from_slice(&bytes)
        .unwrap_or_else(|err| panic!("{name} isn't a breath fixture: {err}"))
}

fn or_dash(value: Option<f64>, show: impl Fn(f64) -> String) -> String {
    value.map_or_else(|| "-".to_string(), show)
}

fn row(fixture: &str, reading: &str, score: &Score) {
    let a = &score.agreement;
    let share = |value: Option<f64>| or_dash(value, |s| format!("{:.0}%", s * 100.0));
    let rate = |value: Option<f64>| or_dash(value, |r| format!("{r:.1}/min"));
    println!(
        "{:<10} {:<18} {:>6} {:>8} {:>6} {:>7} {:>8} {:>8} {:>5}",
        fixture,
        reading,
        a.marks,
        share(a.matched_share()),
        share(a.extra_share()),
        a.missed(),
        rate(a.marked_rate),
        rate(score.pulse_rate),
        if score.meets_bar() { "meets" } else { "short" }
    );
}

fn main() {
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/breath");
    let paths = fixtures(&folder);
    if paths.is_empty() {
        println!("no breath fixtures in {}", folder.display());
        return;
    }
    let sits: Vec<MarkedSit> = paths.iter().map(|path| load(path)).collect();
    println!(
        "{:<10} {:<18} {:>6} {:>8} {:>6} {:>7} {:>8} {:>8} {:>5}",
        "fixture", "reading", "marks", "matched", "extra", "missed", "marked", "pulse", "bar"
    );
    for (i, (path, sit)) in paths.iter().zip(&sits).enumerate() {
        let fixture = name(path);
        row(&fixture, "guessed", &sit.score());
        let teacher = (i + 1) % sits.len();
        match sits[teacher].learn_inhale() {
            Some(inhale) => row(
                &fixture,
                &format!("taught by {}", name(&paths[teacher])),
                &sit.score_with(Some(inhale)),
            ),
            None => println!(
                "{fixture:<10} {} teaches no direction",
                name(&paths[teacher])
            ),
        }
    }
}
