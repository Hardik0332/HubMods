//! Which parts of a picture changed, in tiles.
//!
//! One box around everything that changed is often most of the screen: a clock in one corner and
//! a pointer in another are enough. Tiles keep them apart.

use crate::display::Size;
use crate::moves::Move;
use crate::picture::Area;

/// Tiles hold whole JPEG blocks, so parts of a picture fit together without traces.
pub const TILE: u32 = 32;
/// More parts than this cost more than they save.
const MOST_PARTS: usize = 24;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Region {
    size: Size,
    columns: usize,
    tiles: Vec<bool>,
}

/// The largest difference of two colours.
pub fn apart(before: &[u8], now: &[u8]) -> u8 {
    before.iter().zip(now).fold(0, |most, (old, new)| most.max(old.abs_diff(*new)))
}

impl Region {
    pub fn none(size: Size) -> Self {
        let (columns, rows) = (size.0.div_ceil(TILE) as usize, size.1.div_ceil(TILE) as usize);
        Self { size, columns, tiles: vec![false; columns * rows] }
    }

    pub fn whole(size: Size) -> Self {
        let mut region = Self::none(size);
        region.tiles.fill(true);
        region
    }

    /// The tiles in which two pictures of the same size differ. Four bytes for each pixel.
    pub fn difference(before: &[u8], now: &[u8], size: Size) -> Self {
        let mut region = Self::none(size);
        let line = size.0 as usize * 4;
        let band = line * TILE as usize;
        for (row, (old, new)) in before.chunks(band).zip(now.chunks(band)).enumerate() {
            if old == new {
                continue;
            }
            let tiles = &mut region.tiles[row * region.columns..][..region.columns];
            for (old, new) in old.chunks_exact(line).zip(new.chunks_exact(line)) {
                if old == new {
                    continue;
                }
                let width = TILE as usize * 4;
                for (tile, (old, new)) in tiles.iter_mut().zip(old.chunks(width).zip(new.chunks(width))) {
                    *tile = *tile || old != new;
                }
            }
        }
        region
    }

    /// The tiles in which a colour is more than `near` apart.
    pub fn beyond(before: &[u8], now: &[u8], size: Size, near: u8) -> Self {
        let mut region = Self::difference(before, now, size);
        for number in region.numbers().collect::<Vec<_>>() {
            let (left, top) = ((number % region.columns) as u32 * TILE, (number / region.columns) as u32 * TILE);
            let columns = TILE.min(size.0 - left);
            region.tiles[number] = (top..(top + TILE).min(size.1)).any(|row| {
                let row = ((row * size.0 + left) * 4) as usize..((row * size.0 + left + columns) * 4) as usize;
                apart(&before[row.clone()], &now[row]) > near
            });
        }
        region
    }

    pub fn is_empty(&self) -> bool {
        !self.tiles.contains(&true)
    }

    pub fn add(&mut self, other: &Self) {
        self.tiles.iter_mut().zip(&other.tiles).for_each(|(mine, other)| *mine |= other);
    }

    pub fn remove(&mut self, other: &Self) {
        self.tiles.iter_mut().zip(&other.tiles).for_each(|(mine, other)| *mine &= !other);
    }

    /// The tiles that any part of this area is in.
    fn touched(&self, area: Area) -> impl Iterator<Item = usize> + use<> {
        let columns = self.columns;
        let across = (area.left / TILE) as usize..area.right.div_ceil(TILE) as usize;
        ((area.top / TILE) as usize..area.bottom.div_ceil(TILE) as usize)
            .flat_map(move |row| across.clone().map(move |column| row * columns + column))
    }

    /// The tiles that any part of an area is in.
    pub fn of(size: Size, area: Area) -> Self {
        let mut region = Self::none(size);
        region.touched(area).collect::<Vec<_>>().into_iter().for_each(|tile| region.tiles[tile] = true);
        region
    }

    /// Follows a part of the picture that moved.
    pub fn follow(&mut self, way: &Move) {
        let (from, to) = (way.area, way.target());
        let box_of = |number: usize| {
            let (left, top) = ((number % self.columns) as u32 * TILE, (number / self.columns) as u32 * TILE);
            Area { left, top, right: (left + TILE).min(self.size.0), bottom: (top + TILE).min(self.size.1) }
        };
        let arrive: Vec<usize> = self
            .touched(from)
            .filter(|number| self.tiles[*number])
            .filter_map(|number| box_of(number).within(from))
            .flat_map(|part| self.touched(Move { area: part, ..*way }.target()))
            .collect();
        for number in self.touched(to).collect::<Vec<_>>() {
            // What is only partly covered keeps what it had.
            if box_of(number).within(to) == Some(box_of(number)) {
                self.tiles[number] = false;
            }
        }
        arrive.into_iter().for_each(|number| self.tiles[number] = true);
    }

    /// How much of the picture it is, from 0 to 1.
    pub fn share(&self) -> f32 {
        self.tiles.iter().filter(|tile| **tile).count() as f32 / self.tiles.len().max(1) as f32
    }

    pub fn has(&self, tile: usize) -> bool {
        self.tiles[tile]
    }

    /// The numbers of its tiles, from the top left.
    pub fn numbers(&self) -> impl Iterator<Item = usize> {
        self.tiles.iter().enumerate().filter(|(_, tile)| **tile).map(|(number, _)| number)
    }

