use std::fmt;

use serde::{Deserialize, Serialize};

pub const FORMAT: &str = "pulse-session";
pub const VERSION: u32 = 1;
pub const ECG_UNIT: &str = "uV";
pub const ACC_UNIT: &str = "mG";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    pub format: String,
    pub version: u32,
    pub id: String,
    pub started_at: String,
    pub ended_at: String,
    pub practice: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    pub scene: String,
    pub recorded_by: String,
    pub device: Device,
    pub streams: Streams,
    pub events: Vec<Event>,
    /// Which way the sitter's chest moves as an in-breath begins, in the strap's axes,
    /// as pulse learned it with `pulse sit --teach`; none when pulse guesses.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inhale: Option<[f64; 3]>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Device {
    pub model: String,
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub firmware: Option<String>,
}

impl Device {
    pub fn from_advertised_name(name: &str, firmware: Option<String>) -> Device {
        let trimmed = name.trim();
        match trimmed.rsplit_once(' ') {
            Some((model, id)) if id.len() == 8 && id.chars().all(|c| c.is_ascii_hexdigit()) => {
                Device {
                    model: model.to_string(),
                    id: id.to_string(),
                    firmware,
                }
            }
            _ => Device {
                model: trimmed.to_string(),
                id: String::new(),
                firmware,
            },
        }
    }
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Streams {
    pub heart_rate: Vec<HeartRateSample>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ecg: Option<EcgStream>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub accelerometer: Option<AccStream>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HeartRateSample {
    pub at: f64,
    pub bpm: u16,
    pub rr_ms: Vec<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub contact: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EcgStream {
    pub rate_hz: u32,
    pub unit: String,
    pub frames: Vec<EcgFrame>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EcgFrame {
    pub device_time: u64,
    pub at: f64,
    pub samples: Vec<i32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccStream {
    pub rate_hz: u32,
    pub range_g: u32,
    pub unit: String,
    pub frames: Vec<AccFrame>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccFrame {
    pub device_time: u64,
    pub at: f64,
    pub xyz: Vec<i32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Event {
    pub at: f64,
    #[serde(rename = "type")]
    pub kind: EventKind,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum EventKind {
    Bell,
    ClosingBell,
    Disconnected,
    Reconnected,
    ContactLost,
    ContactRestored,
    EndedEarly,
}

#[derive(Debug)]
pub enum SessionError {
    NotASession,
    UnsupportedVersion { found: u32, supported: u32 },
    Json(serde_json::Error),
    BadStartTime(String),
}

impl fmt::Display for SessionError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            SessionError::NotASession => write!(f, "not a pulse session file"),
            SessionError::UnsupportedVersion { found, supported } if found > supported => {
                write!(f, "made by a newer pulse; update to open it")
            }
            SessionError::UnsupportedVersion { found, .. } => {
                write!(f, "unsupported session version {found}")
            }
            SessionError::Json(err) => write!(f, "couldn't read the session: {err}"),
            SessionError::BadStartTime(value) => {
                write!(f, "start time {value:?} is not an RFC 3339 timestamp")
            }
        }
    }
}

impl std::error::Error for SessionError {}

#[derive(Deserialize)]
struct Probe {
    format: Option<String>,
    version: Option<u32>,
}

impl Session {
    pub fn to_json(&self) -> Result<Vec<u8>, SessionError> {
        serde_json::to_vec(self).map_err(SessionError::Json)
    }

    pub fn from_json(bytes: &[u8]) -> Result<Session, SessionError> {
        let probe: Probe = serde_json::from_slice(bytes).map_err(SessionError::Json)?;
        if probe.format.as_deref() != Some(FORMAT) {
            return Err(SessionError::NotASession);
        }
        let version = probe.version.ok_or(SessionError::NotASession)?;
        if version == 0 || version > VERSION {
            return Err(SessionError::UnsupportedVersion {
                found: version,
                supported: VERSION,
            });
        }
        serde_json::from_slice(bytes).map_err(SessionError::Json)
    }
}

const MAX_SLUG: usize = 48;

/// The practice as it appears in file names: lowercase letters, digits and
/// dashes, at most 48 of them, so any file system takes the name.
pub fn practice_slug(practice: &str) -> String {
    let mut slug = String::new();
    for c in practice.trim().chars().flat_map(char::to_lowercase) {
        if c.is_ascii_lowercase() || c.is_ascii_digit() {
            slug.push(c);
        } else if !slug.is_empty() && !slug.ends_with('-') {
            slug.push('-');
        }
    }
    slug.truncate(MAX_SLUG);
    while slug.ends_with('-') {
        slug.pop();
    }
    if slug.is_empty() {
        "sit".to_string()
    } else {
        slug
    }
}

pub fn file_name(started_at: &str, practice: &str) -> Result<String, SessionError> {
    let b = started_at.as_bytes();
    let well_formed = b.len() >= 16
        && b[4] == b'-'
        && b[7] == b'-'
        && b[10] == b'T'
        && b[13] == b':'
        && [0, 1, 2, 3, 5, 6, 8, 9, 11, 12, 14, 15]
            .iter()
            .all(|&i| b[i].is_ascii_digit());
    if !well_formed {
        return Err(SessionError::BadStartTime(started_at.to_string()));
    }
    Ok(format!(
        "{}_{}{}_{}.pulse.json",
        &started_at[0..10],
        &started_at[11..13],
        &started_at[14..16],
        practice_slug(practice)
    ))
}
