//! The sit's seal: rings of five minutes, one dash per breath, ring weight from
//! heart rate, a line at the settling point, and a dot per movement. Every mark
//! is a measurement. The same input always gives the same seal.

use std::f64::consts::{FRAC_PI_2, TAU};

use serde::{Deserialize, Serialize};

use crate::analysis::{Analysis, BreathKind, GapKind, Output, session_duration};
use crate::draw::{Drawing, Shape, Wobble, point_at};
use crate::session::Session;

pub const BOUNDARY_RADIUS: f64 = 0.445;
pub const GUIDE_ALPHA: f64 = 0.13;
const FIRST_RING: f64 = 0.392;
const INNERMOST_RING: f64 = 0.215;
const MAX_SPACING: f64 = 0.046;
const MAX_RINGS: f64 = 12.0;
const BASE_RING_SECS: f64 = 300.0;
const RING_SPILL_SECS: f64 = 1.0;
const START_GAP: f64 = 0.07;
const MIN_HEART_SPAN: f64 = 8.0;
const NO_HEART_WEIGHT: f64 = 0.08;
const WOBBLE: f64 = 0.004;
const SETTLING_REACH: f64 = 0.485;
const LEGEND_RADIUS: f64 = 0.494;

#[derive(Debug, Clone, PartialEq, Default)]
pub struct SealInput {
    pub id: String,
    pub started_at: String,
    pub practice: String,
    pub duration: f64,
    pub note: Option<String>,
    pub heart_rate: Vec<(f64, f64)>,
    pub breaths: Vec<(f64, BreathKind)>,
    pub in_step: Vec<(f64, f64)>,
    pub low_signal: Vec<(f64, f64)>,
    pub gaps: Vec<(f64, f64)>,
    pub heart_gaps: Vec<(f64, f64)>,
    pub movements: Vec<(f64, f64)>,
    pub settling: Option<f64>,
    pub open_at: Option<f64>,
    pub planned: Option<f64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Stroke {
    Breath,
    InStep,
    Heart,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Mark {
    pub ring: usize,
    pub start: f64,
    pub end: f64,
    pub stroke: Stroke,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Span {
    pub ring: usize,
    pub start: f64,
    pub end: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Caption {
    pub minutes: u32,
    pub practice: String,
    pub started_at: String,
    pub note: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Seal {
    pub practice: String,
    pub caption: Caption,
    pub ring_secs: f64,
    pub start_angle: f64,
    pub weights: Vec<f64>,
    pub guides: Vec<Span>,
    pub marks: Vec<Mark>,
    pub settling: Option<f64>,
    pub movements: Vec<f64>,
    pub wobble: Wobble,
}

/// Where a ring lies on the seal and which seconds of the sit it holds; a point
/// within `reach` of `radius` is on this ring.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct RingSpan {
    pub radius: f64,
    pub reach: f64,
    pub from: f64,
    pub to: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Legend {
    pub radius: f64,
    pub start: f64,
    pub sweep: f64,
}

impl SealInput {
    pub fn new(id: &str, started_at: &str, practice: &str) -> SealInput {
        SealInput {
            id: id.to_string(),
            started_at: started_at.to_string(),
            practice: practice.to_string(),
            ..SealInput::default()
        }
    }

    pub fn from_analysis(session: &Session, analysis: &Analysis) -> SealInput {
        let mut input = SealInput::new(&session.id, &session.started_at, &session.practice);
        input.note = session.note.clone();
        for output in &analysis.outputs {
            input.push(output);
        }
        input.duration = session_duration(session);
        input.settling = analysis.measures.settling_secs.value();
        input
    }

    pub fn push(&mut self, output: &Output) {
        match *output {
            Output::HeartRate { at, bpm } => self.heart_rate.push((at, bpm)),
            Output::BreathEvent { at, kind } => self.breaths.push((at, kind)),
            Output::InStep { start, end } => self.in_step.push((start, end)),
            Output::LowSignal { start, end } => self.low_signal.push((start, end)),
            Output::Gap {
                start,
                end,
                kind: GapKind::Motion,
            } => self.gaps.push((start, end)),
            Output::Gap {
                start,
                end,
                kind: GapKind::Heart,
            } => self.heart_gaps.push((start, end)),
            Output::Movement { start, end } => self.movements.push((start, end)),
            Output::Beat { .. }
            | Output::Rmssd { .. }
            | Output::Breath { .. }
            | Output::Swing { .. } => {}
        }
    }
}

impl Seal {
    pub fn build(input: &SealInput) -> Seal {
        let duration = input.duration.max(0.0);
        let laid_out = duration.max(input.planned.unwrap_or(0.0));
        let ring_secs = ring_secs(laid_out);
        let rings = ring_count(laid_out, ring_secs);
        let breath_mode = !input.breaths.is_empty();
        let data = subtract(&[(0.0, duration)], &input.gaps);
        let guide_spans = if breath_mode {
            data.clone()
        } else {
            subtract(&subtract(&data, &input.low_signal), &input.heart_gaps)
        };
        let guides = split_by_ring(&guide_spans, ring_secs, rings);
        let marks = if breath_mode {
            breath_marks(input, duration, ring_secs, rings)
        } else if input.heart_rate.is_empty() {
            Vec::new()
        } else {
            split_by_ring(&guide_spans, ring_secs, rings)
                .into_iter()
                .map(|span| Mark {
                    ring: span.ring,
                    start: span.start,
                    end: span.end,
                    stroke: Stroke::Heart,
                })
                .collect()
        };
        Seal {
            practice: input.practice.clone(),
            caption: Caption {
                minutes: (duration / 60.0).round() as u32,
                practice: input.practice.clone(),
                started_at: input.started_at.clone(),
                note: input.note.clone(),
            },
            ring_secs,
            start_angle: start_angle(&input.started_at),
            weights: weights(input, ring_secs, rings),
            guides,
            marks,
            settling: input.settling.filter(|&t| t >= 0.0 && t <= duration),
            movements: input
                .movements
                .iter()
                .map(|&(start, _)| start)
                .filter(|&t| t >= 0.0 && t <= duration)
                .collect(),
            wobble: Wobble {
                seed: fnv1a(input.id.as_bytes()),
                amount: WOBBLE,
            },
        }
    }

    pub fn legend(&self) -> Legend {
        Legend {
            radius: LEGEND_RADIUS,
            start: self.start_angle + START_GAP,
            sweep: TAU - 2.0 * START_GAP,
        }
    }

    pub fn rings(&self) -> usize {
        self.weights.len()
    }

    pub fn ring_spans(&self) -> Vec<RingSpan> {
        let reach = self.spacing() / 2.0;
        (0..self.rings())
            .map(|ring| RingSpan {
                radius: self.radius(ring),
                reach,
                from: ring as f64 * self.ring_secs,
                to: (ring + 1) as f64 * self.ring_secs,
            })
            .collect()
    }

    pub fn ring_of(&self, t: f64) -> usize {
        ((t / self.ring_secs).floor().max(0.0) as usize).min(self.rings() - 1)
    }

    pub fn angle(&self, ring: usize, t: f64) -> f64 {
        self.start_angle + (t - ring as f64 * self.ring_secs) / self.ring_secs * TAU
    }

    pub fn radius(&self, ring: usize) -> f64 {
        FIRST_RING - ring as f64 * self.spacing()
    }

    fn spacing(&self) -> f64 {
        if self.rings() > 1 {
            MAX_SPACING.min((FIRST_RING - INNERMOST_RING) / (self.rings() - 1) as f64)
        } else {
            MAX_SPACING
        }
    }

    pub fn mark_width(&self, mark: &Mark) -> f64 {
        let widest = (3.8 / 300.0_f64).min(0.62 * self.spacing());
        let width = (0.24 + 0.76 * self.weights[mark.ring]) * widest;
        match mark.stroke {
            Stroke::InStep => width * 1.45,
            Stroke::Breath | Stroke::Heart => width,
        }
    }

    pub fn drawing(&self) -> Drawing {
        self.drawing_partial(1.0)
    }

    pub fn drawing_partial(&self, settling_drawn: f64) -> Drawing {
        let mut shapes = vec![Shape::Arc {
            radius: BOUNDARY_RADIUS,
            start: self.start_angle + START_GAP,
            end: self.start_angle + TAU - START_GAP,
            width: 1.5 / 300.0,
            alpha: 0.8,
        }];
        for guide in &self.guides {
            shapes.push(Shape::Arc {
                radius: self.radius(guide.ring),
                start: self.angle(guide.ring, guide.start),
                end: self.angle(guide.ring, guide.end),
                width: 0.5 / 300.0,
                alpha: GUIDE_ALPHA,
            });
        }
        for mark in &self.marks {
            shapes.push(Shape::Arc {
                radius: self.radius(mark.ring),
                start: self.angle(mark.ring, mark.start),
                end: self.angle(mark.ring, mark.end),
                width: self.mark_width(mark),
                alpha: if mark.stroke == Stroke::InStep {
                    1.0
                } else {
                    0.72
                },
            });
        }
        if let Some(t) = self.settling.filter(|_| settling_drawn > 0.0) {
            let ring = self.ring_of(t);
            let angle = self.angle(ring, t);
            let inner = self.radius(ring) - 0.025;
            let outer = inner + (SETTLING_REACH - inner) * settling_drawn.min(1.0);
            shapes.push(Shape::Line {
                from: point_at(inner, angle),
                to: point_at(outer, angle),
                width: 1.0 / 300.0,
                alpha: 0.8,
            });
        }
        for &t in &self.movements {
            let ring = self.ring_of(t);
            shapes.push(Shape::Dot {
                at: point_at(self.radius(ring) + 0.02, self.angle(ring, t)),
                radius: 0.008,
                alpha: 0.85,
            });
        }
        Drawing {
            shapes,
            wobble: Some(self.wobble),
        }
    }
}

pub fn ring_secs(duration: f64) -> f64 {
    let mut length = BASE_RING_SECS;
    while ring_count(duration, length) as f64 > MAX_RINGS {
        length *= 2.0;
    }
    length
}

fn ring_count(duration: f64, ring_secs: f64) -> usize {
    ((duration - RING_SPILL_SECS) / ring_secs).ceil().max(1.0) as usize
}

pub fn start_angle(started_at: &str) -> f64 {
    let number = |range: std::ops::Range<usize>| {
        started_at
            .get(range)
            .filter(|digits| digits.bytes().all(|b| b.is_ascii_digit()))
            .and_then(|digits| digits.parse::<u32>().ok())
    };
    let clock = (started_at.as_bytes().get(10) == Some(&b'T'))
        .then(|| number(11..13).zip(number(14..16)))
        .flatten()
        .filter(|&(hour, minute)| hour < 24 && minute < 60);
    let hours = clock.map_or(0.0, |(hour, minute)| {
        f64::from(hour % 12) + f64::from(minute) / 60.0
    });
    -FRAC_PI_2 + hours / 12.0 * TAU
}

fn weights(input: &SealInput, ring_secs: f64, rings: usize) -> Vec<f64> {
    let means: Vec<Option<f64>> = (0..rings)
        .map(|ring| {
            let (from, to) = (ring as f64 * ring_secs, (ring + 1) as f64 * ring_secs);
            let values: Vec<f64> = input
                .heart_rate
                .iter()
                .filter(|&&(t, _)| {
                    t >= from
                        && t < to
                        && !within(&input.low_signal, t)
                        && !within(&input.heart_gaps, t)
                })
                .map(|&(_, bpm)| bpm)
                .collect();
            (!values.is_empty()).then(|| values.iter().sum::<f64>() / values.len() as f64)
        })
        .collect();
    let known: Vec<f64> = means.iter().flatten().copied().collect();
    let lowest = known.iter().copied().fold(f64::INFINITY, f64::min);
    let highest = known.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    let span = (highest - lowest).max(MIN_HEART_SPAN);
    means
        .iter()
        .map(|mean| mean.map_or(NO_HEART_WEIGHT, |bpm| (bpm - lowest) / span))
        .collect()
}

fn breath_marks(input: &SealInput, duration: f64, ring_secs: f64, rings: usize) -> Vec<Mark> {
    split_by_ring(&breath_spans(input, duration), ring_secs, rings)
        .into_iter()
        .map(|span| Mark {
            ring: span.ring,
            start: span.start,
            end: span.end,
            stroke: if within(&input.in_step, (span.start + span.end) / 2.0) {
                Stroke::InStep
            } else {
                Stroke::Breath
            },
        })
        .collect()
}

/// Each breath as the span from its inhale to its exhale, the seal's dashes
/// before they are split by ring. Breaths that touch a motion gap are left out.
pub(crate) fn breath_spans(input: &SealInput, duration: f64) -> Vec<(f64, f64)> {
    let mut events = input.breaths.clone();
    events.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut breaths = Vec::new();
    let mut pending: Option<f64> = None;
    for (at, kind) in events {
        match kind {
            BreathKind::Inhale => pending = Some(at),
            BreathKind::Exhale => {
                if let Some(start) = pending.take() {
                    breaths.push((start, at));
                }
            }
        }
    }
    if let (Some(start), Some(now)) = (pending, input.open_at) {
        breaths.push((start, now));
    }
    breaths
        .into_iter()
        .map(|(start, end)| (start.max(0.0), end.min(duration)))
        .filter(|&(start, end)| {
            end > start && !input.gaps.iter().any(|&(a, b)| a < end && b > start)
        })
        .collect()
}

fn split_by_ring(spans: &[(f64, f64)], ring_secs: f64, rings: usize) -> Vec<Span> {
    let mut out = Vec::new();
    for &(start, end) in spans {
        let first = (start / ring_secs).floor().max(0.0) as usize;
        for ring in first..rings {
            let (from, to) = (ring as f64 * ring_secs, (ring + 1) as f64 * ring_secs);
            if from >= end {
                break;
            }
            let (a, b) = (start.max(from), end.min(to));
            if b > a {
                out.push(Span {
                    ring,
                    start: a,
                    end: b,
                });
            }
        }
    }
    out
}

fn subtract(spans: &[(f64, f64)], holes: &[(f64, f64)]) -> Vec<(f64, f64)> {
    let mut pieces = spans.to_vec();
    for &(hole_start, hole_end) in holes {
        pieces = pieces
            .into_iter()
            .flat_map(|(start, end)| {
                let mut kept = Vec::new();
                if hole_start > start {
                    kept.push((start, hole_start.min(end)));
                }
                if hole_end < end {
                    kept.push((hole_end.max(start), end));
                }
                if hole_end <= start || hole_start >= end {
                    kept = vec![(start, end)];
                }
                kept
            })
            .filter(|&(start, end)| end > start)
            .collect();
    }
    pieces
}

pub(crate) fn within(spans: &[(f64, f64)], t: f64) -> bool {
    spans.iter().any(|&(start, end)| t >= start && t <= end)
}

fn fnv1a(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf2_9ce4_8422_2325, |hash, &byte| {
        (hash ^ u64::from(byte)).wrapping_mul(0x0000_0100_0000_01B3)
    })
}
