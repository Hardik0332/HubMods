//! Opens the page on the Hub and keeps it there.

use std::net::{IpAddr, Ipv4Addr, UdpSocket};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use log::{info, warn};
use serde_json::json;
use tokio::sync::Notify;
use tokio::time::{sleep, timeout};

use crate::cast::{self, DASHCAST, Showing};
use crate::find;
use crate::page::HubPage;
use crate::settings::{HubChoice, Settings, WEB_PORT};

/// The Hub's own clock and photos.
const PHOTOS: &str = "E8C28D3C";

fn is_idle(app: Option<&str>) -> bool {
    matches!(app, None | Some("" | PHOTOS))
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Step {
    Open,
    Close,
}

/// Decides when to open or close the page. Knows nothing about networks.
pub struct Plan {
    opened_at: Option<Instant>,
    page_seen: Option<Instant>,
    idle_since: Option<Instant>,
    hurry: bool,
}

impl Default for Plan {
    fn default() -> Self {
        Self { opened_at: None, page_seen: None, idle_since: None, hurry: true } // the first opening does not wait
    }
}

impl Plan {
    /// The Hub must be idle for so long before the page comes back.
    const SETTLE: Duration = Duration::from_secs(8);
    /// Each opening chimes, so not more often than this.
    const MIN_REOPEN: Duration = Duration::from_secs(45);
    /// The page gets so long to report in after opening.
    const START: Duration = Duration::from_secs(40);
    /// The Hub may cover the page for so long.
    const HIDDEN: Duration = Duration::from_secs(30);

    /// `app` is what the Hub shows, `page` whether our page is connected.
    pub fn next(
        &mut self,
        now: Instant,
        wanted: bool,
        app: Option<&str>,
        page: bool,
        hidden: Duration,
    ) -> Option<Step> {
        if page {
            self.page_seen = Some(now);
        }
        if !wanted {
            self.hurry = true; // open at once when it is wanted again
            return (app == Some(DASHCAST) && page).then_some(Step::Close);
        }
        if is_idle(app) {
            let settled = now - *self.idle_since.get_or_insert(now) >= Self::SETTLE;
            let rested = self.opened_at.is_none_or(|opened| now - opened >= Self::MIN_REOPEN);
            if !self.hurry && !(settled && rested) {
                return None;
            }
            (self.opened_at, self.idle_since, self.hurry) = (Some(now), None, false);
            return Some(Step::Open);
        }
        self.idle_since = None;
        if app != Some(DASHCAST) {
            return None; // the user started something else
        }
        // Without a time it is probably our page from before HubMods restarted. It connects
        // again by itself, and is closed below if it does not.
        let opened = *self.opened_at.get_or_insert(now);
        let alive = self.page_seen.map_or(opened, |seen| seen.max(opened));
        if now - alive > Self::START || hidden > Self::HIDDEN {
            // Opening it again does not bring it back: close it first.
            (self.page_seen, self.hurry) = (Some(now), true);
            return Some(Step::Close);
        }
        None
    }
}

/// Decides when to look for a Hub that does not answer.
pub struct Lost {
    look_at: Option<Instant>,
    /// Short interruptions end by themselves.
    wait: Duration,
}

impl Lost {
    pub const WAIT: Duration = Duration::from_secs(10);
    const REPEAT: Duration = Duration::from_secs(60);

    pub fn new(wait: Duration) -> Self {
        Self { look_at: None, wait }
    }

    pub fn due(&mut self, now: Instant, answers: bool) -> bool {
        match self.look_at {
            _ if answers => self.look_at = None,
            None => self.look_at = Some(now + self.wait),
            Some(at) if now >= at => {
                self.look_at = Some(now + Self::REPEAT);
                return true;
            }
            Some(_) => {}
        }
        false
    }
}

/// Whether a Hub that lets nobody connect is on, and when to look at that again.
#[derive(Default)]
pub struct Stuck {
    silent: Option<Instant>,
    is: bool,
}

impl Stuck {
    fn due(&mut self, now: Instant, answers: bool, wait: Duration) -> bool {
        if answers {
            *self = Self::default();
            return false;
        }
        let due = now - *self.silent.get_or_insert(now) >= wait;
        if due {
            self.silent = Some(now);
        }
        due
    }
}

/// This PC's address on the network `host` is on. Sends nothing.
pub fn address_towards(host: &str) -> IpAddr {
    let look = || {
        let probe = UdpSocket::bind("0.0.0.0:0")?;
        probe.connect((host, 9))?;
        probe.local_addr()
    };
    look().map_or(Ipv4Addr::LOCALHOST.into(), |address| address.ip()) // or there is no network
}

// ---- the network, which the tests play

pub trait Remote: Send + Sync {
    /// Nothing while there is no connection.
    fn showing(&self) -> Option<Showing>;
    fn open(&self, url: &str);
    fn close(&self);
}

pub trait Network: Send + Sync {
    type Hub: Remote;
    fn connect(&self, host: &str) -> Self::Hub;
    /// The id of the device at this address.
    fn identify(&self, host: &str) -> impl Future<Output = Option<String>> + Send;
    /// For how many seconds the device at this address has been on.
    fn uptime(&self, host: &str) -> impl Future<Output = Option<f64>> + Send;
    /// The address of the device with this id.
    fn locate(&self, id: &str) -> impl Future<Output = Option<String>> + Send;
}

pub struct HomeNetwork;

impl Remote for cast::Hub {
    fn showing(&self) -> Option<Showing> {
        cast::Hub::showing(self)
    }
    fn open(&self, url: &str) {
        cast::Hub::open(self, url);
    }
    fn close(&self) {
        cast::Hub::close(self);
    }
}

impl Network for HomeNetwork {
    type Hub = cast::Hub;

    fn connect(&self, host: &str) -> cast::Hub {
        cast::Hub::new(host)
    }
    async fn identify(&self, host: &str) -> Option<String> {
        cast::identify(host).await
    }
    async fn uptime(&self, host: &str) -> Option<f64> {
        cast::uptime(host).await
    }
    async fn locate(&self, id: &str) -> Option<String> {
        find::locate(id).await
    }
}

// ----

/// How it goes with the Hub, for the window.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub enum HubState {
    /// None is chosen.
    #[default]
    None,
    Connecting,
    Unreachable,
    /// It is on, but lets nobody connect. Only starting it anew helps.
    Stuck,
    Idle,
    Opening,
    Showing,
    /// Something else, with its name.
    Other(String),
}

