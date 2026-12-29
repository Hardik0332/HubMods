//! The HubMods window and tray icon. The engine runs on threads of its own.
#![windows_subsystem = "windows"]

mod tray;

use std::borrow::Cow;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use hubmods::api::{Api, open};
use hubmods::engine::Engine;
use hubmods::relay::Ports;
use hubmods::settings::{Settings, WEB_PORT};
use hubmods::together::Together;
use hubmods::updates::{self, Rhythm};
use hubmods::{extra, logbook, supply};
use log::{error, info, warn};
use serde_json::{Value, json};
use tao::dpi::LogicalSize;
use tao::event::{Event, StartCause, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder, EventLoopProxy, EventLoopWindowTarget};
use tao::platform::windows::IconExtWindows;
use tao::window::{Icon, Theme, Window, WindowBuilder};
use tokio::runtime::Runtime;
use tray::{Power, Tray, Wish};
use windows::Win32::Foundation::{ERROR_ALREADY_EXISTS, GetLastError};
use windows::Win32::System::Threading::CreateMutexW;
use windows::Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID;
use windows::core::{HSTRING, w};
use wry::http::{Request, Response, header};
use wry::{WebContext, WebView, WebViewBuilder};

/// The files of the window.
const FILES: [(&str, &str, &str); 3] = [
    ("/", "text/html", include_str!("../../ui/index.html")),
    ("/app.css", "text/css", include_str!("../../ui/app.css")),
    ("/app.js", "text/javascript", include_str!("../../ui/app.js")),
];
/// The PC was not only woken for a moment if it is awake for so long.
const STAYS_AWAKE: Duration = Duration::from_secs(180);
/// How soon a PhoneBox or DashHub that was just started is noticed.
const LOOKS: Duration = Duration::from_secs(1);
const HOME: &str = "http://hubmods.localhost/";

/// Lets the page ask: api.name(...) is a promise of the answer.
const ASKING: &str = r"
if (window === window.top) (() => {
  const waiting = new Map();
  let last = 0;
  window.answerTo = (number, answer) => { waiting.get(number)?.(answer); waiting.delete(number); };
  const ask = (name) => (...words) => new Promise((resolve) => {
    waiting.set(++last, resolve);
    window.ipc.postMessage(JSON.stringify([last, name, words]));
  });
  window.pywebview = { api: new Proxy({}, { get: (_, name) => (name === 'then' ? undefined : ask(name)) }) };
})();";

/// What the threads tell the window.
enum News {
    Wish(Wish),
    Answer(u64, String),
    /// There are new versions that the user does not know of.
    Updates(Vec<updates::News>),
}

/// Where HubMods keeps its things. A folder of its own is for tests next to another HubMods.
struct Place {
    data: PathBuf,
    cache: PathBuf,
    test: bool,
}

impl Place {
    fn find(words: &[String]) -> Self {
        if let Some(at) = words.iter().position(|word| word == "--data")
            && let Some(folder) = words.get(at + 1)
        {
            let data = PathBuf::from(folder);
            return Self { cache: data.join("window"), data, test: true };
        }
        let folder = |name: &str| PathBuf::from(std::env::var_os(name).unwrap_or_default()).join("HubMods");
        Self { data: folder("APPDATA"), cache: folder("LOCALAPPDATA").join("window"), test: false }
    }
}

impl Place {
    /// All that belongs to HubMods.
    fn folders(&self) -> Vec<PathBuf> {
        let program = std::env::current_exe().ok().and_then(|own| Some(own.parent()?.to_path_buf()));
        // Only where the installer put it. Elsewhere other things are next to it.
        let installed = program.filter(|folder| folder.join("unins000.exe").exists());
        let cache = self.cache.parent().filter(|cache| *cache != self.data).map(PathBuf::from);
        [Some(self.data.clone()), cache, installed].into_iter().flatten().collect()
    }
}

struct Open {
    window: Window,
    _view: WebView,
}

