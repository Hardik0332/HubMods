//! Draws key pictures with the symbols of Windows' own icon font.

use std::fs;
use std::path::PathBuf;

use ab_glyph::{Font, FontVec, Glyph, PxScale, ScaleFont, point};

pub const SIZE: u32 = 288;
pub const DIAL_SIZE: u32 = 144;
/// Windows 11, Windows 10: the same codes.
const SYMBOLS: [&str; 2] = ["SegoeIcons.ttf", "segmdl2.ttf"];
/// Top left, bottom right.
const COLOURS: [(&str, [u8; 3], [u8; 3]); 7] = [
    ("blue", [0x2F, 0x6F, 0xD6], [0x1B, 0x3F, 0x8F]),
    ("green", [0x2F, 0xA8, 0x66], [0x14, 0x60, 0x3A]),
    ("red", [0xD6, 0x48, 0x3F], [0x84, 0x23, 0x1D]),
    ("orange", [0xE0, 0x8A, 0x2E], [0x8F, 0x4D, 0x10]),
    ("purple", [0x8A, 0x55, 0xD0], [0x4B, 0x2A, 0x80]),
    ("teal", [0x25, 0xA0, 0xA6], [0x0F, 0x5A, 0x60]),
    ("grey", [0x5C, 0x64, 0x70], [0x2F, 0x34, 0x3C]),
];

/// Four bytes for each pixel: red, green, blue and how much covers what is behind.
pub struct Picture {
    pub size: u32,
    pub pixels: Vec<u8>,
}

fn fonts() -> PathBuf {
    PathBuf::from(std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into())).join("Fonts")
}

fn symbol_font(names: &[&str]) -> PathBuf {
    names
        .iter()
        .map(|name| fonts().join(name))
        .find(|path| path.exists())
        .unwrap_or_else(|| fonts().join("segoeui.ttf"))
}

pub fn is_colour(name: &str) -> bool {
    COLOURS.iter().any(|(each, ..)| *each == name)
}

/// The character with this hexadecimal code.
fn character(code: &str) -> String {
    u32::from_str_radix(code, 16).ok().and_then(char::from_u32).map(String::from).unwrap_or_default()
}

/// Writes white text with its middle at (x, y). `size` is that of the letters' square.
fn write(picture: &mut Picture, file: PathBuf, text: &str, size: f32, (x, y): (f32, f32)) -> Result<(), String> {
    let bytes = fs::read(&file).map_err(|error| format!("{}: {error}", file.display()))?;
    let font = FontVec::try_from_vec(bytes).map_err(|error| format!("{}: {error}", file.display()))?;
    let square = font.units_per_em().ok_or("a font without a size")?;
    let font = font.as_scaled(PxScale::from(size * font.height_unscaled() / square));
    let width: f32 = text.chars().map(|each| font.h_advance(font.glyph_id(each))).sum();
    let mut left = x - width / 2.0;
    let line = y + (font.ascent() + font.descent()) / 2.0;
    for each in text.chars() {
        let glyph: Glyph = font.glyph_id(each).with_scale_and_position(font.scale(), point(left, line));
        left += font.h_advance(font.glyph_id(each));
        let Some(outline) = font.outline_glyph(glyph) else { continue };
        let start = outline.px_bounds().min;
        outline.draw(|column, row, cover| {
            let (column, row) = (start.x as i32 + column as i32, start.y as i32 + row as i32);
            let inside = 0..picture.size as i32;
            if inside.contains(&column) && inside.contains(&row) {
                let at = ((row as u32 * picture.size + column as u32) * 4) as usize;
                let pixel = &mut picture.pixels[at..at + 4];
                let cover = cover.clamp(0.0, 1.0);
                if pixel[3] == 0 {
                    pixel[..3].fill(255); // nothing is behind it
                }
                for part in &mut pixel[..] {
                    *part = (f32::from(*part) + (255.0 - f32::from(*part)) * cover).round() as u8;
                }
            }
        });
    }
    Ok(())
}

