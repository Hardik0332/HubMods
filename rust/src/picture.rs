//! Packs parts of a picture for the pages.

use std::thread;

use jpeg_encoder::{ColorType, Encoder, SamplingFactor};

use crate::display::Size;
use crate::moves::Move;
use crate::region::{TILE, apart};

/// From this quality on, the colours of neighbours are not mixed, so coloured text stays sharp.
/// It takes a display half as long again, and in a video nobody sees it: those come mixed.
pub const FULL_COLOUR: u8 = 93;
/// Larger parts are cut into strips, which a display can unpack at the same time. Smaller ones do
/// not get faster by it: the Nest Hub said so itself.
const STRIP: u32 = 160_000;
/// Below this many pixels a thread of its own takes longer than the work.
const WORTH_A_THREAD: u32 = 40_000;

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

    /// The part of it that is inside another one.
    pub fn within(self, other: Self) -> Option<Self> {
        let both = Self {
            left: self.left.max(other.left),
            top: self.top.max(other.top),
            right: self.right.min(other.right),
            bottom: self.bottom.min(other.bottom),
        };
        (both.left < both.right && both.top < both.bottom).then_some(both)
    }

    /// The smallest part of it that holds all that is different in two pictures. None if nothing is.
    pub fn trimmed(self, old: &[u8], new: &[u8], width: u32) -> Option<Self> {
        self.trimmed_beyond(old, new, width, 0)
    }

    /// The same for colours that are more than `near` apart.
    pub fn trimmed_beyond(self, old: &[u8], new: &[u8], width: u32, near: u8) -> Option<Self> {
        let mut found: Option<Self> = None;
        for top in self.top..self.bottom {
            let row = ((top * width + self.left) * 4) as usize..((top * width + self.right) * 4) as usize;
            let (old, new) = (&old[row.clone()], &new[row]);
            if old == new || near > 0 && apart(old, new) <= near {
                continue;
            }
            let differ = |(old, new): (&[u8; 4], &[u8; 4])| old != new && (near == 0 || apart(old, new) > near);
            let mut pairs = old.as_chunks::<4>().0.iter().zip(new.as_chunks::<4>().0);
            let first = pairs.position(differ).unwrap_or(0) as u32;
            let last = first + pairs.rposition(differ).map_or(0, |at| at as u32 + 1);
            let part = Self { left: self.left + first, top, right: self.left + last + 1, bottom: top + 1 };
            found = Some(found.map_or(part, |all| all.join(part)));
        }
        found
    }

    pub fn pixels(self) -> u32 {
        (self.right - self.left) * (self.bottom - self.top)
    }

    /// In strips that are not too large, from the top.
    fn strips(self) -> impl Iterator<Item = Self> {
        let height = STRIP.div_ceil((self.right - self.left).max(1)).next_multiple_of(TILE);
        (self.top..self.bottom).step_by(height as usize).map(move |top| Self {
            top,
            bottom: (top + height).min(self.bottom),
            ..self
        })
    }
}

/// A message for the page: how many moves and how many parts. Then for each move the box and where
/// it goes, for each part its place and length, and at last all parts as JPEG. `pixels` is the whole picture, blue first, four bytes for each pixel. Each part comes
/// with its quality.
pub fn pack(pixels: &[u8], size: Size, moves: &[Move], parts: &[(Area, u8)]) -> Vec<u8> {
    let parts: Vec<_> = parts.iter().flat_map(|(area, quality)| area.strips().map(|strip| (strip, *quality))).collect();
    let packed: Vec<Vec<u8>> = thread::scope(|scope| {
        let work: Vec<_> = parts
            .iter()
            .map(|&(area, quality)| {
                let work = move || jpeg(pixels, size, area, quality);
                if area.pixels() < WORTH_A_THREAD { Err(work()) } else { Ok(scope.spawn(work)) }
            })
            .collect();
        work.into_iter()
            .map(|work| work.map_or_else(|done| done, |thread| thread.join().expect("packing works")))
            .collect()
    });
    let mut message = Vec::with_capacity(2 + packed.iter().map(|each| each.len() + 12).sum::<usize>());
    message.extend([5, moves.len() as u8, parts.len() as u8]);
    for each in moves {
        let (from, to) = (each.area, each.target());
        for number in [from.left, from.top, from.right - from.left, from.bottom - from.top, to.left, to.top] {
            message.extend((number as u16).to_le_bytes());
        }
    }
    for ((area, _), bytes) in parts.iter().zip(&packed) {
        for number in [area.left, area.top, area.right - area.left, area.bottom - area.top] {
            message.extend((number as u16).to_le_bytes());
        }
        message.extend((bytes.len() as u32).to_le_bytes());
    }
    packed.iter().for_each(|bytes| message.extend(bytes));
    message
}