impl HubState {
    /// The word the window knows, and the name of another app.
    pub fn name(&self) -> (&'static str, &str) {
        match self {
            Self::None => ("none", ""),
            Self::Connecting => ("connecting", ""),
            Self::Unreachable => ("unreachable", ""),
            Self::Stuck => ("stuck", ""),
            Self::Idle => ("idle", ""),
            Self::Opening => ("opening", ""),
            Self::Showing => ("showing", ""),
            Self::Other(name) => ("other", name),
        }
    }
}

pub struct Pace {
    pub poll: Duration,
    pub lost: Duration,
}

impl Default for Pace {
    fn default() -> Self {
        Self { poll: Duration::from_secs(2), lost: Lost::WAIT }
    }
}

pub struct Keeper {
    settings: Arc<Mutex<Settings>>,
    page: HubPage,
    state: Mutex<(HubState, Option<Instant>)>, // and since when it is opening
    /// Another Hub was chosen, or it should show something else.
    pub changed: Notify,
    pace: Pace,
    /// The PC sleeps or shuts down, so the Hub is not to show anything of ours.
    resting: AtomicBool,
    /// How often it did.
    rests: AtomicU64,
    /// The connection to the Hub is from before that and leads nowhere.
    stale: AtomicBool,
}

/// The Hub we are connected to.
struct Current<H> {
    host: String,
    hub: H,
    /// Nothing until it was asked. Empty if it did not say.
    id: Option<String>,
    plan: Plan,
    lost: Lost,
    stuck: Stuck,
    since: Instant,
}

impl Keeper {
    /// Opening the page normally takes a few seconds.
    const SLOW: Duration = Duration::from_secs(25);
    /// After so many seconds, a Hub has started.
    const STARTED: f64 = 180.0;
    const GIVES_UP: Duration = Duration::from_millis(1500);

