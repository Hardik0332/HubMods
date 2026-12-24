//! Sends a Windows screen to the pages, as fast as each of them can draw.
//!
//! A page confirms every picture it has drawn. Until then at most one more is under way, and
//! what changes meanwhile is collected. So a slow display gets fewer pictures, but never old
//! ones.
//!
//! What only moved is moved by the display itself: a page that is scrolled, a window that is
//! dragged. Small changes, such as typing, are sent sharp. Large ones are sent lighter, so that
//! they arrive sooner, and each part of the screen is sent once more, but sharp, when it rests.
//! What never rests, such as a video, is sent as one (film.rs), if the page can play it.
//!
//! If the extra monitor is chosen, it is part of the desktop only while a display shows it, so
//! that no window gets lost on it.
//!
//! The panel is a screen like the others, only that it exists nowhere but here (panel.rs).
//!
//! All of it runs on one thread, because Windows ties pictures and touches to a thread.

use std::collections::{BTreeMap, HashMap, VecDeque};
use std::path::PathBuf;
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use axum::extract::ws::Message;
use log::{info, warn};
use serde_json::json;
use tokio::sync::mpsc::UnboundedSender;
use windows::Win32::Media::{timeBeginPeriod, timeEndPeriod};

use crate::display::{self, Monitor, Size, choose, fit};
use crate::film::{Film, News, PAUSED, Watch};
use crate::grab::{Grab, Grabber};
use crate::moves::{self, Move};
use crate::panel::{Hand, Panel, Zoom};
use crate::phonebox::PhoneBox;
use crate::picture::{Area, FULL_COLOUR, pack};
use crate::region::Region;
use crate::settings::DisplayChoice;
use crate::touch::{FINGERS, Kind, Touch};

const UNDER_WAY: usize = 2;
/// The second one follows after this part of the time that one takes there and back. Sooner, and a
/// display finishes both nearly together, with a long wait after them: scrolling then stutters.
const PART_OF_TRIP: f32 = 0.75;
const SHARP: u8 = FULL_COLOUR;
/// A change of this share of the screen is small enough to be sent sharp at once.
const SMALL: f32 = 0.12;
/// The same while something is scrolled. The display gets many of these, one after another.
const SMALL_SCROLL: f32 = 0.05;
/// So much of the screen turns sharp with one picture: when nothing else is to be sent, and
/// along with something else. More would hold up what comes next.
const SHARPEN: f32 = 0.3;
const SHARPEN_ALONG: f32 = 0.1;
/// A move has to save so much of what would be sent otherwise.
const WORTH_MOVING: f32 = 0.7;
/// Where something moved, no video begins for so long. A page that is scrolled fast changes as
/// much as one, but now and then it is seen that it only moved.
const SCROLLS: Duration = Duration::from_secs(3);
/// What a page brings while it is scrolled fast, in this quality at most. Nobody can read it yet,
/// and it turns sharp when it rests. Small changes, as with slow scrolling, are always sharp.
const SCROLLED: u8 = 72;
/// After something moved, large changes count as scrolling for so long.
const STILL_SCROLLS: Duration = Duration::from_millis(500);
/// The panel glows through its cards, so what slides changes a little on its way. The display moves
/// it all the same while no colour is further apart than this of 255, and gets it right when it rests.
const NEAR: u8 = 8;
/// So long the places of a dragged window count. Pictures are a little behind Windows.
const LATELY: Duration = Duration::from_millis(400);
/// Displays show 60 pictures a second. More would only keep them busy.
const CLOSEST: Duration = Duration::from_millis(15);
/// How often the log hears how it goes.
const REPORT: Duration = Duration::from_secs(20);
const LARGEST: Size = (1920, 1200);
const NO_ROOM: Size = (1024, 600);
/// Stands for the extra monitor in the settings, because Windows' name for it changes.
pub const EXTRA: &str = "virtual";
/// Stands for the panel, which is no screen of Windows.
pub const PANEL: &str = "panel";

/// How large changes are sent, such as a video. They never rest, so this is all one sees of them.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Moving {
    /// The quality to begin with, and the one it never falls below.
    best: f32,
    least: f32,
    /// If a display needs longer for one picture there and back, the next ones get lighter.
    slow: Duration,
    /// Of real video, from 0 to 100.
    film: u32,
}

impl Moving {
    /// What the choices in the window stand for: 85 is the best quality, 50 the fastest.
    fn of(choice: u8) -> Self {
        let (best, least, slow, film) = match choice {
            85.. => (92.0, 84.0, 90, 80),
            60..85 => (84.0, 62.0, 60, 70),
            _ => (68.0, 40.0, 40, 55),
        };
        Self { best, least, slow: Duration::from_millis(slow), film }
    }
}

/// How often things happen. The tests are in a hurry.
#[derive(Clone, Copy)]
pub struct Pace {
    /// Between looks at the screen where looking costs nothing.
    pub eager: Duration,
    /// Between looks where each takes long: while something moves, and otherwise.
    pub quick: Duration,
    pub calm: Duration,
    pub calm_after: Duration,
    /// After so long without a change, a part of the screen is sent once more, but sharp.
    pub rest: Duration,
    /// Between pictures for the preview while our window is on the screen that is shown. The
    /// preview then shows itself, and each picture of it would bring the next one.
    pub preview: Duration,
    /// Until the next look where our window is.
    pub window: Duration,
    /// Until the next look for screens that were plugged in, removed or changed.
    pub look_again: Duration,
    /// Windows forgets a finger that it hears nothing about for longer.
    pub hold: Duration,
    /// The extra monitor waits so long for a display that loads its page again.
    pub away: Duration,
    /// Until the next look for a screen that is missing.
    pub not_there: Duration,
}

impl Default for Pace {
    fn default() -> Self {
        let ms = Duration::from_millis;
        Self {
            eager: ms(7), // twice as often as a screen changes
            quick: ms(33),
            calm: ms(125),
            calm_after: ms(1000),
            rest: ms(120),
            preview: ms(500),
            window: ms(250),
            look_again: ms(2000),
            hold: ms(100),
            away: ms(20_000),
            not_there: ms(500),
        }
    }
}

// ---- what it needs from Windows

pub trait Pictures {
    fn grab(&mut self) -> Grab;
    fn pixels(&self) -> &[u8];
    /// When the last picture came onto the screen, if that is known.
    fn at(&self) -> Option<Instant> {
        None
    }
    /// Whether looking costs nothing while nothing changes.
    fn eager(&self) -> bool;
    /// Whether it will never have a picture again.
    fn broken(&self) -> bool {
        false
    }
}

