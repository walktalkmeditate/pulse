//! What the screen shows during a sit and at its closing bell. The Corona scene
//! moves with the heart around a seal that writes itself; the Darkroom scene's
//! reveal develops the finished seal. Nothing here signals a "good" state.

use std::collections::VecDeque;
use std::f64::consts::{FRAC_PI_2, TAU};

use crate::analysis::Output;
use crate::draw::{Drawing, Shape, point_at};
use crate::seal::{BOUNDARY_RADIUS, Seal, SealInput};

pub const SEAL_SCALE: f64 = 0.64;
const LINES: usize = 96;
const LINE_WIDTH: f64 = 1.5 / 400.0;
const MIN_LINE: f64 = 0.012;
const LINE_REACH: f64 = 0.055;
const MIN_SPREAD_MS: f64 = 25.0;
const POP: f64 = 0.025;
const POP_SECS: f64 = 0.16;
const SWELL: f64 = 0.022;
const OPENING_SECS: f64 = 2.5;
const MOVEMENT_RIPPLE_SECS: f64 = 1.6;
const CLOSING_RIPPLE_SECS: f64 = 2.0;
const QUIET_AFTER_SECS: f64 = 3.0;
const RELAX_SECS: f64 = 2.0;
const DRIFT_PER_SEC: f64 = 0.6 * TAU / 360.0;
const FADE_SECS: f64 = 1.5;
const SETTLE_SECS: f64 = 0.6;
const GROW_SECS: f64 = 1.0;
const DEVELOP_SECS: f64 = 8.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SceneKind {
    Corona,
    Darkroom,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Motion {
    Full,
    Reduced,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BellStrike {
    Opening,
    Closing,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Reveal {
    Drawing(Drawing),
    Develop { seal: Drawing, t: f64 },
}

#[derive(Debug, Clone)]
pub struct SceneState {
    kind: SceneKind,
    input: SealInput,
    beats: VecDeque<f64>,
    last_raw_beat: Option<f64>,
    breath: Option<f64>,
    movement_ripples: Vec<f64>,
    opened_at: Option<f64>,
    closed_at: Option<f64>,
    disconnected_at: Option<f64>,
    settled_drift: f64,
    recovery: Option<(f64, f64)>,
}

impl SceneState {
    pub fn new(kind: SceneKind, meta: SealInput) -> SceneState {
        SceneState {
            kind,
            input: meta,
            beats: VecDeque::new(),
            last_raw_beat: None,
            breath: None,
            movement_ripples: Vec::new(),
            opened_at: None,
            closed_at: None,
            disconnected_at: None,
            settled_drift: 0.0,
            recovery: None,
        }
    }

    pub fn kind(&self) -> SceneKind {
        self.kind
    }

    pub fn push(&mut self, at: f64, outputs: &[Output]) {
        self.input.duration = self.input.duration.max(at);
        for output in outputs {
            self.input.push(output);
            match *output {
                Output::Beat { rr_ms, .. } => {
                    self.beats.push_back(rr_ms);
                    if self.beats.len() > LINES {
                        self.beats.pop_front();
                    }
                }
                Output::Breath { value, .. } => self.breath = Some(value),
                Output::Movement { .. } => self.movement_ripples.push(at),
                _ => {}
            }
        }
    }

    pub fn raw_beat(&mut self, at: f64) {
        let Some(last) = self.last_raw_beat else {
            self.disconnected_at = None;
            self.last_raw_beat = Some(at);
            return;
        };
        if at <= last {
            return;
        }
        if let Some(since) = self.lost_since(at) {
            self.settled_drift += drift(since, at);
            self.recovery = Some((at, relaxation(since, at)));
        }
        self.disconnected_at = None;
        self.last_raw_beat = Some(at);
    }

    pub fn last_beat(&self) -> Option<f64> {
        self.last_raw_beat
    }

    pub fn bell(&mut self, at: f64, strike: BellStrike) {
        match strike {
            BellStrike::Opening => self.opened_at = Some(at),
            BellStrike::Closing => self.closed_at = Some(at),
        }
    }

    pub fn disconnected(&mut self, at: f64) {
        self.disconnected_at.get_or_insert(at);
    }

    pub fn seal_so_far(&self, now: f64) -> Seal {
        let mut input = self.input.clone();
        input.duration = input.duration.max(now);
        input.open_at = Some(now);
        input.settling = None;
        Seal::build(&input)
    }

    pub fn frame(&self, now: f64, motion: Motion) -> Drawing {
        if self.kind == SceneKind::Darkroom {
            return Drawing::default();
        }
        let Some(opened) = self.opened_at else {
            return Drawing {
                shapes: vec![faint_circle()],
                wobble: None,
            };
        };
        let age = now - opened;
        if age < OPENING_SECS {
            let shapes = if motion == Motion::Full {
                vec![ripple(
                    SEAL_SCALE * BOUNDARY_RADIUS * (age / OPENING_SECS).max(0.0),
                    0.5,
                    1.5,
                )]
            } else {
                vec![faint_circle()]
            };
            return Drawing {
                shapes,
                wobble: None,
            };
        }
        let mut drawing = self.seal_so_far(now).drawing().scaled(SEAL_SCALE);
        drawing.shapes.extend(self.corona(now, motion));
        drawing
    }

    pub fn reveal_secs(&self, motion: Motion) -> f64 {
        match (motion, self.kind) {
            (Motion::Reduced, _) => 0.0,
            (Motion::Full, SceneKind::Corona) => FADE_SECS + SETTLE_SECS + GROW_SECS,
            (Motion::Full, SceneKind::Darkroom) => DEVELOP_SECS,
        }
    }

    pub fn reveal(&self, seal: &Seal, t: f64, motion: Motion) -> Reveal {
        if self.kind == SceneKind::Darkroom {
            let progress = if motion == Motion::Reduced {
                1.0
            } else {
                (t / DEVELOP_SECS).clamp(0.0, 1.0)
            };
            return Reveal::Develop {
                seal: seal.drawing(),
                t: progress,
            };
        }
        if t >= self.reveal_secs(motion) {
            return Reveal::Drawing(seal.drawing());
        }
        let settled = ((t - FADE_SECS) / SETTLE_SECS).clamp(0.0, 1.0);
        let grown = ease(((t - FADE_SECS - SETTLE_SECS) / GROW_SECS).clamp(0.0, 1.0));
        let scale = SEAL_SCALE + (1.0 - SEAL_SCALE) * grown;
        let ended = self.closed_at.unwrap_or(self.input.duration);
        let fade = 1.0 - (t / FADE_SECS).clamp(0.0, 1.0);
        let finished = seal.drawing_partial(settled);
        let mut drawing = if fade > 0.0 {
            handover(&self.seal_so_far(ended).drawing(), &finished, fade)
        } else {
            finished
        }
        .scaled(scale);
        if fade > 0.0 {
            let corona = Drawing {
                shapes: self.corona(ended, motion),
                wobble: None,
            };
            drawing.shapes.extend(corona.faded(fade).shapes);
        }
        if t < CLOSING_RIPPLE_SECS {
            let q = t / CLOSING_RIPPLE_SECS;
            drawing.shapes.push(ripple(
                self.base(self.swell(motion)) + 0.25 * q,
                0.55 * (1.0 - q),
                2.0 * (1.0 - q) + 0.4,
            ));
        }
        Reveal::Drawing(drawing)
    }

    fn base(&self, swell: f64) -> f64 {
        SEAL_SCALE * BOUNDARY_RADIUS + 0.03 + SWELL * swell
    }

    fn swell(&self, motion: Motion) -> f64 {
        match (motion, self.breath) {
            (Motion::Full, Some(value)) => (value.clamp(-1.0, 1.0) + 1.0) / 2.0,
            _ => 0.5,
        }
    }

    fn corona(&self, now: f64, motion: Motion) -> Vec<Shape> {
        let full = motion == Motion::Full;
        let swell = self.swell(motion);
        let lost_since = self.lost_since(now);
        let relax = match (lost_since, self.recovery) {
            (Some(since), _) => relaxation(since, now),
            (None, Some((at, level))) => {
                level * (1.0 - ease(((now - at) / RELAX_SECS).clamp(0.0, 1.0)))
            }
            (None, None) => 0.0,
        };
        let pop = match (full, self.last_raw_beat, lost_since) {
            (true, Some(beat), None) if now >= beat => (-(now - beat) / POP_SECS).exp(),
            _ => 0.0,
        };
        let drift = if full {
            self.settled_drift + lost_since.map_or(0.0, |since| drift(since, now))
        } else {
            0.0
        };
        let base = self.base(swell);
        let mut shapes = vec![Shape::Band {
            inner: base - 0.04,
            outer: base + 0.12,
            alpha: 0.05 + 0.09 * swell + 0.08 * pop,
        }];
        let count = self.beats.len();
        if count > 0 {
            let mean = self.beats.iter().sum::<f64>() / count as f64;
            let spread = self
                .beats
                .iter()
                .map(|rr| (rr - mean).abs())
                .fold(MIN_SPREAD_MS, f64::max);
            for (i, rr) in self.beats.iter().rev().enumerate() {
                let age = i as f64 / LINES as f64;
                let d = (rr - mean) / spread;
                let reach = MIN_LINE + LINE_REACH * (0.5 + 0.5 * d);
                let length = reach * (1.0 - relax) + MIN_LINE * relax + POP * pop * (1.0 - age);
                let angle = -FRAC_PI_2 + i as f64 * TAU / LINES as f64 + drift;
                shapes.push(Shape::Line {
                    from: point_at(base, angle),
                    to: point_at(base + length, angle),
                    width: LINE_WIDTH,
                    alpha: 0.22 + 0.55 * (1.0 - age),
                });
            }
        }
        if full {
            for &at in &self.movement_ripples {
                let q = (now - at) / MOVEMENT_RIPPLE_SECS;
                if (0.0..1.0).contains(&q) {
                    shapes.push(ripple(
                        base + 0.22 * q,
                        0.5 * (1.0 - q),
                        2.0 * (1.0 - q) + 0.4,
                    ));
                }
            }
        }
        shapes
    }

    fn lost_since(&self, now: f64) -> Option<f64> {
        let quiet_from =
            self.last_raw_beat.unwrap_or(self.opened_at.unwrap_or(0.0)) + QUIET_AFTER_SECS;
        let quiet = (now > quiet_from).then_some(quiet_from);
        match (self.disconnected_at, quiet) {
            (Some(at), Some(from)) => Some(at.min(from)),
            (at, from) => at.or(from),
        }
    }
}

fn faint_circle() -> Shape {
    Shape::Arc {
        radius: SEAL_SCALE * BOUNDARY_RADIUS,
        start: 0.0,
        end: TAU,
        width: 1.0 / 400.0,
        alpha: 0.25,
    }
}

fn relaxation(since: f64, now: f64) -> f64 {
    ((now - since) / RELAX_SECS).clamp(0.0, 1.0)
}

fn drift(since: f64, now: f64) -> f64 {
    (now - since).max(0.0) * DRIFT_PER_SEC
}

fn handover(live: &Drawing, finished: &Drawing, fade: f64) -> Drawing {
    let mut shapes: Vec<Shape> = live
        .shapes
        .iter()
        .map(|&shape| {
            if finished.shapes.contains(&shape) {
                shape
            } else {
                shape.faded(fade)
            }
        })
        .collect();
    if fade < 1.0 {
        shapes.extend(
            finished
                .shapes
                .iter()
                .filter(|shape| !live.shapes.contains(shape))
                .map(|shape| shape.faded(1.0 - fade)),
        );
    }
    Drawing {
        shapes,
        wobble: finished.wobble,
    }
}

fn ripple(radius: f64, alpha: f64, width_px: f64) -> Shape {
    Shape::Arc {
        radius,
        start: 0.0,
        end: TAU,
        width: width_px / 400.0,
        alpha,
    }
}

fn ease(x: f64) -> f64 {
    x * x * (3.0 - 2.0 * x)
}
