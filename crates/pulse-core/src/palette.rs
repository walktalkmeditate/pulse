//! Pilgrim's paper and the practice inks, after the pilgrim-podcast guide colors.

use crate::draw::{Rgb, fnv1a};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Theme {
    Dark,
    Light,
}

pub const HANKO: Rgb = Rgb::hex(0xC8372D);

pub fn paper(theme: Theme) -> Rgb {
    match theme {
        Theme::Dark => Rgb::hex(0x12161D),
        Theme::Light => Rgb::hex(0xF3F1EB),
    }
}

/// Moss, plum, slate, rust, pine and ochre, as (dark, light), for practices
/// without an ink of their own; the name picks one, so it never changes.
const OTHER_INKS: [(u32, u32); 6] = [
    (0xB7C48A, 0x5E6B3A),
    (0xC9A0BE, 0x6B3F5E),
    (0xA9B8D6, 0x3F4F6B),
    (0xE0A585, 0x8A4A2E),
    (0x93C7AE, 0x2F5A45),
    (0xE3C778, 0x8C6D1F),
];

pub fn practice_ink(practice: &str, theme: Theme) -> Rgb {
    let (dark, light) = match practice {
        "zazen" => (0xC8A87A, 0x7A5C36),
        "breath" => (0xA8D8D0, 0x3E7F78),
        "metta" => (0xD9A35A, 0x9A6420),
        "body-scan" => (0x7FA6BA, 0x1B3A4B),
        "open-awareness" => (0xB4C2CA, 0x56656E),
        _ => OTHER_INKS[(fnv1a(practice.as_bytes()) % OTHER_INKS.len() as u64) as usize],
    };
    Rgb::hex(match theme {
        Theme::Dark => dark,
        Theme::Light => light,
    })
}