pub trait Windows {
    type Pictures: Pictures;
    fn monitors(&mut self) -> Vec<Monitor>;
    fn pictures(&mut self, monitor: &Monitor, size: Size) -> Result<Self::Pictures, String>;
    fn finger(&mut self, number: u32, kind: Kind, at: (i32, i32));
    fn hold(&mut self);
    fn lift_all(&mut self);
    /// Whether the window of HubMods can be seen on this screen.
    fn shows_our_window(&mut self, monitor: &Monitor) -> bool;
    /// The window in front and where it is on this screen: left, top, right and bottom.
    fn front_window(&mut self, monitor: &Monitor) -> Option<(isize, [i32; 4])>;
}

/// The monitor that exists only in Windows.
pub trait Extra {
    /// Whether HubMods installed it. One of another program is left alone.
    fn ours(&mut self) -> bool;
    /// Windows' name for it, and whether the desktop uses it.
    fn find(&mut self) -> Option<(String, bool)>;
    fn size_for(&self, room: Size) -> Size;
    fn turn_on(&mut self, size: Size, at: (i32, i32)) -> Result<(), String>;
    fn turn_off(&mut self) -> Result<(), String>;
}

/// The real one.
pub struct Desktop {
    touch: Option<Touch>,
    /// For the browser of the panel.
    folder: PathBuf,
    zoom: Zoom,
    /// Touches the panel, while that is what is shown.
    panel: Option<Hand>,
}

pub enum Sight {
    Screen(Grabber),
    Panel(Panel),
}

impl Pictures for Sight {
    fn grab(&mut self) -> Grab {
        match self {
            Self::Screen(screen) => screen.grab(),
            Self::Panel(panel) => panel.grab(),
        }
    }
    fn pixels(&self) -> &[u8] {
        match self {
            Self::Screen(screen) => screen.pixels(),
            Self::Panel(panel) => panel.pixels(),
        }
    }
    fn at(&self) -> Option<Instant> {
        match self {
            Self::Screen(screen) => screen.at(),
            Self::Panel(_) => None,
        }
    }
    fn eager(&self) -> bool {
        match self {
            Self::Screen(screen) => screen.uses_card(),
            Self::Panel(_) => true,
        }
    }
    fn broken(&self) -> bool {
        matches!(self, Self::Panel(panel) if panel.broken())
    }
}

impl Desktop {
    /// `folder` is for what the browser of the panel keeps.
    pub fn new(folder: PathBuf, zoom: Zoom) -> Self {
        Self { touch: None, folder, zoom, panel: None }
    }

    fn touch(&mut self, act: impl FnOnce(&mut Touch) -> Result<(), windows::core::Error>) {
        if self.touch.is_none() {
            self.touch = Touch::new().inspect_err(|error| warn!("Windows does not take touches: {error}")).ok();
        }
        if let Some(Err(error)) = self.touch.as_mut().map(act) {
            warn!("Windows refused a touch: {error}");
        }
    }
}

impl Windows for Desktop {
    type Pictures = Sight;

    fn monitors(&mut self) -> Vec<Monitor> {
        display::monitors()
    }
    fn pictures(&mut self, monitor: &Monitor, size: Size) -> Result<Sight, String> {
        self.panel = None;
        if monitor.device != PANEL {
            return Grabber::new(monitor.clone(), size).map(Sight::Screen).map_err(|error| error.to_string());
        }
        let phonebox = PhoneBox::find();
        let panel =
            Panel::open(self.folder.clone(), size, self.zoom.clone(), Box::new(move |shown| phonebox.panel(shown)))?;
        self.panel = Some(panel.hand());
        Ok(Sight::Panel(panel))
    }
    fn finger(&mut self, number: u32, kind: Kind, at: (i32, i32)) {
        match &self.panel {
            Some(panel) => panel.finger(number, kind, at),
            None => self.touch(|touch| touch.finger(number, kind, at)),
        }
    }
    fn hold(&mut self) {
        if self.panel.is_none() {
            self.touch(Touch::hold);
        }
    }
    fn lift_all(&mut self) {
        if self.touch.is_some() {
            self.touch(Touch::lift_all);
        }
    }
    fn shows_our_window(&mut self, monitor: &Monitor) -> bool {
        monitor.device != PANEL && display::shows_our_window(monitor)
    }
    fn front_window(&mut self, monitor: &Monitor) -> Option<(isize, [i32; 4])> {
        if monitor.device == PANEL { None } else { display::front_window(monitor) }
    }
}

/// While there is no extra monitor.
pub struct NoExtra;

impl Extra for NoExtra {
    fn ours(&mut self) -> bool {
        false
    }
    fn find(&mut self) -> Option<(String, bool)> {
        None
    }
    fn size_for(&self, room: Size) -> Size {
        room
    }
    fn turn_on(&mut self, _: Size, _: (i32, i32)) -> Result<(), String> {
        Err("there is no extra monitor".into())
    }
    fn turn_off(&mut self) -> Result<(), String> {
        Ok(())
    }
}

// ---- the stream

/// A page that shows the screen.
/// A picture that is under way.
struct Sent {
    at: Instant,
    /// More than a small change.
    large: bool,
    /// Of something that is scrolled.
    scrolls: bool,
    bytes: usize,
    /// How many new pictures of the screen came since the one before.
    news: u64,
}

/// How a picture of something scrolled got to the display, in milliseconds.
struct Scrolled {
    /// Since the one before was drawn.
    gap: f64,
    trip: f64,
    here: f64,
    unpack: f64,
    bytes: usize,
    news: u64,
}

struct Viewer {
    number: u64,
    out: UnboundedSender<Message>,
    preview: bool,
    /// It draws the panel itself, so it needs no pictures of that.
    draws_panel: bool,
    /// Its size in pixels.
    room: Size,
    /// The pictures that are still under way.
    under_way: VecDeque<Sent>,
    last_sent: Option<Instant>,
    /// How long one takes there and back, on average.
    trip: Duration,
    /// Of large changes. Never more than what the user chose.
    quality: f32,
    next_at: Option<Instant>,
    /// Since when, then pictures, bytes, all trips and pictures with a move since the last report.
    report: (Instant, u32, usize, Duration, u32),
    /// When the last picture of something scrolled was drawn, and all since the last report that
    /// followed another one at once.
    scrolled: (Option<Instant>, Vec<Scrolled>),
    /// What the page said about video.
    news: News,
    /// Its own number for a finger, and the one Windows knows.
    fingers: BTreeMap<i64, u32>,
}

