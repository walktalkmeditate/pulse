//! Seals as SVG. Each drawing is the same `Drawing` the terminal rasterizes,
//! wobble included, so a seal is the same picture on every screen.

use std::f64::consts::TAU;

use serde::Serialize;

use crate::draw::{Drawing, Rgb, Shape, Wobble, point_at};
use crate::palette::{HANKO, Theme, practice_ink};
use crate::seal::{BOUNDARY_RADIUS, GUIDE_ALPHA, Seal};

pub const PEN: f64 = 0.3 / 150.0;
const STEP: f64 = 0.004;
const PAGE_VIEW: &str = "-0.06 -0.06 1.12 1.12";
const HANKO_VIEW: &str = "-0.02 -0.02 1.04 1.04";
const HANKO_RIM: f64 = 2.6;
const HANKO_LINE: f64 = 1.4;

pub fn seal(seal: &Seal, theme: Theme) -> String {
    let ink = practice_ink(&seal.practice, theme);
    format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="{PAGE_VIEW}">{}</svg>"#,
        shapes(&seal.drawing(), ink)
    )
}

pub fn plotter(seal: &Seal) -> String {
    plot(&seal.drawing())
}

pub fn plot(drawing: &Drawing) -> String {
    let (guides, marks): (Vec<&Shape>, Vec<&Shape>) =
        drawing.shapes.iter().partition(|shape| is_guide(shape));
    format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" \
         xmlns:inkscape=\"http://www.inkscape.org/namespaces/inkscape\" \
         width=\"150mm\" height=\"150mm\" viewBox=\"0 0 1 1\">\n{}\n{}\n</svg>",
        layer("marks", &marks, drawing.wobble),
        layer("guides", &guides, drawing.wobble)
    )
}

pub fn hanko(seal: &Seal) -> String {
    let drawing = seal.drawing();
    let stamped = Drawing {
        shapes: drawing
            .shapes
            .iter()
            .filter(|shape| !is_guide(shape))
            .map(stamp)
            .collect(),
        wobble: drawing.wobble,
    };
    format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="{HANKO_VIEW}">{}<g filter="url(#grain)">{}</g></svg>"#,
        grain(seal.wobble.seed),
        shapes(&stamped, HANKO)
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

/// One mark of a drawing for a canvas: SVG path data in the unit square, wobble
/// included, stroked at `width` or filled (with this rule) for dots. A band has
/// no path: it glows between its inner and outer radii, strongest midway and
/// fading softly to both edges, as the CLI draws it.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Stroke {
    pub d: String,
    pub width: f64,
    pub alpha: f64,
    pub fill: Option<&'static str>,
    pub band: Option<[f64; 2]>,
}

/// The marks `shapes` draws, one per shape, for a canvas to draw as `Path2D`s.
pub fn strokes(drawing: &Drawing) -> Vec<Stroke> {
    drawing
        .shapes
        .iter()
        .map(|shape| mark(shape, drawing.wobble))
        .collect()
}