fn main() {
    let words: Vec<String> = std::env::args().skip(1).collect();
    if let Some(what) = words.iter().find(|word| [extra::ADD, extra::REMOVE].contains(&word.as_str())) {
        std::process::exit(extra::as_administrator(what).cast_signed());
    }
    let place = Place::find(&words);
    // Kept until the program ends. The installer looks for it as well.
    let name = if place.test { "HubMods-test".into() } else { HSTRING::from("HubMods-running") };
    let _running = unsafe { CreateMutexW(None, false, &name) };
    if unsafe { GetLastError() } == ERROR_ALREADY_EXISTS {
        return tray::tell_the_other(words.iter().any(|word| word == "--quit"));
    }
    if words.iter().any(|word| word == "--quit") {
        return; // nobody is there
    }
    let log_file = place.data.join("logs").join("hubmods.log");
    logbook::start(&log_file);
    info!("HubMods {}", env!("CARGO_PKG_VERSION"));
    if wry::webview_version().is_err() {
        error!("the WebView2 Runtime is missing");
        if tray::asks("HubMods needs the free Microsoft Edge WebView2 Runtime. Open its download page?") {
            open("open", "https://developer.microsoft.com/microsoft-edge/webview2/", "");
        }
        return;
    }
    let _ = unsafe { SetCurrentProcessExplicitAppUserModelID(w!("HubMods")) };

    let runtime = tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build();
    let runtime = Arc::new(runtime.expect("Windows has room for two threads"));
    let ports =
        if place.test { Ports { dock: 6343, deck: 6344, tunnel: 6345, announce: false } } else { Ports::default() };
    let engine = match Engine::new(Settings::load(&place.data), ports, place.cache.with_file_name("panel")) {
        Ok(engine) => Arc::new(engine),
        Err(problem) => {
            error!("cannot start: {problem}");
            tray::asks(&format!("HubMods cannot save its settings, so it cannot start.\n\n{problem}\n\nUnderstood?"));
            return;
        }
    };
    let api = Arc::new(Api::new(engine.clone(), log_file, place.folders()));
    let port = if place.test { WEB_PORT + 10 } else { WEB_PORT };
    runtime.spawn(run(api.clone(), port));

    let events = EventLoopBuilder::<News>::with_user_event().build();
    let news = events.create_proxy();
    if !place.test {
        supply::tidy();
        end_together(&engine);
        runtime.spawn(look_for_updates(api.clone(), news.clone()));
    }
    let wishes = news.clone();
    let shown = engine.clone();
    let (kept, handle, resting) = (engine.clone(), runtime.clone(), std::cell::Cell::new(0));
    let tray = Tray::new(
        move |wish| _ = wishes.send_event(News::Wish(wish)),
        move || {
            let settings = shown.settings();
            (settings.mode(), settings.show())
        },
        move |power| match power {
            Power::Leaves => resting.set(handle.block_on(kept.keeper.rest())),
            Power::UserIsBack => kept.keeper.wake(),
            // Windows also wakes the PC at night, for its own work, and then lets it sleep again.
            Power::Wakes => {
                let (kept, number) = (kept.clone(), resting.get());
                handle.spawn(async move {
                    tokio::time::sleep(STAYS_AWAKE).await;
                    kept.keeper.wake_if_still(number);
                });
            }
        },
    );
    let mut tray = tray.inspect_err(|error| warn!("no icon next to the clock: {error}")).ok();
    let hidden = words.iter().any(|word| word == "--hidden") && tray.is_some();
    let mut context = WebContext::new(Some(place.cache.clone()));
    let mut open_window: Option<Open> = None;
    let mut told = false;

    events.run(move |event, target, flow| {
        *flow = ControlFlow::Wait;
        let mut show = |open_window: &mut Option<Open>| {
            if let Some(open) = open_window {
                open.window.set_minimized(false);
                open.window.set_focus();
                return;
            }
            match build(target, &mut context, &runtime, &api, &news, port) {
                Ok(open) => *open_window = Some(open),
                Err(problem) => error!("cannot open the window: {problem}"),
            }
        };
        let change = |changes: Value| {
            let api = api.clone();
            runtime.spawn(async move { api.change(changes.as_object().cloned().unwrap_or_default()).await });
        };
        match event {
            Event::NewEvents(StartCause::Init) if !hidden => show(&mut open_window),
            Event::UserEvent(News::Answer(number, answer)) => {
                if let Some(open) = &open_window {
                    let _ = open._view.evaluate_script(&format!("answerTo({number}, {answer})"));
                }
            }
            Event::UserEvent(News::Updates(news)) => {
                let names: Vec<_> = news.iter().map(|each| format!("{} {}", each.name, each.newest)).collect();
                let title = if names.len() == 1 { "Update available" } else { "Updates available" };
                if let Some(tray) = &tray {
                    tray.say(title, &format!("{}. Click here to see it.", names.join(", ")));
                }
            }
            Event::UserEvent(News::Wish(Wish::Open)) => show(&mut open_window),
            Event::UserEvent(News::Wish(Wish::Show)) => {
                let show = !engine.settings().show();
                change(json!({"show": show}));
            }
            Event::UserEvent(News::Wish(Wish::Mode(mode))) => change(json!({"mode": mode.name(), "show": true})),
            Event::UserEvent(News::Wish(Wish::Quit)) => {
                open_window = None;
                finish(&engine);
                *flow = ControlFlow::Exit;
            }
            Event::WindowEvent { event: WindowEvent::CloseRequested, .. } => {
                // Not only hidden: without the window its browser goes too, and that is most of the memory.
                open_window = None;
                match &tray {
                    None => {
                        finish(&engine);
                        *flow = ControlFlow::Exit;
                    }
                    Some(tray) if !told => {
                        tray.say("HubMods", "Your screen keeps working. Open or quit HubMods from this icon.");
                        told = true;
                    }
                    Some(_) => {}
                }
            }
            // Now, and not when all threads are done: one of them may wait for the installer of an
            // update, and that waits for HubMods to end.
            Event::LoopDestroyed => {
                drop(tray.take()); // its icon would stay
                std::process::exit(0);
            }
            _ => {}
        }
    });
}