/// Whether every font it can be drawn with, on Windows 10 and 11, has this symbol or text.
pub fn can_be_drawn(symbol: &str) -> bool {
    let (names, text) = match symbol.strip_prefix('"') {
        Some(text) => (vec!["seguisb.ttf"], text.trim_end_matches('"').to_string()),
        None => (SYMBOLS.to_vec(), character(symbol)),
    };
    let fonts: Vec<FontVec> =
        names.iter().filter_map(|name| FontVec::try_from_vec(fs::read(fonts().join(name)).ok()?).ok()).collect();
    !text.is_empty()
        && !fonts.is_empty()
        && fonts.iter().all(|font| text.chars().all(|each| font.glyph_id(each).0 != 0))
}

/// The symbol alone, for the touch strip above a dial.
pub fn draw_dial(symbol: &str) -> Result<Picture, String> {
    let mut picture = Picture { size: DIAL_SIZE, pixels: vec![0; (DIAL_SIZE * DIAL_SIZE * 4) as usize] };
    write(&mut picture, symbol_font(&SYMBOLS), &character(symbol), 112.0, (72.0, 72.0))?;
    Ok(picture)
}

/// `symbol` is a hexadecimal character code, or text between quotes.
pub fn draw(symbol: &str, colour: &str) -> Result<Picture, String> {
    let (_, first, last) = COLOURS.iter().find(|(name, ..)| *name == colour).ok_or("no such colour")?;
    let mut pixels = Vec::with_capacity((SIZE * SIZE * 4) as usize);
    for at in 0..SIZE * SIZE {
        let part = (at % SIZE + at / SIZE) as f32 / (2 * SIZE - 2) as f32;
        pixels.extend((0..3).map(|each| {
            let (first, last) = (f32::from(first[each]), f32::from(last[each]));
            (first + (last - first) * part).round() as u8
        }));
        pixels.push(255);
    }
    let mut picture = Picture { size: SIZE, pixels };
    // A little above the middle, because Stream Deck writes the label below.
    let middle = (SIZE as f32 / 2.0, SIZE as f32 * 0.40);
    match symbol.strip_prefix('"') {
        Some(text) => {
            let text = text.trim_end_matches('"');
            let size = if text.chars().count() > 2 { 96.0 } else { 118.0 };
            write(&mut picture, fonts().join("seguisb.ttf"), text, size, middle)?;
        }
        None => write(&mut picture, symbol_font(&SYMBOLS), &character(symbol), 116.0, middle)?,
    }
    Ok(picture)
}

impl Picture {
    pub fn png(&self) -> Result<Vec<u8>, String> {
        let mut bytes = Vec::new();
        let mut encoder = png::Encoder::new(&mut bytes, self.size, self.size);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().map_err(|error| error.to_string())?;
        writer.write_image_data(&self.pixels).map_err(|error| error.to_string())?;
        writer.finish().map_err(|error| error.to_string())?;
        Ok(bytes)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn windows_10_has_other_symbols() {
        assert!(symbol_font(&["missing.ttf", "segmdl2.ttf"]).ends_with("segmdl2.ttf"));
        assert!(symbol_font(&["missing.ttf"]).ends_with("segoeui.ttf"));
    }

    #[test]
    fn pictures_differ_and_are_png() {
        let (less, more) = (draw("\"-3\"", "blue").unwrap(), draw("\"+3\"", "blue").unwrap());
        assert_ne!(less.pixels, more.pixels);
        let white = |picture: &Picture| picture.pixels.chunks(4).filter(|each| **each == [255; 4]).count();
        assert!(white(&less) > 500 && white(&draw("E768", "green").unwrap()) > 500);
        assert!(white(&draw_dial("E767").unwrap()) > 200);
        assert_eq!(less.png().unwrap()[..8], *b"\x89PNG\r\n\x1a\n");
        assert!(draw("E768", "pink").is_err());
    }
}
