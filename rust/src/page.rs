//! Serves the page on the Hub and carries images and touches over a WebSocket.

use std::collections::{BTreeMap, BTreeSet, VecDeque};
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use axum::Router;
use axum::body::{Body, Bytes};
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{ConnectInfo, DefaultBodyLimit, Extension, Request, State as From};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{any, get, post};
use axum::serve::ListenerExt;
use futures_util::{SinkExt, StreamExt};
use log::{info, warn};
use serde_json::{Map, Value, json};
use tokio::net::TcpListener;
use tokio::sync::mpsc::{UnboundedSender, unbounded_channel};
use tokio::time::{interval, interval_at};
use tokio_util::sync::CancellationToken;

use crate::clock::minute_of_day;
use crate::dock::{Part, Stroke};
use crate::gateway;
use crate::models::Model;
use crate::phonebox::PhoneBox;
use crate::screens::{Answer, Known, Screens};
use crate::secrets::{fingerprint, hex, token};
use crate::settings::Mode;
use crate::stream::ScreenStream;
use crate::touch::Kind;

const COOKIE: &str = "hubmods";
/// Holds the key of a page that draws the panel itself.
const PANEL_COOKIE: &str = "panel";
/// A page that ends sooner after it began with that may have ended because of it.
const EARLY: Duration = Duration::from_secs(60);
/// After so many times in a row, the screen only gets pictures of the panel, for so long.
const TOO_OFTEN: u32 = 3;
const ONLY_PICTURES: Duration = Duration::from_secs(3600);
/// A page that is open for longer, in seconds, was only cut off for a moment.
const NEW_PAGE: u64 = 30;
/// Only our own window may show our pages inside it. Another site could lead clicks to them.
const FRAMED_BY: &str = "frame-ancestors 'self' http://hubmods.localhost http://127.0.0.1:*";
const YEARS_10: u32 = 10 * 365 * 24 * 3600;
const STRIP_PARTS: usize = 60;
/// Of an hour, at one every 15 seconds.
const LOADS: usize = 240;
/// How often the log hears about the load.
const TELL_LOAD: Duration = Duration::from_secs(600);
const LONGEST_MESSAGE: usize = 4096;
/// A page that says nothing for longer is asked whether it is still there.
const QUIET: Duration = Duration::from_secs(10);
/// So often a page hears that this PC is still there.
const ALIVE: Duration = Duration::from_secs(5);
const ANSWER_TIME: Duration = Duration::from_secs(5);

/// All files of the page, by name.
macro_rules! files {
    ($($name:literal: $kind:literal),* $(,)?) => {
        &[$(($name, $kind, include_bytes!(concat!("../../web/", $name)))),*]
    };
}
const FILES: &[(&str, &str, &[u8])] = files! {
    "browser.js": "text/javascript; charset=utf-8",
    "dashhub.js": "text/javascript; charset=utf-8",
    "deck.css": "text/css; charset=utf-8",
    "deck.js": "text/javascript; charset=utf-8",
    "index.html": "text/html; charset=utf-8",
    "join.html": "text/html; charset=utf-8",
    "keepalive.png": "image/png",
    "load.js": "text/javascript; charset=utf-8",
    "panel.js": "text/javascript; charset=utf-8",
    "receiver.js": "text/javascript; charset=utf-8",
    "screen.js": "text/javascript; charset=utf-8",
    "silence.wav": "audio/wav",
};

/// What someone did on a page.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Action {
    Key {
        key: u8,
        down: bool,
    },
    Dial {
        dial: u8,
        down: bool,
    },
    Turn {
        dial: u8,
        steps: i32,
    },
    Strip(Stroke),
    /// Any touch, whatever it did. The clock is gone already.
    Touch,
    /// Asks for something else to show.
    Mode(Mode),
}

struct Page {
    number: u64,
    remote: String,
    /// The id of an allowed browser.
    screen: Option<String>,
    /// Its part in showing a Windows screen.
    viewer: Option<u64>,
    preview: bool,
    out: UnboundedSender<Message>,
    end: CancellationToken,
    held: BTreeSet<u8>,
    held_dials: BTreeSet<u8>,
    hidden_since: Option<Instant>,
    loads: VecDeque<Load>,
    /// When the log last heard about them.
    told: Option<Instant>,
    /// Opens the panel to it, as long as it is connected.
    key: String,
    /// Since when it draws the panel itself, or tries to.
    draws: Option<Instant>,
    /// Whether it does, and whether it said that it cannot.
    ready: bool,
    cannot: bool,
}

/// What screens need that draw the panel themselves.
#[derive(Clone)]
pub struct Direct {
    pub phonebox: PhoneBox,
    /// How large all on it is, in percent.
    pub zoom: u8,
}

/// How much a page asks of its screen, as far as the page can see that.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Load {
    /// Pictures a second, or none while something covers the page.
    pub frames: Option<f64>,
    /// How late timers are, in milliseconds.
    pub late: f64,
    /// Bytes: of the page, if its browser says so, with its unpacked pictures, and what it keeps.
    pub memory: Option<f64>,
    pub stored: f64,
    /// Bytes a second from this PC.
    pub speed: f64,
    /// Seconds since the page was opened.
    pub up: f64,
}

