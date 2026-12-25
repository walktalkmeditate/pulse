use pulse_core::analysis::analyze;
use pulse_core::analysis::summary::ANALYSIS_VERSION;
use pulse_core::seal::{Seal, SealInput};
use pulse_core::session::Session;
use pulse_core::sim::simulated_session;
use pulse_wasm::{
    Simulated, Sitting, analysis_version, assemble_journal, braid_picture, hanko,
    ink_scroll_picture, open, plotter, poincare_picture, practice_ink, practice_portrait,
    practice_seal, practice_weeks, read_journal, read_sit, seal_picture, simulated_sit,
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
fn reading_a_sit_gives_its_id_its_name_and_what_a_list_keeps() {
    let session = simulated_session(7, 600.0, START, START, "zazen");
    let read: Value =
        serde_json::from_str(&read_sit(&session.to_json().unwrap()).unwrap()).unwrap();
    assert_eq!(read["id"], session.id.as_str());
    assert_eq!(read["name"], "2026-12-17_0640_zazen.pulse.json");
    assert_eq!(read["summary"]["practice"], "zazen");
    assert_eq!(read["summary"]["startedAt"], START);
    assert_eq!(read["seal"]["practice"], "zazen");
    assert_eq!(read["curve"].as_array().unwrap().len(), 40);
}

#[test]
fn reading_a_file_that_is_not_a_sit_says_why_in_the_cores_words() {
    assert_eq!(
        read_sit(br#"{"hello":1}"#).unwrap_err(),
        "not a pulse session file"
    );
    let newer = session_json().replacen("\"version\":1", "\"version\":99", 1);
    assert_eq!(
        read_sit(newer.as_bytes()).unwrap_err(),
        "made by a newer pulse; update to open it"
    );
    let undated = session_json().replacen(START, "soon", 2);
    assert_eq!(
        read_sit(undated.as_bytes()).unwrap_err(),
        "start time \"soon\" is not an RFC 3339 timestamp"
    );
}

#[test]
fn summaries_are_checked_against_the_cores_analysis_version() {
    assert_eq!(analysis_version(), ANALYSIS_VERSION);
}

#[test]
fn a_simulated_sit_is_the_one_asked_for_and_never_changes() {
    let first = simulated_sit(7, 1200.0, START, "zazen").unwrap();
    let opened: Value = serde_json::from_str(&first).unwrap();
    assert_eq!(opened["seal"]["caption"]["minutes"], 20);
    assert_eq!(opened["seal"]["caption"]["practice"], "zazen");
    assert_eq!(opened["summary"]["startedAt"], START);
    assert!(opened["reading"]["beats"].as_array().unwrap().len() > 1000);
    assert_eq!(first, simulated_sit(7, 1200.0, START, "zazen").unwrap());
    assert_ne!(first, simulated_sit(8, 1200.0, START, "zazen").unwrap());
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

fn live_setup(scene: &str) -> String {
    serde_json::json!({
        "id": "facade-sit",
        "practice": "zazen",
        "minutes": 1,
        "scene": scene,
        "hasPmd": true,
        "recordedBy": "pulse 0.1.0 (web)",
        "deviceName": "Polar H10 A1B2C3D4",
        "firmware": "3.1.1",
    })
    .to_string()
}

fn wall(now: f64) -> String {
    let secs = now as u64;
    format!("2026-12-17T06:{:02}:{:02}+09:00", 40 + secs / 60, secs % 60)
}

/// A one-minute simulated sit through the façade: its journal and when it ended.
fn sit_through_the_facade(scene: &str) -> (Sitting, String, String, f64) {
    let mut sit = Sitting::new(&live_setup(scene)).unwrap();
    let mut sim = Simulated::new(7);
    let mut journal = Vec::new();
    let mut ended = None;
    let mut now = 0.0;
    while ended.is_none() && now < 200.0 {
        let packets: Value = serde_json::from_str(&sim.advance(now)).unwrap();
        let mut inputs: Vec<(String, Vec<u8>)> = packets
            .as_array()
            .unwrap()
            .iter()
            .map(|p| {
                (
                    p["kind"].as_str().unwrap().to_string(),
                    bytes_of(&p["bytes"]),
                )
            })
            .collect();
        let phase: Value = serde_json::from_str(&sit.phase()).unwrap();
        if phase["phase"] == "arrival" {
            inputs.push(("enter".to_string(), Vec::new()));
        }
        inputs.push(("tick".to_string(), Vec::new()));
        while let Some((input, bytes)) = (!inputs.is_empty()).then(|| inputs.remove(0)) {
            let actions: Value =
                serde_json::from_str(&sit.handle(now, &wall(now), &input, &bytes).unwrap())
                    .unwrap();
            for action in actions.as_array().unwrap() {
                match action["kind"].as_str().unwrap() {
                    "send" => inputs.push((
                        "pmdControl".to_string(),
                        sim.answer(&bytes_of(&action["bytes"])),
                    )),
                    "journal" => journal.push(action["line"].as_str().unwrap().to_string()),
                    "ended" => ended = Some(action["endedAt"].as_str().unwrap().to_string()),
                    _ => {}
                }
            }
        }
        now += 0.05;
    }
    (sit, journal.join("\n"), ended.unwrap(), now)
}

fn bytes_of(value: &Value) -> Vec<u8> {
    value
        .as_array()
        .unwrap()
        .iter()
        .map(|b| b.as_u64().unwrap() as u8)
        .collect()
}

#[test]
fn a_live_sit_played_through_the_facade_assembles_into_a_session() {
    let (_, journal, ended_at, _) = sit_through_the_facade("corona");
    let session = Session::from_json(
        assemble_journal(&journal, &ended_at, Some("rain".to_string()))
            .unwrap()
            .as_bytes(),
    )
    .unwrap();
    assert_eq!(
        (
            session.practice.as_str(),
            session.note.as_deref(),
            session.recorded_by.as_str()
        ),
        ("zazen", Some("rain"), "pulse 0.1.0 (web)")
    );
    assert_eq!(session.ended_at, ended_at);
    assert_eq!(session.device.id, "A1B2C3D4");
    assert!(session.streams.accelerometer.is_some());
}

#[test]
fn a_live_sit_says_its_phase_and_refuses_inputs_it_does_not_know() {
    let mut sit = Sitting::new(&live_setup("corona")).unwrap();
    let phase: Value = serde_json::from_str(&sit.phase()).unwrap();
    assert_eq!(
        phase,
        serde_json::json!({ "phase": "listening", "contactHint": false })
    );
    assert_eq!(
        sit.handle(0.0, &wall(0.0), "jump", &[]).unwrap_err(),
        "unknown input \"jump\""
    );
    assert!(
        Sitting::new("{}")
            .err()
            .unwrap()
            .contains("couldn't read the sit's setup")
    );
}

#[test]
fn a_live_sit_draws_its_frames_as_strokes() {
    let sit = Sitting::new(&live_setup("corona")).unwrap();
    let strokes: Value = serde_json::from_str(&sit.frame(0.0, false)).unwrap();
    let [only] = strokes.as_array().unwrap().as_slice() else {
        panic!("a waiting corona is one faint circle");
    };
    assert!(only["d"].as_str().unwrap().starts_with('M'));
    assert!(only["width"].as_f64().unwrap() > 0.0);
    assert_eq!(only["fill"], Value::Null);
}

#[test]
fn a_reveal_develops_in_the_darkroom_and_is_drawn_in_the_corona() {
    let (corona, journal, ended_at, _) = sit_through_the_facade("corona");
    let (darkroom, _, _, _) = sit_through_the_facade("darkroom");
    let session = assemble_journal(&journal, &ended_at, None).unwrap();
    let seal = serde_json::to_string(
        &serde_json::from_str::<Value>(&read_sit(session.as_bytes()).unwrap()).unwrap()["seal"],
    )
    .unwrap();
    let drawn: Value = serde_json::from_str(&corona.reveal(&seal, 1.0, false).unwrap()).unwrap();
    let developing: Value =
        serde_json::from_str(&darkroom.reveal(&seal, 4.0, false).unwrap()).unwrap();
    assert_eq!(drawn["develop"], Value::Null);
    assert!(!drawn["strokes"].as_array().unwrap().is_empty());
    assert_eq!(developing["develop"], 0.5);
    assert!(corona.reveal_secs(false) > 0.0 && corona.reveal_secs(true) == 0.0);
}

#[test]
fn an_unfinished_journal_says_whose_sit_it_is_and_how_far_it_got() {
    let (_, journal, _, _) = sit_through_the_facade("corona");
    let read: Value = serde_json::from_str(&read_journal(&journal).unwrap()).unwrap();
    assert_eq!(read["id"], "facade-sit");
    assert_eq!(read["practice"], "zazen");
    assert!(
        read["startedAt"]
            .as_str()
            .unwrap()
            .starts_with("2026-12-17T06:40")
    );
    assert!(read["lastAt"].as_f64().unwrap() > 50.0);
    assert!(
        read_journal("not a journal")
            .unwrap_err()
            .contains("journal")
    );
    assert!(assemble_journal("", &wall(0.0), None).is_err());
}

#[test]
fn the_simulator_sends_heartbeats_and_answers_commands() {
    let mut sim = Simulated::new(7);
    let packets: Value = serde_json::from_str(&sim.advance(3.0)).unwrap();
    assert!(
        packets
            .as_array()
            .unwrap()
            .iter()
            .all(|p| p["kind"] == "heartRate")
    );
    assert!(!packets.as_array().unwrap().is_empty());
    assert_eq!(
        sim.answer(&[2, 0, 0, 1, 130, 0, 1, 1, 14, 0]),
        [240, 2, 0, 0, 0]
    );
}
