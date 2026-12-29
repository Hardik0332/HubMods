//! What the page in the window may ask for.

use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use log::{info, warn};
use serde_json::{Map, Value, json};
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
use windows::core::{HSTRING, PCWSTR};
use windows_registry::CURRENT_USER;

use crate::engine::Engine;
use crate::phonebox::State;
use crate::profiles::ProfileError;
use crate::settings::WEB_PORT;
use crate::stream::EXTRA;
use crate::supply::{DASHHUB, PHONEBOX, Step};
use crate::updates::{News, Updates};
use crate::usage::Meter;
use crate::{cast, display, extra, find, keeper};

const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const NAME: &str = "HubMods";
/// Only to see which network leads out; nothing is sent.
const ANYWHERE: &str = "1.1.1.1";

pub struct Api {
    pub engine: Arc<Engine>,
    /// Why nothing works, for the user.
    pub problem: Mutex<String>,
    pub log_file: PathBuf,
    pub meter: Arc<Meter>,
    pub updates: Arc<Updates>,
    /// When the Hub was asked last, which one, and for how many seconds it had been on.
    pub uptime: Mutex<Option<(Instant, String, Option<f64>)>>,
}

/// So long a new program may take until it runs.
const SOON: Duration = Duration::from_secs(8);
/// The Hub is asked again after so long.
const ASK_AGAIN: Duration = Duration::from_secs(60);

impl Api {
    pub fn new(engine: Arc<Engine>, log_file: PathBuf, folders: Vec<PathBuf>) -> Self {
        let meter = Arc::new(Meter::new(folders));
        let updates = Updates::new(engine.phonebox.program().into(), engine.dashhub.program().into());
        Self {
            engine,
            problem: Mutex::default(),
            log_file,
            meter,
            updates: Arc::new(updates),
            uptime: Mutex::default(),
        }
    }