/// What a screen said about its load.
#[derive(Clone, Debug)]
pub struct Loads {
    /// The id of an allowed browser, or none for the Google display.
    pub screen: Option<String>,
    pub now: Load,
    /// The fewest pictures and the latest timers of the last hour, and the memory at its beginning.
    pub fewest: Option<f64>,
    pub latest: f64,
    pub before: Option<f64>,
}

struct State {
    model: &'static Model,
    grid: (u8, u8),
    look: Map<String, Value>,
    hub_host: String,
    this_pc: String,
    screens: Screens,
    actions: UnboundedSender<Action>,
    stream: Option<ScreenStream>,
    mode: Mode,
    /// What it has buttons for.
    ways: Vec<Mode>,
    /// None if screens are to get pictures of the panel.
    direct: Option<Direct>,
    /// The port of DashHub, or 0 while it does not run.
    dashhub: u16,
    /// By address: how often in a row a page ended early that drew the panel itself, and when last.
    trouble: BTreeMap<String, (u32, Instant)>,
    /// Where a screen is among the pages of the panel, for the preview.
    at: f64,
    /// Whether it shows the night screen there, if a screen said so.
    night: Option<bool>,
    /// What was asked of PhoneBox and refused. The log hears of each only once.
    refused: BTreeSet<String>,
    images: BTreeMap<u8, Bytes>,
    /// Parts of the touch strip, oldest first.
    strip: Vec<(Part, Bytes)>,
    points: BTreeMap<u8, [u8; 3]>,
    brightness: u8,
    app: bool,
    /// The time to show instead of the deck.
    clock: Option<String>,
    pages: Vec<Page>,
    numbers: u64,
}

struct Shared {
    state: Mutex<State>,
    /// A page that stayed open while HubMods was updated notices the new one.
    build: String,
}

/// Cheap to clone: all clones are the same page server.
#[derive(Clone)]
pub struct HubPage(Arc<Shared>);

impl HubPage {
    pub fn new(
        model: &'static Model,
        grid: (u8, u8),
        look: Map<String, Value>,
        screens: Screens,
        actions: UnboundedSender<Action>,
    ) -> Self {
        let state = State {
            model,
            grid,
            look,
            hub_host: String::new(),
            this_pc: "127.0.0.1".into(),
            screens,
            actions,
            stream: None,
            mode: Mode::Deck,
            ways: vec![],
            direct: None,
            dashhub: 0,
            trouble: BTreeMap::new(),
            at: 0.0,
            night: None,
            refused: BTreeSet::new(),
            images: BTreeMap::new(),
            strip: Vec::new(),
            points: BTreeMap::new(),
            brightness: 100,
            app: false,
            clock: None,
            pages: Vec::new(),
            numbers: 0,
        };
        let all: Vec<u8> = FILES.iter().flat_map(|(_, _, bytes)| bytes.iter().copied()).collect();
        Self(Arc::new(Shared { state: Mutex::new(state), build: fingerprint(all)[..12].into() }))
    }