    /// Takes out the first tiles that `fit`, but not more than this share of the picture.
    pub fn take(&mut self, share: f32, fit: impl Fn(usize) -> bool) -> Self {
        let mut taken = Self::none(self.size);
        let mut left = (self.tiles.len() as f32 * share).ceil() as usize;
        for number in 0..self.tiles.len() {
            if left > 0 && self.tiles[number] && fit(number) {
                (taken.tiles[number], self.tiles[number]) = (true, false);
                left -= 1;
            }
        }
        taken
    }

    /// Boxes that cover it, without overlapping.
    pub fn areas(&self) -> Vec<Area> {
        let mut done: Vec<Area> = Vec::new();
        let mut open: Vec<Area> = Vec::new();
        for (row, tiles) in (0..).zip(self.tiles.chunks(self.columns.max(1))) {
            let (top, bottom) = (row * TILE, ((row + 1) * TILE).min(self.size.1));
            let mut next = Vec::new();
            for (left, right) in runs(tiles) {
                let (left, right) = (left as u32 * TILE, (right as u32 * TILE).min(self.size.0));
                // A box of the same width right above grows downwards.
                let above = open.iter().position(|area| (area.left, area.right) == (left, right));
                let area =
                    above.map_or(Area { left, top, right, bottom }, |at| Area { bottom, ..open.swap_remove(at) });
                next.push(area);
            }
            done.append(&mut open);
            open = next;
        }
        done.append(&mut open);
        if done.len() > MOST_PARTS {
            return done.into_iter().reduce(Area::join).into_iter().collect();
        }
        done
    }
}

/// Where tiles begin and end in a row. A single gap is not worth another box.
fn runs(tiles: &[bool]) -> Vec<(usize, usize)> {
    let mut runs: Vec<(usize, usize)> = Vec::new();
    for (at, _) in tiles.iter().enumerate().filter(|(_, tile)| **tile) {
        match runs.last_mut() {
            Some((_, end)) if at <= *end + 1 => *end = at + 1,
            _ => runs.push((at, at + 1)),
        }
    }
    runs
}

#[cfg(test)]
mod tests {
    use super::*;

    const SIZE: Size = (300, 100); // the last tiles are cut off

    fn area(left: u32, top: u32, right: u32, bottom: u32) -> Area {
        Area { left, top, right, bottom }
    }

    fn painted(areas: &[Area]) -> Vec<u8> {
        let mut pixels = vec![0; (SIZE.0 * SIZE.1 * 4) as usize];
        for each in areas {
            for row in each.top..each.bottom {
                let start = ((row * SIZE.0 + each.left) * 4) as usize;
                pixels[start..start + ((each.right - each.left) * 4) as usize].fill(200);
            }
        }
        pixels
    }

    fn changed(areas: &[Area]) -> Region {
        Region::difference(&painted(&[]), &painted(areas), SIZE)
    }

    #[test]
    fn keeps_changes_apart() {
        assert!(changed(&[]).is_empty());
        let corners = changed(&[area(0, 0, 1, 1), area(299, 99, 300, 100)]);
        assert_eq!(corners.areas(), [area(0, 0, 32, 32), area(288, 96, 300, 100)]);
        assert!((corners.share() - 2.0 / 40.0).abs() < 0.001);
        // One box where they belong together, also over a small gap.
        assert_eq!(changed(&[area(40, 10, 60, 90)]).areas(), [area(32, 0, 64, 96)]);
        assert_eq!(changed(&[area(0, 0, 10, 10), area(70, 0, 80, 10)]).areas(), [area(0, 0, 96, 32)]);
        assert_eq!(Region::whole(SIZE).areas(), [Area::whole(SIZE)]);
    }

    #[test]
    fn boxes_cover_every_tile_once() {
        let mut region = Region::none((640, 480));
        for number in (0..region.tiles.len()).filter(|number| number * 7 % 11 < 4) {
            region.tiles[number] = true;
        }
        let areas = region.areas();
        for number in region.numbers() {
            let (x, y) = (number % region.columns, number / region.columns);
            let (x, y) = (x as u32 * TILE, y as u32 * TILE);
            let hits = areas.iter().filter(|area| area.left <= x && x < area.right && area.top <= y && y < area.bottom);
            assert_eq!(hits.count(), 1, "{x} {y}");
        }
        assert!(areas.len() <= MOST_PARTS);
    }

    #[test]
    fn follows_what_moved() {
        let size = (320, 320);
        let mut region = Region::none(size);
        region.tiles[5 * 10 + 2] = true; // the tile at 64, 160
        let up = Move { area: Area { left: 0, top: 96, right: 320, bottom: 320 }, right: 0, down: -40 };
        region.follow(&up);
        // It lies across two now, and its old place got something sharp.
        assert_eq!(region.numbers().collect::<Vec<_>>(), [32, 42]);
    }

    #[test]
    fn adds_removes_and_takes() {
        let mut region = Region::whole(SIZE);
        let first = region.take(0.25, |number| number >= 5);
        assert_eq!(first.numbers().collect::<Vec<_>>(), (5..15).collect::<Vec<_>>());
        assert_eq!(region.numbers().count(), 30);
        region.add(&first);
        assert_eq!(region, Region::whole(SIZE));
        region.remove(&first);
        assert!(!region.tiles[5] && region.tiles[4]);
    }
}