    /// Answers a question of the page. Null if there is nothing to say.
    pub async fn answer(&self, name: &str, words: &[Value]) -> Value {
        let text = |at: usize| words.get(at).and_then(Value::as_str).unwrap_or("");
        let yes = |at: usize| words.get(at) == Some(&Value::Bool(true));
        let screens = |act: &dyn Fn(&mut crate::screens::Screens)| self.engine.page.with_screens(act);
        match name {
            "state" => return self.state(),
            "change" => {
                return self.change(words.first().and_then(Value::as_object).cloned().unwrap_or_default()).await;
            }
            "search" => return search().await,
            "usage" => return self.usage().await,
            "app_keys" => return self.app_keys().await,
            "add_app_keys" => {
                return self
                    .engine
                    .app_profiles()
                    .add(text(0))
                    .await
                    .map_or_else(|ProfileError(text)| text, |()| String::new())
                    .into();
            }
            "monitors" => return blocking(monitors).await,
            "panel" => {
                let phonebox = self.engine.phonebox.clone();
                let getting = self.updates.supply.step(&PHONEBOX).map(Step::to_json);
                let look = move || {
                    let (state, counts_to_12) = (phonebox.state().name(), phonebox.counts_to_12());
                    json!({"state": state, "getting": getting, "counts_to_12": counts_to_12})
                };
                return blocking(look).await;
            }
            "dashhub" => {
                let dashhub = self.engine.dashhub.clone();
                let getting = self.updates.supply.step(&DASHHUB).map(Step::to_json);
                let hub = self.engine.settings().hub().host;
                let look = move || {
                    let allowed = hub.is_empty() || dashhub.allows(&hub);
                    json!({"state": dashhub.state().name(), "getting": getting, "allowed": allowed})
                };
                return blocking(look).await;
            }
            "count_to_12" => {
                let (phonebox, wanted) = (self.engine.phonebox.clone(), yes(0));
                return blocking(move || phonebox.count_to_12(wanted).err().unwrap_or_default().into()).await;
            }
            "start_phonebox" => {
                let phonebox = self.engine.phonebox.clone();
                return blocking(move || phonebox.start().err().unwrap_or_default().into()).await;
            }
            // Its own installer often starts it. If not, HubMods does.
            "install_phonebox" => {
                let (phonebox, supply) = (self.engine.phonebox.clone(), self.updates.supply.clone());
                let done = move || {
                    supply.install(&PHONEBOX, || phonebox.state() != State::Missing)?;
                    if starts_by_itself(|| phonebox.state()) { Ok(()) } else { phonebox.start() }
                };
                return blocking(move || done().err().unwrap_or_default().into()).await;
            }
            "install_dashhub" => {
                let (dashhub, supply) = (self.engine.dashhub.clone(), self.updates.supply.clone());
                let done = move || {
                    supply.install(&DASHHUB, || dashhub.state() != State::Missing)?;
                    if starts_by_itself(|| dashhub.state()) { Ok(()) } else { dashhub.start(false) }
                };
                return blocking(move || done().err().unwrap_or_default().into()).await;
            }
            "updates" => {
                let updates = self.updates.clone();
                return blocking(move || updates.list()).await;
            }
            "look_for_updates" => {
                let updates = self.updates.clone();
                return blocking(move || updates.look().err().unwrap_or_default().into()).await;
            }
            "update" => {
                let (updates, name) = (self.updates.clone(), text(0).to_string());
                let (phonebox, dashhub) = (self.engine.phonebox.clone(), self.engine.dashhub.clone());
                let done = move || {
                    updates.install(&name)?;
                    // Its installer ended it.
                    match name.as_str() {
                        "PhoneBox" if !starts_by_itself(|| phonebox.state()) => phonebox.start(),
                        "DashHub" if !starts_by_itself(|| dashhub.state()) => dashhub.start(true),
                        _ => Ok(()),
                    }
                };
                return blocking(move || done().err().unwrap_or_default().into()).await;
            }
            "about_update" => {
                if let Some(page) = self.updates.page(text(0)) {
                    open("open", &page, "");
                }
            }
            "start_dashhub" => {
                let dashhub = self.engine.dashhub.clone();
                return blocking(move || dashhub.start(false).err().unwrap_or_default().into()).await;
            }
            "get_phonebox" => open("open", &PHONEBOX.page(), ""),
            "get_dashhub" => open("open", &DASHHUB.page(), ""),
            "set_up_dashhub" => {
                if let Some(app) = self.engine.dashhub.app() {
                    open("open", &app.to_string_lossy(), "");
                }
            }
            "set_up_panel" => {
                if let Some(address) = self.engine.phonebox.settings() {
                    open("open", &address, "");
                }
            }
            "add_screen" => return blocking(|| change_screen(extra::ADD).into()).await,
            "remove_screen" => return self.remove_screen().await,
            "allow_screen" if yes(1) => screens(&|screens| screens.allow(text(0))),
            "allow_screen" => screens(&|screens| screens.refuse(text(0))),
            "forget_screen" => self.engine.page.forget_screen(text(0)),
            "set_autostart" => set_autostart(yes(0)),
            "arrange_screens" => open("open", "ms-settings:display", ""),
            "get_stream_deck" => open("open", "https://www.elgato.com/s/stream-deck-app", ""),
            // Windows asks for permission. The terminal stays open so that the questions and the
            // result of the installation can be read.
            "install_wsl" => open("runas", "cmd.exe", "/k wsl --install -d Ubuntu"),
            "open_log" => open("open", &self.log_file.to_string_lossy(), ""),
            _ => warn!("the window asked for {name}, which does not exist"),
        }
        Value::Null
    }

    fn state(&self) -> Value {
        json!({
            "settings": self.engine.settings().values(),
            "status": self.status(),
            "problem": *self.problem.lock().unwrap_or_else(|broken| broken.into_inner()),
            "autostart": autostart(),
            "stream_deck": self.engine.has_stream_deck(),
            "version": env!("CARGO_PKG_VERSION"),
        })
    }