    fn state(&self) -> MutexGuard<'_, State> {
        self.0.state.lock().unwrap_or_else(|broken| broken.into_inner())
    }

    /// Serves until `end`. Returns the address, or why the port cannot be used.
    pub async fn start(&self, address: SocketAddr, end: CancellationToken) -> std::io::Result<SocketAddr> {
        let listener = TcpListener::bind(address).await?;
        let address = listener.local_addr()?;
        // Windows would let another program take over the same port for this PC alone, as PhoneBox
        // does. With one of our own there, the other one notices and takes another port.
        let here = SocketAddr::from((Ipv4Addr::LOCALHOST, address.port()));
        let here = if address.ip().is_unspecified() { TcpListener::bind(here).await.ok() } else { None };
        let router = Router::new()
            .route("/ws", get(socket))
            .route("/join", post(join))
            .route("/panel/", any(panel))
            .route("/panel/{*file}", any(panel))
            .route("/agent/api/{*question}", any(panel))
            .fallback(file)
            .layer(DefaultBodyLimit::max(LONGEST_MESSAGE))
            .layer(middleware::from_fn_with_state(self.clone(), guard))
            .with_state(self.clone())
            .into_make_service_with_connect_info::<SocketAddr>();
        // Touches are small and must not wait for more to send.
        let quick = |listener: TcpListener| listener.tap_io(|stream| _ = stream.set_nodelay(true));
        if let Some(here) = here {
            let (router, end) = (router.clone(), end.clone());
            tokio::spawn(async move {
                tokio::select! {
                    _ = axum::serve(quick(here), router) => {}
                    () = end.cancelled() => {}
                }
            });
        }
        let page = self.clone();
        tokio::spawn(async move {
            tokio::select! {
                _ = axum::serve(quick(listener), router) => {}
                () = end.cancelled() => {}
            }
            for page in &page.state().pages {
                page.end.cancel();
            }
        });
        Ok(address)
    }

    // ---- what the Hub itself is doing

    pub fn on_hub(&self) -> bool {
        let state = self.state();
        state.pages.iter().any(|page| page.remote == state.hub_host)
    }

    /// How long the Hub has been covering the page.
    pub fn hidden_for(&self) -> Duration {
        let state = self.state();
        let hub = state.pages.iter().filter(|page| page.remote == state.hub_host);
        let since: Option<Vec<Instant>> = hub.map(|page| page.hidden_since).collect();
        since.unwrap_or_default().into_iter().max().map_or(Duration::ZERO, |since| since.elapsed())
    }

    /// How hard the screens work that are open now. Nothing of the preview and of this PC.
    pub fn loads(&self) -> Vec<Loads> {
        let state = self.state();
        let real = state.pages.iter().filter(|page| page.screen.is_some() || page.remote == state.hub_host);
        real.filter_map(|page| {
            let loads = &page.loads;
            Some(Loads {
                screen: page.screen.clone().filter(|_| page.remote != state.hub_host),
                now: *loads.back()?,
                fewest: loads.iter().filter_map(|each| each.frames).reduce(f64::min),
                latest: loads.iter().map(|each| each.late).fold(0.0, f64::max),
                before: loads.iter().find_map(|each| each.memory),
            })
        })
        .collect()
    }

    /// The allowed browsers that show the deck now.
    pub fn screens_here(&self) -> BTreeSet<String> {
        self.state().pages.iter().filter_map(|page| page.screen.clone()).collect()
    }

    pub fn with_screens<T>(&self, act: impl FnOnce(&mut Screens) -> T) -> T {
        act(&mut self.state().screens)
    }

    pub fn known_screens(&self) -> Vec<Known> {
        self.state().screens.known.clone()
    }

    pub fn forget_screen(&self, id: &str) {
        let mut state = self.state();
        state.screens.forget(id);
        for page in state.pages.iter().filter(|page| page.screen.as_deref() == Some(id)) {
            page.end.cancel();
        }
    }

    // ---- from the settings

    pub fn set_hub(&self, host: &str) {
        self.state().hub_host = host.into();
    }

    pub fn set_stream(&self, stream: ScreenStream) {
        self.state().stream = Some(stream);
    }

    /// For tests: which address counts as this PC.
    pub fn set_this_pc(&self, address: &str) {
        self.state().this_pc = address.into();
    }

    pub fn set_grid(&self, model: &'static Model, grid: (u8, u8)) {
        let mut state = self.state();
        state.let_go();
        if model != state.model {
            state.images.clear();
            state.strip.clear();
            state.points.clear();
        }
        (state.model, state.grid) = (model, grid);
        let mut messages = vec![state.layout(), state.points_message()];
        messages.extend(state.pictures());
        messages.into_iter().for_each(|message| state.send(&message));
    }

    /// What to show. The page gets a button for each of `ways`.
    pub fn set_mode(&self, mode: Mode, ways: Vec<Mode>) {
        let mut state = self.state();
        if mode != Mode::Deck {
            state.let_go();
        }
        (state.mode, state.ways) = (mode, ways);
        for page in &state.pages {
            let _ = page.out.send(state.mode_message(page));
        }
    }

    /// Changes only the buttons, if they are others now.
    pub fn set_ways(&self, ways: Vec<Mode>) {
        let mut state = self.state();
        // A mode that was chosen meanwhile brings its own.
        if state.ways != ways && !ways.contains(&state.mode) {
            state.ways = ways;
            for page in &state.pages {
                let _ = page.out.send(state.mode_message(page));
            }
        }
    }

    /// Whether screens may draw the panel themselves. They hear of it with the next mode.
    pub fn set_direct(&self, direct: Option<Direct>) {
        let mut state = self.state();
        state.trouble.clear();
        state.direct = direct;
    }

    pub fn set_look(&self, look: Map<String, Value>) {
        let mut state = self.state();
        state.look = look;
        state.send(&state.look_message());
    }

    // ---- from the dock

    pub fn image(&self, key: u8, jpeg: Vec<u8>) {
        let mut state = self.state();
        let message = image_message(key, &jpeg);
        state.images.insert(key, message.clone());
        if state.visible(key) {
            state.send(&Message::Binary(message));
        }
    }

    pub fn strip_image(&self, part: Part, jpeg: &[u8]) {
        let mut state = self.state();
        let message = strip_message(part, jpeg);
        state.strip.retain(|(old, _)| !covers(part, *old));
        state.strip.push((part, message.clone()));
        if state.strip.len() > STRIP_PARTS {
            state.strip.remove(0); // animations can use ever different places
        }
        state.send(&Message::Binary(message));
    }

    pub fn set_point(&self, point: u8, colour: [u8; 3]) {
        let mut state = self.state();
        state.points.insert(point, colour);
        state.send(&state.points_message());
    }

    /// One key, or everything.
    pub fn clear(&self, key: Option<u8>) {
        let mut state = self.state();
        match key {
            Some(key) => _ = state.images.remove(&key),
            None => {
                state.images.clear();
                state.strip.clear();
            }
        }
        state.send(&text(&json!({"t": "clear", "k": key})));
    }

    pub fn set_brightness(&self, percent: u8) {
        let mut state = self.state();
        state.brightness = percent;
        state.send(&text(&json!({"t": "brightness", "v": percent})));
    }

    pub fn set_app(&self, connected: bool) {
        let mut state = self.state();
        state.app = connected;
        state.send(&text(&json!({"t": "status", "app": connected})));
    }

    pub fn set_clock(&self, time: Option<String>) {
        self.state().set_clock(time);
    }

    /// Where the pages find DashHub, or 0 while it does not run.
    pub fn set_dashhub(&self, port: u16) {
        let mut state = self.state();
        if std::mem::replace(&mut state.dashhub, port) != port && state.mode == Mode::DashHub {
            for page in &state.pages {
                let _ = page.out.send(state.mode_message(page));
            }
        }
    }
}

