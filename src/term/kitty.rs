//! The kitty graphics protocol (kitty, Ghostty, WezTerm): raw RGBA, base64, in
//! chunks of at most 4096 bytes.

use pulse_core::raster::Surface;

use super::base64;

const CHUNK: usize = 4096;

/// `surface` as an image `cols` by `rows` cells; with an id, placed where the cursor is
/// without moving it, so the next frame can be shown before this one is forgotten.
pub fn image(surface: &Surface, cols: u16, rows: u16, id: Option<u32>) -> String {
    let placement = id.map_or_else(String::new, |id| format!(",i={id},p=1,C=1"));
    let keys = format!(
        "a=T,f=32,s={},v={},c={cols},r={rows}{placement},q=2",
        surface.width, surface.height
    );
    let payload = base64(&surface.rgba);
    let bytes = payload.as_bytes();
    let mut out = String::new();
    let mut start = 0;
    loop {
        let end = (start + CHUNK).min(bytes.len());
        let more = u8::from(end < bytes.len());
        let chunk = &payload[start..end];
        if start == 0 {
            out.push_str(&format!("\x1b_G{keys},m={more};{chunk}\x1b\\"));
        } else {
            out.push_str(&format!("\x1b_Gm={more};{chunk}\x1b\\"));
        }
        if end == bytes.len() {
            return out;
        }
        start = end;
    }
}

/// Deletes image `id` and its placements.
pub fn forget(id: u32) -> String {
    format!("\x1b_Ga=d,d=I,i={id},q=2\x1b\\")
}

pub fn clear() -> &'static str {
    "\x1b_Ga=d,d=a,q=2\x1b\\"
}
