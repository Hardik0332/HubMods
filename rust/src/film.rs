//! Finds the part of the screen that keeps changing, such as a video, and films it for a page.
//!
//! A page plays that part with the video hardware of its display. Everything else is still sent
//! as pictures.

use std::time::{Duration, Instant};

use log::warn;

use crate::display::Size;
use crate::mp4::{self, CLOCK};
use crate::picture::Area;
use crate::region::{Region, TILE};
use crate::video::Encoder;

/// How fast a tile counts as busy: each picture weighs so much.
const WEIGHT: f32 = 0.08;
const BUSY: f32 = 0.35;
const QUIET: f32 = 0.08;
/// Videos have at least this size and fill so much of the box around them.
const SMALLEST: Size = (128, 96);
const FILLED: f32 = 0.5;
/// The same part has to be busy for so long.
const SURE: Duration = Duration::from_millis(700);
/// If nothing at all changes for so long, it was paused.
pub const PAUSED: Duration = Duration::from_millis(500);
/// Pictures under way to the page. More would pile up there.
const UNDER_WAY: u32 = 5;
/// At first, until the page has shown one: its player may need a second to wake up, and would then have to
/// unpack all that came meanwhile.
const FIRST: u32 = 2;
/// So many belong to that time. The page does not show them yet, and the pauses between them
/// would only make all that follows late.
const BEGINNING: u32 = 4;
const LONGEST_AT_FIRST: Duration = Duration::from_millis(40);
/// Displays show 60 pictures a second. On average, no more are sent.
const EACH: Duration = Duration::from_micros(16_500);
/// Each picture may be shown for so long. It is not: the next one takes its place. But a player
/// that has nothing to show for the current time stops, and is late from then on.
const LONGEST: Duration = Duration::from_millis(100);
/// A picture that needs none before it, after so many. The page forgets old ones only up to those.
const WHOLE_EVERY: u32 = 300;

/// Remembers which tiles keep changing.
pub struct Watch {
    size: Size,
    busy: Vec<f32>,
    candidate: Option<(Area, Instant)>,
}

impl Watch {
    pub fn new(size: Size) -> Self {
        Self { size, busy: vec![0.0; Region::whole(size).numbers().count()], candidate: None }
    }

    /// After a new picture: whether each tile changed.
    pub fn see(&mut self, changed: impl Fn(usize) -> bool) {
        for (tile, busy) in self.busy.iter_mut().enumerate() {
            *busy += (f32::from(u8::from(changed(tile))) - *busy) * WEIGHT;
        }
    }

    fn place(&self, tile: usize) -> (u32, u32) {
        let columns = self.size.0.div_ceil(TILE);
        (tile as u32 % columns, tile as u32 / columns)
    }

    /// The box around all that is busy, if it is full enough to be a video.
    fn around(&self) -> Option<Area> {
        let tiles: Vec<_> =
            (0..self.busy.len()).filter(|tile| self.busy[*tile] > BUSY).map(|tile| self.place(tile)).collect();
        let one = |(x, y): (u32, u32)| Area { left: x, top: y, right: x + 1, bottom: y + 1 };
        let around = tiles.iter().copied().map(one).reduce(Area::join)?;
        let all = (around.right - around.left) * (around.bottom - around.top);
        // Displays show a video a little later than pictures, and some in slightly other colours.
        // A narrow strip beside a large one would be seen, so it belongs to the video.
        let (columns, rows) = (self.size.0.div_ceil(TILE), self.size.1.div_ceil(TILE));
        let gap = u32::from(all * 2 >= columns * rows);
        let start = |at: u32| if at <= gap { 0 } else { at * TILE };
        let end = |at: u32, last: u32, size: u32| if at + gap >= last { size } else { at * TILE } & !1;
        let area = Area {
            left: start(around.left),
            top: start(around.top),
            right: end(around.right, columns, self.size.0),
            bottom: end(around.bottom, rows, self.size.1),
        };
        let large = area.right - area.left >= SMALLEST.0 && area.bottom - area.top >= SMALLEST.1;
        (large && tiles.len() as f32 >= all as f32 * FILLED).then_some(area)
    }