/// Whether the part `new` hides all of `old`.
fn covers(new: Part, old: Part) -> bool {
    let end = |part: Part, at: usize| u32::from(part[at]) + u32::from(part[at + 2]);
    new[0] <= old[0] && new[1] <= old[1] && end(old, 0) <= end(new, 0) && end(old, 1) <= end(new, 1)
}

fn text(message: &Value) -> Message {
    Message::text(message.to_string())
}

fn image_message(key: u8, jpeg: &[u8]) -> Bytes {
    [&[1, key], jpeg].concat().into()
}

fn strip_message(part: Part, jpeg: &[u8]) -> Bytes {
    let place: Vec<u8> = part.into_iter().flat_map(u16::to_le_bytes).collect();
    [&[2, 0], &place[..], jpeg].concat().into()
}

impl State {
    fn send(&self, message: &Message) {
        for page in &self.pages {
            let _ = page.out.send(message.clone());
        }
    }

    fn act(&self, action: Action) {
        let _ = self.actions.send(action);
    }

    fn visible(&self, key: u8) -> bool {
        let (row, column) = (key / self.model.columns, key % self.model.columns);
        column < self.grid.0 && row < self.grid.1
    }

    fn can_press(&self, key: u8) -> bool {
        self.visible(key) || (self.model.keys()..self.model.inputs()).contains(&key)
    }

    /// Lifts every finger from the deck.
    fn let_go(&mut self) {
        let mut lifted = Vec::new();
        for page in &mut self.pages {
            lifted.extend(std::mem::take(&mut page.held).into_iter().map(|key| Action::Key { key, down: false }));
            let dials = std::mem::take(&mut page.held_dials);
            lifted.extend(dials.into_iter().map(|dial| Action::Dial { dial, down: false }));
        }
        lifted.into_iter().for_each(|action| self.act(action));
    }

    fn set_clock(&mut self, time: Option<String>) {
        if time != self.clock {
            self.clock = time;
            self.send(&self.clock_message());
        }
    }

    /// Every touch brings the deck back. Returns whether it only did that.
    fn wake(&mut self) -> bool {
        let asleep = self.clock.is_some();
        self.set_clock(None);
        self.act(Action::Touch);
        asleep
    }

    // ---- messages for the page

    fn layout(&self) -> Message {
        let (model, (columns, rows)) = (self.model, self.grid);
        let keys: Vec<u8> =
            (0..rows).flat_map(|row| (0..columns).map(move |column| row * model.columns + column)).collect();
        text(&json!({
            "t": "layout", "cols": columns, "rows": rows, "keys": keys, "rotate": model.image_rotation,
            "dials": model.dials, "strip": model.strip, "points": model.points,
        }))
    }

    fn mode_message(&self, page: &Page) -> Message {
        let ways: Vec<_> = self.ways.iter().map(|mode| mode.name()).collect();
        let mut message = json!({"t": "mode", "mode": self.mode.name(), "ways": ways});
        if self.mode == Mode::DashHub {
            message["dashhub"] = self.dashhub.into();
        }
        if let Some(direct) = self.direct(page) {
            // With the time, because the clock on the panel is then the one of the screen.
            message["panel"] = json!({"key": page.key, "zoom": direct.zoom, "minute": minute_of_day(), "at": self.at, "night": self.night});
        }
        text(&message)
    }

    /// Whether this page may draw the panel itself, which it needs if it shows the panel or has a
    /// button for it. The preview does as the screens do.
    fn direct(&self, page: &Page) -> Option<&Direct> {
        let panel = self.mode == Mode::Panel || self.ways.contains(&Mode::Panel);
        let works = if page.preview {
            self.pages.iter().all(|each| each.preview || !each.cannot && self.direct(each).is_some())
        } else {
            self.trouble
                .get(&page.remote)
                .is_none_or(|(times, last)| *times < TOO_OFTEN || last.elapsed() > ONLY_PICTURES)
        };
        self.direct.as_ref().filter(|_| panel && works)
    }

    /// After something changed for the screens.
    fn tell_previews(&self) {
        for page in self.pages.iter().filter(|page| page.preview) {
            let _ = page.out.send(self.mode_message(page));
        }
    }

    fn look_message(&self) -> Message {
        let mut message = json!({"t": "look"});
        message.as_object_mut().expect("it is one").extend(self.look.clone());
        text(&message)
    }

    fn clock_message(&self) -> Message {
        text(&json!({"t": "clock", "text": self.clock}))
    }

    fn points_message(&self) -> Message {
        let colour = |point| format!("#{}", hex(self.points.get(&point).unwrap_or(&[0; 3])));
        text(&json!({"t": "points", "colours": (0..self.model.points).map(colour).collect::<Vec<_>>()}))
    }

    fn pictures(&self) -> Vec<Message> {
        let keys = self.images.iter().filter(|(key, _)| self.visible(**key)).map(|(_, message)| message);
        keys.chain(self.strip.iter().map(|(_, message)| message)).cloned().map(Message::Binary).collect()
    }

    // ---- messages from the page

