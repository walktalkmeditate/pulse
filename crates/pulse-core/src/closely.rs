//! The sit page's close readings as SVG in the practice's ink: the ink scroll
//! across the whole sit, the braid for a stretch, and the Poincaré cloud. Each
//! comes with its scale, so the page can tell which moment a pointer is on.

use serde::{Deserialize, Serialize};

use crate::draw::{Rgb, Wobble};
use crate::palette::{HANKO, Theme, practice_ink};
use crate::reading::Reading;
use crate::seal::within;

/// Seconds `from`..`to` of the sit run from `left` to `right` in viewBox units.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Scale {
    pub from: f64,
    pub to: f64,
    pub left: f64,
    pub right: f64,
}

impl Scale {
    pub fn x(&self, t: f64) -> f64 {
        self.left + (t - self.from) / (self.to - self.from) * (self.right - self.left)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Picture {
    pub svg: String,
    pub scale: Scale,
}

const SCROLL_WIDTH: f64 = 1000.0;
const SCROLL_HEIGHT: f64 = 200.0;
const SCROLL_PAD: f64 = 10.0;
const HEART_TOP: f64 = 20.0;
const HEART_BOTTOM: f64 = 118.0;
const MIN_HEART_SPAN: f64 = 8.0;
const SMOOTHING_SECS: f64 = 24.0;
const STROKE: f64 = 4.2;
const TAPER_SECS: f64 = 20.0;
const STROKE_OPACITY: f64 = 0.92;
const LOW_SIGNAL_FADE: f64 = 0.4;
const MAX_STROKE_POINTS: usize = 1500;
const WASH_CENTER: f64 = 150.0;
const WASH_HALF: f64 = 22.0;
const WASH_OPACITY: f64 = 0.18;
const FLECK_Y: f64 = 124.0;
const SEAL_MARK: f64 = 9.0;
const RUN_BREAK_SECS: f64 = 3.0;

/// Heart rate as one brushstroke across the whole sit, the breath as a wash
/// beneath it, a small red seal at the settling point, a fleck per movement.
pub fn ink_scroll(reading: &Reading, practice: &str, theme: Theme) -> Picture {
    let scale = Scale {
        from: 0.0,
        to: reading.duration.max(1.0),
        left: SCROLL_PAD,
        right: SCROLL_WIDTH - SCROLL_PAD,
    };
    let ink = practice_ink(practice, theme);
    let strokes: Vec<Vec<(f64, f64)>> = runs(&reading.heart, &reading.heart_gaps)
        .iter()
        .map(|run| smooth(run, SMOOTHING_SECS))
        .collect();
    let (low, high) = bounds(strokes.iter().flatten().map(|&(_, bpm)| bpm));
    let span = (high - low).max(MIN_HEART_SPAN);
    let y = |bpm: f64| HEART_BOTTOM - (bpm - low) / span * (HEART_BOTTOM - HEART_TOP);
    let mut body = wash(reading, &scale, ink);
    for stroke in &strokes {
        body.push_str(&heart_stroke(stroke, reading, &scale, &y, ink));
    }
    if let Some(at) = reading.settling {
        let near = strokes
            .iter()
            .flatten()
            .min_by(|a, b| (a.0 - at).abs().total_cmp(&(b.0 - at).abs()));
        let top = near.map_or(HEART_BOTTOM, |&(_, bpm)| y(bpm));
        body.push_str(&settling_mark(scale.x(at), top));
    }
    for &(start, _) in &reading.movements {
        let x = scale.x(start);
        body.push_str(&format!(
            r#"<path class="fleck" d="M{} {} L{} {}" stroke="{}" stroke-width="2" stroke-linecap="round" stroke-opacity="0.75" fill="none"/>"#,
            unit(x - 2.0),
            unit(FLECK_Y + 4.0),
            unit(x + 3.0),
            unit(FLECK_Y - 5.0),
            ink.css()
        ));
    }
    Picture {
        svg: format!(
            r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {SCROLL_WIDTH} {SCROLL_HEIGHT}">{body}</svg>"#
        ),
        scale,
    }
}

fn heart_stroke(
    stroke: &[(f64, f64)],
    reading: &Reading,
    scale: &Scale,
    y: &dyn Fn(f64) -> f64,
    ink: Rgb,
) -> String {
    let (Some(&(first, _)), Some(&(last, _))) = (stroke.first(), stroke.last()) else {
        return String::new();
    };
    let step = stroke.len().div_ceil(MAX_STROKE_POINTS).max(1);
    let mut points: Vec<(f64, f64)> = stroke.iter().step_by(step).copied().collect();
    if points.last() != stroke.last() {
        points.push(stroke[stroke.len() - 1]);
    }
    let mut out = String::new();
    for piece in pieces(&points, &reading.low_signal) {
        let faint = within(
            &reading.low_signal,
            (piece[0].0 + piece[piece.len() - 1].0) / 2.0,
        );
        let center: Vec<(f64, f64)> = piece
            .iter()
            .map(|&(t, bpm)| wobbled(reading.wobble, (scale.x(t), y(bpm))))
            .collect();
        let widths: Vec<f64> = piece
            .iter()
            .map(|&(t, _)| STROKE * ((t - first).min(last - t) / TAPER_SECS).clamp(0.15, 1.0))
            .collect();
        out.push_str(&format!(
            r#"<path class="heart" d="{}" fill="{}" fill-opacity="{:.3}"/>"#,
            outline(&center, &widths),
            ink.css(),
            if faint {
                STROKE_OPACITY * LOW_SIGNAL_FADE
            } else {
                STROKE_OPACITY
            }
        ));
    }
    out
}

/// The stroke cut where it enters or leaves low signal; neighbors share the
/// point where they meet, so the stroke stays whole.
fn pieces(points: &[(f64, f64)], low_signal: &[(f64, f64)]) -> Vec<Vec<(f64, f64)>> {
    let mut out: Vec<Vec<(f64, f64)>> = Vec::new();
    let mut state = None;
    for &point in points {
        let low = within(low_signal, point.0);
        match (state, out.last_mut()) {
            (Some(previous), Some(piece)) if previous == low => piece.push(point),
            (Some(_), Some(piece)) => {
                let joint = piece[piece.len() - 1];
                out.push(vec![joint, point]);
            }
            _ => out.push(vec![point]),
        }
        state = Some(low);
    }
    out.retain(|piece| piece.len() > 1);
    out
}

fn wash(reading: &Reading, scale: &Scale, ink: Rgb) -> String {
    let mut peaks: Vec<f64> = reading
        .breath
        .iter()
        .map(|&(_, v)| v)
        .filter(|&v| v > 0.0)
        .collect();
    if peaks.is_empty() {
        return String::new();
    }
    peaks.sort_by(f64::total_cmp);
    let full = peaks[(peaks.len() - 1) * 95 / 100].max(f64::EPSILON);
    let bins = (scale.right - scale.left).ceil() as usize;
    let mut tops: Vec<Option<f64>> = vec![None; bins];
    for &(t, v) in &reading.breath {
        if within(&reading.motion_gaps, t) {
            continue;
        }
        let bin = ((scale.x(t) - scale.left).floor().max(0.0) as usize).min(bins - 1);
        let height = (v.max(0.0) / full).min(1.0) * WASH_HALF;
        tops[bin] = Some(tops[bin].map_or(height, |h: f64| h.max(height)));
    }
    let mut d = String::new();
    let mut run: Vec<(f64, f64)> = Vec::new();
    for (bin, top) in tops.iter().enumerate() {
        match top {
            Some(h) => run.push((scale.left + bin as f64 + 0.5, *h)),
            None => close_wash(&mut d, &mut run),
        }
    }
    close_wash(&mut d, &mut run);
    format!(
        r#"<defs><filter id="ink-scroll-wash" x="-2%" y="-40%" width="104%" height="180%"><feGaussianBlur stdDeviation="1.2"/></filter></defs><path class="wash" d="{d}" fill="{}" fill-opacity="{WASH_OPACITY}" filter="url(#ink-scroll-wash)"/>"#,
        ink.css()
    )
}

fn close_wash(d: &mut String, run: &mut Vec<(f64, f64)>) {
    if run.len() > 1 {
        let upper = run.iter().map(|&(x, h)| (x, WASH_CENTER - h));
        let lower = run.iter().rev().map(|&(x, h)| (x, WASH_CENTER + h));
        let points: Vec<(f64, f64)> = upper.chain(lower).collect();
        d.push_str(&path(&points, true));
    }
    run.clear();
}

fn settling_mark(x: f64, stroke_top: f64) -> String {
    let half = SEAL_MARK / 2.0;
    format!(
        r#"<g class="settled" fill="{0}" stroke="{0}"><rect x="{1}" y="{2}" width="{SEAL_MARK}" height="{SEAL_MARK}" rx="1.2" stroke="none" fill-opacity="0.9"/><path d="M{3} {4} L{3} {5}" stroke-width="1" stroke-opacity="0.7"/></g>"#,
        HANKO.css(),
        unit(x - half),
        unit(stroke_top - half - 13.0),
        unit(x),
        unit(stroke_top - 8.5),
        unit(stroke_top - 3.0)
    )
}

/// The heart series cut where contact was lost or samples stop for a while.
pub(crate) fn runs(series: &[(f64, f64)], gaps: &[(f64, f64)]) -> Vec<Vec<(f64, f64)>> {
    let mut out: Vec<Vec<(f64, f64)>> = Vec::new();
    for &(t, v) in series {
        let joins = out
            .last()
            .and_then(|run| run.last())
            .is_some_and(|&(previous, _)| {
                t - previous <= RUN_BREAK_SECS && !gaps.iter().any(|&(a, b)| a < t && b > previous)
            });
        if joins {
            out.last_mut().unwrap().push((t, v));
        } else {
            out.push(vec![(t, v)]);
        }
    }
    out
}

fn smooth(run: &[(f64, f64)], sigma: f64) -> Vec<(f64, f64)> {
    let reach = 3.0 * sigma;
    let mut first = 0;
    run.iter()
        .map(|&(t, _)| {
            while run[first].0 < t - reach {
                first += 1;
            }
            let (mut sum, mut weight) = (0.0, 0.0);
            for &(u, v) in run[first..].iter().take_while(|&&(u, _)| u <= t + reach) {
                let w = (-(u - t).powi(2) / (2.0 * sigma * sigma)).exp();
                sum += w * v;
                weight += w;
            }
            (t, sum / weight)
        })
        .collect()
}

pub(crate) fn bounds(values: impl Iterator<Item = f64>) -> (f64, f64) {
    values.fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), v| {
        (lo.min(v), hi.max(v))
    })
}

