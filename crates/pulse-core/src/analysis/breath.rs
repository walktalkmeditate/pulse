//! Breathing from the chest accelerometer: a live signal for scenes and
//! confirmed inhale/exhale events for analysis. Which way is in comes from the
//! sitter's own marks when pulse was taught it (`pulse sit --teach`); otherwise
//! the heart decides, since it speeds up on the inhale.

use std::collections::VecDeque;

use serde::{Deserialize, Serialize};

use super::beats::Beat;
use crate::session::AccStream;

pub const DETREND_SECS: f64 = 60.0;
pub const AXIS_SECS: f64 = 30.0;
pub const AXIS_EVERY_SECS: f64 = 1.0;
pub const WARMUP_SECS: f64 = 10.0;
pub const SMOOTH_SAMPLES: usize = 125;
pub const SMOOTH_DELAY_SECS: f64 = 1.25;
pub const LIVE_EVERY: usize = 5;
pub const LIVE_SCALE: f64 = 1.5;
pub const RMS_SECS: f64 = 60.0;
pub const HYSTERESIS_FRACTION: f64 = 0.65;
pub const MIN_HYSTERESIS_MG: f64 = 8.0;
pub const LEARN_DETREND_SECS: f64 = 60.0;
pub const LEARN_SMOOTH_SECS: f64 = 1.5;
pub const LEARN_SPAN_SECS: f64 = 2.0;
pub const LEARN_MIN_MARKS: usize = 8;
pub const LEARN_MIN_AGREEMENT: f64 = 0.7;
pub const SIGN_EVERY_SECS: f64 = 10.0;
pub const SIGN_WINDOW_SECS: f64 = 60.0;
pub const SIGN_FLIP_BELOW: f64 = -0.2;
pub const SIGN_MIN_PAIRS: usize = 20;
pub const HEART_BASELINE_SECS: f64 = 30.0;
pub const HISTORY_SECS: f64 = 120.0;
pub const SIGN_LAG_SECS: f64 = 15.0;
const POWER_ITERATIONS: usize = 30;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum BreathKind {
    Inhale,
    Exhale,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum BreathOutput {
    Live { at: f64, value: f64 },
    Event { at: f64, kind: BreathKind },
}

#[derive(Debug, Clone, Copy)]
enum Tracking {
    Start {
        min: f64,
        min_at: f64,
        max: f64,
        max_at: f64,
    },
    Rising {
        max: f64,
        at: f64,
    },
    Falling {
        min: f64,
        at: f64,
    },
}

#[derive(Debug, Default)]
struct Covariance {
    samples: VecDeque<(f64, [f64; 3])>,
    sum: [f64; 3],
    products: [[f64; 3]; 3],
}

impl Covariance {
    fn add(&mut self, at: f64, v: [f64; 3]) {
        self.samples.push_back((at, v));
        self.apply(v, 1.0);
    }

    fn drop_before(&mut self, cutoff: f64) {
        while let Some(&(at, v)) = self.samples.front() {
            if at > cutoff {
                break;
            }
            self.samples.pop_front();
            self.apply(v, -1.0);
        }
    }

    fn apply(&mut self, v: [f64; 3], sign: f64) {
        for i in 0..3 {
            self.sum[i] += sign * v[i];
            for j in 0..3 {
                self.products[i][j] += sign * v[i] * v[j];
            }
        }
    }

    fn span(&self) -> f64 {
        match (self.samples.front(), self.samples.back()) {
            (Some(first), Some(last)) => last.0 - first.0,
            _ => 0.0,
        }
    }

    fn matrix(&self) -> [[f64; 3]; 3] {
        let n = self.samples.len().max(1) as f64;
        let mut m = [[0.0; 3]; 3];
        for (i, row) in m.iter_mut().enumerate() {
            for (j, cell) in row.iter_mut().enumerate() {
                *cell = self.products[i][j] / n - (self.sum[i] / n) * (self.sum[j] / n);
            }
        }
        m
    }
}

#[derive(Debug)]
pub struct BreathStage {
    detrend: VecDeque<(f64, [f64; 3])>,
    detrend_sum: [f64; 3],
    axis: Covariance,
    direction: Option<[f64; 3]>,
    next_axis_at: f64,
    sign: f64,
    smooth: VecDeque<[f64; 3]>,
    smooth_sum: [f64; 3],
    squares: VecDeque<(f64, f64)>,
    squares_sum: f64,
    tracking: Option<Tracking>,
    counter: usize,
    history: VecDeque<(f64, f64)>,
    heart: VecDeque<(f64, f64)>,
    pairs: VecDeque<(f64, f64, f64)>,
    next_sign_at: Option<f64>,
    waiting: VecDeque<Beat>,
    last_sample_at: f64,
    inhale: Option<[f64; 3]>,
}

impl Default for BreathStage {
    fn default() -> BreathStage {
        BreathStage::new()
    }
}

impl BreathStage {
    pub fn new() -> BreathStage {
        BreathStage {
            detrend: VecDeque::new(),
            detrend_sum: [0.0; 3],
            axis: Covariance::default(),
            direction: None,
            next_axis_at: f64::NEG_INFINITY,
            sign: 1.0,
            smooth: VecDeque::new(),
            smooth_sum: [0.0; 3],
            squares: VecDeque::new(),
            squares_sum: 0.0,
            tracking: None,
            counter: 0,
            history: VecDeque::new(),
            heart: VecDeque::new(),
            pairs: VecDeque::new(),
            next_sign_at: None,
            waiting: VecDeque::new(),
            last_sample_at: f64::NEG_INFINITY,
            inhale: None,
        }
    }

    /// A breath stage that reads `inhale` as the in-breath direction, or guesses it
    /// from the heart without one. A direction of no length, as a hand-edited file
    /// might hold, is no direction.
    pub fn with_inhale(inhale: Option<[f64; 3]>) -> BreathStage {
        BreathStage {
            inhale: inhale
                .filter(|v| v.iter().all(|x| x.is_finite()) && dot(*v, *v) > f64::EPSILON),
            ..BreathStage::new()
        }
    }

    pub fn push_sample(&mut self, at: f64, xyz: [f64; 3], moving: bool) -> Vec<BreathOutput> {
        let mut out = Vec::new();
        self.last_sample_at = at;
        self.vote_ready(at);
        let detrended = self.detrend(at, xyz);
        let steady = self.smooth(detrended);
        if !moving {
            self.axis.add(at, steady);
        }
        self.axis.drop_before(at - AXIS_SECS);
        if at >= self.next_axis_at && self.axis.span() >= WARMUP_SECS {
            self.update_direction();
            self.next_axis_at = at + AXIS_EVERY_SECS;
        }
        let warmed = self.detrend_span() >= WARMUP_SECS;
        let Some(direction) = self.direction.filter(|_| warmed) else {
            return out;
        };
        let smoothed = self.sign * dot(steady, direction);
        if !moving {
            self.squares.push_back((at, smoothed * smoothed));
            self.squares_sum += smoothed * smoothed;
        }
        while let Some(&(old_at, square)) = self.squares.front() {
            if old_at > at - RMS_SECS {
                break;
            }
            self.squares.pop_front();
            self.squares_sum -= square;
        }
        let rms = (self.squares_sum.max(0.0) / self.squares.len().max(1) as f64).sqrt();
        self.counter += 1;
        if self.counter.is_multiple_of(LIVE_EVERY) {
            self.history.push_back((at, smoothed));
            while self
                .history
                .front()
                .is_some_and(|&(t, _)| t < at - HISTORY_SECS)
            {
                self.history.pop_front();
            }
            let value = if rms > 0.0 {
                (smoothed / (LIVE_SCALE * rms)).clamp(-1.0, 1.0)
            } else {
                0.0
            };
            out.push(BreathOutput::Live { at, value });
        }
        if !moving {
            let threshold = (HYSTERESIS_FRACTION * rms).max(MIN_HYSTERESIS_MG);
            if let Some(event) = self.track(at, smoothed, threshold) {
                out.push(event);
            }
        }
        out
    }

    pub fn push_beat(&mut self, beat: &Beat) {
        self.waiting.push_back(*beat);
        self.vote_ready(self.last_sample_at);
    }

    fn vote_ready(&mut self, now: f64) {
        while let Some(beat) = self.waiting.front().copied() {
            if beat.at + SIGN_LAG_SECS > now {
                break;
            }
            self.waiting.pop_front();
            self.vote(&beat);
        }
    }

    fn vote(&mut self, beat: &Beat) {
        if self.inhale.is_some() {
            return;
        }
        let middle = beat.at - beat.rr_ms / 2000.0;
        let bpm = 60_000.0 / beat.rr_ms;
        self.heart.push_back((middle, bpm));
        while self
            .heart
            .front()
            .is_some_and(|&(t, _)| t < middle - HEART_BASELINE_SECS)
        {
            self.heart.pop_front();
        }
        let baseline = self.heart.iter().map(|&(_, v)| v).sum::<f64>() / self.heart.len() as f64;
        let Some(breath) = self.breath_at(middle + SMOOTH_DELAY_SECS) else {
            return;
        };
        self.pairs.push_back((middle, breath, bpm - baseline));
        while self
            .pairs
            .front()
            .is_some_and(|&(t, _, _)| t < middle - SIGN_WINDOW_SECS)
        {
            self.pairs.pop_front();
        }
        let next = *self.next_sign_at.get_or_insert(middle + SIGN_EVERY_SECS);
        if middle >= next {
            self.next_sign_at = Some(middle + SIGN_EVERY_SECS);
            if self.pairs.len() >= SIGN_MIN_PAIRS && correlation(&self.pairs) < SIGN_FLIP_BELOW {
                self.flip();
            }
        }
    }

    pub fn reset(&mut self) {
        let (direction, sign) = (self.direction, self.sign);
        *self = BreathStage::with_inhale(self.inhale);
        self.direction = direction;
        self.sign = sign;
    }

    fn detrend(&mut self, at: f64, xyz: [f64; 3]) -> [f64; 3] {
        self.detrend.push_back((at, xyz));
        for (sum, v) in self.detrend_sum.iter_mut().zip(xyz) {
            *sum += v;
        }
        while let Some(&(old_at, old)) = self.detrend.front() {
            if old_at > at - DETREND_SECS {
                break;
            }
            self.detrend.pop_front();
            for (sum, v) in self.detrend_sum.iter_mut().zip(old) {
                *sum -= v;
            }
        }
        let n = self.detrend.len() as f64;
        std::array::from_fn(|i| xyz[i] - self.detrend_sum[i] / n)
    }

    fn detrend_span(&self) -> f64 {
        match (self.detrend.front(), self.detrend.back()) {
            (Some(first), Some(last)) => last.0 - first.0,
            _ => 0.0,
        }
    }

    fn update_direction(&mut self) {
        let m = self.axis.matrix();
        let mut v = self.direction.or(self.inhale).unwrap_or_else(|| {
            let k = (0..3)
                .max_by(|&a, &b| m[a][a].total_cmp(&m[b][b]))
                .unwrap_or(2);
            std::array::from_fn(|i| if i == k { 1.0 } else { 0.0 })
        });
        for _ in 0..POWER_ITERATIONS {
            let next: [f64; 3] = std::array::from_fn(|i| (0..3).map(|j| m[i][j] * v[j]).sum());
            let norm = dot(next, next).sqrt();
            if norm <= f64::EPSILON {
                return;
            }
            v = next.map(|x| x / norm);
        }
        match self.inhale.or(self.direction) {
            Some(toward) if dot(v, toward) < 0.0 => v = v.map(|x| -x),
            Some(_) => {}
            None => {
                let k = (0..3)
                    .max_by(|&a, &b| v[a].abs().total_cmp(&v[b].abs()))
                    .unwrap_or(2);
                if v[k] < 0.0 {
                    v = v.map(|x| -x);
                }
            }
        }
        self.direction = Some(v);
    }

    fn smooth(&mut self, value: [f64; 3]) -> [f64; 3] {
        self.smooth.push_back(value);
        for (sum, v) in self.smooth_sum.iter_mut().zip(value) {
            *sum += v;
        }
        if self.smooth.len() > SMOOTH_SAMPLES
            && let Some(old) = self.smooth.pop_front()
        {
            for (sum, v) in self.smooth_sum.iter_mut().zip(old) {
                *sum -= v;
            }
        }
        let n = self.smooth.len() as f64;
        self.smooth_sum.map(|sum| sum / n)
    }

    fn track(&mut self, at: f64, value: f64, threshold: f64) -> Option<BreathOutput> {
        let event_at = |t: f64| t - SMOOTH_DELAY_SECS;
        let (next, event) = match self.tracking {
            None => (
                Tracking::Start {
                    min: value,
                    min_at: at,
                    max: value,
                    max_at: at,
                },
                None,
            ),
            Some(Tracking::Start {
                min,
                min_at,
                max,
                max_at,
            }) => {
                if value >= min + threshold {
                    (
                        Tracking::Rising { max: value, at },
                        Some((event_at(min_at), BreathKind::Inhale)),
                    )
                } else if value <= max - threshold {
                    (
                        Tracking::Falling { min: value, at },
                        Some((event_at(max_at), BreathKind::Exhale)),
                    )
                } else {
                    let (min, min_at) = if value < min {
                        (value, at)
                    } else {
                        (min, min_at)
                    };
                    let (max, max_at) = if value > max {
                        (value, at)
                    } else {
                        (max, max_at)
                    };
                    (
                        Tracking::Start {
                            min,
                            min_at,
                            max,
                            max_at,
                        },
                        None,
                    )
                }
            }
            Some(Tracking::Rising { max, at: max_at }) => {
                if value > max {
                    (Tracking::Rising { max: value, at }, None)
                } else if value <= max - threshold {
                    (
                        Tracking::Falling { min: value, at },
                        Some((event_at(max_at), BreathKind::Exhale)),
                    )
                } else {
                    (Tracking::Rising { max, at: max_at }, None)
                }
            }
            Some(Tracking::Falling { min, at: min_at }) => {
                if value < min {
                    (Tracking::Falling { min: value, at }, None)
                } else if value >= min + threshold {
                    (
                        Tracking::Rising { max: value, at },
                        Some((event_at(min_at), BreathKind::Inhale)),
                    )
                } else {
                    (Tracking::Falling { min, at: min_at }, None)
                }
            }
        };
        self.tracking = Some(next);
        event.map(|(at, kind)| BreathOutput::Event { at, kind })
    }

    fn breath_at(&self, at: f64) -> Option<f64> {
        let (first, last) = (self.history.front()?, self.history.back()?);
        if at < first.0 || at > last.0 {
            return None;
        }
        self.history
            .iter()
            .min_by(|a, b| (a.0 - at).abs().total_cmp(&(b.0 - at).abs()))
            .map(|&(_, v)| v)
    }

    fn flip(&mut self) {
        self.sign = -self.sign;
        for (_, v) in self.history.iter_mut() {
            *v = -*v;
        }
        for (_, breath, _) in self.pairs.iter_mut() {
            *breath = -*breath;
        }
        self.tracking = self.tracking.map(|t| match t {
            Tracking::Start {
                min,
                min_at,
                max,
                max_at,
            } => Tracking::Start {
                min: -max,
                min_at: max_at,
                max: -min,
                max_at: min_at,
            },
            Tracking::Rising { max, at } => Tracking::Falling { min: -max, at },
            Tracking::Falling { min, at } => Tracking::Rising { max: -min, at },
        });
    }
}

fn dot(a: [f64; 3], b: [f64; 3]) -> f64 {
    a.iter().zip(b).map(|(x, y)| x * y).sum()
}

fn correlation(pairs: &VecDeque<(f64, f64, f64)>) -> f64 {
    let n = pairs.len() as f64;
    let mx = pairs.iter().map(|p| p.1).sum::<f64>() / n;
    let my = pairs.iter().map(|p| p.2).sum::<f64>() / n;
    let (mut cov, mut vx, mut vy) = (0.0, 0.0, 0.0);
    for &(_, x, y) in pairs {
        cov += (x - mx) * (y - my);
        vx += (x - mx).powi(2);
        vy += (y - my).powi(2);
    }
    if vx <= 0.0 || vy <= 0.0 {
        return 0.0;
    }
    cov / (vx.sqrt() * vy.sqrt())
}

/// The direction the chest's motion takes as an in-breath begins, in the strap's axes,
/// learned from in-breaths a sitter marked: the average change across each mark of the
/// motion, detrended over a minute and smoothed over a second and a half. None with
/// fewer than LEARN_MIN_MARKS usable marks, or when fewer than LEARN_MIN_AGREEMENT of
/// them agree with the average.
pub fn learn_inhale(acc: &AccStream, marks: &[f64]) -> Option<[f64; 3]> {
    let rate = f64::from(acc.rate_hz.max(1));
    let mut samples: Vec<(f64, [f64; 3])> = Vec::new();
    for frame in &acc.frames {
        let n = frame.xyz.len() / 3;
        for k in 0..n {
            let at = frame.at - (n - 1 - k) as f64 / rate;
            samples.push((at, [0, 1, 2].map(|a| f64::from(frame.xyz[3 * k + a]))));
        }
    }
    samples.sort_by(|a, b| a.0.total_cmp(&b.0));
    if samples.len() < 2 {
        return None;
    }
    let centered = |values: &[[f64; 3]], half: usize| -> Vec<[f64; 3]> {
        let mut prefix = vec![[0.0; 3]; values.len() + 1];
        for (i, v) in values.iter().enumerate() {
            prefix[i + 1] = [0, 1, 2].map(|a| prefix[i][a] + v[a]);
        }
        (0..values.len())
            .map(|i| {
                let (lo, hi) = (i.saturating_sub(half), (i + half + 1).min(values.len()));
                [0, 1, 2].map(|a| (prefix[hi][a] - prefix[lo][a]) / (hi - lo) as f64)
            })
            .collect()
    };
    let raw: Vec<[f64; 3]> = samples.iter().map(|s| s.1).collect();
    let trend = centered(&raw, (LEARN_DETREND_SECS * rate / 2.0) as usize);
    let detrended: Vec<[f64; 3]> = raw
        .iter()
        .zip(&trend)
        .map(|(v, t)| [0, 1, 2].map(|a| v[a] - t[a]))
        .collect();
    let smooth = centered(&detrended, (LEARN_SMOOTH_SECS * rate / 2.0) as usize);
    let times: Vec<f64> = samples.iter().map(|s| s.0).collect();
    let at = |t: f64| -> Option<[f64; 3]> {
        let i = times.partition_point(|&x| x < t);
        (i > 0 && i < times.len()).then(|| smooth[i])
    };
    let changes: Vec<[f64; 3]> = marks
        .iter()
        .filter_map(|&m| {
            let (before, after) = (at(m - LEARN_SPAN_SECS)?, at(m + LEARN_SPAN_SECS)?);
            Some([0, 1, 2].map(|a| after[a] - before[a]))
        })
        .collect();
    if changes.len() < LEARN_MIN_MARKS {
        return None;
    }
    let n = changes.len() as f64;
    let mean: [f64; 3] = [0, 1, 2].map(|a| changes.iter().map(|c| c[a]).sum::<f64>() / n);
    let size = dot(mean, mean).sqrt();
    if size <= f64::EPSILON {
        return None;
    }
    let unit = mean.map(|x| x / size);
    let agreeing = changes.iter().filter(|c| dot(**c, unit) > 0.0).count() as f64;
    (agreeing / n >= LEARN_MIN_AGREEMENT).then_some(unit)
}