    fn receive(&mut self, number: u64, message: &str) {
        let Ok(message) = serde_json::from_str::<Value>(message) else { return };
        let Some(at) = self.pages.iter().position(|page| page.number == number) else { return };
        let whole = |name: &str, low: i64, high: i64| message[name].as_i64().filter(|each| (low..=high).contains(each));
        match message["t"].as_str().unwrap_or("") {
            kind @ ("drawn" | "room" | "finger" | "video") => self.screen_message(at, kind, &message),
            "mode" => {
                let wanted = message["to"].as_str().and_then(Mode::find);
                if let Some(mode) = wanted.filter(|mode| self.ways.contains(mode)) {
                    self.act(Action::Mode(mode));
                }
            }
            "key" | "dial" | "turn" | "strip" if self.mode != Mode::Deck => {} // the deck is not to be seen
            "key" => {
                let (Some(key), Some(down)) = (whole("k", 0, 255), message["down"].as_bool()) else { return };
                let key = key as u8;
                if !self.can_press(key) {
                    return;
                }
                if !down {
                    if self.pages[at].held.remove(&key) {
                        self.release(key);
                    }
                } else if !self.wake() {
                    // Or the clock came up under the finger: only wake.
                    self.pages[at].held.insert(key);
                    self.act(Action::Key { key, down: true });
                }
            }
            kind @ ("dial" | "turn") => {
                if self.wake() {
                    return;
                }
                let Some(dial) = whole("d", 0, i64::from(self.model.dials) - 1) else { return };
                let dial = dial as u8;
                match (kind, message["down"].as_bool()) {
                    ("turn", _) => {
                        if let Some(steps) = whole("by", -100, 100).filter(|steps| *steps != 0) {
                            self.act(Action::Turn { dial, steps: steps as i32 });
                        }
                    }
                    (_, Some(true)) => {
                        self.pages[at].held_dials.insert(dial);
                        self.act(Action::Dial { dial, down: true });
                    }
                    (_, Some(false)) if self.pages[at].held_dials.remove(&dial) => {
                        self.act(Action::Dial { dial, down: false });
                    }
                    _ => {}
                }
            }
            "strip" => {
                if self.wake() {
                    return;
                }
                let place = |x, y| Some((whole(x, 0, 10_000)? as i32, whole(y, 0, 10_000)? as i32));
                let stroke = match message["how"].as_str() {
                    Some("tap") => place("x", "y").map(Stroke::Tap),
                    Some("hold") => place("x", "y").map(Stroke::Hold),
                    Some("swipe") => place("x", "y").zip(place("x2", "y2")).map(|(from, to)| Stroke::Swipe(from, to)),
                    _ => None,
                };
                if let Some(stroke) = stroke {
                    self.act(Action::Strip(stroke));
                }
            }
            "wake" => _ = self.wake(),
            // It "opens" the panel to draw it itself, "draws" it, or "stops" because it cannot. A
            // page that "leaves" was closed and did not crash.
            "panel" => {
                let word = message["k"].as_str().unwrap_or("");
                let tries = ["opens", "draws"].contains(&word) && self.direct(&self.pages[at]).is_some();
                let page = &mut self.pages[at];
                page.ready = tries && word == "draws";
                page.draws = if tries { page.draws.or(Some(Instant::now())) } else { None };
                let changed = std::mem::replace(&mut page.cannot, word == "stops") != page.cannot;
                let (preview, draws) = (page.preview, page.ready || tries && page.preview);
                if let (Some(stream), Some(viewer)) = (&self.stream, page.viewer) {
                    stream.draws_panel(viewer, draws);
                }
                if changed && !preview {
                    self.tell_previews();
                }
            }
            // How far it was swiped, in pages.
            "at" => {
                let place = message["x"].as_f64().filter(|place| (0.0..1000.0).contains(place));
                if let Some(place) = place.filter(|_| self.pages[at].ready && !self.pages[at].preview) {
                    (self.at, self.night) = (place, message["night"].as_bool());
                    let message = text(&json!({"t": "at", "x": place, "night": self.night}));
                    self.pages.iter().filter(|page| page.preview).for_each(|page| _ = page.out.send(message.clone()));
                }
            }
            "beat" => {
                let (hidden, page) = (message["visible"] == "hidden", &mut self.pages[at]);
                if hidden != page.hidden_since.is_some() {
                    info!("page on {} is {}", page.remote, if hidden { "hidden" } else { "visible" });
                    page.hidden_since = hidden.then(Instant::now);
                }
            }
            "load" => {
                let number = |name: &str| message[name].as_f64().filter(|each| (0.0..1e12).contains(each));
                let (Some(late), Some(stored), Some(speed), Some(up)) =
                    (number("late"), number("stored"), number("speed"), number("up"))
                else {
                    return;
                };
                let memory = number("heap").map(|heap| heap + number("pictures").unwrap_or(0.0));
                let page = &mut self.pages[at];
                if page.loads.len() == LOADS {
                    page.loads.pop_front();
                }
                page.loads.push_back(Load { frames: number("frames"), late, memory, stored, speed, up });
                if page.told.is_none_or(|told| told.elapsed() >= TELL_LOAD) {
                    page.told = Some(Instant::now());
                    info!(
                        "page on {}: load: {} pictures a second drawn, timers {late:.0} ms late, {} memory, {stored:.0} \
                         bytes kept, {:.0} KB a second",
                        page.remote,
                        number("frames").map_or("no".into(), |frames| format!("{frames:.0}")),
                        memory.map_or("unknown".into(), |memory| format!("{:.1} MB", memory / 1e6)),
                        speed / 1e3,
                    );
                }
            }
            "note" => {
                let note = message["text"].as_str().map_or_else(|| message["text"].to_string(), String::from);
                info!("page on {}: {}", self.pages[at].remote, note.chars().take(300).collect::<String>());
            }
            _ => {}
        }
    }