    /// The part to film, once it is certain. As it is now, because its edges may be noticed late.
    pub fn video(&mut self, now: Instant) -> Option<Area> {
        let area = self.around();
        match (&mut self.candidate, area) {
            (Some((last, since)), Some(area)) if near(*last, area) => (now - *since >= SURE).then_some(area),
            (candidate, area) => {
                *candidate = area.map(|area| (area, now));
                None
            }
        }
    }

    /// Whether a part that is filmed has come to rest, or became another one.
    pub fn is_over(&mut self, area: Area, now: Instant) -> bool {
        let inside = |tile: &usize| {
            let (x, y) = self.place(*tile);
            (area.left..area.right).contains(&(x * TILE)) && (area.top..area.bottom).contains(&(y * TILE))
        };
        let tiles: Vec<usize> = (0..self.busy.len()).filter(inside).collect();
        let average = tiles.iter().map(|tile| self.busy[*tile]).sum::<f32>() / tiles.len().max(1) as f32;
        average < QUIET || self.video(now).is_some_and(|other| !near(other, area))
    }
}

/// Whether two boxes are the same but for a tile on each side.
fn near(a: Area, b: Area) -> bool {
    let close = |a: u32, b: u32| a.abs_diff(b) <= TILE;
    close(a.left, b.left) && close(a.top, b.top) && close(a.right, b.right) && close(a.bottom, b.bottom)
}

/// What a page said about its video.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct News {
    /// It knows how to play this kind.
    pub can: bool,
    /// It plays, so pictures of that part are no longer needed.
    pub plays: bool,
    /// Pieces it has taken.
    pub taken: u32,
    /// It was told that its video is over, and has not answered yet. What it says until then
    /// belongs to that one.
    pub leaves: bool,
}

/// A part of the screen that is being filmed.
pub struct Film {
    pub area: Area,
    encoder: Encoder,
    number: u32,
    /// Of the last picture: in the video, and when it came onto the screen.
    time: u64,
    last: Option<Instant>,
    /// When the next one may be sent.
    due: Option<Instant>,
}

fn parts(time: Duration) -> u64 {
    (time.as_secs_f64() * f64::from(CLOCK)).round() as u64
}

/// What to send: how the browser calls it, if this is the start, and a piece of the file.
pub struct Piece {
    pub begins: Option<String>,
    pub time: u32,
    pub data: Vec<u8>,
}

impl Film {
    pub fn new(area: Area, quality: u32) -> Option<Self> {
        let size = (area.right - area.left, area.bottom - area.top);
        let encoder = Encoder::new(size, quality).inspect_err(|error| warn!("Windows makes no video: {error}")).ok()?;
        Some(Self { area, encoder, number: 0, time: 0, last: None, due: None })
    }

    pub fn is_ready(&self, now: Instant, taken: u32) -> bool {
        let most = taken + if taken < BEGINNING { FIRST } else { UNDER_WAY };
        self.number < most && self.due.is_none_or(|due| now >= due)
    }

