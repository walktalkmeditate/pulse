//! What the sit page reads a sit from: its heart, breath and beats as the
//! analysis gave them, and each breath as the seal draws it, with its exhale.

use serde::{Deserialize, Serialize};

use crate::analysis::{Analysis, Output};
use crate::draw::Wobble;
use crate::seal::{Seal, SealInput, breath_spans, within};
use crate::session::Session;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Beat {
    pub at: f64,
    pub rr_ms: f64,
    pub corrected: bool,
}

/// One breath: its inhale from `start`, then its exhale until the next inhale,
/// unknown for the last breath or when a gap falls before the next one.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Breath {
    pub start: f64,
    pub inhale: f64,
    pub exhale: Option<f64>,
    pub in_step: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Reading {
    pub duration: f64,
    pub ring_secs: f64,
    pub heart: Vec<(f64, f64)>,
    pub breath: Vec<(f64, f64)>,
    pub beats: Vec<Beat>,
    pub breaths: Vec<Breath>,
    pub movements: Vec<(f64, f64)>,
    pub low_signal: Vec<(f64, f64)>,
    pub heart_gaps: Vec<(f64, f64)>,
    pub motion_gaps: Vec<(f64, f64)>,
    pub in_step: Vec<(f64, f64)>,
    pub settling: Option<f64>,
    pub wobble: Wobble,
}

impl Reading {
    pub fn from_analysis(session: &Session, analysis: &Analysis, seal: &Seal) -> Reading {
        let input = SealInput::from_analysis(session, analysis);
        let spans = breath_spans(&input, input.duration);
        let breaths = spans
            .iter()
            .enumerate()
            .map(|(i, &(start, end))| Breath {
                start,
                inhale: end - start,
                exhale: spans.get(i + 1).and_then(|&(next, _)| {
                    let clear = !input.gaps.iter().any(|&(a, b)| a < next && b > end);
                    clear.then_some(next - end)
                }),
                in_step: within(&input.in_step, (start + end) / 2.0),
            })
            .collect();
        let mut beats = Vec::new();
        let mut breath = Vec::new();
        for output in &analysis.outputs {
            match *output {
                Output::Beat {
                    at,
                    rr_ms,
                    corrected,
                } => beats.push(Beat {
                    at,
                    rr_ms,
                    corrected,
                }),
                Output::Breath { at, value } => breath.push((at, value)),
                _ => {}
            }
        }
        Reading {
            duration: input.duration,
            ring_secs: seal.ring_secs,
            heart: input.heart_rate.clone(),
            breath,
            beats,
            breaths,
            movements: input.movements.clone(),
            low_signal: input.low_signal.clone(),
            heart_gaps: input.heart_gaps.clone(),
            motion_gaps: input.gaps.clone(),
            in_step: input.in_step.clone(),
            settling: seal.settling,
            wobble: seal.wobble,
        }
    }
}