fn jpeg(pixels: &[u8], (width, _): Size, area: Area, quality: u8) -> Vec<u8> {
    let (columns, rows) = (area.right - area.left, area.bottom - area.top);
    let mut part = Vec::with_capacity((columns * rows * 4) as usize);
    for row in area.top..area.bottom {
        let start = ((row * width + area.left) * 4) as usize;
        part.extend_from_slice(&pixels[start..][..(columns * 4) as usize]);
    }
    let mut bytes = Vec::with_capacity(16 * 1024);
    let mut encoder = Encoder::new(&mut bytes, quality);
    encoder.set_sampling_factor(if quality >= FULL_COLOUR { SamplingFactor::F_1_1 } else { SamplingFactor::F_2_2 });
    encoder
        .encode(&part, columns as u16, rows as u16, ColorType::Bgra)
        .expect("a picture that fits the sides can always be packed into memory");
    bytes
}

#[cfg(test)]
mod tests {
    use super::*;

    const SIZE: Size = (1000, 600);

    fn number(bytes: &[u8]) -> usize {
        bytes.iter().rev().fold(0, |sum, each| sum << 8 | usize::from(*each))
    }

    #[test]
    fn packs_parts_with_their_place_and_colours() {
        let mut pixels = vec![0; (SIZE.0 * SIZE.1 * 4) as usize];
        pixels.as_chunks_mut().0.fill([30, 80, 220, 0]); // blue, green, red
        let small = Area { left: 32, top: 64, right: 64, bottom: 96 };
        let shift = Move { area: small, right: -10, down: 300 };
        let message = pack(&pixels, SIZE, &[shift], &[(small, FULL_COLOUR), (Area::whole(SIZE), 50)]);
        assert_eq!([3, 5, 7, 9, 11, 13].map(|at| number(&message[at..at + 2])), [32, 64, 32, 32, 22, 364]);
        // The large one in strips of whole tiles.
        assert_eq!(message[..3], [5, 1, 5]);
        let mut at = 15 + 5 * 12;
        for (part, wanted) in
            [[32, 64, 32, 32], [0, 0, 1000, 160], [0, 160, 1000, 160], [0, 320, 1000, 160], [0, 480, 1000, 120]]
                .into_iter()
                .enumerate()
        {
            let head = &message[15 + part * 12..][..12];
            assert_eq!([0, 2, 4, 6].map(|each| number(&head[each..each + 2])), wanted);
            let length = number(&head[8..]);
            let mut decoder = jpeg_decoder::Decoder::new(&message[at..at + length]);
            let seen = decoder.decode().unwrap();
            assert_eq!(seen.len(), wanted[2] * wanted[3] * 3);
            for (seen, painted) in seen[..3].iter().zip([220_u8, 80, 30]) {
                assert!(seen.abs_diff(painted) < 6, "{seen} instead of {painted}");
            }
            at += length;
        }
        assert_eq!(at, message.len());
    }

    #[test]
    fn trimmed_to_what_is_different() {
        let old = vec![9; (SIZE.0 * SIZE.1 * 4) as usize];
        let area = Area { left: 32, top: 64, right: 96, bottom: 128 };
        let paint = |places: &[(u32, u32)]| {
            let mut new = old.clone();
            places.iter().for_each(|(x, y)| new[((y * SIZE.0 + x) * 4) as usize] = 200);
            area.trimmed(&old, &new, SIZE.0)
        };
        assert_eq!(paint(&[]), None);
        assert_eq!(paint(&[(31, 70), (96, 70), (40, 63), (40, 128)]), None); // all just outside
        assert_eq!(paint(&[(50, 70)]), Some(Area { left: 50, top: 70, right: 51, bottom: 71 }));
        assert_eq!(paint(&[(60, 80), (40, 100), (70, 80)]), Some(Area { left: 40, top: 80, right: 71, bottom: 101 }));
        assert_eq!(paint(&[(32, 64), (95, 127)]), Some(area));
        // Small differences can be left out.
        let mut new = old.clone();
        (new[((70 * SIZE.0 + 40) * 4) as usize], new[((90 * SIZE.0 + 60) * 4) as usize]) = (9 + 8, 9 + 9);
        assert_eq!(area.trimmed_beyond(&old, &new, SIZE.0, 8), Some(Area { left: 60, top: 90, right: 61, bottom: 91 }));
        assert_eq!(area.trimmed_beyond(&old, &new, SIZE.0, 9), None);
    }
}
