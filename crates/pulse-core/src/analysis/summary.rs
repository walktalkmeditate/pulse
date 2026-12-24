//! Whole-sit results: settling time, the per-sit measures, and the Summary
//! that `index.json` and the dashboard read.

use serde::{Deserialize, Serialize};

use crate::session::Session;

pub const ANALYSIS_VERSION: u32 = 3;
pub const SETTLING_MIN_SIT_SECS: f64 = 300.0;
pub const SETTLING_AVERAGE_SECS: f64 = 60.0;
pub const SETTLING_HOLD_SECS: f64 = 120.0;
pub const SETTLING_BAND_BPM: f64 = 3.0;
const MIN_AVERAGE_POINTS: usize = 30;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Measure {
    Measured(f64),
    TooShort,
    NoBreathData,
    NoSettlingPoint,
}

impl Measure {
    pub fn value(self) -> Option<f64> {
        match self {
            Measure::Measured(v) => Some(v),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Measures {
    pub mean_heart_rate: Measure,
    pub plateau_heart_rate: Measure,
    pub rmssd_ms: Measure,
    pub sdnn_ms: Measure,
    pub breath_rate: Measure,
    pub swing_bpm: Measure,
    pub settling_secs: Measure,
    pub movement_count: usize,
    pub corrected_percent: f64,
    pub low_signal_secs: f64,
    pub in_step_count: usize,
    pub in_step_secs: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub analysis_version: u32,
    pub started_at: String,
    pub practice: String,
    pub duration_secs: f64,
    #[serde(flatten)]
    pub measures: Measures,
}

impl Summary {
    pub fn new(session: &Session, measures: Measures, duration_secs: f64) -> Summary {
        Summary {
            analysis_version: ANALYSIS_VERSION,
            started_at: session.started_at.clone(),
            practice: session.practice.clone(),
            duration_secs,
            measures,
        }
    }
}

const NO_BREATH: (&str, &str) = ("no breath data", "this sit has no chest movement recording");
const SHORT_BREATH: (&str, &str) = ("too short to say", "needs at least 3 full breaths");

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Row {
    pub label: String,
    pub value: String,
    pub explanation: String,
}

/// The sit's measures in words, each with a plain explanation and no
/// judgment. `pulse summary` and the sit page both print these.
pub fn rows(summary: &Summary) -> Vec<Row> {
    let m = &summary.measures;
    let no_breath = m.breath_rate == Measure::NoBreathData;
    vec![
        row(
            "heart rate",
            heart_rate(m.mean_heart_rate, m.plateau_heart_rate),
        ),
        row(
            "settling time",
            match m.settling_secs {
                Measure::Measured(t) => (
                    clock(t),
                    "when your heart rate came within 3 bpm of where it settled",
                ),
                Measure::NoSettlingPoint => words((
                    "no settling point",
                    "your heart rate never held within 3 bpm of where it ended up",
                )),
                _ => words(("too short to say", "needs a sit of at least 5 minutes")),
            },
        ),
        row(
            "breathing",
            from_breath(
                m.breath_rate.value().map(|rate| {
                    (
                        format!("{rate:.1} breaths a minute"),
                        "the middle value across the sit",
                    )
                }),
                m.breath_rate,
            ),
        ),
        row(
            "heart and breath",
            from_breath(
                m.swing_bpm.value().map(|swing| {
                    (
                        format!("{swing:.0} bpm"),
                        "how far your heart rate rose and fell within each breath",
                    )
                }),
                m.swing_bpm,
            ),
        ),
        row(
            "in step",
            if no_breath {
                words(NO_BREATH)
            } else if m.in_step_count == 0 {
                words(("none", ""))
            } else {
                (
                    format!(
                        "{} {}, {} in total",
                        m.in_step_count,
                        if m.in_step_count == 1 {
                            "stretch"
                        } else {
                            "stretches"
                        },
                        clock(m.in_step_secs)
                    ),
                    "breaths where heart and breath moved together",
                )
            },
        ),
        row(
            "HRV (RMSSD)",
            milliseconds(
                m.rmssd_ms,
                "how much the gap between beats changes from one beat to the next",
            ),
        ),
        row(
            "HRV (SDNN)",
            milliseconds(m.sdnn_ms, "the overall spread of the gaps between beats"),
        ),
        row(
            "movement",
            if no_breath {
                words(("no movement data", ""))
            } else {
                match m.movement_count {
                    0 => words(("none", "")),
                    1 => words(("1 moment", "")),
                    n => (format!("{n} moments"), ""),
                }
            },
        ),
        row(
            "signal",
            (
                format!(
                    "{:.1}% of beats corrected; {}",
                    m.corrected_percent,
                    if m.low_signal_secs > 0.0 {
                        format!("{} of low signal", clock(m.low_signal_secs))
                    } else {
                        "no low-signal stretches".to_string()
                    }
                ),
                "",
            ),
        ),
    ]
}

pub fn clock(secs: f64) -> String {
    let total = secs.max(0.0).round() as u64;
    let (hours, minutes, seconds) = (total / 3600, (total % 3600) / 60, total % 60);
    if hours > 0 {
        format!("{hours}:{minutes:02}:{seconds:02}")
    } else {
        format!("{minutes}:{seconds:02}")
    }
}

fn from_breath(
    measured: Option<(String, &'static str)>,
    measure: Measure,
) -> (String, &'static str) {
    match (measured, measure) {
        (Some(text), _) => text,
        (None, Measure::NoBreathData) => words(NO_BREATH),
        _ => words(SHORT_BREATH),
    }
}

fn row(label: &str, (value, explanation): (String, &str)) -> Row {
    Row {
        label: label.to_string(),
        value,
        explanation: explanation.to_string(),
    }
}

fn words((value, explanation): (&str, &'static str)) -> (String, &'static str) {
    (value.to_string(), explanation)
}

fn heart_rate(mean: Measure, plateau: Measure) -> (String, &'static str) {
    match (mean, plateau) {
        (Measure::Measured(mean), Measure::Measured(plateau)) => (
            format!("{mean:.0} bpm on average, settling to {plateau:.0}"),
            "",
        ),
        (Measure::Measured(mean), _) => (format!("{mean:.0} bpm on average"), ""),
        _ => words(("too short to say", "needs a minute of heartbeats")),
    }
}

fn milliseconds(measure: Measure, explanation: &'static str) -> (String, &'static str) {
    match measure {
        Measure::Measured(ms) => (format!("{ms:.0} ms"), explanation),
        _ => words(("too short to say", "needs a minute of clean heartbeats")),
    }
}

pub fn median(values: &[f64]) -> Option<f64> {
    if values.is_empty() {
        return None;
    }
    let mut sorted = values.to_vec();
    sorted.sort_by(f64::total_cmp);
    let mid = sorted.len() / 2;
    Some(if sorted.len().is_multiple_of(2) {
        (sorted[mid - 1] + sorted[mid]) / 2.0
    } else {
        sorted[mid]
    })
}

pub fn settling_time(points: &[(f64, f64)], duration: f64) -> Measure {
    if duration < SETTLING_MIN_SIT_SECS {
        return Measure::TooShort;
    }
    let second_half: Vec<f64> = points
        .iter()
        .filter(|(at, _)| *at >= duration / 2.0)
        .map(|&(_, bpm)| bpm)
        .collect();
    let (Some(plateau), Some(&(first, _))) = (median(&second_half), points.first()) else {
        return Measure::TooShort;
    };
    let mut averages: Vec<(f64, f64)> = Vec::new();
    let (mut lo, mut sum) = (0, 0.0);
    for (hi, &(at, bpm)) in points.iter().enumerate() {
        sum += bpm;
        while points[lo].0 <= at - SETTLING_AVERAGE_SECS {
            sum -= points[lo].1;
            lo += 1;
        }
        let count = hi - lo + 1;
        if at - first >= SETTLING_AVERAGE_SECS && count >= MIN_AVERAGE_POINTS {
            averages.push((at, sum / count as f64));
        }
    }
    let n = averages.len();
    let mut next_outside = vec![n; n + 1];
    for i in (0..n).rev() {
        let within = (averages[i].1 - plateau).abs() <= SETTLING_BAND_BPM;
        next_outside[i] = if within { next_outside[i + 1] } else { i };
    }
    let mut end = 0;
    for (i, &(at, _)) in averages.iter().enumerate() {
        if at + SETTLING_HOLD_SECS > duration {
            break;
        }
        while end < n && averages[end].0 <= at + SETTLING_HOLD_SECS {
            end += 1;
        }
        if next_outside[i] >= end {
            return Measure::Measured(at);
        }
    }
    Measure::NoSettlingPoint
}