struct State {
    on: bool,
    quit: bool,
    choice: DisplayChoice,
    /// Where the user put the extra monitor.
    place: Option<(i32, i32)>,
    viewers: Vec<Viewer>,
    numbers: u64,
    monitor: Option<Monitor>,
    size: Size,
    /// Touches that Windows has not heard about.
    strokes: Vec<(u32, Kind, (i32, i32))>,
    /// Something happened that is worth another round.
    news: bool,
    /// Something happened that can change which screen to show.
    rearrange: bool,
}

struct Shared {
    state: Mutex<State>,
    news: Condvar,
}

/// Cheap to clone: all clones are the same stream.
#[derive(Clone)]
pub struct ScreenStream(Arc<Shared>);

impl ScreenStream {
    /// Starts turned off. `on_place` hears where the user put the extra monitor.
    pub fn start<W: Windows, E: Extra>(
        choice: DisplayChoice,
        place: Option<(i32, i32)>,
        make: impl FnOnce() -> (W, E) + Send + 'static,
        on_place: impl Fn((i32, i32)) + Send + 'static,
        pace: Pace,
    ) -> (Self, JoinHandle<()>) {
        let state = State {
            on: false,
            quit: false,
            choice,
            place,
            viewers: Vec::new(),
            numbers: 0,
            monitor: None,
            size: (0, 0),
            strokes: Vec::new(),
            news: false,
            rearrange: false,
        };
        let stream = Self(Arc::new(Shared { state: Mutex::new(state), news: Condvar::new() }));
        let worker = stream.clone();
        let running = thread::Builder::new()
            .name("screen".into())
            .spawn(move || {
                display::use_real_pixels();
                let (windows, extra) = make();
                Worker {
                    stream: worker,
                    windows,
                    extra,
                    extra_on: None,
                    on_place: Box::new(on_place),
                    told: Instant::now(),
                    seen: HashMap::new(),
                    pace,
                }
                .run();
            })
            .expect("Windows has room for one more thread");
        (stream, running)
    }

    fn state(&self) -> MutexGuard<'_, State> {
        self.0.state.lock().unwrap_or_else(|broken| broken.into_inner())
    }

    fn tell(&self, change: impl FnOnce(&mut State)) {
        let mut state = self.state();
        change(&mut state);
        state.news = true;
        self.0.news.notify_all();
    }

    pub fn turn(&self, on: bool) {
        self.tell(|state| state.on = on);
    }

    /// Ends the thread. Whoever has its handle can wait for it.
    pub fn quit(&self) {
        self.tell(|state| state.quit = true);
    }

    pub fn choose(&self, choice: DisplayChoice) {
        self.tell(|state| {
            state.choice = choice;
            state.rearrange = true;
        });
    }

    /// Returns the number of the new viewer. `draws_panel` is whether it can do without pictures
    /// of the panel from the beginning.
    pub fn join(&self, out: UnboundedSender<Message>, preview: bool, draws_panel: bool) -> u64 {
        let mut number = 0;
        self.tell(|state| {
            state.numbers += 1;
            number = state.numbers;
            if state.size.0 > 0 {
                let _ = out.send(about(state.size));
            }
            state.viewers.push(Viewer {
                number,
                out,
                preview,
                draws_panel,
                room: NO_ROOM,
                under_way: VecDeque::new(),
                last_sent: None,
                trip: Duration::ZERO,
                quality: Moving::of(state.choice.quality).best,
                next_at: None,
                report: (Instant::now(), 0, 0, Duration::ZERO, 0),
                scrolled: (None, vec![]),
                news: News::default(),
                fingers: BTreeMap::new(),
            });
            state.rearrange = true;
        });
        number
    }

    pub fn leave(&self, viewer: u64) {
        self.tell(|state| {
            let held: Vec<i64> = state.viewer(viewer).map_or(vec![], |each| each.fingers.keys().copied().collect());
            for number in held {
                state.finger(viewer, number, Kind::Up, (0.0, 0.0));
            }
            state.viewers.retain(|each| each.number != viewer);
        });
    }

    /// `here` is how many milliseconds the picture was in the page, and how many it took to unpack.
    pub fn drawn(&self, viewer: u64, here: [f64; 2]) {
        self.tell(|state| {
            let moving = Moving::of(state.choice.quality);
            if let Some(viewer) = state.viewer(viewer) {
                viewer.arrived(Instant::now(), moving, here);
            }
        });
    }

    /// What a page says about video: "can" and "plays" when it does, "taken" for each piece, "over"
    /// when it has put a video away, and "cannot" if it is no good there.
    pub fn video(&self, viewer: u64, word: &str) {
        self.tell(|state| {
            let Some(viewer) = state.viewer(viewer) else { return };
            match word {
                "can" => viewer.news.can = true,
                "plays" if !viewer.news.leaves => viewer.news.plays = true,
                "taken" if !viewer.news.leaves => viewer.news.taken += 1,
                "over" => viewer.news = News { can: viewer.news.can, ..News::default() },
                "cannot" => viewer.news = News::default(),
                _ => {}
            }
        });
    }

    /// Whether a page can do without pictures of the panel.
    pub fn draws_panel(&self, viewer: u64, draws: bool) {
        self.tell(|state| {
            if let Some(viewer) = state.viewer(viewer).filter(|viewer| viewer.draws_panel != draws) {
                viewer.draws_panel = draws;
                state.rearrange = true;
            }
        });
    }

    pub fn set_room(&self, viewer: u64, room: Size) {
        self.tell(|state| {
            if let Some(viewer) = state.viewer(viewer) {
                viewer.room = room;
                state.rearrange = true;
            }
        });
    }

    /// `at` goes from 0 to 1 across the picture.
    pub fn finger(&self, viewer: u64, number: i64, kind: Kind, at: (f64, f64)) {
        self.tell(|state| state.finger(viewer, number, kind, at));
    }
}

fn about(size: Size) -> Message {
    Message::text(json!({"t": "screen", "w": size.0, "h": size.1}).to_string())
}

/// Where the time went while something was scrolled, for the log.
fn tell(scrolled: &[Scrolled]) -> String {
    let at = |part: f64, of: fn(&Scrolled) -> f64| {
        let mut all: Vec<f64> = scrolled.iter().map(of).collect();
        all.sort_by(f64::total_cmp);
        all[((all.len() - 1) as f64 * part) as usize]
    };
    let seconds = scrolled.iter().map(|each| each.gap).sum::<f64>() / 1000.0;
    let news = scrolled.iter().map(|each| each.news).sum::<u64>() as f64;
    format!(
        "{:.0} pictures a second of {:.0} on the screen, one after {:.0} ms (most {:.0} to {:.0}), {:.0} ms there and \
         back, {:.0} of them in the page, {:.0} to unpack, {:.0} KB each",
        scrolled.len() as f64 / seconds,
        news / seconds,
        at(0.5, |each| each.gap),
        at(0.05, |each| each.gap),
        at(0.95, |each| each.gap),
        at(0.5, |each| each.trip),
        at(0.5, |each| each.here),
        at(0.5, |each| each.unpack),
        at(0.5, |each| each.bytes as f64 / 1024.0),
    )
}

