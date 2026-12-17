//! The kitty graphics protocol (kitty, Ghostty, WezTerm): raw RGBA, base64, in
//! chunks of at most 4096 bytes.

use pulse_core::raster::Surface;

use super::base64;

const CHUNK: usize = 4096;

pub fn image(surface: &Surface, cols: u16, rows: u16, in_place: bool) -> String {
    let placement = if in_place { ",i=1,p=1,C=1" } else { "" };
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

pub fn clear() -> &'static str {
    "\x1b_Ga=d,d=a,q=2\x1b\\"
}