    fn screen_message(&self, at: usize, kind: &str, message: &Value) {
        let page = &self.pages[at];
        let (Some(stream), Some(viewer)) = (&self.stream, page.viewer) else { return };
        let number = |name: &str, high: f64| message[name].as_f64().filter(|each| (0.0..=high).contains(each));
        match kind {
            "drawn" => stream
                .drawn(viewer, [number("here", 60_000.0), number("unpack", 60_000.0)].map(|each| each.unwrap_or(0.0))),
            "video" => stream.video(viewer, message["k"].as_str().unwrap_or("")),
            "room" => {
                if let (Some(width), Some(height)) = (number("w", 10_000.0), number("h", 10_000.0))
                    && width >= 1.0
                    && height >= 1.0
                {
                    stream.set_room(viewer, (width as u32, height as u32));
                }
            }
            _ if self.mode != Mode::Deck && !page.preview => {
                let kind = match message["k"].as_str() {
                    Some("down") => Kind::Down,
                    Some("move") => Kind::Move,
                    Some("up") => Kind::Up,
                    _ => return,
                };
                if let (Some(finger), Some(x), Some(y)) = (message["n"].as_i64(), number("x", 1.0), number("y", 1.0)) {
                    stream.finger(viewer, finger, kind, (x, y));
                }
            }
            _ => {}
        }
    }

    /// The page there is gone, after it drew the panel itself for so long.
    fn ended(&mut self, remote: &str, after: Duration) {
        if after > EARLY {
            self.trouble.remove(remote);
            return;
        }
        let (times, last) = self.trouble.entry(remote.into()).or_insert((0, Instant::now()));
        (*times, *last) = (if last.elapsed() > ONLY_PICTURES { 1 } else { *times + 1 }, Instant::now());
        if *times == TOO_OFTEN {
            warn!("the page on {remote} ends each time it draws the panel itself, so it gets pictures from now on");
        }
    }

    /// The page there is still the same, so it was only the network.
    fn only_cut_off(&mut self, remote: &str) {
        if let Some((times, _)) = self.trouble.get_mut(remote) {
            *times = times.saturating_sub(1);
        }
    }

    /// Unless a finger on another page still holds it.
    fn release(&self, key: u8) {
        if !self.pages.iter().any(|page| page.held.contains(&key)) {
            self.act(Action::Key { key, down: false });
        }
    }
}

// ---- HTTP

/// The id of the allowed browser that asks.
#[derive(Clone)]
struct Screen(Option<String>);

fn remote(address: &SocketAddr) -> String {
    match address.ip() {
        IpAddr::V6(ip) => ip.to_ipv4_mapped().map_or_else(|| ip.to_string(), |ip| ip.to_string()),
        ip => ip.to_string(),
    }
}

/// Whether this PC is asked under its address, or a name that only a home network has. A page from
/// the internet can make its own name stand for this PC, and would then count as one of ours.
fn meant(headers: &HeaderMap) -> bool {
    let Some(host) = headers.get(header::HOST) else { return true };
    let host = host.to_str().unwrap_or("?.").to_ascii_lowercase();
    let name = host.rsplit_once(':').filter(|(_, port)| port.parse::<u16>().is_ok()).map_or(&*host, |(name, _)| name);
    let address = name.trim_start_matches('[').trim_end_matches(']').parse::<IpAddr>().is_ok();
    address || !name.contains('.') || name.ends_with(".local") || name.ends_with(".lan")
}

async fn guard(
    From(page): From<HubPage>,
    ConnectInfo(address): ConnectInfo<SocketAddr>,
    mut request: Request,
    next: Next,
) -> Response {
    let remote = remote(&address);
    if !meant(request.headers()) {
        warn!("refused {remote}, which asked for {:?}", request.headers().get(header::HOST));
        return StatusCode::FORBIDDEN.into_response();
    }
    let secret = cookie(request.headers(), COOKIE);
    let screen = secret.and_then(|secret| page.state().screens.find(secret).map(String::from));
    let trusted = {
        let state = page.state();
        remote == state.this_pc || remote == state.hub_host || screen.is_some()
    };
    let mut response = if trusted || request.uri().path() == "/join" {
        request.extensions_mut().insert(Screen(screen));
        next.run(request).await
    } else if request.uri().path() == "/" {
        // Any browser at home may ask to become a screen, and sees nothing else.
        send_file("join.html", None)
    } else {
        warn!("refused a request from {remote}");
        StatusCode::FORBIDDEN.into_response()
    };
    let headers = response.headers_mut();
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    headers.insert(header::CONTENT_SECURITY_POLICY, HeaderValue::from_static(FRAMED_BY));
    response
}

