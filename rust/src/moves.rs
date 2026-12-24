//! Recognises parts of a picture that only moved: a page that was scrolled, a window that was
//! dragged. A display can move them itself, which costs it nothing and keeps them sharp.
//!
//! A move does not have to be exact. Whatever is wrong afterwards is found by comparing again.

use std::collections::HashMap;

use crate::display::Size;
use crate::picture::Area;

/// Columns are looked at in strips of this width, because a page rarely scrolls all across.
const STRIP: u32 = 64;
const NARROWEST: u32 = 8;
/// So many rows have to agree on the way they moved.
const VOTES: usize = 12;
/// So many rows in between may be different, such as a line that is marked.
const GAP: usize = 24;
const MOST_BOXES: usize = 12;

/// `area` is where it was. It moved by this many pixels to the right and down.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Move {
    pub area: Area,
    pub right: i32,
    pub down: i32,
}

impl Move {
    /// Where it is now.
    pub fn target(&self) -> Area {
        let place = |at: u32, by: i32| at.checked_add_signed(by).expect("moves stay inside the picture");
        Area {
            left: place(self.area.left, self.right),
            top: place(self.area.top, self.down),
            right: place(self.area.right, self.right),
            bottom: place(self.area.bottom, self.down),
        }
    }

    /// Of a box that may reach over the edges. Nothing if nothing is left of it.
    pub fn inside(from: [i32; 4], right: i32, down: i32, (width, height): Size) -> Option<Self> {
        let (width, height) = (width as i32, height as i32);
        let [left, top, end, bottom] = from;
        let area = Area {
            left: left.max(0).max(-right) as u32,
            top: top.max(0).max(-down) as u32,
            right: end.min(width).min(width - right).max(0) as u32,
            bottom: bottom.min(height).min(height - down).max(0) as u32,
        };
        ((right, down) != (0, 0) && area.left < area.right && area.top < area.bottom).then_some(Self {
            area,
            right,
            down,
        })
    }

    /// Does it to a picture, the way the display does.
    pub fn apply(&self, pixels: &mut [u8], (width, _): Size) {
        let (from, to) = (self.area, self.target());
        let length = ((from.right - from.left) * 4) as usize;
        let start = |area: Area, row: u32| (((area.top + row) * width + area.left) * 4) as usize;
        let rows = from.bottom - from.top;
        let mut copy = |row: u32| pixels.copy_within(start(from, row)..start(from, row) + length, start(to, row));
        // From the side it moves to, or it would copy what it has just written.
        if self.down > 0 { (0..rows).rev().for_each(&mut copy) } else { (0..rows).for_each(copy) }
    }
}

/// How a window was dragged, if its content is found again at one of the places it was at lately.
/// The last place is not always the one in the picture: Windows moves first and paints then.
pub fn dragged(before: &[u8], now: &[u8], size: Size, places: &[[i32; 4]]) -> Option<Move> {
    let ways = places.iter().flat_map(|from| places.iter().map(move |to| (*from, to[0] - from[0], to[1] - from[1])));
    let moves = ways.filter_map(|(from, right, down)| Move::inside(from, right, down, size));
    let best = moves.map(|each| (each, likeness(before, now, size, &each))).max_by(|a, b| a.1.total_cmp(&b.1))?;
    (best.1 > 0.6).then_some(best.0)
}

/// From 0 to 1, how much of some samples is the same after the move. Plain ones do not count.
fn likeness(before: &[u8], now: &[u8], (width, _): Size, each: &Move) -> f32 {
    const ACROSS: u32 = 14;
    const DOWN: u32 = 18;
    let (from, to) = (each.area, each.target());
    let (columns, rows) = (from.right - from.left, from.bottom - from.top);
    if columns < 100 || rows < 60 {
        return 0.0; // too small to be worth it
    }
    let sample = |pixels: &[u8], left: u32, top: u32| sign(&pixels[((top * width + left) * 4) as usize..][..64]);
    let (mut same, mut all) = (0, 0);
    for (row, column) in (0..DOWN).flat_map(|row| (0..ACROSS).map(move |column| (row, column))) {
        let (x, y) = ((columns - 16) * column / ACROSS, (rows - 1) * row / DOWN);
        let (old, new) = (sample(before, from.left + x, from.top + y), sample(now, to.left + x, to.top + y));
        if old.is_some() || new.is_some() {
            all += 1;
            same += u32::from(old == new);
        }
    }
    if all < 8 { 0.0 } else { same as f32 / all as f32 }
}

