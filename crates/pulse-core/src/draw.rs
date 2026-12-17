//! Shape models: what a seal or a scene frame looks like, apart from how it is
//! shown. Coordinates are in a unit square with its center at (0.5, 0.5).
//! Angles are radians measured clockwise from the right, so the top is −π/2.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rgb(pub u8, pub u8, pub u8);

const NOISE_FREQUENCY: f64 = 12.0;

impl Rgb {
    pub const fn hex(value: u32) -> Rgb {
        Rgb((value >> 16) as u8, (value >> 8) as u8, value as u8)
    }

    pub fn css(&self) -> String {
        format!("#{:02x}{:02x}{:02x}", self.0, self.1, self.2)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Wobble {
    #[serde(with = "decimal")]
    pub seed: u64,
    pub amount: f64,
}

impl Wobble {
    /// The rasterizer gives the pixel at `point` the ink found at
    /// `point + displacement(point)`.
    pub fn displacement(&self, point: (f64, f64)) -> (f64, f64) {
        let x = point.0 * NOISE_FREQUENCY;
        let y = point.1 * NOISE_FREQUENCY;
        (
            self.amount * value_noise(self.seed, x, y),
            self.amount * value_noise(self.seed ^ 0x9E37_79B9_7F4A_7C15, x, y),
        )
    }

    /// Where a shape point appears once wobbled: the `u` with
    /// `u + displacement(u) = point`, found in two fixed-point steps.
    pub fn shown_at(&self, point: (f64, f64)) -> (f64, f64) {
        let d = self.displacement(point);
        let d = self.displacement((point.0 - d.0, point.1 - d.1));
        (point.0 - d.0, point.1 - d.1)
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Shape {
    Arc {
        radius: f64,
        start: f64,
        end: f64,
        width: f64,
        alpha: f64,
    },
    Line {
        from: (f64, f64),
        to: (f64, f64),
        width: f64,
        alpha: f64,
    },
    Dot {
        at: (f64, f64),
        radius: f64,
        alpha: f64,
    },
    Band {
        inner: f64,
        outer: f64,
        alpha: f64,
    },
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct Drawing {
    pub shapes: Vec<Shape>,
    pub wobble: Option<Wobble>,
}

pub const CENTER: (f64, f64) = (0.5, 0.5);

pub fn point_at(radius: f64, angle: f64) -> (f64, f64) {
    (
        CENTER.0 + radius * angle.cos(),
        CENTER.1 + radius * angle.sin(),
    )
}

impl Drawing {
    pub fn scaled(&self, factor: f64) -> Drawing {
        let point = |(x, y): (f64, f64)| {
            (
                CENTER.0 + (x - CENTER.0) * factor,
                CENTER.1 + (y - CENTER.1) * factor,
            )
        };
        let shapes = self
            .shapes
            .iter()
            .map(|shape| match *shape {
                Shape::Arc {
                    radius,
                    start,
                    end,
                    width,
                    alpha,
                } => Shape::Arc {
                    radius: radius * factor,
                    start,
                    end,
                    width: width * factor,
                    alpha,
                },
                Shape::Line {
                    from,
                    to,
                    width,
                    alpha,
                } => Shape::Line {
                    from: point(from),
                    to: point(to),
                    width: width * factor,
                    alpha,
                },
                Shape::Dot { at, radius, alpha } => Shape::Dot {
                    at: point(at),
                    radius: radius * factor,
                    alpha,
                },
                Shape::Band {
                    inner,
                    outer,
                    alpha,
                } => Shape::Band {
                    inner: inner * factor,
                    outer: outer * factor,
                    alpha,
                },
            })
            .collect();
        Drawing {
            shapes,
            wobble: self.wobble.map(|w| Wobble {
                seed: w.seed,
                amount: w.amount * factor,
            }),
        }
    }

    pub fn faded(&self, factor: f64) -> Drawing {
        Drawing {
            shapes: self
                .shapes
                .iter()
                .map(|shape| shape.faded(factor))
                .collect(),
            wobble: self.wobble,
        }
    }
}

impl Shape {
    pub fn faded(self, factor: f64) -> Shape {
        let fade = |alpha: f64| alpha * factor.clamp(0.0, 1.0);
        match self {
            Shape::Arc {
                radius,
                start,
                end,
                width,
                alpha,
            } => Shape::Arc {
                radius,
                start,
                end,
                width,
                alpha: fade(alpha),
            },
            Shape::Line {
                from,
                to,
                width,
                alpha,
            } => Shape::Line {
                from,
                to,
                width,
                alpha: fade(alpha),
            },
            Shape::Dot { at, radius, alpha } => Shape::Dot {
                at,
                radius,
                alpha: fade(alpha),
            },
            Shape::Band {
                inner,
                outer,
                alpha,
            } => Shape::Band {
                inner,
                outer,
                alpha: fade(alpha),
            },
        }
    }
}

pub(crate) fn fnv1a(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf2_9ce4_8422_2325, |hash, &byte| {
        (hash ^ u64::from(byte)).wrapping_mul(0x0000_0100_0000_01B3)
    })
}

pub(crate) fn smoothstep(x: f64) -> f64 {
    let x = x.clamp(0.0, 1.0);
    x * x * (3.0 - 2.0 * x)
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

mod decimal {
    use serde::de::Error;
    use serde::{Deserialize, Deserializer, Serializer};

    pub fn serialize<S: Serializer>(value: &u64, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_str(value)
    }

    pub fn deserialize<'de, D: Deserializer<'de>>(deserializer: D) -> Result<u64, D::Error> {
        String::deserialize(deserializer)?
            .parse()
            .map_err(D::Error::custom)
    }
}
