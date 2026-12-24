use std::fmt;

use serde::{Deserialize, Serialize};

use crate::pmd::{ACC_RANGE_G, ACC_RATE_HZ, ECG_RATE_HZ};
use crate::session::{
    ACC_UNIT, AccFrame, AccStream, Device, ECG_UNIT, EcgFrame, EcgStream, Event, FORMAT,
    HeartRateSample, Session, Streams, VERSION,
};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Header {
    pub id: String,
    pub started_at: String,
    pub practice: String,
    pub scene: String,
    pub recorded_by: String,
    pub device: Device,
    pub ecg: bool,
    pub accelerometer: bool,
    /// Which way the sitter's chest moves as an in-breath begins, as pulse learned it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub inhale: Option<[f64; 3]>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Entry {
    HeartRate(HeartRateSample),
    Ecg(EcgFrame),
    Acc(AccFrame),
    Event(Event),
}

impl Entry {
    pub fn at(&self) -> f64 {
        match self {
            Entry::HeartRate(sample) => sample.at,
            Entry::Ecg(frame) => frame.at,
            Entry::Acc(frame) => frame.at,
            Entry::Event(event) => event.at,
        }
    }
}

pub fn last_at(entries: &[Entry]) -> f64 {
    entries.iter().map(Entry::at).fold(0.0, f64::max)
}

pub fn assemble(
    header: Header,
    entries: Vec<Entry>,
    ended_at: String,
    note: Option<String>,
) -> Session {
    let mut streams = Streams {
        heart_rate: Vec::new(),
        ecg: header.ecg.then(|| EcgStream {
            rate_hz: u32::from(ECG_RATE_HZ),
            unit: ECG_UNIT.to_string(),
            frames: Vec::new(),
        }),
        accelerometer: header.accelerometer.then(|| AccStream {
            rate_hz: u32::from(ACC_RATE_HZ),
            range_g: u32::from(ACC_RANGE_G),
            unit: ACC_UNIT.to_string(),
            frames: Vec::new(),
        }),
    };
    let mut events = Vec::new();
    for entry in entries {
        match entry {
            Entry::HeartRate(sample) => streams.heart_rate.push(sample),
            Entry::Ecg(frame) => {
                if let Some(ecg) = streams.ecg.as_mut() {
                    ecg.frames.push(frame);
                }
            }
            Entry::Acc(frame) => {
                if let Some(acc) = streams.accelerometer.as_mut() {
                    acc.frames.push(frame);
                }
            }
            Entry::Event(event) => events.push(event),
        }
    }
    Session {
        format: FORMAT.to_string(),
        version: VERSION,
        id: header.id,
        started_at: header.started_at,
        ended_at,
        practice: header.practice,
        note: note.map(|n| n.trim().to_string()).filter(|n| !n.is_empty()),
        scene: header.scene,
        recorded_by: header.recorded_by,
        device: header.device,
        streams,
        events,
        inhale: header.inhale,
    }
}

#[derive(Debug)]
pub enum JournalError {
    Empty,
    BadHeader(serde_json::Error),
    BadEntry {
        line: usize,
        source: serde_json::Error,
    },
}

impl fmt::Display for JournalError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            JournalError::Empty => write!(f, "the journal is empty"),
            JournalError::BadHeader(err) => write!(f, "the journal header is unreadable: {err}"),
            JournalError::BadEntry { line, source } => {
                write!(f, "journal line {line} is unreadable: {source}")
            }
        }
    }
}

impl std::error::Error for JournalError {}

pub fn parse_journal(text: &str) -> Result<(Header, Vec<Entry>), JournalError> {
    let mut lines = text.lines();
    let header_line = lines
        .next()
        .filter(|line| !line.trim().is_empty())
        .ok_or(JournalError::Empty)?;
    let header = serde_json::from_str(header_line).map_err(JournalError::BadHeader)?;
    let body: Vec<&str> = lines.filter(|line| !line.trim().is_empty()).collect();
    let cut_off_by_crash = !text.ends_with('\n');
    let mut entries = Vec::with_capacity(body.len());
    for (i, line) in body.iter().enumerate() {
        match serde_json::from_str(line) {
            Ok(entry) => entries.push(entry),
            Err(_) if cut_off_by_crash && i + 1 == body.len() => break,
            Err(source) => {
                return Err(JournalError::BadEntry {
                    line: i + 2,
                    source,
                });
            }
        }
    }
    Ok((header, entries))
}