/// A number for the pixels of a row. None for a row in one colour, which looks the same everywhere.
fn sign(row: &[u8]) -> Option<u64> {
    let (pixels, _) = row.as_chunks::<8>();
    let first = u64::from_le_bytes(pixels[0]);
    let mut sum = 0xCBF2_9CE4_8422_2325_u64;
    let mut plain = true;
    for two in pixels {
        let two = u64::from_le_bytes(*two) & 0x00FF_FFFF_00FF_FFFF;
        plain &= two == first & 0x00FF_FFFF_00FF_FFFF;
        sum = (sum ^ two).wrapping_mul(0x0000_0100_0000_01B3).rotate_left(23);
    }
    (!plain).then_some(sum)
}

/// How a page was scrolled up or down within `changed`, if it was. Several boxes, which leave out
/// what stands still in it, such as a fixed header. They have to be moved in this order.
pub fn scrolled(before: &[u8], now: &[u8], size: Size, changed: Area) -> Vec<Move> {
    let signs = |pixels: &[u8], left: u32, right: u32| -> Vec<Option<u64>> {
        let row = |row: u32| ((row * size.0 + left) * 4) as usize..((row * size.0 + right) * 4) as usize;
        (changed.top..changed.bottom).map(|at| sign(&pixels[row(at)])).collect()
    };
    // The first and the last strip may be narrower.
    let strips: Vec<_> = (changed.left / STRIP * STRIP..changed.right)
        .step_by(STRIP as usize)
        .map(|left| (left.max(changed.left), (left + STRIP).min(changed.right)))
        .filter(|(left, right)| right - left >= NARROWEST)
        .map(|(left, right)| (left, right, signs(before, left, right), signs(now, left, right)))
        .collect();
    // Each strip says how far it moved, if it can tell.
    let mut votes: HashMap<i32, usize> = HashMap::new();
    for way in strips.iter().filter_map(|(_, _, before, now)| way(before, now)) {
        *votes.entry(way).or_default() += 1;
    }
    let Some((&down, _)) = votes.iter().max_by_key(|(way, count)| (**count, -way.abs())) else { return vec![] };

    let mut boxes: Vec<[i32; 4]> = Vec::new();
    for (left, right, before, now) in &strips {
        for (top, bottom) in moved_rows(before, now, down) {
            let (left, right) = (*left as i32, *right as i32);
            let (top, bottom) = (changed.top as i32 + top, changed.top as i32 + bottom);
            match boxes.iter_mut().find(|each| each[2] == left && (each[1], each[3]) == (top, bottom)) {
                Some(beside) => beside[2] = right,
                None => boxes.push([left, top, right, bottom]),
            }
        }
    }
    if boxes.len() > MOST_BOXES {
        let around = |a: [i32; 4], b: [i32; 4]| [a[0].min(b[0]), a[1].min(b[1]), a[2].max(b[2]), a[3].max(b[3])];
        boxes = boxes.into_iter().reduce(around).into_iter().collect();
    }
    // None may cover the start of a later one.
    boxes.sort_by_key(|each| if down < 0 { each[1] } else { -each[1] });
    let from = |to: [i32; 4]| [to[0], to[1] - down, to[2], to[3] - down];
    boxes.into_iter().filter_map(|each| Move::inside(from(each), 0, down, size)).collect()
}

/// How a page slid sideways within `changed`, if it did. The colours need not be the same after
/// that: a panel glows through its cards, and the glow stands still. So only edges are compared,
/// and whoever moves it has to look at what is wrong then.
pub fn slid(before: &[u8], now: &[u8], size: Size, changed: Area) -> Option<Move> {
    const BANDS: u32 = 12;
    const EACH_ROW: usize = 3; // rows look much like the ones beside them
    let (columns, rows) = (changed.right - changed.left, changed.bottom - changed.top);
    if columns < 200 || rows < 60 {
        return None;
    }
    // For each band and column, how much the green differs from the next column's.
    let edges = |pixels: &[u8]| -> Vec<Vec<u16>> {
        let band = |band: u32| {
            let mut sums = vec![0_u16; columns as usize - 1];
            for row in (changed.top + rows * band / BANDS..changed.top + rows * (band + 1) / BANDS).step_by(EACH_ROW) {
                let start = ((row * size.0 + changed.left) * 4) as usize;
                let row = pixels[start..][..columns as usize * 4].as_chunks::<4>().0;
                for (sum, two) in sums.iter_mut().zip(row.windows(2)) {
                    *sum += u16::from(two[0][1].abs_diff(two[1][1]));
                }
            }
            sums
        };
        (0..BANDS).map(band).collect()
    };
    let (old, new) = (edges(before), edges(now));
    let wrong = |right: i32| {
        let (from, to) = ((-right).max(0) as usize, right.max(0) as usize);
        let pairs = old.iter().zip(&new).map(|(old, new)| {
            old[from..].iter().zip(&new[to..]).map(|(old, new)| u32::from(old.abs_diff(*new))).sum::<u32>()
        });
        pairs.sum::<u32>() as f32 / (columns - right.unsigned_abs()) as f32
    };
    let most = columns as i32 * 3 / 4;
    let ways = (-most..=most).filter(|right| *right != 0).map(|right| (right, wrong(right)));
    let (right, least) = ways.min_by(|a, b| a.1.total_cmp(&b.1))?;
    let (left, end) = (changed.left as i32, changed.right as i32);
    let from = [left.max(left - right), changed.top as i32, end.min(end - right), changed.bottom as i32];
    (least < wrong(0) / 2.0).then(|| Move::inside(from, right, 0, size)).flatten()
}