    pub fn new(settings: Arc<Mutex<Settings>>, page: HubPage, pace: Pace) -> Self {
        Self {
            settings,
            page,
            state: Mutex::default(),
            changed: Notify::new(),
            pace,
            resting: AtomicBool::new(false),
            rests: AtomicU64::new(0),
            stale: AtomicBool::new(false),
        }
    }

    fn settings(&self) -> MutexGuard<'_, Settings> {
        self.settings.lock().unwrap_or_else(|broken| broken.into_inner())
    }

    pub fn state(&self) -> HubState {
        self.state.lock().unwrap_or_else(|broken| broken.into_inner()).0.clone()
    }

    /// Whether the Hub runs our page but cannot reach us: usually the firewall.
    pub fn slow(&self) -> bool {
        let state = self.state.lock().unwrap_or_else(|broken| broken.into_inner());
        state.1.is_some_and(|since| since.elapsed() > Self::SLOW)
    }

    fn set(&self, new: HubState) {
        let mut state = self.state.lock().unwrap_or_else(|broken| broken.into_inner());
        state.1 = (new == HubState::Opening).then(|| state.1.unwrap_or_else(Instant::now));
        state.0 = new;
    }

    /// Takes the page off the Hub, because the PC is about to sleep or to shut down. Windows only
    /// waits for two seconds, so this gives up before. Returns a number for `wake_if_still`.
    pub async fn rest(&self) -> u64 {
        self.resting.store(true, Ordering::Relaxed);
        let number = self.rests.fetch_add(1, Ordering::Relaxed) + 1;
        self.changed.notify_one();
        let end = Instant::now() + Self::GIVES_UP;
        while self.is_there() && Instant::now() < end {
            sleep(Duration::from_millis(20)).await;
        }
        info!(
            "the PC sleeps or ends, {}",
            if self.is_there() { "but the Hub still shows the page" } else { "the Hub is free" }
        );
        number
    }

    /// The user is back: the page may be shown again.
    pub fn wake(&self) {
        if self.resting.swap(false, Ordering::Relaxed) {
            info!("the PC is back");
            self.stale.store(true, Ordering::Relaxed);
            self.changed.notify_one();
        }
    }

    /// The same, unless it has slept again since.
    pub fn wake_if_still(&self, number: u64) {
        if self.rests.load(Ordering::Relaxed) == number {
            self.wake();
        }
    }

    fn is_there(&self) -> bool {
        self.page.on_hub() || matches!(self.state(), HubState::Showing | HubState::Opening)
    }

    /// Until it is cancelled.
    pub async fn run<N: Network>(&self, network: &N) {
        let mut current: Option<Current<N::Hub>> = None;
        loop {
            let (choice, wanted) = {
                let settings = self.settings();
                (settings.hub(), settings.show() && !self.resting.load(Ordering::Relaxed))
            };
            let stale = self.stale.swap(false, Ordering::Relaxed);
            if stale || current.as_ref().is_some_and(|current| current.host != choice.host) {
                current = None;
            }
            if choice.host.is_empty() {
                self.set(HubState::None);
            } else {
                let current = current.get_or_insert_with(|| {
                    self.set(HubState::Connecting);
                    Current {
                        host: choice.host.clone(),
                        hub: network.connect(&choice.host),
                        id: None,
                        plan: Plan::default(),
                        lost: Lost::new(self.pace.lost),
                        stuck: Stuck::default(),
                        since: Instant::now(),
                    }
                });
                let right = self.is_right(network, current, &choice).await;
                if right {
                    self.step(current, wanted);
                } else {
                    self.set(HubState::Unreachable);
                }
                let answers = right && (current.hub.showing().is_some() || self.page.on_hub());
                if current.stuck.due(Instant::now(), answers || !right, self.pace.lost * 3) {
                    self.look_whether_stuck(network, current, &choice).await;
                }
                if current.lost.due(Instant::now(), answers) {
                    self.find(network, &choice).await;
                }
            }
            // Whether it is gone has to be known soon then.
            let leaves = self.resting.load(Ordering::Relaxed) && self.is_there();
            let pause = if leaves { self.pace.poll.min(Duration::from_millis(200)) } else { self.pace.poll };
            let _ = timeout(pause, self.changed.notified()).await;
        }
    }

    /// False if another device has the Hub's address now.
    async fn is_right<N: Network>(&self, network: &N, current: &mut Current<N::Hub>, choice: &HubChoice) -> bool {
        if current.id.is_none() && current.hub.showing().is_some() {
            let id = network.identify(&current.host).await.unwrap_or_default();
            if !id.is_empty() && choice.id.is_empty() {
                self.save(choice, &HubChoice { id: id.clone(), ..choice.clone() });
            } else if !id.is_empty() && id != choice.id {
                warn!("the device at {} is not the chosen Hub", current.host);
            }
            current.id = Some(id);
        }
        let wanted = self.settings().hub().id;
        let is = current.id.as_deref().unwrap_or("");
        is.is_empty() || wanted.is_empty() || is == wanted
    }

    /// One that is on for a while and says who it is, but lets nobody connect, has to be started
    /// anew. After it was started, it says who it is sooner than it lets anybody connect.
    async fn look_whether_stuck<N: Network>(&self, network: &N, current: &mut Current<N::Hub>, choice: &HubChoice) {
        let id = network.identify(&current.host).await;
        let is_it = id.is_some_and(|id| id.is_empty() || choice.id.is_empty() || id == choice.id);
        let stuck = is_it && network.uptime(&current.host).await.is_some_and(|seconds| seconds > Self::STARTED);
        if stuck && !current.stuck.is {
            warn!("the Hub at {} is on, but lets nobody connect", current.host);
        }
        current.stuck.is = stuck;
    }

    /// Looks for the chosen Hub at another address.
    async fn find<N: Network>(&self, network: &N, choice: &HubChoice) {
        if choice.id.is_empty() {
            return;
        }
        if let Some(host) = network.locate(&choice.id).await.filter(|host| *host != choice.host) {
            info!("the Hub moved from {} to {host}", choice.host);
            self.save(choice, &HubChoice { host, ..choice.clone() });
            self.changed.notify_one();
        }
    }

    /// Unless the user chose another one meanwhile.
    fn save(&self, before: &HubChoice, now: &HubChoice) {
        let mut settings = self.settings();
        if settings.hub() != *before {
            return;
        }
        let hub = json!({"hub": {"host": now.host, "name": now.name, "id": now.id}});
        if let Err(error) = settings.update(hub.as_object().expect("it is one").clone()) {
            warn!("{error}");
            return;
        }
        drop(settings);
        self.page.set_hub(&now.host);
    }

    fn step<H: Remote>(&self, current: &mut Current<H>, wanted: bool) {
        let on_hub = self.page.on_hub();
        let Some(showing) = current.hub.showing() else {
            // The page has a connection of its own and may be fine.
            let connecting = self.state() == HubState::Connecting && current.since.elapsed() < self.pace.lost;
            if on_hub {
                self.set(HubState::Showing);
            } else if !connecting {
                self.set(if current.stuck.is { HubState::Stuck } else { HubState::Unreachable });
            }
            return;
        };
        let app = showing.app.as_deref();
        let step = current.plan.next(Instant::now(), wanted, app, on_hub, self.page.hidden_for());
        match step {
            Some(Step::Open) => {
                let url = format!("http://{}:{WEB_PORT}/", address_towards(&current.host));
                let before = if showing.name.is_empty() { "nothing" } else { &showing.name };
                info!("opening {url} on the Hub, which showed {before}");
                current.hub.open(&url);
            }
            Some(Step::Close) => {
                info!("closing the page on the Hub");
                current.hub.close();
            }
            None => {}
        }
        self.set(match app {
            _ if step == Some(Step::Open) => HubState::Opening,
            Some(DASHCAST) if on_hub => HubState::Showing,
            Some(DASHCAST) => HubState::Opening,
            _ if is_idle(app) => HubState::Idle,
            _ => HubState::Other(showing.name),
        });
    }
}
