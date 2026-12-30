//! Everything that runs behind the window: dock, relay, page, pictures and the Hub.

use std::net::Ipv4Addr;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use log::{info, warn};
use serde_json::{Map, Value, json};
use tokio::sync::mpsc::{UnboundedReceiver, unbounded_channel};
use tokio::time::{interval, sleep};
use tokio_util::sync::CancellationToken;

use crate::app_keys::APPS;
use crate::clock::{Idle, minute_of_day, time_text};
use crate::dashhub::DashHub;
use crate::dock::{Dock, Event};
use crate::elgato::Connector;
use crate::extra;
use crate::keeper::{self, HomeNetwork, Keeper};
use crate::links;
use crate::page::{Action, Direct, HubPage};
use crate::panel::Zoom;
use crate::phonebox::{self, PhoneBox};
use crate::profiles::AppProfiles;
use crate::relay::{Ports, Relay};
use crate::screens::Screens;
use crate::settings::{Mode, Settings, WEB_PORT};
use crate::stream::{self, Desktop, Extra, ScreenStream, Windows};

/// After Windows has started, PhoneBox may start by itself for so long.
const PHONEBOX_COMES: Duration = Duration::from_secs(30);

/// How often it is looked whether PhoneBox and DashHub run, for their buttons on the screens.
const LOOKS: Duration = Duration::from_secs(1);
/// So many times in a row there must be no answer. A busy program can miss one.
const GONE: u8 = 3;

pub struct Engine {
    settings: Arc<Mutex<Settings>>,
    pub dock: Dock,
    pub page: HubPage,
    pub relay: Relay,
    pub keeper: Keeper,
    pub phonebox: PhoneBox,
    pub dashhub: DashHub,
    /// How often PhoneBox and DashHub have not answered in a row. They do not run from GONE on.
    silent: Mutex<[u8; 2]>,
    /// Of the panel.
    zoom: Zoom,
    connector: Connector,
    /// Whether the page can be opened.
    ready: AtomicBool,
    stream: ScreenStream,
    screen_thread: Mutex<Option<JoinHandle<()>>>,
    idle: Mutex<Idle>,
    waiting: Mutex<Option<(UnboundedReceiver<Event>, UnboundedReceiver<Action>)>>,
}

fn object(value: Value) -> Map<String, Value> {
    match value {
        Value::Object(object) => object,
        _ => Map::new(),
    }
}

impl Engine {
    /// Fails if the made-up serial numbers cannot be saved.
    /// `folder` is for what the browser of the panel keeps.
    pub fn new(settings: Settings, ports: Ports, folder: PathBuf) -> Result<Self, String> {
        let zoom: Zoom = Arc::new(settings.zoom().into());
        let shown = zoom.clone();
        let engine = Self::with(settings, ports, || (Desktop::new(folder, shown), extra::Monitor))?;
        Ok(Self { zoom, ..engine })
    }

    /// With another Windows, for tests.
    pub fn with<W: Windows, E: Extra>(
        settings: Settings,
        ports: Ports,
        windows: impl FnOnce() -> (W, E) + Send + 'static,
    ) -> Result<Self, String> {
        let model = settings.model();
        let (events, from_dock) = unbounded_channel();
        let (actions, from_page) = unbounded_channel();
        let deck_serial = settings.serial(&format!("deck-{}", model.id))?;
        let dock = Dock::new(model, &deck_serial, &settings.serial("dock")?, ports.deck, events);
        let relay = Relay::new(dock.clone(), settings.distro(), ports);
        let (known, look, grid, hub) = (settings.screens(), settings.look(), settings.grid(), settings.hub());
        let (choice, place) = (settings.pictures(), settings.place());
        let settings = Arc::new(Mutex::new(settings));

        let save = |settings: &Arc<Mutex<Settings>>| {
            let settings = settings.clone();
            move |changes: Value| {
                let mut settings = settings.lock().unwrap_or_else(|broken| broken.into_inner());
                if let Err(error) = settings.update(object(changes)) {
                    warn!("{error}");
                }
            }
        };
        let save_screens = save(&settings);
        let screens = Screens::new(known, move |known| save_screens(json!({"screens": known})));
        let page = HubPage::new(model, grid, look, screens, actions);
        page.set_hub(&hub.host);
        let save_place = save(&settings);
        let (stream, screen_thread) = ScreenStream::start(
            choice,
            place,
            windows,
            move |(left, top)| save_place(json!({"place": [left, top]})),
            stream::Pace::default(),
        );
        page.set_stream(stream.clone());
        let engine = Self {
            keeper: Keeper::new(settings.clone(), page.clone(), keeper::Pace::default()),
            phonebox: PhoneBox::find(),
            dashhub: DashHub::find(),
            silent: Mutex::new([GONE; 2]),
            zoom: Zoom::default(),
            connector: Connector::default(),
            ready: AtomicBool::new(false),
            settings,
            dock,
            page,
            relay,
            stream,
            screen_thread: Mutex::new(Some(screen_thread)),
            idle: Mutex::new(Idle::new(Instant::now())),
            waiting: Mutex::new(Some((from_dock, from_page))),
        };
        engine.show_mode();
        Ok(engine)
    }

