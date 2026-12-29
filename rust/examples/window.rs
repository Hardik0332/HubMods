//! The HubMods window in a browser, with the real engine behind it: window <folder> <port>
//!
//! It uses ports of its own and the files in ui/ as they are, so a change can be seen by loading
//! the page again. What would change this PC, such as a driver or the start with Windows, is only
//! printed. The folder is used as it is, so give it one of its own.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use axum::Router;
use axum::extract::State;
use axum::http::header;
use axum::response::IntoResponse;
use axum::routing::{get, post};
use hubmods::api::Api;
use hubmods::engine::Engine;
use hubmods::relay::Ports;
use hubmods::settings::Settings;
use serde_json::{Value, json};

const PAGE: u16 = 8775;
/// What is asked for these is only printed, and answered like this.
const ONLY_PRINTED: [&str; 20] = [
    "about_update",
    "add_app_keys",
    "add_screen",
    "arrange_screens",
    "count_to_12",
    "get_dashhub",
    "get_phonebox",
    "get_stream_deck",
    "install_dashhub",
    "install_phonebox",
    "install_wsl",
    "open_log",
    "quit",
    "remove_screen",
    "set_autostart",
    "set_up_dashhub",
    "set_up_panel",
    "start_dashhub",
    "start_phonebox",
    "update",
];
const ASKING: &str = r"<script>
const ask = (name) => async (...words) => (await fetch('/ask', { method: 'POST', body: JSON.stringify([name, words]) })).json();
window.pywebview = { api: new Proxy({}, { get: (_, name) => (name === 'then' ? undefined : ask(name)) }) };
</script>";

fn file(name: &str) -> String {
    std::fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("../ui").join(name)).unwrap()
}

async fn answer(State(api): State<Arc<Api>>, body: String) -> String {
    let (name, words): (String, Vec<Value>) = serde_json::from_str(&body).unwrap();
    if !["dashhub", "panel", "state", "updates"].contains(&name.as_str()) {
        println!("{name} {}", json!(words));
    }
    if ONLY_PRINTED.contains(&name.as_str()) {
        return json!("").to_string();
    }
    // A real display would show this window's test. Nobody answers at this address.
    let mut words = words;
    if let Some(hub) = words.first_mut().and_then(|changes| changes.get_mut("hub")) {
        (hub["host"], hub["id"]) = ("127.0.0.1".into(), "".into());
    }
    api.answer(&name, &words).await.to_string()
}

#[tokio::main]
async fn main() {
    let words: Vec<String> = std::env::args().skip(1).collect();
    let (folder, port): (PathBuf, u16) = ((&words[0]).into(), words[1].parse().unwrap());
    let ports = Ports { dock: 6343, deck: 6344, tunnel: 6345, announce: false };
    let engine = Arc::new(Engine::new(Settings::load(&folder), ports, folder.join("panel")).unwrap());
    let api = Arc::new(Api::new(engine.clone(), folder.join("log"), vec![folder.clone()]));
    let running = tokio::spawn(async move { engine.run(PAGE).await });
    let script = [(header::CONTENT_TYPE, "text/javascript; charset=utf-8")];
    let router = Router::new()
        .route(
            "/",
            get(|| async {
                let page = file("index.html")
                    .replace("<script src=\"app.js\">", &format!("{ASKING}\n<script src=\"app.js\">"));
                ([(header::CONTENT_TYPE, "text/html; charset=utf-8")], page).into_response()
            }),
        )
        .route("/app.css", get(|| async { ([(header::CONTENT_TYPE, "text/css; charset=utf-8")], file("app.css")) }))
        .route("/app.js", get(move || async move { (script, file("app.js").replace(":8765/", &format!(":{PAGE}/"))) }))
        // Tries every control, see there.
        .route("/try.js", get(|| async { include_str!("window.js") }))
        .route("/ask", post(answer))
        .with_state(api);
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", port)).await.unwrap();
    println!("http://127.0.0.1:{port}/");
    tokio::select! {
        done = axum::serve(listener, router) => done.unwrap(),
        done = running => println!("the engine ended: {done:?}"),
    }
}
