//! How far pulse's breaths agree with breaths a sitter marked with
//! `pulse sit --mark-breaths`, for tuning breath detection against real sits.

use serde::{Deserialize, Serialize};

use super::breath::learn_inhale;
use super::coupling::{MAX_CYCLE_SECS, MIN_CYCLE_SECS};
use super::summary::median;
use super::{BreathKind, GapKind, MIN_BREATH_CYCLES, Output, analyze, session_duration};
use crate::session::{
    AccStream, Device, Event, EventKind, FORMAT, HeartRateSample, Session, Streams, VERSION,
};

/// Marks and inhales in a sit's first minute aren't paired, while the breath stage warms up.
pub const WARMUP_SECS: f64 = 60.0;
/// A mark comes after the inhale it marks, by the sitter's reaction time (about 1.3 s on the
/// author's sits), so an inhale from this long before a mark
pub const EARLY_SECS: f64 = 3.0;
/// to this long after it is the breath the mark is for.
pub const LATE_SECS: f64 = 1.0;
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
    /// The sit's events that the analysis acts on, such as a disconnect; not its bells.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub events: Vec<Event>,
}

impl MarkedSit {
    /// `session`'s length, heartbeats, motion and events, with `marks`; none for a sit
    /// without motion. The strap's clock is counted from the first motion frame, so no
    /// date it may hold is kept.
    pub fn from_session(session: &Session, marks: Vec<f64>) -> Option<MarkedSit> {
        let mut accelerometer = session
            .streams
            .accelerometer
            .clone()
            .filter(|acc| !acc.frames.is_empty())?;
        let first = accelerometer.frames.iter().map(|f| f.device_time).min()?;
        for frame in &mut accelerometer.frames {
            frame.device_time -= first;
        }
        let events = session
            .events
            .iter()
            .filter(|e| {
                !matches!(
                    e.kind,
                    EventKind::Bell | EventKind::ClosingBell | EventKind::EndedEarly
                )
            })
            .cloned()
            .collect();
        Some(MarkedSit {
            duration_secs: session_duration(session),
            heart_rate: session.streams.heart_rate.clone(),
            accelerometer,
            marks,
            unmarked: Vec::new(),
            events,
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
            events: self
                .events
                .iter()
                .cloned()
                .chain([Event {
                    at: self.duration_secs,
                    kind: EventKind::ClosingBell,
                }])
                .collect(),
            inhale: None,
        }
    }

    /// How pulse's breaths in this sit agree with its marks.
    pub fn score(&self) -> Score {
        self.score_with(None)
    }

    /// The in-breath direction this sit's marks teach, as `pulse sit --teach` would learn it.
    pub fn learn_inhale(&self) -> Option<[f64; 3]> {
        learn_inhale(&self.accelerometer, &self.marks)
    }

    /// How pulse's breaths agree with the marks when it reads the sit with `inhale` as
    /// the in-breath direction, or guesses the direction itself without one.
    pub fn score_with(&self, inhale: Option<[f64; 3]>) -> Score {
        let analysis = analyze(&Session {
            inhale,
            ..self.session()
        });
        let mut inhales = Vec::new();
        let mut left_out = Vec::new();
        for output in &analysis.outputs {
            match output {
                Output::BreathEvent {
                    at,
                    kind: BreathKind::Inhale,
                } => inhales.push(*at),
                Output::Movement { start, end }
                | Output::Gap {
                    start,
                    end,
                    kind: GapKind::Motion,
                } => left_out.push((*start, *end)),
                _ => {}
            }
        }
        Score {
            agreement: agreement(&inhales, &self.marks, &left_out, &self.unmarked),
            pulse_rate: analysis.measures.breath_rate.value(),
            left_out,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Score {
    pub agreement: Agreement,
    /// The breath rate pulse reports for the sit, in breaths a minute.
    pub pulse_rate: Option<f64>,
    /// The stretches pulse leaves out of its own breath rate, and so the marked rate too.
    pub left_out: Vec<(f64, f64)>,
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
    /// Marks after the first minute, outside any unmarked stretch.
    pub marks: usize,
    /// Inhales pulse found after the first minute, outside any unmarked stretch.
    pub inhales: usize,
    /// Marks paired with an inhale from EARLY_SECS before to LATE_SECS after, each inhale paired once.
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
/// that nothing in `left_out` (movements and gaps in the motion, which pulse leaves out of
/// its own rate) overlaps. Nothing inside an unmarked stretch is scored, except an
/// inhale close enough to its ends to belong to the mark there.
pub fn agreement(
    inhales: &[f64],
    marks: &[f64],
    left_out: &[(f64, f64)],
    unmarked: &[(f64, f64)],
) -> Agreement {
    let inside = |t: f64, after_start: f64, before_end: f64| {
        unmarked
            .iter()
            .any(|&(s, e)| s + after_start < t && t < e - before_end)
    };
    let marks = in_order(marks);
    let paired_marks: Vec<f64> = marks
        .iter()
        .copied()
        .filter(|&t| t >= WARMUP_SECS && !inside(t, 0.0, 0.0))
        .collect();
    let paired_inhales: Vec<f64> = in_order(inhales)
        .into_iter()
        .filter(|&t| t >= WARMUP_SECS && !inside(t, LATE_SECS, EARLY_SECS))
        .collect();
    let (mut i, mut j, mut matched) = (0, 0, 0);
    while i < paired_marks.len() && j < paired_inhales.len() {
        let (mark, inhale) = (paired_marks[i], paired_inhales[j]);
        if inhale < mark - EARLY_SECS {
            j += 1;
        } else if inhale > mark + LATE_SECS {
            i += 1;
        } else {
            matched += 1;
            i += 1;
            j += 1;
        }
    }
    let rates: Vec<f64> = marks
        .windows(2)
        .filter_map(|pair| {
            let (start, end) = (pair[0], pair[1]);
            let overlaps = |spans: &[(f64, f64)]| spans.iter().any(|&(s, e)| s < end && e > start);
            let moved = overlaps(left_out) || overlaps(unmarked);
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
