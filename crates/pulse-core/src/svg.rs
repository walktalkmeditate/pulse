//! Seals as SVG. Each drawing is the same `Drawing` the terminal rasterizes,
//! wobble included, so a seal is the same picture on every screen.

use std::f64::consts::TAU;

use crate::draw::{Drawing, Rgb, Shape, Wobble, point_at};
use crate::palette::{Theme, practice_ink};
use crate::seal::Seal;

const STEP: f64 = 0.004;
const PAGE_VIEW: &str = "-0.06 -0.06 1.12 1.12";

pub fn seal(seal: &Seal, theme: Theme) -> String {
    let ink = practice_ink(&seal.practice, theme);
    format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="{PAGE_VIEW}">{}</svg>"#,
        shapes(&seal.drawing(), ink)
    )
}

pub fn shapes(drawing: &Drawing, ink: Rgb) -> String {
    let mut out = format!(
        r#"<g fill="none" stroke="{}" stroke-linecap="round" stroke-linejoin="round">"#,
        ink.css()
    );
    out.push('\n');
    for shape in &drawing.shapes {
        out.push_str(&element(shape, drawing.wobble, ink));
        out.push('\n');
    }
    out.push_str("</g>");
    out
}

fn element(shape: &Shape, wobble: Option<Wobble>, ink: Rgb) -> String {
    match *shape {
        Shape::Arc {
            radius,
            start,
            end,
            width,
            alpha,
        } => stroke(
            &arc_points(radius, start, end, wobble),
            end - start >= TAU,
            width,
            alpha,
        ),
        Shape::Line {
            from,
            to,
            width,
            alpha,
        } => stroke(&line_points(from, to, wobble), false, width, alpha),
        Shape::Dot { at, radius, alpha } => {
            let (x, y) = place(at, wobble);
            format!(
                r#"<circle cx="{}" cy="{}" r="{}" fill="{}" stroke="none" fill-opacity="{}"/>"#,
                coordinate(x),
                coordinate(y),
                size(radius),
                ink.css(),
                opacity(alpha)
            )
        }
        Shape::Band {
            inner,
            outer,
            alpha,
        } => {
            let d = format!(
                "{} {}",
                path_data(&arc_points(outer, 0.0, TAU, wobble), true),
                path_data(&arc_points(inner, 0.0, TAU, wobble), true)
            );
            format!(
                r#"<path d="{d}" fill="{}" fill-rule="evenodd" stroke="none" fill-opacity="{}"/>"#,
                ink.css(),
                opacity(alpha)
            )
        }
    }
}

fn stroke(points: &[(f64, f64)], closed: bool, width: f64, alpha: f64) -> String {
    format!(
        r#"<path d="{}" stroke-width="{}" stroke-opacity="{}"/>"#,
        path_data(points, closed),
        size(width),
        opacity(alpha)
    )
}

pub(crate) fn arc_points(
    radius: f64,
    start: f64,
    end: f64,
    wobble: Option<Wobble>,
) -> Vec<(f64, f64)> {
    let span = (end - start).min(TAU);
    let full = end - start >= TAU;
    let segments = ((span.abs() * radius / STEP).ceil() as usize).max(2);
    let count = if full { segments } else { segments + 1 };
    (0..count)
        .map(|i| {
            let angle = start + span * i as f64 / segments as f64;
            place(point_at(radius, angle), wobble)
        })
        .collect()
}

pub(crate) fn line_points(
    from: (f64, f64),
    to: (f64, f64),
    wobble: Option<Wobble>,
) -> Vec<(f64, f64)> {
    let length = (to.0 - from.0).hypot(to.1 - from.1);
    let segments = ((length / STEP).ceil() as usize).max(1);
    (0..=segments)
        .map(|i| {
            let t = i as f64 / segments as f64;
            place(
                (from.0 + (to.0 - from.0) * t, from.1 + (to.1 - from.1) * t),
                wobble,
            )
        })
        .collect()
}

pub(crate) fn place(point: (f64, f64), wobble: Option<Wobble>) -> (f64, f64) {
    wobble.map_or(point, |w| w.shown_at(point))
}

pub(crate) fn path_data(points: &[(f64, f64)], closed: bool) -> String {
    let mut d = String::new();
    for (i, &(x, y)) in points.iter().enumerate() {
        d.push(if i == 0 { 'M' } else { 'L' });
        d.push_str(&coordinate(x));
        d.push(' ');
        d.push_str(&coordinate(y));
    }
    if closed {
        d.push('Z');
    }
    d
}

pub(crate) fn coordinate(value: f64) -> String {
    format!("{value:.4}")
}

pub(crate) fn size(value: f64) -> String {
    format!("{value:.6}")
}

pub(crate) fn opacity(value: f64) -> String {
    format!("{value:.3}")
}
