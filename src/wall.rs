//! The seal wall: recent sits' seals in rows, each with its date underneath,
//! and the single seal that heads `pulse summary`.

use std::fs;
use std::path::Path;

use chrono::DateTime;
use pulse_core::analysis::analyze;
use pulse_core::palette::{Theme, paper, practice_ink};
use pulse_core::raster::{Surface, ink_map};
use pulse_core::seal::{Seal, SealInput};
use pulse_core::session::Session;

use crate::index::Listing;
use crate::report::sit_length;
use crate::term::caps::Caps;
use crate::term::{Placement, Region, picture, pixel_size};

pub const TILE_COLS: u16 = 18;
const TILE_ROWS: u16 = TILE_COLS / 2;
const GAP: u16 = 2;
const WALL_EDGE: usize = 4096;
const SUMMARY_COLS: u16 = 24;

#[derive(Debug, Clone, PartialEq)]
pub struct Tile {
    pub seal: Seal,
    pub date: String,
    pub line: String,
}

pub fn load(sits_dir: &Path, listing: &Listing, count: usize) -> (Vec<Tile>, Vec<String>) {
    let mut tiles = Vec::new();
    let mut problems = Vec::new();
    for entry in listing.entries.iter().take(count) {
        let path = sits_dir.join(&entry.file);
        let session = fs::read(&path)
            .map_err(|err| err.to_string())
            .and_then(|bytes| Session::from_json(&bytes).map_err(|err| err.to_string()));
        match session {
            Ok(session) => tiles.push(tile(&session)),
            Err(err) => problems.push(format!("{}: {err}", entry.file)),
        }
    }
    (tiles, problems)
}

pub fn tile(session: &Session) -> Tile {
    let seal = Seal::build(&SealInput::from_analysis(session, &analyze(session)));
    let date = short_date(&session.started_at);
    let line = format!(
        "{date}  {}  {}",
        seal.caption.practice,
        sit_length(seal.caption.minutes)
    );
    Tile { seal, date, line }
}

pub fn short_date(started_at: &str) -> String {
    DateTime::parse_from_rfc3339(started_at).map_or_else(
        |_| started_at.to_string(),
        |t| t.format("%a %-d %b · %-I:%M %P").to_string(),
    )
}

pub fn columns(width: u16) -> usize {
    usize::from((width + GAP) / (TILE_COLS + GAP)).max(1)
}

pub fn render(caps: &Caps, tiles: &[Tile], width: u16) -> String {
    let mut out = String::new();
    let dark = paper(Theme::Dark);
    for row in tiles.chunks(columns(width)) {
        let count = row.len() as u16;
        let cols = count * TILE_COLS + (count - 1) * GAP;
        let (px_width, px_height) = pixel_size(caps.graphics, cols, TILE_ROWS, WALL_EDGE);
        let cell = px_width / usize::from(cols);
        let mut surface = Surface::filled(px_width, px_height, dark);
        for (i, tile) in row.iter().enumerate() {
            let left = usize::from(i as u16 * (TILE_COLS + GAP)) * cell;
            let size = usize::from(TILE_COLS) * cell;
            let image = ink_map(&tile.seal.drawing(), size, px_height)
                .paint(practice_ink(&tile.seal.practice, Theme::Dark), dark);
            surface.blit(&image, left, 0);
        }
        let region = Region {
            col: 0,
            row: 0,
            cols,
            rows: TILE_ROWS,
        };
        out.push_str(&picture(caps, &surface, dark, region, Placement::Inline));
        let mut labels = String::new();
        for (i, tile) in row.iter().enumerate() {
            let span = usize::from(TILE_COLS);
            let text: String = tile.date.chars().take(span).collect();
            let pad = span - text.chars().count();
            if i > 0 {
                labels.push_str(&" ".repeat(usize::from(GAP)));
            }
            labels.push_str(&" ".repeat(pad / 2));
            labels.push_str(&text);
            labels.push_str(&" ".repeat(pad - pad / 2));
        }
        out.push_str(labels.trim_end());
        out.push_str("\r\n\r\n");
    }
    out
}

pub fn summary_cols(width: u16) -> u16 {
    (SUMMARY_COLS.min(width) / 2 * 2).max(2)
}

pub fn still(caps: &Caps, seal: &Seal, cols: u16) -> String {
    let rows = cols / 2;
    let (width, height) = pixel_size(caps.graphics, cols, rows, 1024);
    let dark = paper(Theme::Dark);
    let surface = ink_map(&seal.drawing(), width, height)
        .paint(practice_ink(&seal.practice, Theme::Dark), dark);
    let region = Region {
        col: 0,
        row: 0,
        cols,
        rows,
    };
    picture(caps, &surface, dark, region, Placement::Inline)
}
