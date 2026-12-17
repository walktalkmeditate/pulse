use pulse_core::analysis::analyze;
use pulse_core::seal::{Seal, SealInput};
use pulse_core::sim::simulated_session;
use pulse_wasm::{hanko, open, plotter, seal_picture};
use serde_json::Value;

const START: &str = "2026-12-17T06:40:00+09:00";

fn session_json() -> String {
    let mut session = simulated_session(7, 600.0, START, START, "zazen");
    session.note = Some("rain on the roof".to_string());
    String::from_utf8(session.to_json().unwrap()).unwrap()
}

fn seal_json() -> String {
    let session = simulated_session(7, 600.0, START, START, "zazen");
    let seal = Seal::build(&SealInput::from_analysis(&session, &analyze(&session)));
    serde_json::to_string(&seal).unwrap()
}

#[test]
fn opening_a_sit_gives_its_summary_rows_seal_and_legend() {
    let opened: Value = serde_json::from_str(&open(&session_json()).unwrap()).unwrap();
    assert_eq!(opened["summary"]["practice"], "zazen");
    assert_eq!(opened["summary"]["startedAt"], START);
    assert_eq!(opened["rows"][1]["label"], "settling time");
    assert_eq!(opened["seal"]["caption"]["note"], "rain on the roof");
    assert!(!opened["seal"]["marks"].as_array().unwrap().is_empty());
    assert_eq!(opened["legend"]["radius"], 0.494);
}

#[test]
fn a_file_that_is_not_a_sit_says_why() {
    assert!(open("{").unwrap_err().contains("couldn't read the session"));
    let newer = session_json().replacen("\"version\":1", "\"version\":99", 1);
    assert_eq!(
        open(&newer).unwrap_err(),
        "made by a newer pulse; update to open it"
    );
}

#[test]
fn a_seal_from_the_index_draws_for_each_theme() {
    let dark = seal_picture(&seal_json(), "dark").unwrap();
    let light = seal_picture(&seal_json(), "light").unwrap();
    assert!(dark.starts_with("<svg") && light.starts_with("<svg"));
    assert_ne!(dark, light);
    assert_eq!(
        seal_picture(&seal_json(), "sepia").unwrap_err(),
        "unknown theme \"sepia\"; use light or dark"
    );
    assert!(
        seal_picture("[]", "dark")
            .unwrap_err()
            .contains("couldn't read the seal")
    );
}

#[test]
fn a_seal_draws_for_the_plotter_and_as_a_hanko() {
    assert!(plotter(&seal_json()).unwrap().contains(r#"width="150mm""#));
    assert!(hanko(&seal_json()).unwrap().contains("#c8372d"));
}
