//! Whole-sit results: settling time, the per-sit measures, and the Summary
//! that `index.json` and the dashboard read.

use serde::{Deserialize, Serialize};

use crate::session::Session;

pub const ANALYSIS_VERSION: u32 = 1;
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