fn cookie<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    let all = headers.get_all(header::COOKIE).iter().filter_map(|value| value.to_str().ok());
    all.flat_map(|value| value.split(';')).find_map(|each| each.trim().strip_prefix(name)?.strip_prefix('='))
}

/// A page of another site, open in a browser that may use the deck, could also connect here.
/// Browsers always name the site a page came from.
fn from_elsewhere(headers: &HeaderMap) -> bool {
    let Some(origin) = headers.get(header::ORIGIN) else { return false };
    let host = headers.get(header::HOST).and_then(|host| host.to_str().ok()).unwrap_or("");
    let elsewhere = origin.as_bytes() != format!("http://{host}").as_bytes();
    if elsewhere {
        warn!("refused a connection from the page {}", String::from_utf8_lossy(origin.as_bytes()));
    }
    elsewhere
}

/// The page of PhoneBox and what it asks for, for a screen that draws the panel itself. The key it
/// needs is only given to a page of ours, for as long as that is connected. The preview cannot keep
/// one, because it is inside our window. It is on this PC, where the browser says who asks.
async fn panel(From(page): From<HubPage>, ConnectInfo(address): ConnectInfo<SocketAddr>, request: Request) -> Response {
    let (headers, method, path) = (request.headers(), request.method(), request.uri().path());
    // Browsers name the site with everything that changes something.
    let unnamed = !gateway::reads(method) && !headers.contains_key(header::ORIGIN);
    if from_elsewhere(headers) || unnamed {
        return StatusCode::FORBIDDEN.into_response();
    }
    let port = {
        let (remote, key) = (remote(&address), cookie(headers, PANEL_COOKIE));
        let same = headers.get("sec-fetch-site").is_some_and(|site| site == "same-origin");
        let mut state = page.state();
        let here = same && remote == state.this_pc;
        let mut asks =
            state.pages.iter().filter(|each| each.remote == remote && (key == Some(&each.key) || here && each.preview));
        let Some(direct) = asks.find_map(|each| state.direct(each)) else {
            return StatusCode::FORBIDDEN.into_response();
        };
        let port = direct.phonebox.port();
        if !gateway::allowed(method, path) {
            if state.refused.len() < 100 && state.refused.insert(path.into()) {
                warn!("the panel on {remote} asked for {path}, which screens do not get");
            }
            return StatusCode::FORBIDDEN.into_response();
        }
        port
    };
    match port {
        Some(port) => gateway::pass(port, request).await,
        None => StatusCode::SERVICE_UNAVAILABLE.into_response(),
    }
}

async fn file(method: Method, request: Request) -> Response {
    if method != Method::GET && method != Method::HEAD {
        return StatusCode::METHOD_NOT_ALLOWED.into_response();
    }
    let name = match request.uri().path() {
        "/" => "index.html",
        path => &path[1..],
    };
    send_file(name, request.headers().get(header::RANGE).and_then(|range| range.to_str().ok()))
}

fn send_file(name: &str, range: Option<&str>) -> Response {
    let Some((_, kind, bytes)) = FILES.iter().find(|(each, ..)| *each == name) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let kind = (header::CONTENT_TYPE, HeaderValue::from_static(kind));
    let parts = (header::ACCEPT_RANGES, HeaderValue::from_static("bytes"));
    // Browsers fetch sound in parts, and only loop it without a gap if they can.
    let Some((start, end)) = range.and_then(|range| part_of(range, bytes.len())) else {
        return ([kind, parts], Body::from(*bytes)).into_response();
    };
    let place = HeaderValue::from_str(&format!("bytes {start}-{}/{}", end - 1, bytes.len())).expect("plain text");
    let head = [kind, parts, (header::CONTENT_RANGE, place)];
    (StatusCode::PARTIAL_CONTENT, head, Body::from(&bytes[start..end])).into_response()
}

/// Start and end of what "bytes=5-" or "bytes=5-9" asks for.
fn part_of(range: &str, length: usize) -> Option<(usize, usize)> {
    let (start, last) = range.strip_prefix("bytes=")?.split_once('-')?;
    let start: usize = start.parse().ok()?;
    let end = if last.is_empty() { length } else { last.parse::<usize>().ok()?.checked_add(1)?.min(length) };
    (start < end).then_some((start, end))
}

/// A new screen asks to be allowed, and then again and again for the answer.
async fn join(From(page): From<HubPage>, headers: HeaderMap, body: Bytes) -> Response {
    if from_elsewhere(&headers) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let answer = |message: Value| ([(header::CONTENT_TYPE, "application/json")], message.to_string());
    let ticket = String::from_utf8_lossy(&body[..body.len().min(200)]);
    let mut state = page.state();
    if ticket.is_empty() {
        let agent = headers.get(header::USER_AGENT).and_then(|agent| agent.to_str().ok()).unwrap_or("");
        return match state.screens.ask(agent, Instant::now()) {
            Some((ticket, code)) => answer(json!({"state": "waiting", "ticket": ticket, "code": code})).into_response(),
            None => answer(json!({"state": "busy"})).into_response(),
        };
    }
    match state.screens.answer(&ticket, Instant::now()) {
        Answer::Undecided => answer(json!({"state": "waiting"})).into_response(),
        Answer::Refused => answer(json!({"state": "refused"})).into_response(),
        Answer::Allowed(secret) => {
            let cookie = format!("{COOKIE}={secret}; HttpOnly; Max-Age={YEARS_10}; Path=/; SameSite=Strict");
            ([(header::SET_COOKIE, cookie)], answer(json!({"state": "allowed"}))).into_response()
        }
    }
}

