//! A practice's seal: every sit of the practice drawn faintly over the others
//! and turned to one start, like a long exposure. Where the sits agree the ink
//! gathers; where they differ it spreads.

use crate::palette::{Theme, practice_ink};
use crate::raster::{Surface, ink_map};
use crate::seal::Seal;

const LAYER: f64 = 2.2;
const MAX_LAYER: f64 = 0.5;

/// Where the hour hand usually points: the circular mean of the start angles,
/// so sits on either side of midnight meet at midnight.
pub fn mean_start_angle(seals: &[Seal]) -> f64 {
    let (sin, cos) = seals.iter().fold((0.0, 0.0), |(sin, cos), seal| {
        (sin + seal.start_angle.sin(), cos + seal.start_angle.cos())
    });
    sin.atan2(cos)
}

/// The practice's ink, with each pixel's alpha the coverage gathered from all
/// the seals; no seals give a clear surface.
pub fn long_exposure(seals: &[Seal], size: usize, theme: Theme) -> Surface {
    let mut surface = Surface {
        width: size,
        height: size,
        rgba: vec![0; size * size * 4],
    };
    let Some(first) = seals.first() else {
        return surface;
    };
    let angle = mean_start_angle(seals);
    let layer = (LAYER / seals.len() as f64).min(MAX_LAYER);
    let mut untouched = vec![1.0_f64; size * size];
    for seal in seals {
        let mut turned = seal.clone();
        turned.start_angle = angle;
        let map = ink_map(&turned.drawing(), size, size);
        for y in 0..size {
            for x in 0..size {
                untouched[y * size + x] *= 1.0 - layer * f64::from(map.at(x, y));
            }
        }
    }
    let ink = practice_ink(&first.practice, theme);
    for (pixel, rest) in surface.rgba.chunks_mut(4).zip(&untouched) {
        pixel.copy_from_slice(&[ink.0, ink.1, ink.2, ((1.0 - rest) * 255.0).round() as u8]);
    }
    surface
}