impl Viewer {
    /// A picture has been drawn.
    fn arrived(&mut self, now: Instant, moving: Moving, [here, unpack]: [f64; 2]) {
        let Some(sent) = self.under_way.pop_front() else { return };
        let trip = now - sent.at;
        self.trip = if self.trip.is_zero() { trip } else { (self.trip * 3 + trip) / 4 };
        if sent.large && trip > moving.slow {
            self.quality *= 0.95;
        } else if sent.large && trip < moving.slow * 2 / 3 {
            self.quality += 1.0;
        }
        self.quality = self.quality.clamp(moving.least, moving.best); // the choice may be new
        if let Some(gap) = self.scrolled.0.map(|last| now - last).filter(|gap| sent.scrolls && *gap < STILL_SCROLLS) {
            let ms = |time: Duration| time.as_secs_f64() * 1000.0;
            let (gap, trip) = (ms(gap), ms(trip));
            self.scrolled.1.push(Scrolled { gap, trip, here, unpack, bytes: sent.bytes, news: sent.news });
        }
        self.scrolled.0 = sent.scrolls.then_some(now);
        self.report.1 += 1;
        self.report.3 += trip;
        let (since, pictures, bytes, trips, moves) = self.report;
        let took = now - since;
        if took >= REPORT {
            let scrolled = std::mem::take(&mut self.scrolled.1);
            if !self.preview && scrolled.len() > 10 {
                info!("while scrolling: {}", tell(&scrolled));
            }
            if !self.preview && pictures > 20 {
                info!(
                    "{:.0} pictures a second, {} ms there and back, {} KB each, {} % with a move, large ones in quality {:.0}",
                    pictures as f32 / took.as_secs_f32(),
                    (trips / pictures).as_millis(),
                    bytes / pictures as usize / 1024,
                    moves * 100 / pictures,
                    self.quality,
                );
            }
            self.report = (now, 0, 0, Duration::ZERO, 0);
        }
    }

    /// Whether it can take another picture. The second one follows a little before the first is
    /// done, so that it does not wait there and grow old.
    fn is_ready(&self, now: Instant) -> bool {
        let gap = if self.under_way.is_empty() { CLOSEST } else { CLOSEST.max(self.trip.mul_f32(PART_OF_TRIP)) };
        self.under_way.len() < UNDER_WAY && self.last_sent.is_none_or(|sent| now >= sent + gap)
    }
}

/// The screen as it is now.
#[derive(Default)]
struct Source {
    size: Size,
    pixels: Vec<u8>,
    /// Counts the pictures.
    version: u64,
    /// When the last one came onto the screen.
    at: Option<Instant>,
    /// When each tile last changed.
    last_moves: Vec<Instant>,
    /// The window in front and where it was lately.
    front: isize,
    places: VecDeque<(Instant, [i32; 4])>,
    /// Whether it is the panel, whose pages slide sideways.
    slides: bool,
}

impl Source {
    /// Takes over a new picture. Returns whether anything is different.
    fn see(&mut self, pixels: &[u8], now: Instant) -> bool {
        let changed = if self.pixels.is_empty() {
            Region::whole(self.size)
        } else {
            Region::difference(&self.pixels, pixels, self.size)
        };
        if changed.is_empty() {
            return false;
        }
        self.pixels.clear();
        self.pixels.extend_from_slice(pixels);
        self.version += 1;
        self.last_moves.resize(Region::whole(self.size).numbers().count(), now);
        changed.numbers().for_each(|tile| self.last_moves[tile] = now);
        true
    }

    fn see_front(&mut self, front: Option<(isize, [i32; 4])>, now: Instant) {
        let Some((window, place)) = front else {
            self.places.clear();
            return;
        };
        let size = |place: [i32; 4]| (place[2] - place[0], place[3] - place[1]);
        if window != self.front || self.places.back().is_some_and(|(_, last)| size(*last) != size(place)) {
            self.places.clear();
        }
        self.front = window;
        match self.places.back_mut() {
            Some((seen, last)) if *last == place => *seen = now,
            _ => self.places.push_back((now, place)),
        }
        // The last one stays: it is where a drag begins.
        while self.places.len() > 1 && (now - self.places[0].0 > LATELY || self.places.len() > 9) {
            self.places.pop_front();
        }
    }

    fn rests(&self, tile: usize, now: Instant, rest: Duration) -> bool {
        self.last_moves.get(tile).is_none_or(|last| now - *last > rest)
    }
}

/// What a page shows, after all that is under way to it.
struct Seen {
    pixels: Vec<u8>,
    version: u64,
    /// Sent, but not yet sharp.
    rough: Region,
    /// When it last got something of the screen.
    at: Instant,
    watch: Watch,
    film: Option<Film>,
    /// The page has to be told that a video is over, after the pictures that replace it.
    ends: bool,
    /// Where a video was. The page needs a picture of all of it.
    uncovered: Option<Area>,
    /// The picture that was filmed last.
    filmed: u64,
    /// The last things that moved: when, and where to.
    moved: VecDeque<(Instant, Area)>,
}

struct Frame {
    moves: Vec<Move>,
    /// With the quality of each.
    parts: Vec<(Area, u8)>,
    large: bool,
    scrolls: bool,
}

/// What a page can move by itself.
struct Moved {
    ways: Vec<Move>,
    /// What is still wrong after that.
    left: Region,
    /// The picture then.
    after: Vec<u8>,
    /// How far apart the colours in the rest of it can be.
    near: u8,
}

impl Seen {
    fn new(size: Size) -> Self {
        let (at, watch) = (Instant::now(), Watch::new(size));
        Self {
            pixels: Vec::new(),
            version: 0,
            rough: Region::none(size),
            at,
            watch,
            film: None,
            ends: false,
            uncovered: None,
            filmed: 0,
            moved: VecDeque::new(),
        }
    }

