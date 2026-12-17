use pulse_core::analysis::analyze;
use pulse_core::seal::{Seal, SealInput};
use pulse_core::sim::simulated_session;
use pulse_wasm::{
    braid_picture, hanko, ink_scroll_picture, open, plotter, poincare_picture, practice_ink,
    practice_portrait, practice_seal, practice_weeks, seal_picture,
};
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

fn reading_json() -> String {
    let opened: Value = serde_json::from_str(&open(&session_json()).unwrap()).unwrap();
    opened["reading"].to_string()
}

#[test]
fn opening_a_sit_also_gives_its_rings_and_its_reading() {
    let opened: Value = serde_json::from_str(&open(&session_json()).unwrap()).unwrap();
    let rings = opened["rings"].as_array().unwrap();
    assert_eq!(rings.len(), 2);
    assert_eq!(rings[1]["from"], 300.0);
    assert_eq!(rings[1]["to"], 600.0);
    assert!(rings[0]["reach"].as_f64().unwrap() > 0.0);
    assert_eq!(opened["reading"]["ringSecs"], 300.0);
    assert!(!opened["reading"]["breaths"].as_array().unwrap().is_empty());
}

#[test]
fn the_close_readings_draw_from_a_reading() {
    let reading = reading_json();
    let scroll: Value =
        serde_json::from_str(&ink_scroll_picture(&reading, "zazen", "light").unwrap()).unwrap();
    assert!(scroll["svg"].as_str().unwrap().starts_with("<svg"));
    assert_eq!(scroll["scale"]["to"], 600.0);
    let braid: Value =
        serde_json::from_str(&braid_picture(&reading, "zazen", "dark", 0.0, 90.0).unwrap())
            .unwrap();
    assert_eq!(braid["scale"]["right"], 900.0);
    let cloud: Value =
        serde_json::from_str(&poincare_picture(&reading, "zazen", "dark", 0.0, 90.0).unwrap())
            .unwrap();
    assert!(cloud["range"].is_array());
    assert_eq!(
        ink_scroll_picture(&reading, "zazen", "sepia").unwrap_err(),
        "unknown theme \"sepia\"; use light or dark"
    );
    assert!(
        braid_picture("{}", "zazen", "dark", 0.0, 90.0)
            .unwrap_err()
            .contains("couldn't read the reading")
    );
}

#[test]
fn a_practice_seal_comes_back_as_its_pixels() {
    let seals = format!("[{0},{0}]", seal_json());
    assert_eq!(
        practice_seal(&seals, 32, "dark").unwrap().len(),
        32 * 32 * 4
    );
    assert_eq!(
        practice_seal(&seals, 0, "dark").unwrap_err(),
        "a practice seal is 1 to 2048 pixels across"
    );
    assert!(
        practice_seal("{", 32, "dark")
            .unwrap_err()
            .contains("couldn't read the seals")
    );
}

#[test]
fn a_practice_weeks_and_portrait_come_back_as_json() {
    let points = r#"[["2026-11-02T07:00:00+09:00",{"measured":300.0}],["2026-11-03T07:00:00+09:00","noSettlingPoint"]]"#;
    let weeks: Value = serde_json::from_str(&practice_weeks(points).unwrap()).unwrap();
    assert_eq!(weeks["dots"][0]["value"], 300.0);
    assert_eq!(weeks["missing"][0]["kind"], "noSettlingPoint");
    let curves = serde_json::to_string(&vec![vec![Some(60.0); 40]; 3]).unwrap();
    let portrait: Value = serde_json::from_str(&practice_portrait(&curves).unwrap()).unwrap();
    assert_eq!(portrait.as_array().unwrap().len(), 40);
    assert_eq!(portrait[0]["median"], 60.0);
    assert!(
        practice_weeks("[1]")
            .unwrap_err()
            .contains("couldn't read the weeks")
    );
}

#[test]
fn each_practice_ink_comes_back_as_a_css_color() {
    assert_eq!(practice_ink("zazen", "light").unwrap(), "#7a5c36");
    assert_eq!(practice_ink("walking", "light").unwrap(), "#2f5a45");
    assert!(practice_ink("zazen", "sepia").is_err());
}
