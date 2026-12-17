//! Turns a `Drawing` into pixels. Every drawing is one ink on one paper, so the
//! rasterizer produces an ink map (coverage per pixel) and colors come last.

use std::f64::consts::{FRAC_PI_2, TAU};

use crate::draw::{CENTER, Drawing, Rgb, Shape, Wobble, point_at};

const NOISE_FREQUENCY: f64 = 12.0;

#[derive(Debug, Clone, PartialEq)]
pub struct InkMap {
    width: usize,
    height: usize,
    cover: Vec<f32>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Surface {
    pub width: usize,
    pub height: usize,
    pub rgba: Vec<u8>,
}

impl InkMap {
    pub fn blank(width: usize, height: usize) -> InkMap {
        InkMap {
            width,
            height,
            cover: vec![0.0; width * height],
        }
    }

    pub fn width(&self) -> usize {
        self.width
    }

    pub fn height(&self) -> usize {
        self.height
    }

    pub fn at(&self, x: usize, y: usize) -> f32 {
        self.cover[y * self.width + x]
    }

    pub fn develop(&self, t: f64) -> InkMap {
        let t = t.clamp(0.0, 1.0) as f32;
        let cover = self
            .cover
            .iter()
            .map(|&a| a * ((1.6 * t - (1.0 - a)) / 0.6).clamp(0.0, 1.0))
            .collect();
        InkMap {
            width: self.width,
            height: self.height,
            cover,
        }
    }

    pub fn paint(&self, ink: Rgb, paper: Rgb) -> Surface {
        let mix =
            |p: u8, i: u8, a: f32| (f32::from(p) + (f32::from(i) - f32::from(p)) * a).round() as u8;
        let mut rgba = Vec::with_capacity(self.cover.len() * 4);
        for &a in &self.cover {
            rgba.extend_from_slice(&[
                mix(paper.0, ink.0, a),
                mix(paper.1, ink.1, a),
                mix(paper.2, ink.2, a),
                255,
            ]);
        }
        Surface {
            width: self.width,
            height: self.height,
            rgba,
        }
    }
}

impl Surface {
    pub fn filled(width: usize, height: usize, color: Rgb) -> Surface {
        Surface {
            width,
            height,
            rgba: [color.0, color.1, color.2, 255].repeat(width * height),
        }
    }

    pub fn pixel(&self, x: usize, y: usize) -> [u8; 4] {
        let i = (y * self.width + x) * 4;
        [
            self.rgba[i],
            self.rgba[i + 1],
            self.rgba[i + 2],
            self.rgba[i + 3],
        ]
    }

