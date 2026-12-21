//! A sit in the browser: the core's live sit, its simulator, and journals made
//! into sessions. Plain types do the work so native tests can drive them; the
//! `Js` types are what the page sees.

use pulse_core::journal::{assemble, last_at, parse_journal};
use pulse_core::live::{LiveAction, LiveSetup, LiveSit};
use pulse_core::scene::{BellStrike, Motion, Reveal, SceneKind};
use pulse_core::seal::Seal;
use pulse_core::session::Device;
use pulse_core::sim::{SimPacket, Simulator};
use pulse_core::sit::{Input, Phase, StreamSet};
use pulse_core::svg::{Stroke, strokes};
use serde::{Deserialize, Serialize};
use wasm_bindgen::prelude::*;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SetupIn {
    id: String,
    practice: String,
    minutes: Option<u32>,
    scene: String,
    has_pmd: bool,
    recorded_by: String,
    device_name: String,
    firmware: Option<String>,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum ActionOut {
    Send {
        bytes: Vec<u8>,
    },
    Journal {
        line: String,
    },
    Bell {
        strike: &'static str,
    },
    Ended {
        #[serde(rename = "endedAt")]
        ended_at: String,
        early: bool,
    },
    Log {
        message: String,
    },
}

#[derive(Serialize)]
#[serde(tag = "phase", rename_all = "camelCase")]
enum PhaseOut {
    Listening {
        #[serde(rename = "contactHint")]
        contact_hint: bool,
    },
    StartingStreams,
    StreamsUnavailable {
        available: Streams,
    },
    Arrival {
        streams: Streams,
    },
    Sitting {
        streams: Streams,
    },
    Done,
}

#[derive(Serialize)]
struct Streams {
    ecg: bool,
    acc: bool,
}

#[derive(Serialize)]
struct RevealOut {
    strokes: Vec<Stroke>,
    develop: Option<f64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct JournalOut {
    id: String,
    started_at: String,
    practice: String,
    last_at: f64,
}

#[derive(Serialize)]
struct PacketOut {
    at: f64,
    kind: &'static str,
    bytes: Vec<u8>,
}

/// The core's live sit, speaking JSON.
pub struct Sitting {
    sit: LiveSit,
}

impl Sitting {
    pub fn new(setup_json: &str) -> Result<Sitting, String> {
        let setup: SetupIn = serde_json::from_str(setup_json)
            .map_err(|err| format!("couldn't read the sit's setup: {err}"))?;
        let scene = match setup.scene.as_str() {
            "corona" => SceneKind::Corona,
            "darkroom" => SceneKind::Darkroom,
            other => return Err(format!("unknown scene {other:?}; use corona or darkroom")),
        };
        Ok(Sitting {
            sit: LiveSit::new(LiveSetup {
                id: setup.id,
                practice: setup.practice,
                minutes: setup.minutes,
                scene,
                has_pmd: setup.has_pmd,
                recorded_by: setup.recorded_by,
                device: Device::from_advertised_name(&setup.device_name, setup.firmware),
            }),
        })
    }

    /// Feeds one input, named as the page names it, and gives the actions as JSON.
    pub fn handle(
        &mut self,
        now: f64,
        wall: &str,
        input: &str,
        bytes: &[u8],
    ) -> Result<String, String> {
        let input = match input {
            "heartRate" => Input::HeartRate(bytes.to_vec()),
            "pmdControl" => Input::PmdControl(bytes.to_vec()),
            "pmdData" => Input::PmdData(bytes.to_vec()),
            "disconnected" => Input::Disconnected,
            "reconnected" => Input::Reconnected,
            "enter" => Input::Enter,
            "quit" => Input::Quit,
            "tick" => Input::Tick,
            other => return Err(format!("unknown input {other:?}")),
        };
        let actions: Vec<ActionOut> = self
            .sit
            .handle(now, wall, input)
            .into_iter()
            .map(|action| match action {
                LiveAction::Send(bytes) => ActionOut::Send { bytes },
                LiveAction::Journal(line) => ActionOut::Journal { line },
                LiveAction::Bell(strike) => ActionOut::Bell {
                    strike: match strike {
                        BellStrike::Opening => "opening",
                        BellStrike::Closing => "closing",
                    },
                },
                LiveAction::Ended { ended_at, early } => ActionOut::Ended { ended_at, early },
                LiveAction::Log(message) => ActionOut::Log { message },
            })
            .collect();
        to_json(&actions)
    }

    pub fn phase(&self) -> String {
        let phase = match self.sit.phase() {
            Phase::Listening { contact_hint } => PhaseOut::Listening { contact_hint },
            Phase::StartingStreams => PhaseOut::StartingStreams,
            Phase::StreamsUnavailable { available } => PhaseOut::StreamsUnavailable {
                available: streams(available),
            },
            Phase::Arrival { streams: set } => PhaseOut::Arrival {
                streams: streams(set),
            },
            Phase::Sitting { streams: set, .. } => PhaseOut::Sitting {
                streams: streams(set),
            },
            Phase::Done => PhaseOut::Done,
        };
        to_json(&phase).unwrap_or_default()
    }

    pub fn elapsed(&self, now: f64) -> Option<f64> {
        self.sit.elapsed(now)
    }

    pub fn glow(&self) -> f32 {
        self.sit.glow()
    }

    /// The scene's frame at `now`, as strokes.
    pub fn frame(&self, now: f64, reduced: bool) -> String {
        to_json(&strokes(&self.sit.frame(now, motion(reduced)))).unwrap_or_default()
    }

    pub fn reveal_secs(&self, reduced: bool) -> f64 {
        self.sit.reveal_secs(motion(reduced))
    }

    /// The scene's ending `t` seconds in, toward `seal_json`, the finished sit's seal.
    pub fn reveal(&self, seal_json: &str, t: f64, reduced: bool) -> Result<String, String> {
        let seal: Seal = serde_json::from_str(seal_json)
            .map_err(|err| format!("couldn't read the seal: {err}"))?;
        let out = match self.sit.reveal(&seal, t, motion(reduced)) {
            Reveal::Drawing(drawing) => RevealOut {
                strokes: strokes(&drawing),
                develop: None,
            },
            Reveal::Develop { seal, t } => RevealOut {
                strokes: strokes(&seal),
                develop: Some(t),
            },
        };
        to_json(&out)
    }
}

/// The core's simulated strap, speaking JSON.
pub struct Simulated {
    sim: Simulator,
}

impl Simulated {
    pub fn new(seed: u32) -> Simulated {
        Simulated {
            sim: Simulator::new(u64::from(seed)),
        }
    }

    /// The packets due by `until`, as JSON.
    pub fn advance(&mut self, until: f64) -> String {
        let packets: Vec<PacketOut> = self
            .sim
            .advance(until)
            .into_iter()
            .map(|(at, packet)| match packet {
                SimPacket::HeartRate(bytes) => PacketOut {
                    at,
                    kind: "heartRate",
                    bytes,
                },
                SimPacket::PmdData(bytes) => PacketOut {
                    at,
                    kind: "pmdData",
                    bytes,
                },
            })
            .collect();
        to_json(&packets).unwrap_or_default()
    }

    pub fn answer(&mut self, command: &[u8]) -> Vec<u8> {
        self.sim.answer(command)
    }
}

/// A journal, finished or not, as the session file it becomes.
pub fn assemble_journal(
    text: &str,
    ended_at: &str,
    note: Option<String>,
) -> Result<String, String> {
    let (header, entries) = parse_journal(text).map_err(|err| err.to_string())?;
    let session = assemble(header, entries, ended_at.to_string(), note);
    let bytes = session.to_json().map_err(|err| err.to_string())?;
    String::from_utf8(bytes).map_err(|err| err.to_string())
}

/// Whose sit a journal holds and how far it got, for offering it back.
pub fn read_journal(text: &str) -> Result<String, String> {
    let (header, entries) = parse_journal(text).map_err(|err| err.to_string())?;
    to_json(&JournalOut {
        id: header.id,
        started_at: header.started_at,
        practice: header.practice,
        last_at: last_at(&entries),
    })
}

#[wasm_bindgen(js_name = LiveSit)]
pub struct JsLiveSit(Sitting);

#[wasm_bindgen(js_class = LiveSit)]
impl JsLiveSit {
    #[wasm_bindgen(constructor)]
    pub fn new(setup_json: &str) -> Result<JsLiveSit, JsError> {
        Sitting::new(setup_json)
            .map(JsLiveSit)
            .map_err(|err| JsError::new(&err))
    }

    pub fn handle(
        &mut self,
        now: f64,
        wall: &str,
        input: &str,
        bytes: &[u8],
    ) -> Result<String, JsError> {
        self.0
            .handle(now, wall, input, bytes)
            .map_err(|err| JsError::new(&err))
    }

    pub fn phase(&self) -> String {
        self.0.phase()
    }

    pub fn elapsed(&self, now: f64) -> Option<f64> {
        self.0.elapsed(now)
    }

    pub fn glow(&self) -> f32 {
        self.0.glow()
    }

    pub fn frame(&self, now: f64, reduced: bool) -> String {
        self.0.frame(now, reduced)
    }

    #[wasm_bindgen(js_name = revealSecs)]
    pub fn reveal_secs(&self, reduced: bool) -> f64 {
        self.0.reveal_secs(reduced)
    }

    pub fn reveal(&self, seal_json: &str, t: f64, reduced: bool) -> Result<String, JsError> {
        self.0
            .reveal(seal_json, t, reduced)
            .map_err(|err| JsError::new(&err))
    }
}

#[wasm_bindgen(js_name = Simulator)]
pub struct JsSimulator(Simulated);

#[wasm_bindgen(js_class = Simulator)]
impl JsSimulator {
    #[wasm_bindgen(constructor)]
    pub fn new(seed: u32) -> JsSimulator {
        JsSimulator(Simulated::new(seed))
    }

    pub fn advance(&mut self, until: f64) -> String {
        self.0.advance(until)
    }

    pub fn answer(&mut self, command: &[u8]) -> Vec<u8> {
        self.0.answer(command)
    }
}

#[wasm_bindgen(js_name = assembleJournal)]
pub fn assemble_journal_json(
    text: &str,
    ended_at: &str,
    note: Option<String>,
) -> Result<String, JsError> {
    assemble_journal(text, ended_at, note).map_err(|err| JsError::new(&err))
}

#[wasm_bindgen(js_name = readJournal)]
pub fn read_journal_json(text: &str) -> Result<String, JsError> {
    read_journal(text).map_err(|err| JsError::new(&err))
}

fn streams(set: StreamSet) -> Streams {
    Streams {
        ecg: set.ecg,
        acc: set.acc,
    }
}

fn motion(reduced: bool) -> Motion {
    if reduced {
        Motion::Reduced
    } else {
        Motion::Full
    }
}

fn to_json(value: &impl Serialize) -> Result<String, String> {
    serde_json::to_string(value).map_err(|err| err.to_string())
}
