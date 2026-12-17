//! Pilgrim's paper and the practice inks, after the pilgrim-podcast guide colors.

use crate::draw::Rgb;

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

pub fn practice_ink(practice: &str, theme: Theme) -> Rgb {
    let (dark, light) = match practice {
        "zazen" => (0xC8A87A, 0x7A5C36),
        "breath" => (0xA8D8D0, 0x3E7F78),
        "metta" => (0xD9A35A, 0x9A6420),
        "body-scan" => (0x7FA6BA, 0x1B3A4B),
        "open-awareness" => (0xB4C2CA, 0x56656E),
        _ => (0xC8B888, 0x6E6440),
    };
    Rgb::hex(match theme {
        Theme::Dark => dark,
        Theme::Light => light,
    })
}