    fn status(&self) -> Value {
        let (hub, relay, page) = (self.engine.keeper.state(), self.engine.relay.state(), &self.engine.page);
        let (hub, app) = hub.name();
        let here = page.screens_here();
        let known: Vec<_> = page
            .known_screens()
            .into_iter()
            .map(|each| json!({"here": here.contains(&each.id), "id": each.id, "name": each.name}))
            .collect();
        let waiting = page.with_screens(|screens| screens.waiting(Instant::now()));
        let waiting: Vec<_> = waiting.into_iter().map(|(code, name)| json!({"code": code, "name": name})).collect();
        json!({
            "ready": self.engine.is_ready(),
            "hub": hub,
            "hub_app": app,
            "hub_slow": self.engine.keeper.slow(),
            "app": self.engine.dock.app_connected(),
            "address": relay.address,
            "relay_problem": relay.trouble.as_ref().map_or("", |trouble| &trouble.text),
            "wsl_missing": relay.trouble.as_ref().is_some_and(|trouble| trouble.missing),
            "screens": {
                "address": format!("{}:{WEB_PORT}", keeper::address_towards(ANYWHERE)),
                "waiting": waiting,
                "known": known,
            },
        })
    }

    /// What HubMods uses, here and on the screens.
    async fn usage(&self) -> Value {
        let hub = self.engine.settings().hub();
        let known = self.engine.page.known_screens();
        let name = |id: &Option<String>| match id {
            Some(id) => known.iter().find(|each| each.id == *id).map_or("", |each| &each.name),
            None => &hub.name,
        };
        let screens: Vec<_> = self
            .engine
            .page
            .loads()
            .iter()
            .map(|each| {
                let now = each.now;
                json!({
                    "name": name(&each.screen), "hub": each.screen.is_none(), "frames": now.frames, "late": now.late,
                    "memory": now.memory, "stored": now.stored, "speed": now.speed, "up": now.up,
                    "fewest": each.fewest, "latest": each.latest, "before": each.before,
                })
            })
            .collect();
        let meter = self.meter.clone();
        let look = move || {
            let pc = meter.look();
            json!({
                "own": pc.own, "browser": pc.browser, "phonebox": pc.phonebox, "processor": pc.processor,
                "storage": pc.storage,
            })
        };
        json!({"pc": blocking(look).await, "screens": screens, "uptime": self.uptime_of(&hub.host).await})
    }

    async fn uptime_of(&self, host: &str) -> Option<f64> {
        let last = || self.uptime.lock().unwrap_or_else(|broken| broken.into_inner());
        if host.is_empty() {
            return None;
        }
        let known = last().clone().filter(|(when, whose, _)| when.elapsed() < ASK_AGAIN && whose == host);
        let (when, _, seconds) = match known {
            Some(known) => known,
            None => {
                let fresh = (Instant::now(), host.to_string(), cast::uptime(host).await);
                *last() = Some(fresh.clone());
                fresh
            }
        };
        seconds.map(|seconds| seconds + when.elapsed().as_secs_f64())
    }

    /// Looks for updates if the user wants that. Returns what is new and was not told yet, and
    /// whether looking worked. Nothing if it is not wanted.
    pub async fn news(&self) -> Option<(Vec<News>, bool)> {
        if self.engine.settings().values()["look_for_updates"] != true {
            return None;
        }
        let updates = self.updates.clone();
        let (fine, news) = tokio::task::spawn_blocking(move || (updates.look().is_ok(), updates.news())).await.ok()?;
        let told = self.engine.settings().values()["told_updates"].clone();
        let untold: Vec<_> = news.into_iter().filter(|each| told[each.name] != each.newest).collect();
        if !untold.is_empty() {
            let mut told = told.as_object().cloned().unwrap_or_default();
            told.extend(untold.iter().map(|each| (each.name.into(), each.newest.clone().into())));
            self.change(json!({"told_updates": told}).as_object().cloned().unwrap_or_default()).await;
        }
        Some((untold, fine))
    }

