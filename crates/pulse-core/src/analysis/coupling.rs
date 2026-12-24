//! Heart and breath together: breath cycles, the heart-rate swing within
//! each one, and runs of steady breaths where the heart followed the breath.

use std::collections::VecDeque;

use super::beats::Beat;
use super::breath::BreathKind;

pub const MIN_CYCLE_SECS: f64 = 1.5;
pub const MAX_CYCLE_SECS: f64 = 40.0;
pub const MIN_SWING_BEATS: usize = 3;
pub const IN_STEP_MIN_CYCLES: usize = 4;
pub const IN_STEP_PERIOD_TOLERANCE: f64 = 0.15;
pub const IN_STEP_MIN_SWING_BPM: f64 = 3.0;
const BEAT_MEMORY_SECS: f64 = 30.0;

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum CouplingOutput {
    Swing { start: f64, end: f64, bpm: f64 },
    InStep { start: f64, end: f64 },
}

#[derive(Debug, Clone, Copy, Default)]
pub struct Context<'a> {
    pub movements: &'a [(f64, f64)],
    pub gaps: &'a [(f64, f64)],
    pub heart_gaps: &'a [(f64, f64)],
    pub low_signal: &'a [(f64, f64)],
}

#[derive(Debug, Clone, Copy)]
struct Cycle {
    start: f64,
    end: f64,
}

#[derive(Debug, Default)]
pub struct CouplingStage {
    last_inhale: Option<f64>,
    cycles: VecDeque<Cycle>,
    beats: VecDeque<Beat>,
    rates: Vec<f64>,
    swings: Vec<f64>,
    run: Vec<Cycle>,
    in_steps: Vec<(f64, f64)>,
}

impl CouplingStage {
    pub fn new() -> CouplingStage {
        CouplingStage::default()
    }

    pub fn push_event(&mut self, at: f64, kind: BreathKind) {
        if kind != BreathKind::Inhale {
            return;
        }
        if let Some(start) = self.last_inhale {
            self.cycles.push_back(Cycle { start, end: at });
        }
        self.last_inhale = Some(at);
    }

    pub fn push_beat(&mut self, beat: &Beat) {
        self.beats.push_back(*beat);
    }

    pub fn break_breath(&mut self) {
        self.last_inhale = None;
    }

    pub fn advance(&mut self, watermark: f64, context: Context<'_>) -> Vec<CouplingOutput> {
        let mut out = Vec::new();
        while let Some(&cycle) = self.cycles.front() {
            if cycle.end > watermark {
                break;
            }
            self.cycles.pop_front();
            self.process(cycle, context, &mut out);
        }
        let keep_from = self
            .cycles
            .front()
            .map_or(watermark - BEAT_MEMORY_SECS, |c| c.start);
        while self.beats.front().is_some_and(|b| b.at < keep_from) {
            self.beats.pop_front();
        }
        out
    }

    pub fn finish(&mut self, context: Context<'_>) -> Vec<CouplingOutput> {
        let mut out = self.advance(f64::INFINITY, context);
        self.close_run(&mut out);
        out
    }

    pub fn rates(&self) -> &[f64] {
        &self.rates
    }

    pub fn swings(&self) -> &[f64] {
        &self.swings
    }

    pub fn in_steps(&self) -> &[(f64, f64)] {
        &self.in_steps
    }

    fn process(&mut self, cycle: Cycle, context: Context<'_>, out: &mut Vec<CouplingOutput>) {
        let period = cycle.end - cycle.start;
        let overlaps =
            |spans: &[(f64, f64)]| spans.iter().any(|&(s, e)| s < cycle.end && e > cycle.start);
        if !(MIN_CYCLE_SECS..=MAX_CYCLE_SECS).contains(&period)
            || overlaps(context.movements)
            || overlaps(context.gaps)
        {
            self.close_run(out);
            return;
        }
        self.rates.push(60.0 / period);
        if overlaps(context.heart_gaps) || overlaps(context.low_signal) {
            self.close_run(out);
            return;
        }
        let rates: Vec<f64> = self
            .beats
            .iter()
            .filter(|b| b.at >= cycle.start && b.at < cycle.end)
            .map(|b| 60_000.0 / b.rr_ms)
            .collect();
        if rates.len() < MIN_SWING_BEATS {
            self.close_run(out);
            return;
        }
        let high = rates.iter().copied().fold(f64::NEG_INFINITY, f64::max);
        let low = rates.iter().copied().fold(f64::INFINITY, f64::min);
        let bpm = high - low;
        self.swings.push(bpm);
        out.push(CouplingOutput::Swing {
            start: cycle.start,
            end: cycle.end,
            bpm,
        });
        if bpm < IN_STEP_MIN_SWING_BPM {
            self.close_run(out);
            return;
        }
        let continues = self.run.last().is_some_and(|last| {
            let last_period = last.end - last.start;
            last.end == cycle.start
                && (period - last_period).abs() <= IN_STEP_PERIOD_TOLERANCE * last_period
        });
        if !continues {
            self.close_run(out);
        }
        self.run.push(cycle);
    }

    fn close_run(&mut self, out: &mut Vec<CouplingOutput>) {
        if self.run.len() >= IN_STEP_MIN_CYCLES {
            let start = self.run[0].start;
            let end = self.run[self.run.len() - 1].end;
            self.in_steps.push((start, end));
            out.push(CouplingOutput::InStep { start, end });
        }
        self.run.clear();
    }
}
