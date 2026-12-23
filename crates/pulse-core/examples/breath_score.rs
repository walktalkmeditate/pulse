//! Prints how pulse's breaths agree with each breath fixture's marks, for
//! tuning breath detection against real sits.
//!
//! cargo run -p pilgrim-pulse-core --example breath_score

use std::fs;
use std::path::{Path, PathBuf};

use pulse_core::analysis::agreement::MarkedSit;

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

fn or_dash(value: Option<f64>, show: impl Fn(f64) -> String) -> String {
    value.map_or_else(|| "-".to_string(), show)
}

fn main() {
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/breath");
    let paths = fixtures(&folder);
    if paths.is_empty() {
        println!("no breath fixtures in {}", folder.display());
        return;
    }
    println!(
        "{:<10} {:>6} {:>8} {:>6} {:>7} {:>8} {:>8} {:>5}",
        "fixture", "marks", "matched", "extra", "missed", "marked", "pulse", "bar"
    );
    for path in paths {
        let name = path.file_stem().unwrap_or_default().to_string_lossy();
        let bytes = fs::read(&path).unwrap_or_else(|err| panic!("couldn't read {name}: {err}"));
        let marked: MarkedSit = serde_json::from_slice(&bytes)
            .unwrap_or_else(|err| panic!("{name} isn't a breath fixture: {err}"));
        let score = marked.score();
        let a = &score.agreement;
        let share = |value: Option<f64>| or_dash(value, |s| format!("{:.0}%", s * 100.0));
        let rate = |value: Option<f64>| or_dash(value, |r| format!("{r:.1}/min"));
        println!(
            "{:<10} {:>6} {:>8} {:>6} {:>7} {:>8} {:>8} {:>5}",
            name,
            a.marks,
            share(a.matched_share()),
            share(a.extra_share()),
            a.missed(),
            rate(a.marked_rate),
            rate(score.pulse_rate),
            if score.meets_bar() { "meets" } else { "short" }
        );
    }
}
