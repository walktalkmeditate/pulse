//! Showing pictures in the terminal: kitty graphics, iTerm2 inline images, or
//! braille, whichever the terminal supports.

pub mod braille;
pub mod caps;
pub mod iterm;
pub mod kitty;

use pulse_core::draw::{Drawing, Rgb};
use pulse_core::raster::{InkMap, Surface, ink_map};

use caps::{Caps, Graphics};

pub const LIVE_EDGE: usize = 320;
pub const STILL_EDGE: usize = 512;
const CELL_PIXELS: usize = 10;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Region {
    pub col: u16,
    pub row: u16,
    pub cols: u16,
    pub rows: u16,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Placement {
    /// Drawn over the screen where it stands; kitty terminals show it as image `image`.
    InPlace {
        image: u32,
    },
    Inline,
}

pub fn square(width: u16, height: u16, reserved_rows: u16) -> Region {
    let available = height.saturating_sub(reserved_rows).max(1);
    let cols = (width.min(available.saturating_mul(2)) / 2 * 2).max(2);
    let rows = cols / 2;
    Region {
        col: width.saturating_sub(cols) / 2,
        row: available.saturating_sub(rows) / 2,
        cols,
        rows,
    }
}

pub fn pixel_size(graphics: Graphics, cols: u16, rows: u16, max_edge: usize) -> (usize, usize) {
    let (cols, rows) = (usize::from(cols.max(1)), usize::from(rows.max(1)));
    if graphics == Graphics::Braille {
        return (cols * 2, rows * 4);
    }
    let cell = CELL_PIXELS.min(max_edge / cols.max(rows * 2)).max(1);
    (cols * cell, rows * 2 * cell)
}

pub fn ink(drawing: &Drawing, caps: &Caps, cols: u16, rows: u16, max_edge: usize) -> InkMap {
    let (width, height) = pixel_size(caps.graphics, cols, rows, max_edge);
    ink_map(drawing, width, height)
}

pub fn picture(
    caps: &Caps,
    surface: &Surface,
    paper: Rgb,
    region: Region,
    placement: Placement,
) -> String {
    let mut out = String::new();
    match caps.graphics {
        Graphics::Braille => {
            for (i, line) in braille::lines(surface, paper, caps.color)
                .iter()
                .enumerate()
            {
                match placement {
                    Placement::InPlace { .. } => {
                        out.push_str(&move_to(region.col, region.row + i as u16));
                    }
                    Placement::Inline => {
                        if i > 0 {
                            out.push_str("\r\n");
                        }
                    }
                }
                out.push_str(line);
            }
        }
        Graphics::Kitty => {
            let id = match placement {
                Placement::InPlace { image } => {
                    out.push_str(&move_to(region.col, region.row));
                    Some(image)
                }
                Placement::Inline => None,
            };
            out.push_str(&kitty::image(surface, region.cols, region.rows, id));
        }
        Graphics::ITerm2 => {
            if matches!(placement, Placement::InPlace { .. }) {
                out.push_str(&move_to(region.col, region.row));
            }
            out.push_str(&iterm::image(surface, region.cols, region.rows));
        }
    }
    if placement == Placement::Inline {
        out.push_str("\r\n");
    }
    out
}

pub fn move_to(col: u16, row: u16) -> String {
    format!("\x1b[{};{}H", u32::from(row) + 1, u32::from(col) + 1)
}

pub fn base64(bytes: &[u8]) -> String {
    const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let n = (u32::from(chunk[0]) << 16)
            | (u32::from(chunk.get(1).copied().unwrap_or(0)) << 8)
            | u32::from(chunk.get(2).copied().unwrap_or(0));
        for i in 0..4 {
            if i <= chunk.len() {
                out.push(char::from(ALPHABET[((n >> (18 - 6 * i)) & 63) as usize]));
            } else {
                out.push('=');
            }
        }
    }
    out
}
