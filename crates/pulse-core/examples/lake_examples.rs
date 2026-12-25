//! Prints the example seals that float on the website's lake before a visitor
//! has any of their own: twelve simulated sits, their marks to a tenth of a
//! second.
//!
//! cargo run --release -p pilgrim-pulse-core --example lake_examples > web/src/lake/examples.json

use pulse_core::history::summarize;
use pulse_core::seal::{Seal, Stroke};
use pulse_core::sim::simulated_session;
use serde_json::{Value, json};

const SITS: [(&str, &str, f64); 12] = [
    ("2026-12-16T06:35:00+09:00", "zazen", 20.0),
    ("2026-12-15T21:10:00+09:00", "breath", 10.0),
    ("2026-12-13T05:50:00+09:00", "zazen", 30.0),
    ("2026-12-12T19:20:00+09:00", "metta", 20.0),
    ("2026-12-10T12:05:00+09:00", "body-scan", 15.0),
    ("2026-12-08T06:15:00+09:00", "open-awareness", 45.0),
    ("2026-12-06T22:30:00+09:00", "breath", 20.0),
    ("2026-12-05T08:45:00+09:00", "metta", 10.0),
    ("2026-12-03T06:25:00+09:00", "zazen", 25.0),
    ("2026-12-01T17:55:00+09:00", "body-scan", 20.0),
    ("2026-11-28T20:40:00+09:00", "breath", 30.0),
    ("2026-11-25T07:05:00+09:00", "open-awareness", 15.0),
];
const SECS_PER_MINUTE: f64 = 60.0;

fn rounded(value: f64, places: i32) -> f64 {
    let scale = 10f64.powi(places);
    (value * scale).round() / scale
}

fn compact(seal: &Seal, minutes: f64) -> Value {
    let marks: Vec<Value> = seal
        .marks
        .iter()
        .map(|mark| {
            let in_step = i32::from(mark.stroke == Stroke::InStep);
            json!([
                mark.ring,
                rounded(mark.start, 1),
                rounded(mark.end, 1),
                in_step
            ])
        })
        .collect();
    let weights: Vec<f64> = seal.weights.iter().map(|w| rounded(*w, 3)).collect();
    let movements: Vec<f64> = seal.movements.iter().map(|at| rounded(*at, 1)).collect();
    json!({
        "practice": seal.practice,
        "startedAt": seal.caption.started_at,
        "minutes": minutes,
        "ringSecs": seal.ring_secs,
        "startAngle": rounded(seal.start_angle, 4),
        "weights": weights,
        "marks": marks,
        "settling": seal.settling.map(|at| rounded(at, 1)),
        "movements": movements,
    })
}

fn main() {
    let sits: Vec<String> = (1..)
        .zip(SITS)
        .map(|(seed, (started_at, practice, minutes))| {
            let secs = minutes * SECS_PER_MINUTE;
            let session = simulated_session(seed, secs, started_at, started_at, practice);
            compact(&summarize(&session).seal, minutes).to_string()
        })
        .collect();
    println!("[\n{}\n]", sits.join(",\n"));
}