    pub fn blit(&mut self, other: &Surface, left: usize, top: usize) {
        for y in 0..other.height {
            let ty = top + y;
            if ty >= self.height {
                break;
            }
            for x in 0..other.width {
                let tx = left + x;
                if tx >= self.width {
                    break;
                }
                let from = (y * other.width + x) * 4;
                let to = (ty * self.width + tx) * 4;
                self.rgba[to..to + 4].copy_from_slice(&other.rgba[from..from + 4]);
            }
        }
    }
}

pub fn ink_map(drawing: &Drawing, width: usize, height: usize) -> InkMap {
    let mut map = InkMap::blank(width, height);
    if width == 0 || height == 0 {
        return map;
    }
    let scale = width.min(height) as f64;
    let origin = ((width as f64 - scale) / 2.0, (height as f64 - scale) / 2.0);
    let pixel = 1.0 / scale;
    let pad = drawing.wobble.map_or(0.0, |w| w.amount) + 2.0 * pixel;
    for shape in &drawing.shapes {
        let ((x0, y0), (x1, y1)) = bounds(shape);
        let to_px =
            |u: f64, o: f64, limit: usize| ((u * scale + o).floor().max(0.0) as usize).min(limit);
        let left = to_px(x0 - pad, origin.0, width);
        let right = to_px(x1 + pad, origin.0, width.saturating_sub(1)) + 1;
        let top = to_px(y0 - pad, origin.1, height);
        let bottom = to_px(y1 + pad, origin.1, height.saturating_sub(1)) + 1;
        for py in top..bottom.min(height) {
            for px in left..right.min(width) {
                let mut u = (
                    (px as f64 + 0.5 - origin.0) / scale,
                    (py as f64 + 0.5 - origin.1) / scale,
                );
                if let Some(wobble) = drawing.wobble {
                    let (dx, dy) = displacement(wobble, u);
                    u = (u.0 + dx, u.1 + dy);
                }
                let s = coverage(shape, u, pixel) as f32;
                if s > 0.0 {
                    let a = &mut map.cover[py * width + px];
                    *a += s * (1.0 - *a);
                }
            }
        }
    }
    map
}

fn coverage(shape: &Shape, u: (f64, f64), pixel: f64) -> f64 {
    let edge = |half_width: f64, distance: f64| {
        ((half_width.max(pixel / 2.0) - distance) / pixel + 0.5).clamp(0.0, 1.0)
    };
    match *shape {
        Shape::Arc {
            radius,
            start,
            end,
            width,
            alpha,
        } => alpha * edge(width / 2.0, arc_distance(u, radius, start, end)),
        Shape::Line {
            from,
            to,
            width,
            alpha,
        } => alpha * edge(width / 2.0, segment_distance(u, from, to)),
        Shape::Dot { at, radius, alpha } => alpha * edge(radius, distance(u, at)),
        Shape::Band {
            inner,
            outer,
            alpha,
        } => {
            let middle = (inner + outer) / 2.0;
            let half = (outer - inner) / 2.0;
            if half <= 0.0 {
                return 0.0;
            }
            let k = 1.0 - (distance(u, CENTER) - middle).abs() / half;
            alpha * smoothstep(k)
        }
    }
}

fn arc_distance(u: (f64, f64), radius: f64, start: f64, end: f64) -> f64 {
    let span = end - start;
    let r = distance(u, CENTER);
    if span >= TAU {
        return (r - radius).abs();
    }
    let angle = (u.1 - CENTER.1).atan2(u.0 - CENTER.0);
    if (angle - start).rem_euclid(TAU) <= span {
        (r - radius).abs()
    } else {
        distance(u, point_at(radius, start)).min(distance(u, point_at(radius, end)))
    }
}

fn segment_distance(u: (f64, f64), a: (f64, f64), b: (f64, f64)) -> f64 {
    let (dx, dy) = (b.0 - a.0, b.1 - a.1);
    let length_squared = dx * dx + dy * dy;
    if length_squared == 0.0 {
        return distance(u, a);
    }
    let t = (((u.0 - a.0) * dx + (u.1 - a.1) * dy) / length_squared).clamp(0.0, 1.0);
    distance(u, (a.0 + t * dx, a.1 + t * dy))
}

fn distance(a: (f64, f64), b: (f64, f64)) -> f64 {
    ((a.0 - b.0).powi(2) + (a.1 - b.1).powi(2)).sqrt()
}

fn bounds(shape: &Shape) -> ((f64, f64), (f64, f64)) {
    match *shape {
        Shape::Arc {
            radius,
            start,
            end,
            width,
            ..
        } => {
            let mut points = vec![point_at(radius, start), point_at(radius, end)];
            for k in 0..4 {
                let angle = f64::from(k) * FRAC_PI_2;
                if end - start >= TAU || (angle - start).rem_euclid(TAU) <= end - start {
                    points.push(point_at(radius, angle));
                }
            }
            grow(enclose(&points), width / 2.0)
        }
        Shape::Line {
            from, to, width, ..
        } => grow(enclose(&[from, to]), width / 2.0),
        Shape::Dot { at, radius, .. } => grow((at, at), radius),
        Shape::Band { outer, .. } => grow((CENTER, CENTER), outer),
    }
}

fn enclose(points: &[(f64, f64)]) -> ((f64, f64), (f64, f64)) {
    points.iter().fold(
        (
            (f64::INFINITY, f64::INFINITY),
            (f64::NEG_INFINITY, f64::NEG_INFINITY),
        ),
        |((x0, y0), (x1, y1)), &(x, y)| ((x0.min(x), y0.min(y)), (x1.max(x), y1.max(y))),
    )
}

fn grow(((x0, y0), (x1, y1)): ((f64, f64), (f64, f64)), by: f64) -> ((f64, f64), (f64, f64)) {
    ((x0 - by, y0 - by), (x1 + by, y1 + by))
}

fn smoothstep(x: f64) -> f64 {
    let x = x.clamp(0.0, 1.0);
    x * x * (3.0 - 2.0 * x)
}

fn displacement(wobble: Wobble, u: (f64, f64)) -> (f64, f64) {
    let x = u.0 * NOISE_FREQUENCY;
    let y = u.1 * NOISE_FREQUENCY;
    (
        wobble.amount * value_noise(wobble.seed, x, y),
        wobble.amount * value_noise(wobble.seed ^ 0x9E37_79B9_7F4A_7C15, x, y),
    )
}

fn value_noise(seed: u64, x: f64, y: f64) -> f64 {
    let (xi, yi) = (x.floor(), y.floor());
    let (fx, fy) = (smoothstep(x - xi), smoothstep(y - yi));
    let corner = |dx: f64, dy: f64| lattice(seed, (xi + dx) as i64, (yi + dy) as i64);
    let top = corner(0.0, 0.0) + (corner(1.0, 0.0) - corner(0.0, 0.0)) * fx;
    let bottom = corner(0.0, 1.0) + (corner(1.0, 1.0) - corner(0.0, 1.0)) * fx;
    top + (bottom - top) * fy
}

fn lattice(seed: u64, x: i64, y: i64) -> f64 {
    let mut h = seed
        ^ (x as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15)
        ^ (y as u64).wrapping_mul(0xC2B2_AE3D_27D4_EB4F);
    h ^= h >> 33;
    h = h.wrapping_mul(0xFF51_AFD7_ED55_8CCD);
    h ^= h >> 33;
    h = h.wrapping_mul(0xC4CE_B9FE_1A85_EC53);
    h ^= h >> 33;
    (h >> 11) as f64 / (1u64 << 53) as f64 * 2.0 - 1.0
}
