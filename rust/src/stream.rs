//! Sends a Windows screen to the pages, as fast as each of them can draw.
//!
//! A page confirms every picture it has drawn. Until then at most one more is under way, and
//! what changes meanwhile is collected. So a slow display gets fewer pictures, but never old
//! ones.
//!
//! If the extra monitor is chosen, it is part of the desktop only while a display shows it, so
//! that no window gets lost on it.
//!
//! All of it runs on one thread, because Windows ties pictures and touches to a thread.

use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use axum::extract::ws::Message;
use log::{info, warn};
use serde_json::json;
use tokio::sync::mpsc::UnboundedSender;

use crate::display::{self, Monitor, Size, choose, fit};
use crate::grab::{Grab, Grabber};
use crate::picture::{Area, difference, pack};
use crate::settings::DisplayChoice;
use crate::touch::{FINGERS, Kind, Touch};

const UNDER_WAY: u32 = 2;
const SHARP: u8 = 92;
const LARGEST: Size = (1920, 1200);
const NO_ROOM: Size = (1024, 600);
/// Stands for the extra monitor in the settings, because Windows' name for it changes.
pub const EXTRA: &str = "virtual";

/// How often things happen. The tests are in a hurry.
#[derive(Clone, Copy)]
pub struct Pace {
    /// Between looks at the screen where looking costs nothing.
    pub eager: Duration,
    /// Between looks where each takes long: while something moves, and otherwise.
    pub quick: Duration,
    pub calm: Duration,
    pub calm_after: Duration,
    /// After so long without a change, the picture is sent once more, but sharp.
    pub still: Duration,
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
            eager: ms(12), // Windows wakes a thread every 15.6 ms, so this is 64 times a second and 16 would be 32
            quick: ms(33),
            calm: ms(125),
            calm_after: ms(1000),
            still: ms(400),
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
    /// Whether looking costs nothing while nothing changes.
    fn eager(&self) -> bool;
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
#[derive(Default)]
pub struct Desktop {
    touch: Option<Touch>,
}

impl Pictures for Grabber {
    fn grab(&mut self) -> Grab {
        Grabber::grab(self)
    }
    fn pixels(&self) -> &[u8] {
        Grabber::pixels(self)
    }
    fn eager(&self) -> bool {
        self.uses_card()
    }
}

impl Desktop {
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
    type Pictures = Grabber;

