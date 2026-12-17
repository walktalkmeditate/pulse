//! Braille for terminals without an image protocol: each cell holds 2×4 dots,
//! colored by the ink under them, on the paper as background.

use pulse_core::draw::Rgb;
use pulse_core::raster::Surface;

use super::caps::ColorDepth;

const LIT_FLOOR: u8 = 24;
const LIT_SHARE: f32 = 0.35;
const BITS: [[u32; 4]; 2] = [[0x01, 0x02, 0x04, 0x40], [0x08, 0x10, 0x20, 0x80]];

pub fn lines(surface: &Surface, paper: Rgb, color: ColorDepth) -> Vec<String> {
    let cols = surface.width / 2;
    let rows = surface.height / 4;
    let strongest = surface
        .rgba
        .chunks(4)
        .map(|p| distance(Rgb(p[0], p[1], p[2]), paper))
        .max()
        .unwrap_or(0);
    let threshold = LIT_FLOOR.max((f32::from(strongest) * LIT_SHARE).round() as u8);
    let mut out = Vec::with_capacity(rows);
    for row in 0..rows {
        let mut line = String::new();
        let mut current: Option<Rgb> = None;
        if color != ColorDepth::None {
            line.push_str(&background(paper, color));
        }
        for col in 0..cols {
            let mut bits = 0;
            let mut sum = [0u32; 3];
            let mut lit = 0;
            for (dx, column) in BITS.iter().enumerate() {
                for (dy, bit) in column.iter().enumerate() {
                    let [r, g, b, _] = surface.pixel(col * 2 + dx, row * 4 + dy);
                    if distance(Rgb(r, g, b), paper) >= threshold {
                        bits |= bit;
                        sum[0] += u32::from(r);
                        sum[1] += u32::from(g);
                        sum[2] += u32::from(b);
                        lit += 1;
                    }
                }
            }
            if lit == 0 {
                line.push(' ');
                continue;
            }
            let ink = Rgb(
                (sum[0] / lit) as u8,
                (sum[1] / lit) as u8,
                (sum[2] / lit) as u8,
            );
            if color != ColorDepth::None && current != Some(ink) {
                line.push_str(&foreground(ink, color));
                current = Some(ink);
            }
            line.push(char::from_u32(0x2800 + bits).unwrap_or(' '));
        }
        if color != ColorDepth::None {
            line.push_str("\x1b[0m");
        }
        out.push(line);
    }
    out
}

fn distance(a: Rgb, b: Rgb) -> u8 {
    a.0.abs_diff(b.0)
        .max(a.1.abs_diff(b.1))
        .max(a.2.abs_diff(b.2))
}

pub fn foreground(c: Rgb, color: ColorDepth) -> String {
    match color {
        ColorDepth::Truecolor => format!("\x1b[38;2;{};{};{}m", c.0, c.1, c.2),
        ColorDepth::Ansi256 => format!("\x1b[38;5;{}m", xterm256(c)),
        ColorDepth::Ansi16 => format!(
            "\x1b[{}m",
            if luminance(c) > 160 {
                97
            } else if luminance(c) > 90 {
                37
            } else {
                90
            }
        ),
        ColorDepth::None => String::new(),
    }
}

pub fn background(c: Rgb, color: ColorDepth) -> String {
    match color {
        ColorDepth::Truecolor => format!("\x1b[48;2;{};{};{}m", c.0, c.1, c.2),
        ColorDepth::Ansi256 => format!("\x1b[48;5;{}m", xterm256(c)),
        ColorDepth::Ansi16 => "\x1b[40m".to_string(),
        ColorDepth::None => String::new(),
    }
}

fn xterm256(c: Rgb) -> u8 {
    const LEVELS: [u8; 6] = [0, 95, 135, 175, 215, 255];
    let nearest = |v: u8| (0..6).min_by_key(|&i| LEVELS[i].abs_diff(v)).unwrap_or(0);
    let (r, g, b) = (nearest(c.0), nearest(c.1), nearest(c.2));
    let cube = (
        16 + 36 * r as u8 + 6 * g as u8 + b as u8,
        Rgb(LEVELS[r], LEVELS[g], LEVELS[b]),
    );
    let gray = (0..24u8)
        .map(|i| (232 + i, Rgb(8 + 10 * i, 8 + 10 * i, 8 + 10 * i)))
        .min_by_key(|&(_, g)| squared(c, g))
        .unwrap_or(cube);
    if squared(c, gray.1) < squared(c, cube.1) {
        gray.0
    } else {
        cube.0
    }
}

fn squared(a: Rgb, b: Rgb) -> u32 {
    let d = |x: u8, y: u8| u32::from(x.abs_diff(y)).pow(2);
    d(a.0, b.0) + d(a.1, b.1) + d(a.2, b.2)
}

fn luminance(c: Rgb) -> u32 {
    (299 * u32::from(c.0) + 587 * u32::from(c.1) + 114 * u32::from(c.2)) / 1000
}