    /// What it needs to show the screen as it is now. `rests` knows the tiles that do not move.
    /// `plays` is whether the page plays the video, so that this part needs no pictures.
    fn next(
        &mut self,
        source: &Source,
        quality: u8,
        plays: bool,
        now: Instant,
        rests: impl Fn(usize) -> bool,
    ) -> Frame {
        let (size, mut moves, mut moved, mut near) = (source.size, Vec::new(), None, 0);
        let hidden = self.film.as_ref().filter(|_| plays).map(|film| film.area);
        let covered = hidden.map(|area| Region::of(size, area));
        let mut changed = if self.pixels.is_empty() {
            Region::whole(size)
        } else if self.version == source.version {
            Region::none(size)
        } else {
            Region::difference(&self.pixels, &source.pixels, size)
        };
        if let Some(covered) = &covered {
            changed.remove(covered);
            self.rough.remove(covered);
        }
        if changed.share() > SMALL / 2.0
            && !self.pixels.is_empty()
            && let Some(found) = self.find_moves(source, &changed, hidden)
        {
            found.ways.iter().for_each(|way| self.rough.follow(way));
            (moves, changed, moved, near) = (found.ways, found.left, Some(found.after), found.near);
        }
        if self.version != source.version {
            // Of what is filmed, any change counts. Of the rest, only what did not just move.
            let filmed = self.film.as_ref().map(|film| Region::of(size, film.area));
            self.watch.see(|tile| match &filmed {
                Some(filmed) if filmed.has(tile) => source.last_moves[tile] > self.at,
                _ => changed.has(tile),
            });
        }
        // Where a video was, all is sent.
        let uncovered = self.uncovered.take().map(|area| Region::of(size, area));
        uncovered.iter().for_each(|area| changed.remove(area));
        // Tiles are only for finding changes. Of a page that is scrolled slowly, a few rows are new.
        let before = moved.as_ref().unwrap_or(&self.pixels);
        let mut areas = changed.areas();
        if !before.is_empty() {
            let trimmed = |area: Area| area.trimmed_beyond(before, &source.pixels, size.0, near);
            areas = areas.into_iter().filter_map(trimmed).collect();
        }
        if let Some(area) = uncovered {
            areas.extend(area.areas());
            changed.add(&area);
        }
        let share = areas.iter().map(|area| area.pixels()).sum::<u32>() as f32 / (size.0 * size.1).max(1) as f32;
        let just_moved = self.moved.back().is_some_and(|(at, _)| now - *at < STILL_SCROLLS);
        let large = share > if moves.is_empty() { SMALL } else { SMALL_SCROLL };
        let scrolls = !moves.is_empty() || large && just_moved;
        if large {
            self.rough.add(&changed);
        }
        let quality = match large {
            true if scrolls => quality.min(SCROLLED),
            true => quality,
            false => SHARP,
        };
        let along = if changed.is_empty() { SHARPEN } else { SHARPEN_ALONG };
        // What is scrolled does not rest, and what is empty needs nothing.
        let sharp = if scrolls { Region::none(size) } else { self.rough.take(along, rests) };
        if self.version != source.version {
            // Under the video the page still has what was there before.
            let kept = hidden.filter(|_| !self.pixels.is_empty()).map(|area| (area, part_of(&self.pixels, size, area)));
            match moved.filter(|_| near > 0) {
                // Only what is sent becomes as it should be. The rest is, as said, a little apart.
                Some(after) => {
                    self.pixels = after;
                    areas.iter().for_each(|area| copy_part(&source.pixels, &mut self.pixels, size, *area));
                    self.rough.add(&Region::difference(&self.pixels, &source.pixels, size));
                }
                None => {
                    self.pixels.clear();
                    self.pixels.extend_from_slice(&source.pixels);
                }
            }
            if let Some((area, kept)) = kept {
                put_part(&mut self.pixels, size, area, &kept);
            }
            if let Some(covered) = &covered {
                self.rough.remove(covered);
            }
            self.version = source.version;
        }
        sharp.areas().iter().for_each(|area| copy_part(&source.pixels, &mut self.pixels, size, *area));
        let parts = |areas: Vec<Area>, quality| areas.into_iter().map(move |area| (area, quality));
        Frame { moves, parts: parts(areas, quality).chain(parts(sharp.areas(), SHARP)).collect(), large, scrolls }
    }

    fn stop(&mut self, size: Size) {
        self.uncovered = self.film.take().map(|film| film.area);
        (self.ends, self.watch) = (true, Watch::new(size));
    }

    /// Begins to film, goes on or stops. Returns the messages for the page. An error if this PC
    /// cannot make video.
    fn film(&mut self, source: &Source, news: News, moving: Moving, now: Instant) -> Result<Vec<Message>, ()> {
        if let Some(film) = &self.film {
            let paused = || Region::of(source.size, film.area).numbers().all(|tile| source.rests(tile, now, PAUSED));
            if !news.can || self.watch.is_over(film.area, now) || paused() {
                self.stop(source.size);
            }
        }
        if !news.can || self.filmed == source.version {
            return Ok(vec![]);
        }
        if self.film.is_none()
            && !self.ends
            && !news.leaves
            && !self.pixels.is_empty()
            && let Some(area) = self.watch.video(now)
            && !self.moved.iter().any(|(at, moved)| now - *at < SCROLLS && moved.within(area).is_some())
        {
            self.film = Some(Film::new(area, moving.film).ok_or(())?);
            info!("filming {} x {} at {}, {}", area.right - area.left, area.bottom - area.top, area.left, area.top);
        }
        let Some(film) = self.film.as_mut().filter(|film| film.is_ready(now, news.taken)) else { return Ok(vec![]) };
        let Some(pieces) = film.next(&source.pixels, source.size.0, source.at.unwrap_or(now), now) else {
            self.stop(source.size);
            return Err(());
        };
        self.filmed = source.version;
        let area = film.area;
        let show = |piece: crate::film::Piece| {
            let begins = piece.begins.map(|name| {
                let (width, height) = (area.right - area.left, area.bottom - area.top);
                let place = json!({"t": "video", "x": area.left, "y": area.top, "w": width, "h": height, "kind": name});
                Message::text(place.to_string())
            });
            let data = [&[6, 0, 0, 0][..], &piece.time.to_le_bytes(), &piece.data].concat();
            begins.into_iter().chain([Message::binary(data)])
        };
        Ok(pieces.into_iter().flat_map(show).collect())
    }