    fn monitors(&mut self) -> Vec<Monitor> {
        display::monitors()
    }
    fn pictures(&mut self, monitor: &Monitor, size: Size) -> Result<Grabber, String> {
        Grabber::new(monitor.clone(), size).map_err(|error| error.to_string())
    }
    fn finger(&mut self, number: u32, kind: Kind, at: (i32, i32)) {
        self.touch(|touch| touch.finger(number, kind, at));
    }
    fn hold(&mut self) {
        self.touch(Touch::hold);
    }
    fn lift_all(&mut self) {
        if self.touch.is_some() {
            self.touch(Touch::lift_all);
        }
    }
    fn shows_our_window(&mut self, monitor: &Monitor) -> bool {
        display::shows_our_window(monitor)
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
struct Viewer {
    number: u64,
    out: UnboundedSender<Message>,
    preview: bool,
    /// Its size in pixels.
    room: Size,
    under_way: u32,
    changed: Option<Area>,
    /// Sent in the chosen quality, but not yet sharp.
    rough: Option<Area>,
    next_at: Option<Instant>,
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

    /// Returns the number of the new viewer.
    pub fn join(&self, out: UnboundedSender<Message>, preview: bool) -> u64 {
        let mut number = 0;
        self.tell(|state| {
            state.numbers += 1;
            number = state.numbers;
            let known = state.size.0 > 0;
            if known {
                let _ = out.send(about(state.size));
            }
            state.viewers.push(Viewer {
                number,
                out,
                preview,
                room: NO_ROOM,
                under_way: 0,
                changed: known.then(|| Area::whole(state.size)),
                rough: None,
                next_at: None,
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

    pub fn drawn(&self, viewer: u64) {
        self.tell(|state| {
            if let Some(viewer) = state.viewer(viewer) {
                viewer.under_way = viewer.under_way.saturating_sub(1);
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

    fn watched(&self) -> bool {
        self.viewers.iter().any(|each| !each.preview)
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
                    (viewer.changed, viewer.rough, viewer.under_way) = (None, None, 0);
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
        let (mut before, mut shown) = (Vec::new(), None); // the last picture, and what it is a picture of
        let start = Instant::now();
        let (mut look_again, mut moved, mut next_look) = (start, start, start);
        let mut seen: Option<Instant> = None; // when a display last showed it. The preview does not count
        let mut problem = String::new();
        let (mut mirrored, mut look_for_window) = (false, start);
        loop {
            let now = Instant::now();
            let (wanted, room, anybody, rearrange) = {
                let mut state = stream.state();
                if state.watched() {
                    seen = Some(now);
                }
                let rearrange = std::mem::take(&mut state.rearrange);
                (state.choice.monitor.clone(), state.room(), !state.viewers.is_empty(), rearrange)
            };
            let watched = seen.is_some_and(|seen| now.duration_since(seen) < self.pace.away);
            if !anybody && self.extra_on.is_none() {
                next_look = now + self.pace.calm;
            } else {
                if rearrange || now >= look_again || pictures.is_none() {
                    look_again = now + self.pace.look_again;
                    let monitor = self.arrange(&wanted, room, watched).unwrap_or_else(|error| {
                        if problem != error {
                            warn!("the extra monitor: {error}");
                            problem = error;
                        }
                        None
                    });
                    let wish = monitor.map(|monitor| (fit(monitor.size(), room), monitor));
                    if wish != shown || pictures.is_none() {
                        pictures = None; // before the next one: Windows allows only one for each screen
                        shown = wish;
                        if let Some((size, monitor)) = &shown {
                            pictures = self.windows.pictures(monitor, *size).inspect_err(|error| warn!("{error}")).ok();
                            if pictures.is_some() {
                                let (width, height) = monitor.size();
                                info!("showing {}, {width} x {height} as {} x {}", monitor.device, size.0, size.1);
                            }
                        }
                        before.clear();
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
                if let Some(pictures) = &mut pictures {
                    let size = shown.as_ref().map_or((0, 0), |(size, _)| *size);
                    if now >= next_look {
                        if pictures.grab() == Grab::New {
                            let area = if before.is_empty() {
                                Some(Area::whole(size))
                            } else {
                                difference(&before, pictures.pixels(), size)
                            };
                            if let Some(area) = area {
                                moved = now;
                                before.clear();
                                before.extend_from_slice(pictures.pixels());
                                for viewer in &mut stream.state().viewers {
                                    viewer.changed = Some(viewer.changed.map_or(area, |changed| changed.join(area)));
                                }
                            }
                        }
                        let pace = match now.duration_since(moved) < self.pace.calm_after {
                            _ if pictures.eager() => self.pace.eager,
                            true => self.pace.quick,
                            false => self.pace.calm,
                        };
                        next_look = now + pace;
                    }
                    if !before.is_empty() {
                        self.send(&before, size, now, now.duration_since(moved) > self.pace.still, mirrored);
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
                        if let (false, Some((size, _))) = (before.is_empty(), &shown) {
                            let now = Instant::now();
                            self.send(&before, *size, now, now.duration_since(moved) > self.pace.still, mirrored);
                        } else {
                            break;
                        }
                    }
                }
            }
        }
    }

    /// Tells the pages which screen they get now.
    fn present(&mut self, shown: Option<&(Size, Monitor)>) {
        let mut state = self.stream.state();
        let Some((size, monitor)) = shown else {
            state.monitor = None;
            return;
        };
        (state.monitor, state.size) = (Some(monitor.clone()), *size);
        for viewer in &mut state.viewers {
            let _ = viewer.out.send(about(*size));
            (viewer.changed, viewer.rough) = (Some(Area::whole(*size)), None);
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

    /// `mirrored` is whether the preview shows itself.
    fn send(&self, pixels: &[u8], size: Size, now: Instant, still: bool, mirrored: bool) {
        // Decided while nobody else can change it, packed while they can.
        let jobs: Vec<_> = {
            let mut state = self.stream.state();
            let quality = state.choice.quality;
            let mut jobs = Vec::new();
            for viewer in &mut state.viewers {
                let slow = mirrored && viewer.preview;
                if viewer.under_way >= UNDER_WAY || (slow && viewer.next_at.is_some_and(|next| now < next)) {
                    continue;
                }
                let job = if let Some(changed) = viewer.changed.take() {
                    let area = changed.whole_blocks(size);
                    viewer.rough = Some(viewer.rough.map_or(area, |rough| rough.join(area)));
                    (area, quality)
                } else if let Some(rough) = viewer.rough.take_if(|_| still && !slow) {
                    (rough, SHARP)
                } else {
                    continue;
                };
                viewer.under_way += 1;
                if slow {
                    viewer.next_at = Some(now + self.pace.preview);
                }
                jobs.push((job, viewer.out.clone()));
            }
            jobs
        };
        let mut packed: HashMap<(Area, u8), Message> = HashMap::new();
        for ((area, quality), out) in jobs {
            let message =
                packed.entry((area, quality)).or_insert_with(|| Message::binary(pack(pixels, size, area, quality)));
            let _ = out.send(message.clone());
        }
    }

    // ---- which screen

    /// The screen to show now. Adds the extra monitor to the desktop, or takes it away.
    fn arrange(&mut self, wanted: &str, room: Size, watched: bool) -> Result<Option<Monitor>, String> {
        if wanted != EXTRA || !watched {
            self.put_away()?;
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