/// The rows of a strip that hold what was `down` rows further up before.
fn moved_rows(before: &[Option<u64>], now: &[Option<u64>], down: i32) -> Vec<(i32, i32)> {
    let old = |row: usize| row.checked_add_signed(-down as isize).and_then(|old| before.get(old));
    // Empty rows tell nothing, but they belong to what is around them.
    let empty = |row: usize| now[row].is_none() && old(row) == Some(&None);
    let mut found: Vec<(usize, usize)> = Vec::new();
    let mut open: Option<(usize, usize)> = None; // the first and the last row that fit
    let mut wrong = 0; // rows since then that do not
    for row in 0..now.len() {
        let fits = now[row].is_some() && old(row) == Some(&now[row]);
        // Something that is where it was before does not belong to the page.
        let stands = !fits && now[row].is_some() && now[row] == before[row];
        if fits {
            open = Some((open.map_or(row, |(first, _)| first), row));
            wrong = 0;
        } else if !empty(row) {
            wrong += 1;
            if stands || wrong > GAP {
                found.extend(open.take());
            }
        }
    }
    found.extend(open);
    let mut done: Vec<(i32, i32)> = Vec::new();
    for (first, last) in found {
        let above = done.last().map_or(0, |(_, end)| *end as usize);
        let first = (above..first).rev().take_while(|row| empty(*row)).last().unwrap_or(first);
        let last = (last + 1..now.len()).take_while(|row| empty(*row)).last().unwrap_or(last);
        if last + 1 - first >= VOTES {
            done.push((first as i32, last as i32 + 1));
        }
    }
    done
}