fn mark(shape: &Shape, wobble: Option<Wobble>) -> Stroke {
    let stroked = |d: String, width: f64, alpha: f64| Stroke {
        d,
        width,
        alpha,
        fill: None,
        band: None,
    };
    match *shape {
        Shape::Arc {
            radius,
            start,
            end,
            width,
            alpha,
        } => stroked(
            path_data(&arc_points(radius, start, end, wobble), end - start >= TAU),
            width,
            alpha,
        ),
        Shape::Line {
            from,
            to,
            width,
            alpha,
        } => stroked(
            path_data(&line_points(from, to, wobble), false),
            width,
            alpha,
        ),
        Shape::Dot { at, radius, alpha } => Stroke {
            d: path_data(&circle_points(place(at, wobble), radius, None), true),
            width: 0.0,
            alpha,
            fill: Some("nonzero"),
            band: None,
        },
        Shape::Band {
            inner,
            outer,
            alpha,
        } => Stroke {
            d: String::new(),
            width: 0.0,
            alpha,
            fill: None,
            band: Some([inner, outer]),
        },
    }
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

fn is_guide(shape: &Shape) -> bool {
    matches!(*shape, Shape::Arc { alpha, .. } if alpha == GUIDE_ALPHA)
}

fn stamp(shape: &Shape) -> Shape {
    match *shape {
        Shape::Arc {
            radius,
            start,
            end,
            width,
            ..
        } => Shape::Arc {
            radius,
            start,
            end,
            width: if radius == BOUNDARY_RADIUS {
                width * HANKO_RIM
            } else {
                width
            },
            alpha: 1.0,
        },
        Shape::Line {
            from, to, width, ..
        } => Shape::Line {
            from,
            to,
            width: width * HANKO_LINE,
            alpha: 1.0,
        },
        Shape::Dot { at, radius, .. } => Shape::Dot {
            at,
            radius,
            alpha: 1.0,
        },
        Shape::Band { inner, outer, .. } => Shape::Band {
            inner,
            outer,
            alpha: 1.0,
        },
    }
}

fn grain(seed: u64) -> String {
    format!(
        r#"<defs><filter id="grain" filterUnits="userSpaceOnUse" x="-0.02" y="-0.02" width="1.04" height="1.04"><feTurbulence type="fractalNoise" baseFrequency="90" numOctaves="3" seed="{}" result="noise"/><feColorMatrix in="noise" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -9 5.9" result="mask"/><feComposite in="SourceGraphic" in2="mask" operator="in"/></filter></defs>"#,
        seed % 10_000
    )
}

fn layer(label: &str, shapes: &[&Shape], wobble: Option<Wobble>) -> String {
    let mut out = format!(
        r##"<g inkscape:groupmode="layer" inkscape:label="{label}" fill="none" stroke="#000000" stroke-width="{}" stroke-linecap="round" stroke-linejoin="round">"##,
        size(PEN)
    );
    out.push('\n');
    for shape in shapes {
        for (points, closed) in passes(shape, wobble) {
            out.push_str(&format!(r#"<path d="{}"/>"#, path_data(&points, closed)));
            out.push('\n');
        }
    }
    out.push_str("</g>");
    out
}

fn passes(shape: &Shape, wobble: Option<Wobble>) -> Vec<(Vec<(f64, f64)>, bool)> {
    match *shape {
        Shape::Arc {
            radius,
            start,
            end,
            width,
            ..
        } => offsets(width)
            .map(|offset| {
                (
                    arc_points(radius + offset, start, end, wobble),
                    end - start >= TAU,
                )
            })
            .collect(),
        Shape::Line {
            from, to, width, ..
        } => {
            let length = (to.0 - from.0).hypot(to.1 - from.1).max(f64::EPSILON);
            let normal = (-(to.1 - from.1) / length, (to.0 - from.0) / length);
            let shift = |p: (f64, f64), by: f64| (p.0 + normal.0 * by, p.1 + normal.1 * by);
            offsets(width)
                .map(|offset| {
                    (
                        line_points(shift(from, offset), shift(to, offset), wobble),
                        false,
                    )
                })
                .collect()
        }
        Shape::Dot { at, radius, .. } => rings(radius, PEN / 2.0)
            .map(|r| (circle_points(at, r, wobble), true))
            .collect(),
        Shape::Band { inner, outer, .. } => rings(outer, inner)
            .map(|r| (circle_points((0.5, 0.5), r, wobble), true))
            .collect(),
    }
}

fn offsets(width: f64) -> impl Iterator<Item = f64> {
    let count = ((width / PEN).round() as usize).max(1);
    (0..count).map(move |k| (k as f64 - (count - 1) as f64 / 2.0) * PEN)
}

fn rings(outer: f64, inner: f64) -> impl Iterator<Item = f64> {
    let count = ((outer - inner) / PEN + 1e-9).floor() as usize + 1;
    (0..count).map(move |k| outer - k as f64 * PEN)
}

fn circle_points(center: (f64, f64), radius: f64, wobble: Option<Wobble>) -> Vec<(f64, f64)> {
    let segments = ((TAU * radius / STEP).ceil() as usize).max(8);
    (0..segments)
        .map(|i| {
            let angle = TAU * i as f64 / segments as f64;
            place(
                (
                    center.0 + radius * angle.cos(),
                    center.1 + radius * angle.sin(),
                ),
                wobble,
            )
        })
        .collect()
}

fn stroke(points: &[(f64, f64)], closed: bool, width: f64, alpha: f64) -> String {
    format!(
        r#"<path d="{}" stroke-width="{}" stroke-opacity="{}"/>"#,
        path_data(points, closed),
        size(width),
        opacity(alpha)
    )
}

fn arc_points(radius: f64, start: f64, end: f64, wobble: Option<Wobble>) -> Vec<(f64, f64)> {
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

fn line_points(from: (f64, f64), to: (f64, f64), wobble: Option<Wobble>) -> Vec<(f64, f64)> {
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

fn place(point: (f64, f64), wobble: Option<Wobble>) -> (f64, f64) {
    wobble.map_or(point, |w| w.shown_at(point))
}

fn path_data(points: &[(f64, f64)], closed: bool) -> String {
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

fn coordinate(value: f64) -> String {
    format!("{value:.4}")
}

fn size(value: f64) -> String {
    format!("{value:.6}")
}

fn opacity(value: f64) -> String {
    format!("{value:.3}")
}