    /// Films a new picture that came onto the screen at `at`. Nothing if that did not work.
    pub fn next(&mut self, pixels: &[u8], width: u32, at: Instant, now: Instant) -> Option<Vec<Piece>> {
        let whole = self.number.is_multiple_of(WHOLE_EVERY);
        let pictures = self.encoder.encode(pixels, width, self.area, whole);
        let pictures = pictures.inspect_err(|error| warn!("Windows makes no video: {error}")).ok()?;
        let mut pieces = Vec::new();
        for picture in pictures {
            let mut data = Vec::new();
            let mut begins = None;
            if self.number == 0 {
                let (start, name) = mp4::start(&picture, self.encoder.size())?;
                (data, begins) = (start, Some(name));
            }
            // As far apart as they were on the screen. After a pause the video does not wait: it
            // goes on at once.
            if let Some(last) = self.last {
                let longest = if self.number <= BEGINNING { LONGEST_AT_FIRST } else { LONGEST };
                let step = at.saturating_duration_since(last).clamp(Duration::from_millis(1), longest);
                self.time += parts(step);
            }
            self.last = self.last.max(Some(at));
            self.number += 1;
            data.extend(mp4::piece(&picture, self.number, self.time, parts(LONGEST) as u32));
            pieces.push(Piece { begins, time: self.time as u32, data });
        }
        // Looks at the screen are not even, so one that came late may be made up for.
        let due = self.due.map_or(now, |due| due.max(now - EACH));
        self.due = Some(due + EACH);
        Some(pieces)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SIZE: Size = (1024, 600);

    /// Plays so many pictures, 25 ms apart, in which the tiles of `area` change.
    fn play(
        watch: &mut Watch,
        start: Instant,
        pictures: std::ops::Range<u64>,
        area: Option<Area>,
    ) -> (Instant, Option<Area>) {
        let mut found = None;
        let mut now = start;
        for picture in pictures {
            now = start + Duration::from_millis(picture * 25);
            let columns = SIZE.0.div_ceil(TILE) as usize;
            watch.see(|tile| {
                let (x, y) = ((tile % columns) as u32 * TILE, (tile / columns) as u32 * TILE);
                area.is_some_and(|area| x >= area.left && x < area.right && y >= area.top && y < area.bottom)
            });
            found = watch.video(now).or(found);
        }
        (now, found)
    }

    #[test]
    fn finds_a_video_and_its_end() {
        let area = Area { left: 128, top: 96, right: 768, bottom: 448 };
        let (mut watch, start) = (Watch::new(SIZE), Instant::now());
        assert_eq!(play(&mut watch, start, 0..20, Some(area)).1, None); // it may be over soon
        let (now, found) = play(&mut watch, start, 20..60, Some(area));
        assert_eq!(found, Some(area));
        assert!(!watch.is_over(area, now));
        let (now, _) = play(&mut watch, start, 60..70, None);
        assert!(!watch.is_over(area, now)); // a short pause
        let (now, _) = play(&mut watch, start, 70..110, None);
        assert!(watch.is_over(area, now));
        // To the edge of the screen, where the last tiles are cut off.
        let all = Area::whole(SIZE);
        assert_eq!(play(&mut Watch::new(SIZE), start, 0..80, Some(all)).1, Some(all));
    }

    #[test]
    fn edges_that_change_less_belong_to_it() {
        // A dark edge of a film does not change with each picture, so it is noticed later.
        let (mut watch, start, columns) = (Watch::new(SIZE), Instant::now(), SIZE.0.div_ceil(TILE) as usize);
        let found = (0..60_u64).find_map(|picture| {
            watch.see(|tile| {
                let edge = tile % columns == 0 || tile % columns == columns - 1 || tile / columns == 18;
                !edge || picture % 2 == 0
            });
            watch.video(start + Duration::from_millis(picture * 25))
        });
        assert_eq!(found, Some(Area::whole(SIZE)));
    }

    #[test]
    fn no_narrow_strip_is_left_at_the_edge() {
        let (start, all) = (Instant::now(), Area::whole(SIZE));
        // A moving wallpaper above a taskbar, and one whose edges stand still.
        for area in [Area { bottom: 576, ..all }, Area { left: 32, right: 992, bottom: 576, ..all }] {
            let mut watch = Watch::new(SIZE);
            let (now, found) = play(&mut watch, start, 0..80, Some(area));
            assert_eq!(found, Some(all));
            assert!(!watch.is_over(all, now));
        }
        // The bars of a browser are not narrow. They stay sharp. And a small video has the page
        // around it anyway.
        for page in [Area { top: 64, bottom: 544, ..all }, Area { left: 672, top: 320, right: 992, bottom: 576 }] {
            assert_eq!(play(&mut Watch::new(SIZE), start, 0..80, Some(page)).1, Some(page));
        }
    }

    #[test]
    fn small_things_and_far_ones_are_no_video() {
        let start = Instant::now();
        let clock = Area { left: 960, top: 0, right: 1024, bottom: 32 };
        assert_eq!(play(&mut Watch::new(SIZE), start, 0..100, Some(clock)).1, None);
        let mut watch = Watch::new(SIZE);
        for picture in 0..100 {
            watch.see(|tile| !(6..=600).contains(&tile)); // in two corners
            assert_eq!(watch.video(start + Duration::from_millis(picture * 25)), None);
        }
    }

    #[test]
    fn a_video_that_grows_is_another_one() {
        let small = Area { left: 128, top: 96, right: 512, bottom: 320 };
        let (mut watch, start) = (Watch::new(SIZE), Instant::now());
        play(&mut watch, start, 0..60, Some(small));
        let (now, _) = play(&mut watch, start, 60..120, Some(Area::whole(SIZE)));
        assert!(watch.is_over(small, now));
    }

    #[test]
    fn films_and_waits_for_the_page() {
        let area = Area { left: 32, top: 32, right: 352, bottom: 224 };
        let mut film = Film::new(area, 70).unwrap();
        let (mut pixels, start) = (vec![80_u8; (SIZE.0 * SIZE.1 * 4) as usize], Instant::now());
        let mut last = 0;
        for number in 0..5_u64 {
            let now = start + Duration::from_millis(number * 20);
            // At first two are under way, later five.
            assert!(film.is_ready(now, (number as u32).saturating_sub(1)));
            assert!(number < 2 || !film.is_ready(now, number as u32 - 2));
            pixels[number as usize * 90_000..][..40_000].fill(200);
            let pieces = film.next(&pixels, SIZE.0, now, now).unwrap();
            assert_eq!((pieces.len(), pieces[0].begins.is_some()), (1, number == 0));
            assert_eq!(pieces[0].time - last, if number == 0 { 0 } else { 1800 }); // 20 ms
            last = pieces[0].time;
            assert!(!film.is_ready(now + Duration::from_millis(1), 9));
        }
        let later = start + Duration::from_secs(1);
        assert!(!film.is_ready(later, 3) && film.is_ready(later, 4));
        // After a pause it goes on at once, and what seems to come from before does not go back.
        assert_eq!(film.next(&pixels, SIZE.0, later, later).unwrap()[0].time - last, 9000);
        assert_eq!(film.next(&pixels, SIZE.0, start, later).unwrap()[0].time - last, 9090);
    }

    #[test]
    fn no_more_pictures_than_a_display_shows() {
        let mut film = Film::new(Area { left: 0, top: 0, right: 128, bottom: 96 }, 70).unwrap();
        let (pixels, start) = (vec![80_u8; 128 * 96 * 4], Instant::now());
        // Looked at every 7 ms, with a new picture each time, and with 60 a second.
        let mut count = |begin: u64, new: &dyn Fn(u64) -> bool| {
            let mut waits = false;
            let looks = (0..1000_u64).step_by(7).filter(|look| {
                let now = start + Duration::from_millis(begin + look);
                waits |= new(*look);
                let films = waits && film.is_ready(now, u32::MAX - UNDER_WAY);
                if films {
                    film.next(&pixels, 128, now, now).unwrap();
                    waits = false;
                }
                films
            });
            looks.count()
        };
        assert!((59..=62).contains(&count(0, &|_| true)));
        assert!(count(2000, &|look| look * 60 / 1000 != look.saturating_sub(7) * 60 / 1000) >= 58); // none is left out
    }
}
