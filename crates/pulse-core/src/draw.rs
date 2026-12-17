//! Shape models: what a seal or a scene frame looks like, apart from how it is
//! shown. Coordinates are in a unit square with its center at (0.5, 0.5).
//! Angles are radians measured clockwise from the right, so the top is −π/2.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rgb(pub u8, pub u8, pub u8);

impl Rgb {
    pub const fn hex(value: u32) -> Rgb {
        Rgb((value >> 16) as u8, (value >> 8) as u8, value as u8)
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Wobble {
    pub seed: u64,
    pub amount: f64,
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
        let fade = |alpha: f64| alpha * factor.clamp(0.0, 1.0);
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
            })
            .collect();
        Drawing {
            shapes,
            wobble: self.wobble,
        }
    }
}