async fn socket(
    From(page): From<HubPage>,
    ConnectInfo(address): ConnectInfo<SocketAddr>,
    Extension(Screen(screen)): Extension<Screen>,
    upgrade: WebSocketUpgrade,
    request: Request,
) -> Response {
    if from_elsewhere(request.headers()) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let query = request.uri().query().unwrap_or("");
    let preview = query.split('&').any(|each| each == "view" || each.starts_with("view="));
    let up = query.split('&').find_map(|each| each.strip_prefix("up=")?.parse().ok()).unwrap_or(0);
    let remote = remote(&address);
    upgrade
        .max_message_size(LONGEST_MESSAGE)
        .max_frame_size(LONGEST_MESSAGE)
        .on_upgrade(move |socket| async move { page.talk(socket, remote, screen, preview, up).await })
}

impl HubPage {
    /// `up` is for how many seconds the page is open.
    async fn talk(self, socket: WebSocket, remote: String, screen: Option<String>, preview: bool, up: u64) {
        info!("page connected from {remote}");
        let opened = Instant::now();
        let (mut sink, mut messages) = socket.split();
        let (out, mut waiting) = unbounded_channel::<Message>();
        let end = CancellationToken::new();
        if up > NEW_PAGE {
            self.state().only_cut_off(&remote);
        }
        let number = self.open(remote.clone(), screen, preview, out.clone(), end.clone());
        let sending = tokio::spawn(async move {
            while let Some(message) = waiting.recv().await {
                if sink.send(message).await.is_err() {
                    return; // the reading side notices and cleans up
                }
            }
            let _ = sink.close().await;
        });
        let (mut tick, mut heard, mut asked) = (interval(Duration::from_secs(1)), Instant::now(), None::<Instant>);
        let mut alive = interval_at(tokio::time::Instant::now() + ALIVE, ALIVE);
        loop {
            tokio::select! {
                () = end.cancelled() => break,
                _ = alive.tick() => { let _ = out.send(text(&json!({"t": "alive"}))); }
                _ = tick.tick() => match asked {
                    Some(asked) if asked.elapsed() > ANSWER_TIME => break,
                    None if heard.elapsed() > QUIET => {
                        asked = Some(Instant::now());
                        let _ = out.send(Message::Ping(Bytes::new()));
                    }
                    _ => {}
                },
                message = messages.next() => match message {
                    Some(Ok(message)) => {
                        (heard, asked) = (Instant::now(), None);
                        match message {
                            Message::Text(text) => self.state().receive(number, &text),
                            Message::Close(_) => break,
                            _ => {}
                        }
                    }
                    _ => break,
                },
            }
        }
        self.close(number);
        drop(out);
        let _ = tokio::time::timeout(Duration::from_secs(1), sending).await;
        info!("page from {remote} disconnected after {} s", opened.elapsed().as_secs());
    }

    fn open(
        &self,
        remote: String,
        screen: Option<String>,
        preview: bool,
        out: UnboundedSender<Message>,
        end: CancellationToken,
    ) -> u64 {
        let mut state = self.state();
        state.numbers += 1;
        let number = state.numbers;
        let mut page = Page {
            number,
            remote,
            screen,
            viewer: None,
            preview,
            out,
            end,
            held: BTreeSet::new(),
            held_dials: BTreeSet::new(),
            hidden_since: None,
            loads: VecDeque::new(),
            told: None,
            key: token::<32>(),
            draws: None,
            ready: false,
            cannot: false,
        };
        // The preview is on this PC and draws at once, so nobody has to make pictures meanwhile.
        let draws = preview && state.mode == Mode::Panel && state.direct(&page).is_some();
        page.viewer = state.stream.as_ref().map(|stream| stream.join(page.out.clone(), preview, draws));
        let mut messages = vec![
            text(&json!({"t": "build", "id": self.0.build})),
            state.look_message(),
            state.layout(),
            state.points_message(),
            text(&json!({"t": "brightness", "v": state.brightness})),
            text(&json!({"t": "status", "app": state.app})),
            state.clock_message(),
            state.mode_message(&page),
        ];
        messages.extend(state.pictures());
        for message in messages {
            let _ = page.out.send(message);
        }
        state.pages.push(page);
        if !preview {
            state.tell_previews();
        }
        number
    }

    fn close(&self, number: u64) {
        let mut state = self.state();
        let Some(at) = state.pages.iter().position(|page| page.number == number) else { return };
        let page = state.pages.remove(at);
        if let (Some(stream), Some(viewer)) = (&state.stream, page.viewer) {
            stream.leave(viewer);
        }
        if let Some(since) = page.draws.filter(|_| !page.preview) {
            state.ended(&page.remote, since.elapsed());
        }
        if !page.preview {
            state.night = state.night.filter(|_| state.pages.iter().any(|each| each.ready && !each.preview));
            state.tell_previews();
        }
        for key in page.held {
            state.release(key);
        }
        for dial in page.held_dials {
            state.act(Action::Dial { dial, down: false });
        }
    }
}