    /// What went wrong, or an empty text.
    pub async fn change(&self, changes: Map<String, Value>) -> Value {
        let done = self.engine.apply(changes).await;
        done.map_or_else(
            |error| {
                warn!("refused a change: {error}");
                error.into()
            },
            |()| "".into(),
        )
    }

    async fn app_keys(&self) -> Value {
        match self.engine.app_profiles().offer().await {
            Ok(apps) => {
                let apps: Vec<_> =
                    apps.into_iter().map(|(name, state)| json!({"name": name, "state": state.name()})).collect();
                json!({"apps": apps, "problem": ""})
            }
            Err(ProfileError(text)) => json!({"apps": [], "problem": text}),
        }
    }

    async fn remove_screen(&self) -> Value {
        let problem = blocking(|| change_screen(extra::REMOVE).into()).await;
        let mut display = self.engine.settings().values()["display"].clone();
        if problem == "" && display["monitor"] == EXTRA {
            display["monitor"] = "".into();
            let changes = json!({"display": display, "mode": "deck"});
            self.change(changes.as_object().cloned().unwrap_or_default()).await;
        }
        problem
    }
}

/// For what makes a thread wait.
async fn blocking(act: impl FnOnce() -> Value + Send + 'static) -> Value {
    tokio::task::spawn_blocking(act).await.unwrap_or(Value::Null)
}

/// Whether a program that was just installed runs, or soon does.
fn starts_by_itself(state: impl Fn() -> State) -> bool {
    let end = Instant::now() + SOON;
    while Instant::now() < end {
        if state() != State::Stopped {
            return true;
        }
        std::thread::sleep(Duration::from_millis(300));
    }
    false
}

async fn search() -> Value {
    let show = |each: find::Device| json!({"model": each.about(), "host": each.host, "name": each.name, "id": each.id});
    find::search().await.into_iter().map(show).collect()
}

/// The screens Windows has, and whether HubMods can add one.
fn monitors() -> Value {
    display::use_real_pixels();
    let state = extra::state();
    let ours = extra::find().filter(|_| state == "ready").map(|(name, _)| name); // not one of the others in the list
    let list: Vec<_> = display::monitors()
        .into_iter()
        .filter(|each| Some(&each.device) != ours.as_ref())
        .map(|each| json!({"device": each.device, "width": each.width, "height": each.height, "main": each.main}))
        .collect();
    json!({"extra": state, "monitors": list})
}

/// Says what went wrong or what is left to do.
fn change_screen(what: &'static str) -> String {
    match extra::ask_windows(what) {
        Err(error) => {
            warn!("{what}: {}", error.text);
            error.text
        }
        Ok(restart) => {
            info!("{what} worked{}", if restart { ", Windows wants a restart" } else { "" });
            // It asks for one although all works. Only worth saying if the monitor is missing.
            let unfinished = what == extra::ADD && restart && extra::find().is_none();
            if unfinished { "Restart Windows to finish.".into() } else { String::new() }
        }
    }
}

/// Opens a file, a page or a program, the way a double click does.
pub fn open(how: &str, what: &str, words: &str) {
    let (how, what, words) = (HSTRING::from(how), HSTRING::from(what), HSTRING::from(words));
    unsafe { ShellExecuteW(None, &how, &what, &words, PCWSTR::null(), SW_SHOWNORMAL) };
}

fn start_command() -> String {
    let own = std::env::current_exe().unwrap_or_default();
    format!("\"{}\" --hidden", own.display())
}

fn autostart() -> bool {
    CURRENT_USER.open(RUN).and_then(|key| key.get_string(NAME)).is_ok_and(|command| command == start_command())
}

fn set_autostart(wanted: bool) {
    let done = CURRENT_USER
        .create(RUN)
        .and_then(|key| if wanted { key.set_string(NAME, start_command()) } else { key.remove_value(NAME) });
    if let (true, Err(error)) = (wanted, done) {
        warn!("cannot start with Windows: {error}");
    }
}
