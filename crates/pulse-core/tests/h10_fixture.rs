use pulse_core::frame::{DataFrame, decode_data};
use pulse_core::hr;
use pulse_core::pmd::decode_control_response;
use serde::Deserialize;

#[derive(Deserialize)]
struct RawLine {
    source: String,
    hex: String,
}

fn from_hex(hex: &str) -> Vec<u8> {
    (0..hex.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&hex[i..i + 2], 16).expect("fixture hex is valid"))
        .collect()
}

#[test]
fn every_captured_h10_packet_decodes_to_plausible_values() {
    let text = include_str!("fixtures/h10-raw.jsonl");
    let (mut heart, mut ecg, mut acc) = (0, 0, 0);
    for line in text.lines().filter(|l| !l.trim().is_empty()) {
        let raw: RawLine = serde_json::from_str(line).unwrap();
        let bytes = from_hex(&raw.hex);
        match raw.source.as_str() {
            "hr" => {
                let m = hr::decode(&bytes).unwrap();
                assert!((30..=220).contains(&m.bpm), "bpm {} out of range", m.bpm);
                for rr in m.rr_ms() {
                    assert!((250.0..=2000.0).contains(&rr), "rr {rr} out of range");
                }
                heart += 1;
            }
            "pmd-control" => {
                decode_control_response(&bytes).unwrap();
            }
            "pmd-data" => match decode_data(&bytes).unwrap() {
                DataFrame::Ecg { samples, .. } => {
                    assert!(samples.iter().all(|s| s.abs() <= 20_000));
                    ecg += 1;
                }
                DataFrame::Acc { xyz, .. } => {
                    assert_eq!(xyz.len() % 3, 0);
                    assert!(xyz.iter().all(|v| v.abs() <= 2_100));
                    acc += 1;
                }
                DataFrame::Other { measurement } => panic!("unexpected measurement {measurement}"),
            },
            other => panic!("unknown source {other}"),
        }
    }
    assert!(
        heart >= 10 && ecg >= 10 && acc >= 10,
        "the fixture needs at least 10 packets of each kind, got hr={heart} ecg={ecg} acc={acc}"
    );
}
