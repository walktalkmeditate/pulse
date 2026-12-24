use pulse_core::session::{
    ACC_UNIT, AccFrame, AccStream, Device, ECG_UNIT, EcgFrame, EcgStream, Event, EventKind, FORMAT,
    HeartRateSample, Session, SessionError, Streams, VERSION, file_name, practice_slug,
};

fn sample_session() -> Session {
    Session {
        format: FORMAT.to_string(),
        version: VERSION,
        id: "0f3c".into(),
        started_at: "2026-12-16T07:30:00-08:00".into(),
        ended_at: "2026-12-16T07:50:12-08:00".into(),
        practice: "metta".into(),
        note: Some("restless first ten minutes".into()),
        scene: "darkroom".into(),
        recorded_by: "pulse 0.1.0 (cli)".into(),
        device: Device {
            model: "Polar H10".into(),
            id: "A1B2C3D4".into(),
            firmware: Some("3.1.1".into()),
        },
        streams: Streams {
            heart_rate: vec![HeartRateSample {
                at: 0.98,
                bpm: 64,
                rr_ms: vec![937.5],
                contact: Some(true),
            }],
            ecg: Some(EcgStream {
                rate_hz: 130,
                unit: ECG_UNIT.into(),
                frames: vec![EcgFrame {
                    device_time: 599_000_000_000,
                    at: 1.0,
                    samples: vec![16, -16],
                }],
            }),
            accelerometer: Some(AccStream {
                rate_hz: 50,
                range_g: 2,
                unit: ACC_UNIT.into(),
                frames: vec![AccFrame {
                    device_time: 599_000_000_100,
                    at: 1.1,
                    xyz: vec![1, 2, 3],
                }],
            }),
        },
        events: vec![
            Event {
                at: 0.0,
                kind: EventKind::Bell,
            },
            Event {
                at: 1212.0,
                kind: EventKind::ClosingBell,
            },
        ],
        inhale: None,
    }
}

fn as_value(session: &Session) -> serde_json::Value {
    serde_json::from_slice(&session.to_json().unwrap()).unwrap()
}

#[test]
fn round_trips_through_json() {
    let session = sample_session();
    assert_eq!(
        Session::from_json(&session.to_json().unwrap()).unwrap(),
        session
    );
}

#[test]
fn uses_the_camel_case_keys_from_the_spec() {
    let v = as_value(&sample_session());
    assert_eq!(v["format"], "pulse-session");
    assert_eq!(v["startedAt"], "2026-12-16T07:30:00-08:00");
    assert_eq!(v["recordedBy"], "pulse 0.1.0 (cli)");
    assert_eq!(v["streams"]["heartRate"][0]["rrMs"][0], 937.5);
    assert_eq!(v["streams"]["ecg"]["rateHz"], 130);
    assert_eq!(
        v["streams"]["ecg"]["frames"][0]["deviceTime"],
        599_000_000_000u64
    );
    assert_eq!(v["streams"]["accelerometer"]["rangeG"], 2);
    assert_eq!(v["events"][1]["type"], "closing-bell");
}

#[test]
fn a_heartbeat_only_session_omits_the_sensor_streams() {
    let mut session = sample_session();
    session.streams.ecg = None;
    session.streams.accelerometer = None;
    let v = as_value(&session);
    assert!(v["streams"].get("ecg").is_none());
    assert!(v["streams"].get("accelerometer").is_none());
    assert_eq!(
        Session::from_json(&session.to_json().unwrap()).unwrap(),
        session
    );
}

#[test]
fn refuses_sessions_from_a_newer_pulse() {
    let mut v = as_value(&sample_session());
    v["version"] = serde_json::json!(2);
    let err = Session::from_json(&serde_json::to_vec(&v).unwrap()).unwrap_err();
    assert!(matches!(
        err,
        SessionError::UnsupportedVersion {
            found: 2,
            supported: 1
        }
    ));
    assert_eq!(err.to_string(), "made by a newer pulse; update to open it");
}

#[test]
fn refuses_json_that_is_not_a_session() {
    assert!(matches!(
        Session::from_json(br#"{"hello":1}"#),
        Err(SessionError::NotASession)
    ));
}

#[test]
fn reports_malformed_json() {
    assert!(matches!(
        Session::from_json(b"{not json"),
        Err(SessionError::Json(_))
    ));
}

#[test]
fn slugs_practice_names_for_file_names() {
    assert_eq!(practice_slug("Body Scan"), "body-scan");
    assert_eq!(practice_slug("  metta!! "), "metta");
    assert_eq!(practice_slug("open_awareness"), "open-awareness");
    assert_eq!(practice_slug("../../etc/passwd"), "etc-passwd");
    assert_eq!(practice_slug("瞑想"), "sit");
    assert_eq!(practice_slug(""), "sit");
}

#[test]
fn a_long_practice_makes_a_slug_short_enough_for_any_file_system() {
    assert_eq!(practice_slug(&"a".repeat(300)), "a".repeat(48));
    let cut_at_a_dash = format!("{} {}", "a".repeat(47), "bbbb");
    assert_eq!(practice_slug(&cut_at_a_dash), "a".repeat(47));
}

#[test]
fn builds_file_names_from_the_local_start_time() {
    assert_eq!(
        file_name("2026-12-16T07:30:00-08:00", "Body Scan").unwrap(),
        "2026-12-16_0730_body-scan.pulse.json"
    );
}

#[test]
fn rejects_a_malformed_start_time() {
    assert!(matches!(
        file_name("yesterday", "metta"),
        Err(SessionError::BadStartTime(_))
    ));
}

#[test]
fn splits_polar_names_into_model_and_id() {
    assert_eq!(
        Device::from_advertised_name("Polar H10 A1B2C3D4", None),
        Device {
            model: "Polar H10".into(),
            id: "A1B2C3D4".into(),
            firmware: None
        }
    );
    assert_eq!(
        Device::from_advertised_name("TICKR 1234", None),
        Device {
            model: "TICKR 1234".into(),
            id: String::new(),
            firmware: None
        }
    );
}

#[test]
fn a_taught_session_keeps_the_way_its_sitter_breathes_in() {
    let mut session = sample_session();
    session.inhale = Some([-0.15, -0.38, -0.91]);
    assert_eq!(as_value(&session)["inhale"][2], -0.91);
    assert_eq!(
        Session::from_json(&session.to_json().unwrap()).unwrap(),
        session
    );
}

#[test]
fn an_untaught_session_writes_no_inhale() {
    assert!(as_value(&sample_session()).get("inhale").is_none());
}
