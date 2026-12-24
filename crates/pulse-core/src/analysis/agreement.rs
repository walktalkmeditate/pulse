//! How far pulse's breaths agree with breaths a sitter marked with
//! `pulse sit --mark-breaths`, for tuning breath detection against real sits.

use serde::{Deserialize, Serialize};

use super::coupling::{MAX_CYCLE_SECS, MIN_CYCLE_SECS};
use super::summary::median;
use super::{BreathKind, MIN_BREATH_CYCLES, Output, analyze, session_duration};
use crate::session::{
    AccStream, Device, Event, EventKind, FORMAT, HeartRateSample, Session, Streams, VERSION,
};

/// Marks and inhales in a sit's first minute aren't paired, while the breath stage warms up.
pub const WARMUP_SECS: f64 = 60.0;
/// How far apart a mark and an inhale may be and still be one breath; it absorbs the sitter's reaction time.
pub const MATCH_SECS: f64 = 2.0;
/// The bar a marked sit must meet: pulse's breath rate within this many breaths a minute of the marked rate,
pub const RATE_BAR: f64 = 0.5;
/// at least this share of marks matched,
pub const MATCHED_BAR: f64 = 0.9;
/// and at most this share of inhales matching no mark.
pub const EXTRA_BAR: f64 = 0.1;

/// A marked sit as a breath fixture keeps it: what breath detection reads, and the marks.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MarkedSit {
    pub duration_secs: f64,
    pub heart_rate: Vec<HeartRateSample>,
    pub accelerometer: AccStream,
    pub marks: Vec<f64>,
    /// Stretches (from, to, in seconds) where breaths went unmarked, so they aren't scored.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub unmarked: Vec<(f64, f64)>,
}

impl MarkedSit {
    /// `session`'s length, heartbeats and motion, with `marks`; none for a sit without motion.
    pub fn from_session(session: &Session, marks: Vec<f64>) -> Option<MarkedSit> {
        Some(MarkedSit {
            duration_secs: session_duration(session),
            heart_rate: session.streams.heart_rate.clone(),
            accelerometer: session.streams.accelerometer.clone()?,
            marks,
            unmarked: Vec::new(),
        })
    }

    /// A session holding only this sit's heartbeats and motion, closed by a bell at its length.
    pub fn session(&self) -> Session {
        Session {
            format: FORMAT.to_string(),
            version: VERSION,
            id: "marked-sit".to_string(),
            started_at: "2026-01-01T00:00:00Z".to_string(),
            ended_at: "2026-01-01T00:00:00Z".to_string(),
            practice: "breath".to_string(),
            note: None,
            scene: "corona".to_string(),
            recorded_by: "a breath fixture".to_string(),
            device: Device {
                model: "Polar H10".to_string(),
                id: String::new(),
                firmware: None,
            },
            streams: Streams {
                heart_rate: self.heart_rate.clone(),
                ecg: None,
                accelerometer: Some(self.accelerometer.clone()),
            },
            events: vec![Event {
                at: self.duration_secs,
                kind: EventKind::ClosingBell,
            }],
        }
    }

    /// How pulse's breaths in this sit agree with its marks.
    pub fn score(&self) -> Score {
        let analysis = analyze(&self.session());
        let mut inhales = Vec::new();
        let mut movements = Vec::new();
        for output in &analysis.outputs {
            match output {
                Output::BreathEvent {
                    at,
                    kind: BreathKind::Inhale,
                } => inhales.push(*at),
                Output::Movement { start, end } => movements.push((*start, *end)),
                _ => {}
            }
        }
        Score {
            agreement: agreement(&inhales, &self.marks, &movements, &self.unmarked),
            pulse_rate: analysis.measures.breath_rate.value(),
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Score {
    pub agreement: Agreement,
    /// The breath rate pulse reports for the sit, in breaths a minute.
    pub pulse_rate: Option<f64>,
}

impl Score {
    /// Whether pulse's breaths in the sit meet the bar; a sit without a rate or without marks doesn't.
    pub fn meets_bar(&self) -> bool {
        let a = &self.agreement;
        let rate = match (self.pulse_rate, a.marked_rate) {
            (Some(pulse), Some(marked)) => (pulse - marked).abs() <= RATE_BAR,
            _ => false,
        };
        rate && a.matched_share().is_some_and(|share| share >= MATCHED_BAR)
            && a.extra_share().is_some_and(|share| share <= EXTRA_BAR)
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Agreement {
    /// Marks after the first minute.
    pub marks: usize,
    /// Inhales pulse found after the first minute.
    pub inhales: usize,
    /// Marks paired with an inhale within MATCH_SECS, each inhale paired once.
    pub matched: usize,
    /// The marked breath rate over the whole sit, in breaths a minute, by pulse's own rule.
    pub marked_rate: Option<f64>,
}

impl Agreement {
    pub fn missed(&self) -> usize {
        self.marks - self.matched
    }

    pub fn extra(&self) -> usize {
        self.inhales - self.matched
    }

    /// The share of marks an inhale matched; none without marks.
    pub fn matched_share(&self) -> Option<f64> {
        (self.marks > 0).then(|| self.matched as f64 / self.marks as f64)
    }

    /// The share of inhales that match no mark; none without inhales.
    pub fn extra_share(&self) -> Option<f64> {
        (self.inhales > 0).then(|| self.extra() as f64 / self.inhales as f64)
    }
}

/// Pairs marks with inhales after the first minute, in time order, and finds the
/// marked breath rate by the rule pulse uses for its own: the median of 60 ÷ each
/// gap between consecutive marks, over gaps of MIN_CYCLE_SECS to MAX_CYCLE_SECS
/// that no movement overlaps. Nothing inside an unmarked stretch is scored.
pub fn agreement(
    inhales: &[f64],
    marks: &[f64],
    movements: &[(f64, f64)],
    unmarked: &[(f64, f64)],
) -> Agreement {
    let scored = |t: f64| t >= WARMUP_SECS && !unmarked.iter().any(|&(s, e)| s < t && t < e);
    let marks = in_order(marks);
    let paired_marks: Vec<f64> = marks.iter().copied().filter(|&t| scored(t)).collect();
    let paired_inhales: Vec<f64> = in_order(inhales)
        .into_iter()
        .filter(|&t| scored(t))
        .collect();
    let (mut i, mut j, mut matched) = (0, 0, 0);
    while i < paired_marks.len() && j < paired_inhales.len() {
        let (mark, inhale) = (paired_marks[i], paired_inhales[j]);
        if (mark - inhale).abs() <= MATCH_SECS {
            matched += 1;
            i += 1;
            j += 1;
        } else if inhale < mark {
            j += 1;
        } else {
            i += 1;
        }
    }
    let rates: Vec<f64> = marks
        .windows(2)
        .filter_map(|pair| {
            let (start, end) = (pair[0], pair[1]);
            let overlaps = |spans: &[(f64, f64)]| spans.iter().any(|&(s, e)| s < end && e > start);
            let moved = overlaps(movements) || overlaps(unmarked);
            let gap = end - start;
            ((MIN_CYCLE_SECS..=MAX_CYCLE_SECS).contains(&gap) && !moved).then(|| 60.0 / gap)
        })
        .collect();
    Agreement {
        marks: paired_marks.len(),
        inhales: paired_inhales.len(),
        matched,
        marked_rate: (rates.len() >= MIN_BREATH_CYCLES)
            .then(|| median(&rates))
            .flatten(),
    }
}

fn in_order(values: &[f64]) -> Vec<f64> {
    let mut sorted = values.to_vec();
    sorted.sort_by(f64::total_cmp);
    sorted
}