    /// Parts that only moved, and what is still different after that, if it saves enough.
    /// Nothing goes in or out of `hidden`, which the page does not keep up to date.
    fn find_moves(&self, source: &Source, changed: &Region, hidden: Option<Area>) -> Option<Moved> {
        let (old, new, size) = (&self.pixels, &source.pixels, source.size);
        let try_it = |ways: Vec<Move>, near: u8| {
            let hides = |area: Area| hidden.is_some_and(|hidden| area.within(hidden).is_some());
            if ways.is_empty() || ways.iter().any(|way| hides(way.area) || hides(way.target())) {
                return None;
            }
            let mut moved = old.clone();
            ways.iter().for_each(|way| way.apply(&mut moved, size));
            let mut left = Region::beyond(&moved, new, size, near);
            hidden.iter().for_each(|hidden| left.remove(&Region::of(size, *hidden)));
            let worth = left.share() < changed.share() * WORTH_MOVING;
            worth.then_some(Moved { ways, left, after: moved, near })
        };
        let around = changed.areas().into_iter().reduce(Area::join)?;
        if source.slides
            && let Some(way) = moves::slid(old, new, size, around)
            && let Some(moved) = try_it(vec![way], NEAR)
        {
            return Some(moved);
        }
        let places: Vec<[i32; 4]> = source.places.iter().map(|(_, place)| *place).collect();
        let dragged = (places.len() > 1).then(|| moves::dragged(old, new, size, &places)).flatten();
        dragged.and_then(|way| try_it(vec![way], 0)).or_else(|| try_it(moves::scrolled(old, new, size, around), 0))
    }
}

/// Takes a part out of a picture.
fn part_of(pixels: &[u8], (width, _): Size, area: Area) -> Vec<u8> {
    let row = |row: u32| ((row * width + area.left) * 4) as usize..((row * width + area.right) * 4) as usize;
    (area.top..area.bottom).flat_map(|each| pixels[row(each)].iter().copied()).collect()
}

/// Copies a part from one picture into another.
fn copy_part(from: &[u8], to: &mut [u8], (width, _): Size, area: Area) {
    for row in area.top..area.bottom {
        let row = ((row * width + area.left) * 4) as usize..((row * width + area.right) * 4) as usize;
        to[row.clone()].copy_from_slice(&from[row]);
    }
}

/// Puts it back.
fn put_part(pixels: &mut [u8], (width, _): Size, area: Area, part: &[u8]) {
    let length = ((area.right - area.left) * 4) as usize;
    for (row, part) in (area.top..).zip(part.chunks_exact(length)) {
        pixels[((row * width + area.left) * 4) as usize..][..length].copy_from_slice(part);
    }
}

impl State {
    fn viewer(&mut self, number: u64) -> Option<&mut Viewer> {
        self.viewers.iter_mut().find(|each| each.number == number)
    }

    fn finger(&mut self, viewer: u64, number: i64, kind: Kind, (x, y): (f64, f64)) {
        let Some(monitor) = self.monitor.clone() else { return };
        if !self.choice.touch && kind != Kind::Up {
            return;
        }
        let used: Vec<u32> = self.viewers.iter().flat_map(|each| each.fingers.values().copied()).collect();
        let Some(viewer) = self.viewer(viewer) else { return };
        if kind == Kind::Down {
            let free = (0..FINGERS).find(|each| !used.contains(each));
            let Some(free) = free.filter(|_| !viewer.fingers.contains_key(&number)) else { return };
            viewer.fingers.insert(number, free);
        }
        let Some(&slot) = viewer.fingers.get(&number) else { return };
        if kind == Kind::Up {
            viewer.fingers.remove(&number);
        }
        let place =
            |part: f64, start: i32, length: u32| start + ((part * f64::from(length)) as i32).min(length as i32 - 1);
        let at = (place(x, monitor.left, monitor.width), place(y, monitor.top, monitor.height));
        self.strokes.push((slot, kind, at));
    }

    fn room(&self) -> Size {
        let rooms = self.viewers.iter().filter(|each| !each.preview).map(|each| each.room);
        let (width, height) = rooms.reduce(|a, b| (a.0.max(b.0), a.1.max(b.1))).unwrap_or(NO_ROOM);
        (width.min(LARGEST.0), height.min(LARGEST.1))
    }

    /// The pages that need pictures of what is shown now.
    fn needy(&self) -> impl Iterator<Item = &Viewer> {
        let panel = self.choice.monitor == PANEL;
        self.viewers.iter().filter(move |each| !(panel && each.draws_panel))
    }

    fn watched(&self) -> bool {
        self.needy().any(|each| !each.preview)
    }
}

/// Lets this program wait for single milliseconds, while it lives. Otherwise Windows wakes a
/// thread only every 15.6.
struct FineClock;

impl FineClock {
    fn start() -> Self {
        unsafe { timeBeginPeriod(1) };
        Self
    }
}

impl Drop for FineClock {
    fn drop(&mut self) {
        unsafe { timeEndPeriod(1) };
    }
}

/// What to do after waiting.
enum Next {
    Look,
    Send,
    Stop,
}

struct Worker<W, E> {
    stream: ScreenStream,
    windows: W,
    extra: E,
    /// The size that was asked for, if it was put on the desktop.
    extra_on: Option<Size>,
    on_place: Box<dyn Fn((i32, i32))>,
    /// When Windows last heard about the fingers.
    told: Instant,
    /// What each page shows.
    seen: HashMap<u64, Seen>,
    pace: Pace,
}

impl<W: Windows, E: Extra> Worker<W, E> {
    fn run(mut self) {
        // Left from a HubMods that could not put it away.
        if self.extra.ours() {
            say(self.extra.turn_off());
        }
        let stream = self.stream.clone();
        loop {
            {
                let mut state = stream.state();
                while !state.on && !state.quit {
                    state.strokes.clear();
                    state = stream.0.news.wait(state).unwrap_or_else(|broken| broken.into_inner());
                }
                if state.quit {
                    return;
                }
            }
            self.show();
            {
                let mut state = stream.state();
                (state.monitor, state.size) = (None, (0, 0));
                for viewer in &mut state.viewers {
                    viewer.under_way.clear();
                    viewer.fingers.clear();
                }
                state.strokes.clear();
            }
            self.windows.lift_all();
            say(self.put_away());
        }
    }

