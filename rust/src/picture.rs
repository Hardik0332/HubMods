//! Compares pictures and packs what changed.

use jpeg_encoder::{ColorType, Encoder, SamplingFactor};

use crate::display::Size;

/// JPEG packs squares of this size.
const BLOCK: u32 = 16;
/// From this quality on, the colours of neighbours are not mixed, so coloured text stays sharp.
const FULL_COLOUR: u8 = 80;

/// A part of a picture: left and top are inside, right and bottom are not.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Area {
    pub left: u32,
    pub top: u32,
    pub right: u32,
    pub bottom: u32,
}

impl Area {
    pub fn whole((width, height): Size) -> Self {
        Self { left: 0, top: 0, right: width, bottom: height }
    }

    /// The smallest area around both.
    pub fn join(self, other: Self) -> Self {
        Self {
            left: self.left.min(other.left),
            top: self.top.min(other.top),
            right: self.right.max(other.right),
            bottom: self.bottom.max(other.bottom),
        }
    }

    /// With a margin, so that it covers whole blocks. Otherwise its edges leave traces.
    pub fn whole_blocks(self, (width, height): Size) -> Self {
        let low = |at: u32| at.saturating_sub(BLOCK / 2) / BLOCK * BLOCK;
        let high = |at: u32, end: u32| (at + BLOCK / 2).next_multiple_of(BLOCK).min(end);
        Self {
            left: low(self.left),
            top: low(self.top),
            right: high(self.right, width),
            bottom: high(self.bottom, height),
        }
    }
}

fn pixels(bytes: &[u8]) -> std::slice::Iter<'_, [u8; 4]> {
    bytes.as_chunks().0.iter()
}

/// Where two pictures of the same size differ. Four bytes for each pixel.
pub fn difference(before: &[u8], now: &[u8], (width, _): Size) -> Option<Area> {
    let line = width as usize * 4;
    let (old, new) = (before.chunks_exact(line), now.chunks_exact(line));
    let rows: Vec<bool> = old.zip(new).map(|(a, b)| a != b).collect();
    let top = rows.iter().position(|&differs| differs)?;
    let bottom = rows.iter().rposition(|&differs| differs)? + 1;
    let (mut left, mut right) = (line, 0);
    for row in (top..bottom).filter(|&row| rows[row]) {
        let (a, b) = (&before[row * line..][..line], &now[row * line..][..line]);
        // Only what lies outside the columns found so far can make the area larger.
        if let Some(at) = pixels(&a[..left]).zip(pixels(&b[..left])).position(|(a, b)| a != b) {
            left = at * 4;
        }
        if let Some(at) = pixels(&a[right..]).zip(pixels(&b[right..])).rposition(|(a, b)| a != b) {
            right += (at + 1) * 4;
        }
    }
    Some(Area { left: left as u32 / 4, top: top as u32, right: right as u32 / 4, bottom: bottom as u32 })
}

/// A message for the page: a head that says where it belongs, and the picture as JPEG.
/// `pixels` is the whole picture, blue first, four bytes for each pixel.
pub fn pack(pixels: &[u8], (width, _): Size, area: Area, quality: u8) -> Vec<u8> {
    let (columns, rows) = (area.right - area.left, area.bottom - area.top);
    let mut part = Vec::with_capacity((columns * rows * 4) as usize);
    for row in area.top..area.bottom {
        let start = ((row * width + area.left) * 4) as usize;
        part.extend_from_slice(&pixels[start..][..(columns * 4) as usize]);
    }
    let mut message = Vec::with_capacity(64 * 1024);
    message.extend([3, 0]);
    for number in [area.left, area.top, columns, rows] {
        message.extend((number as u16).to_le_bytes());
    }
    let mut encoder = Encoder::new(&mut message, quality);
    encoder.set_sampling_factor(if quality >= FULL_COLOUR { SamplingFactor::F_1_1 } else { SamplingFactor::F_2_2 });
    encoder
        .encode(&part, columns as u16, rows as u16, ColorType::Bgra)
        .expect("a picture that fits the sides can always be packed into memory");
    message
}

#[cfg(test)]
mod tests {
    use super::*;

    const SIZE: Size = (100, 60);

    fn paint(pixels: &mut [u8], area: Area, colour: [u8; 3]) {
        for row in area.top..area.bottom {
            for column in area.left..area.right {
                pixels[((row * SIZE.0 + column) * 4) as usize..][..3].copy_from_slice(&colour);
            }
        }
    }

    fn area(left: u32, top: u32, right: u32, bottom: u32) -> Area {
        Area { left, top, right, bottom }
    }

    #[test]
    fn finds_what_changed() {
        let before = vec![0; 100 * 60 * 4];
        let mut now = before.clone();
        assert_eq!(difference(&before, &now, SIZE), None);
        for (painted, wanted) in [
            (area(40, 20, 41, 21), area(40, 20, 41, 21)),
            (area(70, 5, 80, 9), area(40, 5, 80, 21)),
            (area(0, 59, 100, 60), area(0, 5, 100, 60)),
        ] {
            paint(&mut now, painted, [1, 0, 0]);
            assert_eq!(difference(&before, &now, SIZE), Some(wanted));
        }
    }

    #[test]
    fn covers_whole_blocks() {
        assert_eq!(area(0, 0, 5, 5).whole_blocks((1000, 500)), area(0, 0, 16, 16));
        assert_eq!(area(100, 50, 999, 499).whole_blocks((1000, 500)), area(80, 32, 1000, 500));
        assert_eq!(area(5, 9, 6, 10).join(area(1, 12, 3, 14)), area(1, 9, 6, 14));
    }

    #[test]
    fn packs_a_part_with_its_place_and_colours() {
        let mut pixels = vec![0; 100 * 60 * 4];
        let part = area(16, 32, 48, 48);
        paint(&mut pixels, part, [30, 80, 220]); // blue, green, red
        for quality in [50, 92] {
            let message = pack(&pixels, SIZE, part, quality);
            assert_eq!(message[..10], [3, 0, 16, 0, 32, 0, 32, 0, 16, 0]);
            let mut decoder = jpeg_decoder::Decoder::new(&message[10..]);
            let seen = decoder.decode().unwrap();
            assert_eq!(seen.len(), 32 * 16 * 3);
            for (seen, painted) in seen[..3].iter().zip([220_u8, 80, 30]) {
                assert!(seen.abs_diff(painted) < 6, "{seen} instead of {painted}");
            }
        }
    }
}
