//! iTerm2 inline images. iTerm2 wants an image file, so the pixels go out as a
//! 24-bit BMP, which needs no compression library.

use pulse_core::raster::Surface;

use super::base64;

pub fn image(surface: &Surface, cols: u16, rows: u16) -> String {
    let file = bmp(surface);
    format!(
        "\x1b]1337;File=inline=1;size={};width={cols};height={rows};preserveAspectRatio=1:{}\x07",
        file.len(),
        base64(&file)
    )
}

pub fn bmp(surface: &Surface) -> Vec<u8> {
    let row_bytes = (surface.width * 3).div_ceil(4) * 4;
    let pixels = row_bytes * surface.height;
    let mut out = Vec::with_capacity(54 + pixels);
    out.extend_from_slice(b"BM");
    out.extend_from_slice(&((54 + pixels) as u32).to_le_bytes());
    out.extend_from_slice(&0u32.to_le_bytes());
    out.extend_from_slice(&54u32.to_le_bytes());
    out.extend_from_slice(&40u32.to_le_bytes());
    out.extend_from_slice(&(surface.width as i32).to_le_bytes());
    out.extend_from_slice(&(surface.height as i32).to_le_bytes());
    out.extend_from_slice(&1u16.to_le_bytes());
    out.extend_from_slice(&24u16.to_le_bytes());
    out.extend_from_slice(&0u32.to_le_bytes());
    out.extend_from_slice(&(pixels as u32).to_le_bytes());
    out.extend_from_slice(&2835u32.to_le_bytes());
    out.extend_from_slice(&2835u32.to_le_bytes());
    out.extend_from_slice(&0u32.to_le_bytes());
    out.extend_from_slice(&0u32.to_le_bytes());
    for y in (0..surface.height).rev() {
        for x in 0..surface.width {
            let [r, g, b, _] = surface.pixel(x, y);
            out.extend_from_slice(&[b, g, r]);
        }
        out.resize(out.len() + row_bytes - surface.width * 3, 0);
    }
    out
}