    /// Until it is turned off.
    fn show(&mut self) {
        let stream = self.stream.clone();
        let mut pictures: Option<W::Pictures> = None;
        // The last picture, and what it is a picture of.
        let (mut source, mut shown): (_, Option<(Size, Monitor)>) = (Source::default(), None);
        self.seen.clear();
        let start = Instant::now();
        let (mut look_again, mut moved, mut next_look, mut try_again) = (start, start, start, start);
        let _fine = FineClock::start();
        let mut seen: Option<Instant> = None; // when a display last showed it. The preview does not count
        let mut last_wanted = String::new();
        let mut problem = String::new();
        let (mut mirrored, mut look_for_window) = (false, start);
        loop {
            let now = Instant::now();
            let (wanted, room, anybody, rearrange) = {
                let mut state = stream.state();
                if state.choice.monitor != last_wanted {
                    last_wanted.clone_from(&state.choice.monitor);
                    seen = None; // that was something else
                }
                if state.watched() {
                    seen = Some(now);
                }
                let rearrange = std::mem::take(&mut state.rearrange);
                (state.choice.monitor.clone(), state.room(), state.needy().next().is_some(), rearrange)
            };
            let watched = seen.is_some_and(|seen| now.duration_since(seen) < self.pace.away);
            // Neither the extra monitor nor the browser of the panel stays when nobody looks.
            let shows_panel = shown.as_ref().map(|(_, each)| each.device == PANEL);
            let to_put_away = self.extra_on.is_some() || shows_panel.is_some_and(|panel| panel || wanted == PANEL);
            if !anybody && !to_put_away {
                next_look = now + self.pace.calm;
            } else {
                if rearrange || now >= look_again || pictures.is_none() {
                    look_again = now + self.pace.look_again;
                    let monitor = self.arrange(&wanted, room, watched, anybody).unwrap_or_else(|error| {
                        if problem != error {
                            warn!("the extra monitor: {error}");
                            problem = error;
                        }
                        None
                    });
                    let wish = monitor.map(|monitor| (fit(monitor.size(), room), monitor));
                    if wish != shown || pictures.is_none() {
                        pictures = None; // before the next one: Windows allows only one for each screen
                        if wish != shown {
                            try_again = now;
                        }
                        shown = wish;
                        if let Some((size, monitor)) = shown.as_ref().filter(|_| now >= try_again) {
                            match self.windows.pictures(monitor, *size) {
                                Ok(found) => {
                                    let (width, height) = monitor.size();
                                    info!("showing {}, {width} x {height} as {} x {}", monitor.device, size.0, size.1);
                                    (pictures, problem) = (Some(found), String::new());
                                }
                                Err(error) => {
                                    if problem != error {
                                        warn!("{error}");
                                        problem = error;
                                    }
                                    try_again = now + self.pace.look_again;
                                }
                            }
                        }
                        source = Source {
                            size: shown.as_ref().map_or((0, 0), |(size, _)| *size),
                            slides: shown.as_ref().is_some_and(|(_, monitor)| monitor.device == PANEL),
                            ..Source::default()
                        };
                        self.present(shown.as_ref().filter(|_| pictures.is_some()));
                    }
                }
                if now >= look_for_window
                    && let Some((_, monitor)) = &shown
                {
                    look_for_window = now + self.pace.window;
                    let preview = stream.state().viewers.iter().any(|each| each.preview);
                    mirrored = preview && self.windows.shows_our_window(monitor);
                }
                if pictures.as_ref().is_some_and(Pictures::broken) {
                    pictures = None;
                    try_again = now + self.pace.look_again;
                }
                if let Some(pictures) = &mut pictures {
                    if now >= next_look {
                        if pictures.grab() == Grab::New && source.see(pictures.pixels(), now) {
                            source.at = pictures.at().or(Some(now));
                            moved = now;
                        }
                        // Only of a screen that is not shrunk: otherwise nothing moves by whole pixels.
                        let front = shown.as_ref().filter(|(size, monitor)| monitor.size() == *size);
                        source.see_front(front.and_then(|(_, monitor)| self.windows.front_window(monitor)), now);
                        let pace = match now.duration_since(moved) < self.pace.calm_after {
                            _ if pictures.eager() => self.pace.eager,
                            true => self.pace.quick,
                            false => self.pace.calm,
                        };
                        next_look = now + pace;
                    }
                    if !source.pixels.is_empty() {
                        self.send(&source, now, mirrored);
                    }
                } else {
                    next_look = now + self.pace.not_there;
                }
            }
            loop {
                match self.wait(next_look) {
                    Next::Look => break,
                    Next::Stop => return,
                    Next::Send if stream.state().rearrange => break,
                    Next::Send => {
                        if source.pixels.is_empty() {
                            break;
                        }
                        self.send(&source, Instant::now(), mirrored);
                    }
                }
            }
        }
    }

    /// Tells the pages which screen they get now.
    fn present(&mut self, shown: Option<&(Size, Monitor)>) {
        self.seen.clear(); // the pages start with an empty picture
        let mut state = self.stream.state();
        let Some((size, monitor)) = shown else {
            state.monitor = None;
            return;
        };
        (state.monitor, state.size) = (Some(monitor.clone()), *size);
        for viewer in &mut state.viewers {
            let _ = viewer.out.send(about(*size));
        }
        if state.choice.monitor == EXTRA && state.place != Some((monitor.left, monitor.top)) {
            state.place = Some((monitor.left, monitor.top));
            drop(state);
            (self.on_place)((monitor.left, monitor.top));
        }
    }

    /// Passes on touches at once, and otherwise waits for `until` or for news.
    fn wait(&mut self, until: Instant) -> Next {
        let stream = self.stream.clone();
        let mut state = stream.state();
        loop {
            let strokes = std::mem::take(&mut state.strokes);
            if !strokes.is_empty() {
                drop(state);
                for (number, kind, at) in strokes {
                    self.windows.finger(number, kind, at);
                }
                self.told = Instant::now();
                state = stream.state();
                continue;
            }
            if !state.on || state.quit {
                return Next::Stop;
            }
            if std::mem::take(&mut state.news) {
                return Next::Send;
            }
            let now = Instant::now();
            if now >= until {
                return Next::Look;
            }
            let held = state.viewers.iter().any(|each| !each.fingers.is_empty());
            let hold = self.told + self.pace.hold;
            if held && now >= hold {
                drop(state);
                self.windows.hold();
                self.told = now;
                state = stream.state();
                continue;
            }
            let end = if held { until.min(hold) } else { until };
            let waited = stream.0.news.wait_timeout(state, end.saturating_duration_since(now));
            state = waited.unwrap_or_else(|broken| broken.into_inner()).0;
        }
    }