/// PhoneBox and DashHub end when HubMods does, however that happens.
fn end_together(engine: &Engine) {
    let programs = [engine.phonebox.program(), engine.dashhub.program()];
    let folders = programs.iter().filter_map(|program| Some(program.parent()?.to_path_buf())).collect();
    match Together::new(folders) {
        // A thread, because it ends with the program.
        Ok(mut together) => {
            _ = std::thread::spawn(move || {
                loop {
                    together.look();
                    std::thread::sleep(LOOKS);
                }
            })
        }
        Err(problem) => warn!("PhoneBox and DashHub will stay when HubMods ends: {problem}"),
    }
}

/// Looks for updates now and then, until the program ends.
async fn look_for_updates(api: Arc<Api>, news: EventLoopProxy<News>) {
    let mut rhythm = Rhythm::new(SystemTime::now());
    loop {
        tokio::time::sleep(Duration::from_secs(20)).await;
        if !rhythm.is_due(SystemTime::now()) {
            continue;
        }
        let looked = api.news().await;
        rhythm.looked(SystemTime::now(), looked.as_ref().is_none_or(|(_, fine)| *fine));
        if let Some((new, _)) = looked
            && !new.is_empty()
        {
            let _ = news.send_event(News::Updates(new));
        }
    }
}

/// Before the program ends: puts the extra monitor away.
fn finish(engine: &Engine) {
    engine.stop();
    info!("stopped");
}

/// The engine, until the program ends.
async fn run(api: Arc<Api>, port: u16) {
    let result = tokio::spawn({
        let engine = api.engine.clone();
        async move { engine.run(port).await }
    })
    .await;
    let problem = match result {
        Ok(Err(error)) => {
            error!("cannot start: {error}");
            format!("Port {port} is used by another program. Close it and start HubMods again.")
        }
        other => {
            error!("the engine stopped: {other:?}");
            "HubMods stopped working. Restart it, and see the log if it happens again.".into()
        }
    };
    *api.problem.lock().unwrap_or_else(|broken| broken.into_inner()) = problem;
}

fn build(
    target: &EventLoopWindowTarget<News>,
    context: &mut WebContext,
    runtime: &Arc<Runtime>,
    api: &Arc<Api>,
    news: &EventLoopProxy<News>,
    port: u16,
) -> Result<Open, String> {
    let icon = Icon::from_resource(1, None).ok();
    let window = WindowBuilder::new()
        .with_title("HubMods")
        .with_inner_size(LogicalSize::new(1104.0, 721.0))
        .with_min_inner_size(LogicalSize::new(844.0, 561.0))
        .with_theme(Some(Theme::Dark))
        .with_window_icon(icon)
        .with_visible(false) // until it has something to show
        .build(target)
        .map_err(|error| error.to_string())?;
    let (runtime, api, news) = (runtime.clone(), api.clone(), news.clone());
    let ask = move |request: Request<String>| {
        let Ok((number, name, words)) = serde_json::from_str::<(u64, String, Vec<Value>)>(request.body()) else {
            return;
        };
        let (api, news) = (api.clone(), news.clone());
        if name == "quit" {
            let _ = news.send_event(News::Wish(Wish::Quit)); // only this thread can
            return;
        }
        runtime.spawn(async move {
            let answer = api.answer(&name, &words).await;
            let _ = news.send_event(News::Answer(number, answer.to_string()));
        });
    };
    let view = WebViewBuilder::new_with_web_context(context)
        .with_custom_protocol("hubmods".into(), move |_, request| file(request.uri().path(), port))
        .with_initialization_script(ASKING)
        .with_ipc_handler(ask)
        .with_navigation_handler(|address| address.starts_with(HOME))
        .with_background_color((0x16, 0x18, 0x1C, 0xFF))
        .with_url("hubmods://localhost/")
        .build(&window)
        .map_err(|error| error.to_string())?;
    window.set_visible(true);
    window.set_focus();
    Ok(Open { window, _view: view })
}

fn file(path: &str, port: u16) -> Response<Cow<'static, [u8]>> {
    let Some((_, kind, text)) = FILES.iter().find(|(name, ..)| *name == path) else {
        return Response::builder().status(404).body(Cow::from(&b""[..])).expect("a plain answer");
    };
    let body = if port == WEB_PORT {
        Cow::from(text.as_bytes())
    } else {
        Cow::from(text.replace(&format!(":{WEB_PORT}/"), &format!(":{port}/")).into_bytes())
    };
    let kind = format!("{kind}; charset=utf-8");
    Response::builder().header(header::CONTENT_TYPE, kind).body(body).expect("a plain answer")
}