/// A filled outline around `center`, `widths[i]` wide at each point.
fn outline(center: &[(f64, f64)], widths: &[f64]) -> String {
    let n = center.len();
    let mut left = Vec::with_capacity(n);
    let mut right = Vec::with_capacity(n);
    for i in 0..n {
        let (a, b) = (center[i.saturating_sub(1)], center[(i + 1).min(n - 1)]);
        let (dx, dy) = (b.0 - a.0, b.1 - a.1);
        let length = dx.hypot(dy).max(f64::EPSILON);
        let (nx, ny) = (
            -dy / length * widths[i] / 2.0,
            dx / length * widths[i] / 2.0,
        );
        left.push((center[i].0 + nx, center[i].1 + ny));
        right.push((center[i].0 - nx, center[i].1 - ny));
    }
    right.reverse();
    left.extend(right);
    path(&left, true)
}

fn wobbled(wobble: Wobble, (x, y): (f64, f64)) -> (f64, f64) {
    let (u, v) = wobble.shown_at((x / SCROLL_WIDTH, y / SCROLL_WIDTH));
    (u * SCROLL_WIDTH, v * SCROLL_WIDTH)
}

pub(crate) fn path(points: &[(f64, f64)], closed: bool) -> String {
    let mut d = String::new();
    for (i, &(x, y)) in points.iter().enumerate() {
        d.push(if i == 0 { 'M' } else { 'L' });
        d.push_str(&unit(x));
        d.push(' ');
        d.push_str(&unit(y));
    }
    if closed {
        d.push('Z');
    }
    d
}

pub(crate) fn unit(value: f64) -> String {
    format!("{value:.1}")
}