    /// Gives every page that is ready what it needs. `mirrored` is whether the preview shows itself.
    fn send(&mut self, source: &Source, now: Instant, mirrored: bool) {
        struct Page {
            number: u64,
            quality: u8,
            slow: bool,
            /// Whether it can take another picture.
            ready: bool,
            news: News,
            out: UnboundedSender<Message>,
        }
        let (pages, moving): (Vec<_>, _) = {
            let state = self.stream.state();
            self.seen.retain(|number, _| state.needy().any(|viewer| viewer.number == *number));
            let page = |viewer: &Viewer| {
                let slow = mirrored && viewer.preview;
                let waits = slow && viewer.next_at.is_some_and(|next| now < next);
                Page {
                    number: viewer.number,
                    quality: viewer.quality.round() as u8,
                    slow,
                    ready: viewer.is_ready(now) && !waits,
                    news: viewer.news,
                    out: viewer.out.clone(),
                }
            };
            (state.needy().map(page).collect(), Moving::of(state.choice.quality))
        };
        for page in pages {
            let seen = self.seen.entry(page.number).or_insert_with(|| {
                // What it said until now was about the video of another screen.
                let ends = page.news.plays || page.news.taken > 0;
                Seen { ends, ..Seen::new(source.size) }
            });
            match seen.film(source, page.news, moving, now) {
                Ok(messages) => messages.into_iter().for_each(|message| _ = page.out.send(message)),
                Err(()) => {
                    self.stream.state().viewer(page.number).into_iter().for_each(|viewer| viewer.news.can = false)
                }
            }
            if !page.ready {
                continue;
            }
            let plays = page.news.plays && seen.film.is_some();
            let news = source.version - seen.version;
            let frame = seen
                .next(source, page.quality, plays, now, |tile| !page.slow && source.rests(tile, now, self.pace.rest));
            seen.at = now;
            if let Some(area) = frame.moves.iter().map(Move::target).reduce(Area::join) {
                if seen.moved.len() == 8 {
                    seen.moved.pop_front();
                }
                seen.moved.push_back((now, area));
            }
            if !frame.moves.is_empty() || !frame.parts.is_empty() {
                let message = pack(&source.pixels, source.size, &frame.moves, &frame.parts);
                if let Some(viewer) = self.stream.state().viewer(page.number) {
                    let Frame { large, scrolls, .. } = frame;
                    viewer.under_way.push_back(Sent { at: now, large, scrolls, bytes: message.len(), news });
                    viewer.last_sent = Some(now);
                    viewer.next_at = page.slow.then(|| now + self.pace.preview);
                    viewer.report.2 += message.len();
                    viewer.report.4 += u32::from(!frame.moves.is_empty());
                }
                let _ = page.out.send(Message::binary(message));
            }
            if std::mem::take(&mut seen.ends) {
                if let Some(viewer) = self.stream.state().viewer(page.number) {
                    viewer.news = News { can: viewer.news.can, leaves: viewer.news.can, ..News::default() };
                }
                let _ = page.out.send(Message::text(json!({"t": "video"}).to_string()));
            }
        }
    }

    // ---- which screen

    /// The screen to show now. Adds the extra monitor to the desktop, or takes it away.
    fn arrange(&mut self, wanted: &str, room: Size, watched: bool, anybody: bool) -> Result<Option<Monitor>, String> {
        if wanted != EXTRA || !watched {
            self.put_away()?;
        }
        if wanted == PANEL {
            // As large as the display, in even numbers. The preview alone is reason enough for it.
            let (width, height) = fit(room, room);
            let panel = Monitor { device: PANEL.into(), left: 0, top: 0, width, height, main: false };
            return Ok((watched || anybody).then_some(panel));
        }
        if wanted != EXTRA {
            return Ok(choose(&self.windows.monitors(), wanted).cloned());
        }
        // Never another screen instead: the user did not choose to show that one.
        if !watched || !self.extra.ours() {
            return Ok(None);
        }
        let Some((name, attached)) = self.extra.find() else { return Ok(None) };
        let size = self.extra.size_for(room);
        // Only when needed, or the user could not disconnect it or change its size in Windows.
        if self.extra_on.is_none() || (attached && self.extra_on != Some(size)) {
            let place = self.stream.state().place;
            let beside = self.windows.monitors().iter().map(|each| each.left + each.width as i32).max().unwrap_or(0);
            self.extra.turn_on(size, place.unwrap_or((beside, 0)))?;
        }
        self.extra_on = Some(size);
        Ok(self.windows.monitors().into_iter().find(|each| each.device == name))
    }

    fn put_away(&mut self) -> Result<(), String> {
        if self.extra_on.take().is_some() { self.extra.turn_off() } else { Ok(()) }
    }
}

fn say(result: Result<(), String>) {
    if let Err(error) = result {
        warn!("the extra monitor: {error}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn viewer(choice: u8) -> Viewer {
        let (now, moving) = (Instant::now(), Moving::of(choice));
        Viewer {
            number: 1,
            out: tokio::sync::mpsc::unbounded_channel().0,
            preview: false,
            draws_panel: false,
            room: NO_ROOM,
            under_way: VecDeque::new(),
            last_sent: None,
            trip: Duration::ZERO,
            quality: moving.best,
            next_at: None,
            report: (now, 0, 0, Duration::ZERO, 0),
            scrolled: (None, vec![]),
            news: News::default(),
            fingers: BTreeMap::new(),
        }
    }

    /// The quality of large pictures after many that took so long.
    fn after(viewer: &mut Viewer, choice: u8, trip: u64) -> f32 {
        let start = Instant::now();
        for _ in 0..60 {
            let (large, scrolls) = (true, false);
            viewer.under_way.push_back(Sent { at: start, large, scrolls, bytes: 0, news: 1 });
            viewer.arrived(start + Duration::from_millis(trip), Moving::of(choice), [0.0; 2]);
        }
        viewer.quality
    }

    #[test]
    fn the_choice_decides_between_quality_and_speed() {
        // As fast as the Nest Hub is with a video: all stay at their best.
        for (choice, best) in [(85, 92.0), (70, 84.0)] {
            assert_eq!(after(&mut viewer(choice), choice, 35), best);
        }
        // A slower display: only the best quality does not give in.
        assert_eq!([85, 70, 50].map(|choice| after(&mut viewer(choice), choice, 80)), [92.0, 62.0, 40.0]);
        assert_eq!(after(&mut viewer(85), 85, 300), 84.0);
        // It recovers, and follows a new choice.
        let mut one = viewer(50);
        assert_eq!([after(&mut one, 50, 200), after(&mut one, 50, 20), after(&mut one, 85, 20)], [40.0, 68.0, 92.0]);
    }

    #[test]
    fn large_changes_are_never_in_full_colour_and_sharp_ones_always() {
        assert!(Moving::of(100).best < f32::from(FULL_COLOUR) && SHARP == FULL_COLOUR);
    }
}
