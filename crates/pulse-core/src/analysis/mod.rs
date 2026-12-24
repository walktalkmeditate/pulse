//! The analysis pipeline. Samples go in as they arrive and results come out
//! as soon as they are final; `finish` adds the whole-sit measures. The same
//! code serves live scenes and the after-sit report, so they always agree.

pub mod agreement;
pub mod beats;
pub mod breath;
pub mod coupling;
pub mod hrv;
pub mod movement;
pub mod summary;

use std::cmp::Ordering;

use crate::pmd::ACC_RATE_HZ;
use crate::session::{AccFrame, Event, EventKind, HeartRateSample, Session};
use beats::{BeatEvent, BeatStage};
use breath::{BreathOutput, BreathStage};
use coupling::{Context, CouplingOutput, CouplingStage};
use hrv::{HrvEvent, HrvStage};
use movement::MovementStage;
use summary::{Measure, Measures, Summary, median, settling_time};

pub use breath::BreathKind;

pub const ACC_GAP_SECS: f64 = 1.0;
pub const MAX_SIT_SECS: f64 = 86_400.0;
pub const TIME_SLACK_SECS: f64 = 60.0;
pub const MIN_BEAT_SECS: f64 = 60.0;
pub const MIN_BREATH_CYCLES: usize = 3;
pub const MIN_SWINGS: usize = 3;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GapKind {
    Heart,
    Motion,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Output {
    Beat {
        at: f64,
        rr_ms: f64,
        corrected: bool,
    },
    HeartRate {
        at: f64,
        bpm: f64,
    },
    Rmssd {
        at: f64,
        ms: Option<f64>,
    },
    LowSignal {
        start: f64,
        end: f64,
    },
    Breath {
        at: f64,
        value: f64,
    },
    BreathEvent {
        at: f64,
        kind: BreathKind,
    },
    Movement {
        start: f64,
        end: f64,
    },
    Swing {
        start: f64,
        end: f64,
        bpm: f64,
    },
    InStep {
        start: f64,
        end: f64,
    },
    Gap {
        start: f64,
        end: f64,
        kind: GapKind,
    },
}

#[derive(Debug, Clone, PartialEq)]
pub struct Analysis {
    pub outputs: Vec<Output>,
    pub measures: Measures,
    pub skipped: usize,
}

pub struct Analyzer {
    beats: BeatStage,
    hrv: HrvStage,
    breath: BreathStage,
    movement: MovementStage,
    coupling: CouplingStage,
    acc_base: Option<(i128, f64)>,
    last_acc_at: Option<f64>,
    last_heart_at: Option<f64>,
    saw_acc: bool,
    gaps: Vec<(f64, f64)>,
    heart_gaps: Vec<(f64, f64)>,
    gap_open_at: Option<f64>,
    movements: Vec<(f64, f64)>,
    outputs: Vec<Output>,
    skipped: usize,
}

impl Default for Analyzer {
    fn default() -> Analyzer {
        Analyzer::new()
    }
}

impl Analyzer {
    pub fn new() -> Analyzer {
        Analyzer::with_inhale(None)
    }

    /// An analyzer that reads `inhale` as the in-breath direction, or guesses it without one.
    pub fn with_inhale(inhale: Option<[f64; 3]>) -> Analyzer {
        Analyzer {
            beats: BeatStage::new(),
            hrv: HrvStage::new(),
            breath: BreathStage::with_inhale(inhale),
            movement: MovementStage::new(),
            coupling: CouplingStage::new(),
            acc_base: None,
            last_acc_at: None,
            last_heart_at: None,
            saw_acc: false,
            gaps: Vec::new(),
            heart_gaps: Vec::new(),
            gap_open_at: None,
            movements: Vec::new(),
            outputs: Vec::new(),
            skipped: 0,
        }
    }

    pub fn push_heart_rate(&mut self, sample: &HeartRateSample) -> Vec<Output> {
        let mut out = Vec::new();
        let valid =
            sample.at.is_finite() && sample.rr_ms.iter().all(|rr| rr.is_finite() && *rr > 0.0);
        let in_order = self.last_heart_at.is_none_or(|last| sample.at > last);
        if !valid || !in_order {
            self.skipped += 1;
            return out;
        }
        self.last_heart_at = Some(sample.at);
        let events = self.beats.push(sample);
        self.handle_beats(events, &mut out);
        self.advance_coupling(&mut out);
        self.record(out)
    }

    pub fn push_event(&mut self, event: &Event) -> Vec<Output> {
        let mut out = Vec::new();
        if event.kind == EventKind::Disconnected {
            let events = self.beats.end();
            self.handle_beats(events, &mut out);
            self.advance_coupling(&mut out);
        }
        self.record(out)
    }

    pub fn push_acc(&mut self, frame: &AccFrame) -> Vec<Output> {
        let mut out = Vec::new();
        if !frame.at.is_finite() || frame.xyz.is_empty() || !frame.xyz.len().is_multiple_of(3) {
            self.skipped += 1;
            return out;
        }
        self.saw_acc = true;
        let rate = f64::from(ACC_RATE_HZ);
        let step_ns = 1_000_000_000 / i128::from(ACC_RATE_HZ);
        let (samples, _) = frame.xyz.as_chunks::<3>();
        let count = samples.len();
        let first_ns = i128::from(frame.device_time) - (count as i128 - 1) * step_ns;
        let (base_ns, base_at) = *self
            .acc_base
            .get_or_insert((first_ns, frame.at - (count - 1) as f64 / rate));
        for (i, xyz) in samples.iter().enumerate() {
            let sample_ns = first_ns + i as i128 * step_ns;
            let at = base_at + (sample_ns - base_ns) as f64 / 1e9;
            self.push_acc_sample(at, xyz.map(f64::from), &mut out);
        }
        self.advance_coupling(&mut out);
        self.record(out)
    }

    pub fn finish(mut self, duration: f64) -> Analysis {
        let mut out = Vec::new();
        let unrecovered = self.gap_open_at;
        let closed_before = self.heart_gaps.len();
        let events = self.beats.end();
        self.handle_beats(events, &mut out);
        let recovered = self.heart_gaps.len() > closed_before;
        for event in self.hrv.finish(duration) {
            out.push(hrv_output(event));
        }
        for span in self.movement.finish() {
            self.add_movement(span, &mut out);
        }
        let context = Context {
            movements: &self.movements,
            gaps: &self.gaps,
            heart_gaps: &self.heart_gaps,
            low_signal: self.hrv.stretches(),
        };
        for output in self.coupling.finish(context) {
            out.push(coupling_output(output));
        }
        if let Some(start) = unrecovered.filter(|&start| duration > start && !recovered) {
            out.push(Output::Gap {
                start,
                end: duration,
                kind: GapKind::Heart,
            });
        }
        if let Some(last) = self
            .last_acc_at
            .filter(|&last| duration - last > ACC_GAP_SECS)
        {
            out.push(Output::Gap {
                start: last,
                end: duration,
                kind: GapKind::Motion,
            });
        }
        self.outputs.extend(out);
        let measures = self.measures(duration);
        Analysis {
            outputs: self.outputs,
            measures,
            skipped: self.skipped,
        }
    }

    fn push_acc_sample(&mut self, at: f64, xyz: [f64; 3], out: &mut Vec<Output>) {
        if let Some(last) = self.last_acc_at {
            if at <= last {
                self.skipped += 1;
                return;
            }
            if at - last > ACC_GAP_SECS {
                for span in self.movement.finish() {
                    self.add_movement(span, out);
                }
                self.breath.reset();
                self.coupling.break_breath();
                self.gaps.push((last, at));
                out.push(Output::Gap {
                    start: last,
                    end: at,
                    kind: GapKind::Motion,
                });
            }
        }
        self.last_acc_at = Some(at);
        for span in self.movement.push(at, xyz) {
            self.add_movement(span, out);
        }
        let moving = self.movement.is_moving();
        for output in self.breath.push_sample(at, xyz, moving) {
            match output {
                BreathOutput::Live { at, value } => out.push(Output::Breath { at, value }),
                BreathOutput::Event { at, kind } => {
                    self.coupling.push_event(at, kind);
                    out.push(Output::BreathEvent { at, kind });
                }
            }
        }
    }

    fn handle_beats(&mut self, events: Vec<BeatEvent>, out: &mut Vec<Output>) {
        for event in events {
            match event {
                BeatEvent::Beat(beat) => {
                    if let Some(start) = self.gap_open_at.take() {
                        self.heart_gaps.push((start, beat.at));
                        out.push(Output::Gap {
                            start,
                            end: beat.at,
                            kind: GapKind::Heart,
                        });
                    }
                    out.push(Output::Beat {
                        at: beat.at,
                        rr_ms: beat.rr_ms,
                        corrected: beat.corrected,
                    });
                    for hrv_event in self.hrv.push_beat(&beat) {
                        out.push(hrv_output(hrv_event));
                    }
                    self.breath.push_beat(&beat);
                    self.coupling.push_beat(&beat);
                }
                BeatEvent::RunEnded { start, end, beats } => {
                    self.gap_open_at = Some(end);
                    for hrv_event in self.hrv.end_run(start, end, beats) {
                        out.push(hrv_output(hrv_event));
                    }
                }
            }
        }
    }

    fn advance_coupling(&mut self, out: &mut Vec<Output>) {
        let watermark = self.hrv.final_until().min(self.movement.final_until());
        let context = Context {
            movements: &self.movements,
            gaps: &self.gaps,
            heart_gaps: &self.heart_gaps,
            low_signal: self.hrv.stretches(),
        };
        for output in self.coupling.advance(watermark, context) {
            out.push(coupling_output(output));
        }
    }

    fn add_movement(&mut self, (start, end): (f64, f64), out: &mut Vec<Output>) {
        self.movements.push((start, end));
        out.push(Output::Movement { start, end });
    }

    fn record(&mut self, out: Vec<Output>) -> Vec<Output> {
        self.outputs.extend(out.iter().cloned());
        out
    }

    fn measures(&self, duration: f64) -> Measures {
        let beats = self.hrv.beats();
        let points = self.hrv.points();
        let beat_secs: f64 = beats.iter().map(|b| b.rr_ms).sum::<f64>() / 1000.0;
        let enough_beats = beat_secs >= MIN_BEAT_SECS && !points.is_empty();
        let bpm: Vec<f64> = points.iter().map(|&(_, bpm)| bpm).collect();
        let second_half: Vec<f64> = points
            .iter()
            .filter(|(at, _)| *at >= duration / 2.0)
            .map(|&(_, bpm)| bpm)
            .collect();
        let whole = self.hrv.whole_sit();
        let breath_measure = |values: &[f64], minimum: usize| {
            if !self.saw_acc {
                Measure::NoBreathData
            } else if values.len() < minimum {
                Measure::TooShort
            } else {
                median(values).map_or(Measure::TooShort, Measure::Measured)
            }
        };
        let corrected = beats.iter().filter(|b| b.corrected).count();
        Measures {
            mean_heart_rate: if enough_beats {
                Measure::Measured(bpm.iter().sum::<f64>() / bpm.len() as f64)
            } else {
                Measure::TooShort
            },
            plateau_heart_rate: if enough_beats {
                median(&second_half).map_or(Measure::TooShort, Measure::Measured)
            } else {
                Measure::TooShort
            },
            rmssd_ms: whole.map_or(Measure::TooShort, |w| Measure::Measured(w.rmssd_ms)),
            sdnn_ms: whole.map_or(Measure::TooShort, |w| Measure::Measured(w.sdnn_ms)),
            breath_rate: breath_measure(self.coupling.rates(), MIN_BREATH_CYCLES),
            swing_bpm: breath_measure(self.coupling.swings(), MIN_SWINGS),
            settling_secs: settling_time(points, duration),
            movement_count: self.movements.len(),
            corrected_percent: if beats.is_empty() {
                0.0
            } else {
                100.0 * corrected as f64 / beats.len() as f64
            },
            low_signal_secs: self.hrv.stretches().iter().map(|(s, e)| e - s).sum(),
            in_step_count: self.coupling.in_steps().len(),
            in_step_secs: self.coupling.in_steps().iter().map(|(s, e)| e - s).sum(),
        }
    }
}

pub fn session_duration(session: &Session) -> f64 {
    let closing = session
        .events
        .iter()
        .find(|e| matches!(e.kind, EventKind::ClosingBell | EventKind::EndedEarly))
        .map(|e| e.at);
    closing
        .unwrap_or_else(|| {
            let heart = session.streams.heart_rate.iter().map(|s| s.at);
            let acc = session
                .streams
                .accelerometer
                .iter()
                .flat_map(|a| a.frames.iter().map(|f| f.at));
            let events = session.events.iter().map(|e| e.at);
            heart
                .chain(acc)
                .chain(events)
                .filter(|&at| plausible(at))
                .fold(0.0, f64::max)
        })
        .clamp(0.0, MAX_SIT_SECS)
}

fn plausible(at: f64) -> bool {
    (-TIME_SLACK_SECS..=MAX_SIT_SECS + TIME_SLACK_SECS).contains(&at)
}

pub fn analyze(session: &Session) -> Analysis {
    enum Item<'a> {
        Event(&'a Event),
        Heart(&'a HeartRateSample),
        Acc(&'a AccFrame),
    }
    let mut items: Vec<(f64, u8, Item<'_>)> = Vec::new();
    items.extend(session.events.iter().map(|e| (e.at, 0, Item::Event(e))));
    items.extend(
        session
            .streams
            .heart_rate
            .iter()
            .map(|s| (s.at, 1, Item::Heart(s))),
    );
    if let Some(acc) = &session.streams.accelerometer {
        items.extend(acc.frames.iter().map(|f| (f.at, 2, Item::Acc(f))));
    }
    let dropped = items.iter().filter(|(at, _, _)| !plausible(*at)).count();
    items.retain(|(at, _, _)| plausible(*at));
    items.sort_by(|a, b| match a.0.total_cmp(&b.0) {
        Ordering::Equal => a.1.cmp(&b.1),
        other => other,
    });
    let mut analyzer = Analyzer::with_inhale(session.inhale);
    for (_, _, item) in &items {
        match item {
            Item::Event(e) => analyzer.push_event(e),
            Item::Heart(s) => analyzer.push_heart_rate(s),
            Item::Acc(f) => analyzer.push_acc(f),
        };
    }
    let mut analysis = analyzer.finish(session_duration(session));
    analysis.skipped += dropped;
    analysis
}

pub fn summarize(session: &Session) -> Summary {
    Summary::new(
        session,
        analyze(session).measures,
        session_duration(session),
    )
}

fn hrv_output(event: HrvEvent) -> Output {
    match event {
        HrvEvent::HeartRate { at, bpm } => Output::HeartRate { at, bpm },
        HrvEvent::Rmssd { at, ms } => Output::Rmssd { at, ms },
        HrvEvent::LowSignal { start, end } => Output::LowSignal { start, end },
    }
}

fn coupling_output(output: CouplingOutput) -> Output {
    match output {
        CouplingOutput::Swing { start, end, bpm } => Output::Swing { start, end, bpm },
        CouplingOutput::InStep { start, end } => Output::InStep { start, end },
    }
}