    pub fn settings(&self) -> MutexGuard<'_, Settings> {
        self.settings.lock().unwrap_or_else(|broken| broken.into_inner())
    }

    /// Until it is cancelled. Fails if the page's port is taken.
    pub async fn run(&self, port: u16) -> std::io::Result<()> {
        let page = CancellationToken::new();
        let _end = page.clone().drop_guard();
        self.page.start((Ipv4Addr::UNSPECIFIED, port).into(), page).await?;
        self.ready.store(true, Ordering::Relaxed);
        let waiting = self.waiting.lock().unwrap_or_else(|broken| broken.into_inner()).take();
        let Some((from_dock, from_page)) = waiting else { return Ok(()) }; // it runs already
        tokio::join!(
            self.keep_relay(),
            self.keep_phonebox(),
            self.keep_dashhub(),
            self.keep_buttons(),
            self.keeper.run(&HomeNetwork),
            self.keep_clock(),
            self.show_deck(from_dock),
            self.follow_page(from_page),
            links::watch(&self.connector, || self.dock.serials().1, || Some(links::front_program()), links::POLL,),
        );
        Ok(())
    }

    pub fn is_ready(&self) -> bool {
        self.ready.load(Ordering::Relaxed)
    }

    /// Whether the Stream Deck app is installed.
    pub fn has_stream_deck(&self) -> bool {
        self.connector.stream_deck().exists()
    }

    /// Makes keys for apps in Stream Deck.
    pub fn app_profiles(&self) -> AppProfiles<'_, Connector> {
        AppProfiles::new(&self.connector, self.dock.serials().1, &APPS)
    }

    /// Ends the thread of the pictures. The rest ends with `run`.
    pub fn stop(&self) {
        self.stream.quit();
        if let Some(thread) = self.screen_thread.lock().unwrap_or_else(|broken| broken.into_inner()).take() {
            let _ = thread.join();
        }
    }

    /// Saves the changes and puts them into effect. Says what is wrong if one is.
    pub async fn apply(&self, changes: Map<String, Value>) -> Result<(), String> {
        let changed = |names: &[&str]| names.iter().any(|name| changes.contains_key(*name));
        let (before, after, serial) = {
            let mut settings = self.settings();
            let before = (settings.model(), settings.grid());
            settings.update(changes.clone())?;
            let after = (settings.model(), settings.grid());
            (before, after, settings.serial(&format!("deck-{}", after.0.id))?)
        };
        if after != before {
            self.page.set_grid(after.0, after.1);
        }
        if after.0 != before.0 {
            self.dock.change_model(after.0, &serial).await;
        }
        if changed(&["gap", "radius", "background"]) {
            let look = self.settings().look();
            self.page.set_look(look);
        }
        if changed(&["mode", "display", "panel", "dashhub"]) {
            self.zoom.store(self.settings().zoom(), Ordering::Relaxed);
            self.show_mode();
        }
        if changed(&["clock"]) {
            self.touched(); // starts the waiting time anew
            self.page.set_clock(None);
        }
        if changed(&["hub", "show"]) {
            let host = self.settings().hub().host;
            self.page.set_hub(&host);
            self.keeper.changed.notify_one();
        }
        Ok(())
    }

    fn show_mode(&self) {
        let (mode, ways, choice, direct) = {
            let settings = self.settings();
            let direct = Direct { phonebox: self.phonebox.clone(), zoom: settings.zoom() };
            (settings.mode(), self.that_run(settings.ways()), settings.pictures(), settings.direct().then_some(direct))
        };
        // Not on the way to the deck, or the desktop would flash up in place of the panel.
        let pictures = matches!(mode, Mode::Display | Mode::Panel);
        if pictures {
            self.stream.choose(choice);
        }
        self.page.set_direct(direct);
        self.page.set_mode(mode, ways);
        self.stream.turn(pictures);
        if mode != Mode::Deck {
            self.page.set_clock(None);
        }
    }

    /// Without the panel and DashHub if they do not run: their buttons would lead to nothing.
    fn that_run(&self, mut ways: Vec<Mode>) -> Vec<Mode> {
        let [phonebox, dashhub] = *self.silent.lock().unwrap_or_else(|broken| broken.into_inner());
        ways.retain(|mode| match mode {
            Mode::Panel => phonebox < GONE,
            Mode::DashHub => dashhub < GONE,
            Mode::Deck | Mode::Display => true,
        });
        ways
    }

    /// Looks whether PhoneBox and DashHub run, and gives the screens the buttons for that.
    pub async fn look_for_buttons(&self) {
        let (phonebox, dashhub) = (self.phonebox.clone(), self.dashhub.clone());
        let look =
            move || [phonebox.state(), dashhub.state()].map(|state| matches!(state, phonebox::State::Running(_)));
        let Ok(run) = tokio::task::spawn_blocking(look).await else { return };
        {
            let mut silent = self.silent.lock().unwrap_or_else(|broken| broken.into_inner());
            for (silent, runs) in silent.iter_mut().zip(run) {
                *silent = if runs { 0 } else { silent.saturating_add(1).min(GONE) };
            }
        }
        let ways = self.settings().ways();
        self.page.set_ways(self.that_run(ways));
    }

    async fn keep_buttons(&self) {
        loop {
            self.look_for_buttons().await;
            sleep(LOOKS).await;
        }
    }

    /// Linux takes memory, so it only runs for a deck. Whoever only wants a second screen or the
    /// panel needs neither it nor the Stream Deck app.
    async fn keep_relay(&self) {
        let wanted = || self.settings().mode() == Mode::Deck || self.has_stream_deck();
        let until = async |answer: bool| {
            while wanted() != answer {
                sleep(Duration::from_secs(2)).await;
            }
        };
        loop {
            until(true).await;
            tokio::select! {
                () = self.relay.run() => {}
                () = until(false) => self.relay.forget(),
            }
        }
    }

    /// Starts PhoneBox when the panel is to be shown, but not again if someone closes it.
    async fn keep_phonebox(&self) {
        let begun = Instant::now();
        let until = async |panel: bool| {
            while (self.settings().mode() == Mode::Panel) != panel {
                sleep(Duration::from_millis(500)).await;
            }
        };
        let mut at_once = self.settings().mode() != Mode::Panel;
        loop {
            until(true).await;
            if !std::mem::replace(&mut at_once, true) {
                sleep(PHONEBOX_COMES.saturating_sub(begun.elapsed())).await;
            }
            let phonebox = self.phonebox.clone();
            let start = move || (phonebox.state() == phonebox::State::Stopped).then(|| phonebox.start());
            if let Ok(Some(Err(problem))) = tokio::task::spawn_blocking(start).await {
                warn!("{problem}");
            }
            until(false).await;
        }
    }

    /// Starts DashHub when it is to be shown, but not again if someone closes it. Tells the pages
    /// where it is.
    async fn keep_dashhub(&self) {
        let (begun, mut started) = (Instant::now(), false);
        let mut first = self.settings().mode() == Mode::DashHub;
        loop {
            if self.settings().mode() == Mode::DashHub {
                let dashhub = self.dashhub.clone();
                let state = tokio::task::spawn_blocking(move || dashhub.state()).await;
                let port = if let Ok(phonebox::State::Running(port)) = state { port } else { 0 };
                self.page.set_dashhub(port);
                // With Windows it may start by itself.
                if port != 0 {
                    started = true;
                } else if !started && !(first && begun.elapsed() < PHONEBOX_COMES) {
                    started = true;
                    let dashhub = self.dashhub.clone();
                    let start = move || (dashhub.state() == phonebox::State::Stopped).then(|| dashhub.start(true));
                    if let Ok(Some(Err(problem))) = tokio::task::spawn_blocking(start).await {
                        warn!("{problem}");
                    }
                }
            } else {
                (started, first) = (false, false);
            }
            sleep(Duration::from_secs(1)).await;
        }
    }

    fn touched(&self) {
        self.idle.lock().unwrap_or_else(|broken| broken.into_inner()).touch(Instant::now());
    }

    async fn keep_clock(&self) {
        let mut tick = interval(Duration::from_secs(1));
        loop {
            tick.tick().await;
            let (deck, rule) = {
                let settings = self.settings();
                (settings.mode() == Mode::Deck, settings.clock())
            };
            let idle = self.idle.lock().unwrap_or_else(|broken| broken.into_inner());
            let wanted = deck && idle.wants_clock(Instant::now(), minute_of_day(), &rule);
            drop(idle);
            self.page.set_clock(wanted.then(time_text));
        }
    }

    async fn show_deck(&self, mut events: UnboundedReceiver<Event>) {
        while let Some(event) = events.recv().await {
            match event {
                Event::Image { key, jpeg } => self.page.image(key, jpeg),
                Event::Strip { part, jpeg } => self.page.strip_image(part, &jpeg),
                Event::Point { point, colour } => self.page.set_point(point, colour),
                Event::Clear(key) => self.page.clear(key),
                Event::Brightness(percent) => self.page.set_brightness(percent),
                Event::App { connected } => self.page.set_app(connected),
            }
        }
    }

    async fn follow_page(&self, mut actions: UnboundedReceiver<Action>) {
        let word = |down| if down { "down" } else { "up" };
        while let Some(action) = actions.recv().await {
            match action {
                Action::Key { key, down } => {
                    info!("key {key} {}", word(down));
                    self.dock.set_key(key, down);
                }
                Action::Dial { dial, down } => {
                    info!("dial {dial} {}", word(down));
                    self.dock.press_dial(dial, down);
                }
                Action::Turn { dial, steps } => self.dock.turn_dial(dial, steps),
                Action::Strip(stroke) => self.dock.touch_strip(stroke),
                Action::Touch => self.touched(),
                Action::Mode(mode) => {
                    let mode = mode.name();
                    info!("a screen switched to the {mode}");
                    if let Err(error) = self.apply(object(json!({"mode": mode}))).await {
                        warn!("{error}");
                    }
                }
            }
        }
    }
}

/// Where the pages are served.
pub const PAGE_PORT: u16 = WEB_PORT;
