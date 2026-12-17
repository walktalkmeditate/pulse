//! Beat times rebuilt from RR intervals, split into gap-free runs, with
//! outliers corrected against their neighbors.

use crate::session::HeartRateSample;

pub const WINDOW_SIDE: usize = 5;
pub const MIN_WINDOW: usize = 5;
pub const MAX_DEVIATION: f64 = 0.2;
pub const SPREAD_MULTIPLE: f64 = 3.0;
pub const SPREAD_LOOKBACK: usize = 90;
pub const SPREAD_MIN_BEATS: usize = 30;
pub const MIN_RR_MS: f64 = 300.0;
pub const MAX_RR_MS: f64 = 2000.0;
pub const REANCHOR_SECS: f64 = 2.0;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Beat {
    pub at: f64,
    pub rr_ms: f64,
    pub corrected: bool,
    pub run: u32,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum BeatEvent {
    Beat(Beat),
    RunEnded { start: f64, end: f64, beats: usize },
}

#[derive(Debug, Clone, Copy)]
struct RawBeat {
    at: f64,
    rr_ms: f64,
}

#[derive(Debug, Default)]
pub struct BeatStage {
    run: u32,
    raw: Vec<RawBeat>,
    accepted: Vec<bool>,
    last_beat: Option<f64>,
}

impl BeatStage {
    pub fn new() -> BeatStage {
        BeatStage::default()
    }

    pub fn push(&mut self, sample: &HeartRateSample) -> Vec<BeatEvent> {
        let mut events = Vec::new();
        if sample.contact == Some(false) {
            self.end_run(&mut events);
            return events;
        }
        if sample.rr_ms.is_empty() {
            return events;
        }
        let total_secs: f64 = sample.rr_ms.iter().sum::<f64>() / 1000.0;
        let continues = self
            .last_beat
            .is_some_and(|last| (last + total_secs - sample.at).abs() <= REANCHOR_SECS);
        if !continues {
            self.end_run(&mut events);
        }
        let mut at = match self.last_beat {
            Some(last) if continues => last,
            _ => sample.at - total_secs,
        };
        for &rr_ms in &sample.rr_ms {
            at += rr_ms / 1000.0;
            self.raw.push(RawBeat { at, rr_ms });
        }
        self.last_beat = Some(at);
        self.decide(false, &mut events);
        events
    }

    pub fn end(&mut self) -> Vec<BeatEvent> {
        let mut events = Vec::new();
        self.end_run(&mut events);
        events
    }

    fn end_run(&mut self, events: &mut Vec<BeatEvent>) {
        self.last_beat = None;
        if self.raw.is_empty() {
            return;
        }
        self.decide(true, events);
        events.push(BeatEvent::RunEnded {
            start: self.raw[0].at,
            end: self.raw[self.raw.len() - 1].at,
            beats: self.raw.len(),
        });
        self.raw.clear();
        self.accepted.clear();
        self.run += 1;
    }

    fn decide(&mut self, flush: bool, events: &mut Vec<BeatEvent>) {
        let len = self.raw.len();
        while self.accepted.len() < len {
            let k = self.accepted.len();
            if !flush && (k + WINDOW_SIDE >= len || len < SPREAD_MIN_BEATS) {
                break;
            }
            let beat = if len < MIN_WINDOW {
                Beat {
                    at: self.raw[k].at,
                    rr_ms: self.raw[k].rr_ms,
                    corrected: false,
                    run: self.run,
                }
            } else {
                self.correct(k)
            };
            self.accepted.push(!beat.corrected);
            events.push(BeatEvent::Beat(beat));
        }
    }

    fn correct(&self, k: usize) -> Beat {
        let lo = k.saturating_sub(WINDOW_SIDE);
        let hi = (k + WINDOW_SIDE).min(self.raw.len() - 1);
        let mut window: Vec<f64> = self.raw[lo..=hi].iter().map(|b| b.rr_ms).collect();
        let median = median_of(&mut window);
        let spread_hi = hi.max((SPREAD_MIN_BEATS - 1).min(self.raw.len() - 1));
        let mut long: Vec<f64> = self.raw[k.saturating_sub(SPREAD_LOOKBACK)..=spread_hi]
            .iter()
            .map(|b| b.rr_ms)
            .collect();
        long.sort_by(f64::total_cmp);
        let spread = (quantile(&long, 0.75) - quantile(&long, 0.25)) / 2.0;
        let allowed = (MAX_DEVIATION * median).max(SPREAD_MULTIPLE * spread);
        let suspect =
            |rr: f64| !(MIN_RR_MS..=MAX_RR_MS).contains(&rr) || (rr - median).abs() > allowed;
        let raw = self.raw[k];
        if !suspect(raw.rr_ms) {
            return Beat {
                at: raw.at,
                rr_ms: raw.rr_ms,
                corrected: false,
                run: self.run,
            };
        }
        let before = (lo..k)
            .rev()
            .find(|&i| self.accepted[i])
            .map(|i| self.raw[i].rr_ms);
        let after = (k + 1..=hi)
            .find(|&i| !suspect(self.raw[i].rr_ms))
            .map(|i| self.raw[i].rr_ms);
        let rr_ms = match (before, after) {
            (Some(a), Some(b)) => (a + b) / 2.0,
            _ => median,
        };
        Beat {
            at: raw.at,
            rr_ms,
            corrected: true,
            run: self.run,
        }
    }
}

fn quantile(sorted: &[f64], p: f64) -> f64 {
    let position = p * (sorted.len() - 1) as f64;
    let below = position.floor() as usize;
    let above = position.ceil() as usize;
    sorted[below] + (sorted[above] - sorted[below]) * (position - below as f64)
}

pub fn median_of(values: &mut [f64]) -> f64 {
    values.sort_by(f64::total_cmp);
    let mid = values.len() / 2;
    if values.len().is_multiple_of(2) {
        (values[mid - 1] + values[mid]) / 2.0
    } else {
        values[mid]
    }
}