/// How far most rows moved down, from their signs.
fn way(before: &[Option<u64>], now: &[Option<u64>]) -> Option<i32> {
    // Single rows of large letters look alike, so four are taken together.
    let together = |four: &[Option<u64>]| {
        let known = four.iter().any(Option::is_some);
        let sum = four
            .iter()
            .fold(7_u64, |sum, each| (sum ^ each.unwrap_or(1)).wrapping_mul(0x0000_0100_0000_01B3).rotate_left(29));
        known.then_some(sum)
    };
    let mut places: HashMap<u64, Option<usize>> = HashMap::new();
    for (row, sign) in before.windows(4).map(together).enumerate() {
        if let Some(sign) = sign {
            places.entry(sign).and_modify(|place| *place = None).or_insert(Some(row)); // twice tells nothing
        }
    }
    let mut votes: HashMap<i32, usize> = HashMap::new();
    for (row, sign) in now.windows(4).map(together).enumerate() {
        if let Some(Some(Some(old))) = sign.map(|sign| places.get(&sign)) {
            *votes.entry(row as i32 - *old as i32).or_default() += 1;
        }
    }
    let (way, count) = votes.into_iter().max_by_key(|(way, count)| (*count, -way.abs()))?;
    (way != 0 && count >= VOTES).then_some(way)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::region::Region;
    use crate::secrets::below;

    const SIZE: Size = (640, 480);

    /// A page of made-up text: rows of letters with gaps between them, `from` pixels down.
    fn write(pixels: &mut [u8], page: &[u8], area: Area, from: u32) {
        for row in area.top..area.bottom {
            for column in area.left..area.right {
                let (x, y) = (column - area.left, row - area.top + from);
                let ink = y % 20 < 13 && page[((y * 700 + x) % page.len() as u32) as usize] > 128;
                let colour = if ink { 30 } else { 250 };
                pixels[((row * SIZE.0 + column) * 4) as usize..][..4].fill(colour);
            }
        }
    }

    fn page() -> Vec<u8> {
        (0..700 * 1500).map(|_| below(256) as u8).collect()
    }

    fn bounds(before: &[u8], now: &[u8]) -> Area {
        Region::difference(before, now, SIZE).areas().into_iter().reduce(Area::join).unwrap()
    }

    #[test]
    fn finds_how_a_page_was_scrolled() {
        let page = page();
        let area = Area { left: 90, top: 70, right: 600, bottom: 460 };
        let mut before = vec![90; (SIZE.0 * SIZE.1 * 4) as usize];
        write(&mut before, &page, area, 500);
        for down in [-120_i32, -40, -7, 3, 53, 240] {
            let mut now = before.clone();
            write(&mut now, &page, area, 500_u32.checked_add_signed(-down).unwrap());
            // A scroll bar that goes the other way.
            for row in 100..160 {
                before[((row * SIZE.0 + 590) * 4) as usize..][..32].fill(120);
                now[(((row - 20) * SIZE.0 + 590) * 4) as usize..][..32].fill(120);
            }
            let found = scrolled(&before, &now, SIZE, bounds(&before, &now));
            assert!(
                !found.is_empty() && found.iter().all(|each| (each.right, each.down) == (0, down)),
                "{down}: {found:?}"
            );
            let mut moved = before.clone();
            found.iter().for_each(|each| each.apply(&mut moved, SIZE));
            let (all, left) = (Region::difference(&before, &now, SIZE), Region::difference(&moved, &now, SIZE));
            // What is new has to be sent, a little at the sides, and the bar.
            let new = down.unsigned_abs() as f32 / 390.0;
            assert!(left.share() < all.share() * (new + 0.45), "{down}: {} of {}", left.share(), all.share());
        }
    }

    #[test]
    fn finds_how_far_a_panel_slid() {
        let page = page();
        // Cards with letters, which a glow behind them shines through. It stands still.
        let paint = |from: i32| {
            let mut pixels = vec![0; (SIZE.0 * SIZE.1 * 4) as usize];
            for (at, pixel) in pixels.as_chunks_mut::<4>().0.iter_mut().enumerate() {
                let (x, y) = (at as u32 % SIZE.0, at as u32 / SIZE.0);
                let across = (x as i32 + from) as u32;
                let card = across % 210 > 12 && y % 120 > 10;
                let ink = card && y % 24 < 12 && page[((y / 2 * 700 + across / 3) % page.len() as u32) as usize] > 170;
                let glow = (x / 16 + y / 20) as u8;
                pixel[..3].fill(if ink { 220 } else { glow + 25 * u8::from(card) });
            }
            pixels
        };
        let before = paint(5000);
        for right in [-300, -41, -2, 3, 38, 250] {
            let now = paint(5000 - right);
            let way = slid(&before, &now, SIZE, Area::whole(SIZE)).unwrap();
            assert_eq!((way.right, way.down), (right, 0));
            let mut moved = before.clone();
            way.apply(&mut moved, SIZE);
            let left = Region::beyond(&moved, &now, SIZE, 20).share();
            assert!(left < (right.unsigned_abs() + 32) as f32 / SIZE.0 as f32 + 0.01, "{right}: {left}");
        }
        assert_eq!(slid(&before, &before, SIZE, Area::whole(SIZE)), None);
        let mut other = vec![90; before.len()];
        write(&mut other, &page, Area::whole(SIZE), 300);
        assert_eq!(slid(&before, &other, SIZE, Area::whole(SIZE)), None);
        assert_eq!(slid(&before, &vec![7; before.len()], SIZE, Area::whole(SIZE)), None);
    }

    #[test]
    fn leaves_out_what_stands_still() {
        let page = page();
        let all = Area { left: 0, top: 0, right: 640, bottom: 480 };
        let header = Area { left: 0, top: 0, right: 640, bottom: 60 };
        let note = Area { left: 256, top: 200, right: 512, bottom: 340 };
        for down in [-31, 44] {
            let mut pictures = [500, 500_u32.checked_add_signed(-down).unwrap()].map(|from| {
                let mut pixels = vec![90; (SIZE.0 * SIZE.1 * 4) as usize];
                write(&mut pixels, &page, all, from);
                write(&mut pixels, &page, header, 40);
                write(&mut pixels, &page, note, 900);
                pixels
            });
            let [before, now] = &mut pictures;
            let found = scrolled(before, now, SIZE, bounds(before, now));
            assert!(found.len() > 1);
            found.iter().for_each(|each| each.apply(before, SIZE));
            // Only a strip at the edge, and what came out from under the note.
            let left = Region::difference(before, now, SIZE).share();
            assert!(left < 0.3, "{down}: {left}");
        }
    }

    #[test]
    fn finds_how_a_window_was_dragged() {
        let page = page();
        let desk = vec![90; (SIZE.0 * SIZE.1 * 4) as usize];
        let at = |left: u32, top: u32| Area { left, top, right: left + 300, bottom: top + 200 };
        let (mut before, mut now) = (desk.clone(), desk);
        write(&mut before, &page, at(50, 60), 0);
        write(&mut now, &page, at(93, 41), 0);
        let place = |left: i32, top: i32| [left, top, left + 300, top + 200];
        // It was at more places than the pictures show.
        let places = [place(40, 66), place(50, 60), place(70, 50), place(93, 41), place(110, 30)];
        let found = dragged(&before, &now, SIZE, &places).unwrap();
        assert_eq!((found.right, found.down), (43, -19));
        found.apply(&mut before, SIZE);
        let left = Region::difference(&before, &now, SIZE); // only what the window had covered
        assert!(left.share() < 0.12, "{}", left.share());
        assert_eq!(dragged(&now, &now, SIZE, &places[..1]), None);
        assert_eq!(dragged(&before, &vec![1; now.len()], SIZE, &places), None);
    }

    #[test]
    fn sees_no_move_where_there_is_none() {
        let mut before = vec![90; (SIZE.0 * SIZE.1 * 4) as usize];
        let area = Area { left: 0, top: 0, right: 640, bottom: 480 };
        write(&mut before, &page(), area, 0);
        let mut now = before.clone();
        write(&mut now, &page(), area, 0); // another page
        assert_eq!(scrolled(&before, &now, SIZE, area), []);
        assert_eq!(scrolled(&before, &before, SIZE, area), []);
        let plain = vec![7; before.len()];
        assert_eq!(scrolled(&plain, &before, SIZE, area), []);
    }

    #[test]
    fn moves_like_a_display() {
        let before: Vec<u8> = (0..SIZE.0 * SIZE.1 * 4).map(|_| below(256) as u8).collect();
        for (right, down) in [(0, 9), (0, -9), (30, 0), (-30, 0), (17, 40), (-17, -40), (200, 150)] {
            let found = Move::inside([-50, 40, 500, 700], right, down, SIZE).unwrap();
            let (from, to) = (found.area, found.target());
            assert!(to.right <= SIZE.0 && to.bottom <= SIZE.1);
            let mut now = before.clone();
            found.apply(&mut now, SIZE);
            let pixel = |pixels: &[u8], x: u32, y: u32| pixels[((y * SIZE.0 + x) * 4) as usize];
            for y in 0..SIZE.1 {
                for x in 0..SIZE.0 {
                    let inside = (to.left..to.right).contains(&x) && (to.top..to.bottom).contains(&y);
                    let source = if inside { (x - to.left + from.left, y - to.top + from.top) } else { (x, y) };
                    assert_eq!(pixel(&now, x, y), pixel(&before, source.0, source.1), "{x} {y}");
                }
            }
        }
        assert_eq!(Move::inside([0, 0, 10, 10], 0, 0, SIZE), None);
        assert_eq!(Move::inside([0, 0, 10, 10], -20, 0, SIZE), None);
    }

    #[test]
    fn a_text_with_margins_and_short_lines_is_one_box() {
        // Lines of different lengths, with empty rows between them, that begin 40 pixels from the left.
        let page = page();
        let paint = |from: u32| {
            let mut pixels = vec![250; (SIZE.0 * SIZE.1 * 4) as usize];
            for y in 0..SIZE.1 {
                let (line, row) = ((y + from) / 27, (y + from) % 27);
                let end = 300 + u32::from(page[line as usize]);
                for x in (40..end).filter(|_| (5..18).contains(&row)) {
                    if page[(((y + from) * 700 + x) % page.len() as u32) as usize] > 128 {
                        pixels[((y * SIZE.0 + x) * 4) as usize..][..4].fill(30);
                    }
                }
            }
            pixels
        };
        let (before, now) = (paint(500), paint(520));
        let ways = scrolled(&before, &now, SIZE, bounds(&before, &now));
        assert_eq!(ways.iter().map(|way| way.down).collect::<Vec<_>>(), [-20]);
        let mut moved = before.clone();
        ways[0].apply(&mut moved, SIZE);
        // Only the rows that came in are left.
        let left = Area::whole(SIZE).trimmed(&moved, &now, SIZE.0).unwrap();
        assert!(left.top >= SIZE.1 - 20, "{left:?}");
    }
}
