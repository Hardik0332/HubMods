//! Plays a browser against the page server, over real connections.

use std::collections::{BTreeMap, HashMap};
use std::net::SocketAddr;
use std::path::Path;
use std::time::{Duration, Instant};

use futures_util::{SinkExt, StreamExt};
use hubmods::display::{Monitor, Size};
use hubmods::dock::Stroke;
use hubmods::grab::Grab;
use hubmods::models::Model;
use hubmods::page::{Action, HubPage, Load};
use hubmods::screens::Screens;
use hubmods::settings::{DisplayChoice, Mode};
use hubmods::stream::{NoExtra, Pace, Pictures, ScreenStream, Windows};
use hubmods::touch::Kind;
use serde_json::{Map, Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::mpsc::{UnboundedReceiver, unbounded_channel};
use tokio::time::{sleep, timeout};
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::{Error, Message};
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async};
use tokio_util::sync::{CancellationToken, DropGuard};

const SILK: &str = "Mozilla/5.0 (Linux; Android 9; AEOCH) AppleWebKit/537.36 (KHTML, like Gecko) Silk/120.4.1 like Chrome/120 Safari/537.36";

fn model(id: &str) -> &'static Model {
    Model::find(id).unwrap()
}

fn key(key: u8, down: bool) -> Action {
    Action::Key { key, down }
}

struct Setup {
    page: HubPage,
    address: SocketAddr,
    actions: UnboundedReceiver<Action>,
    _end: DropGuard,
}

struct Reply {
    status: u16,
    head: String,
    body: String,
}

impl Setup {
    async fn new(id: &str, grid: (u8, u8)) -> Self {
        let (sender, actions) = unbounded_channel();
        let look: Map<String, Value> =
            json!({"gap": 12, "radius": 14, "background": "#000000"}).as_object().unwrap().clone();
        let page = HubPage::new(model(id), grid, look, Screens::new(vec![], |_| {}), sender);
        let end = CancellationToken::new();
        let address = page.start("127.0.0.1:0".parse().unwrap(), end.clone()).await.unwrap();
        Self { page, address, actions, _end: end.drop_guard() }
    }

    async fn xl() -> Self {
        Self::new("xl", (8, 4)).await
    }

    async fn ask(&self, method: &str, path: &str, headers: &[(&str, &str)], body: &str) -> Reply {
        let mut stream = TcpStream::connect(self.address).await.unwrap();
        let mut text = format!("{method} {path} HTTP/1.1\r\nHost: {}\r\nConnection: close\r\n", self.address);
        for (name, value) in headers {
            text += &format!("{name}: {value}\r\n");
        }
        text += &format!("Content-Length: {}\r\n\r\n{body}", body.len());
        stream.write_all(text.as_bytes()).await.unwrap();
        let mut answer = vec![];
        timeout(Duration::from_secs(5), stream.read_to_end(&mut answer)).await.unwrap().unwrap();
        let answer = String::from_utf8_lossy(&answer).into_owned();
        let (head, body) = answer.split_once("\r\n\r\n").unwrap();
        let status = head.split(' ').nth(1).unwrap().parse().unwrap();
        Reply { status, head: head.to_ascii_lowercase(), body: body.into() }
    }

    async fn get(&self, path: &str) -> Reply {
        self.ask("GET", path, &[], "").await
    }

    async fn socket(&self, path: &str, headers: &[(&'static str, &str)]) -> Result<Browser, Error> {
        let mut request = format!("ws://{}{path}", self.address).into_client_request().unwrap();
        for (name, value) in headers {
            request.headers_mut().insert(*name, value.parse().unwrap());
        }
        Ok(Browser(connect_async(request).await?.0))
    }

    async fn browser(&self) -> Browser {
        self.socket("/ws", &[]).await.unwrap()
    }

    /// What was done so far, without mere touches.
    fn done(&mut self) -> Vec<Action> {
        std::iter::from_fn(|| self.actions.try_recv().ok()).filter(|each| *each != Action::Touch).collect()
    }

    async fn next(&mut self) -> Action {
        loop {
            let action = timeout(Duration::from_secs(2), self.actions.recv()).await.unwrap().unwrap();
            if action != Action::Touch {
                return action;
            }
        }
    }
}

struct Browser(WebSocketStream<MaybeTlsStream<TcpStream>>);

impl Browser {
    async fn send(&mut self, message: Value) {
        self.0.send(Message::text(message.to_string())).await.unwrap();
    }

    /// Everything the page is sent until nothing more comes: the last message of each type, and pictures.
    async fn read(&mut self) -> (HashMap<String, Value>, BTreeMap<u8, Vec<u8>>) {
        let (mut messages, mut images) = (HashMap::new(), BTreeMap::new());
        while let Ok(Some(Ok(message))) = timeout(Duration::from_millis(200), self.0.next()).await {
            match message {
                Message::Binary(bytes) => _ = images.insert(bytes[1], bytes[2..].to_vec()),
                Message::Text(text) => {
                    let data: Value = serde_json::from_str(&text).unwrap();
                    messages.insert(data["t"].as_str().unwrap().into(), data);
                }
                _ => {}
            }
        }
        (messages, images)
    }
}

#[tokio::test]
async fn custom_grid_is_the_top_left_of_the_deck() {
    let mut setup = Setup::xl().await;
    for key in 0..32 {
        setup.page.image(key, vec![key]);
    }
    let mut browser = setup.browser().await;
    let (messages, images) = browser.read().await;
    assert_eq!((&messages["layout"]["keys"], images.len()), (&json!((0..32).collect::<Vec<_>>()), 32));
    assert_eq!(messages["look"], json!({"t": "look", "gap": 12, "radius": 14, "background": "#000000"}));
    assert_eq!(messages["build"]["id"].as_str().unwrap().len(), 12);
    setup.page.set_grid(model("xl"), (3, 2));
    let (messages, images) = browser.read().await;
    assert_eq!(messages["layout"]["keys"], json!([0, 1, 2, 8, 9, 10]));
    assert_eq!(images, [0, 1, 2, 8, 9, 10].map(|key| (key, vec![key])).into());
    for key in [json!(9), json!(3), json!(16), json!(-1), json!(99), json!(265), json!(true), json!("1"), json!(1.5)] {
        browser.send(json!({"t": "key", "k": key, "down": true})).await;
    }
    setup.page.image(31, b"x".to_vec());
    setup.page.image(8, b"y".to_vec());
    assert_eq!(browser.read().await.1, [(8, b"y".to_vec())].into());
    assert_eq!(setup.done(), [key(9, true)]);
    drop(browser);
    assert_eq!(setup.next().await, key(9, false)); // released when the page went away
}

#[tokio::test]
async fn a_key_stays_down_until_the_last_finger_leaves() {
    let mut setup = Setup::xl().await;
    let (mut first, mut second) = (setup.browser().await, setup.browser().await);
    for browser in [&mut first, &mut second] {
        browser.send(json!({"t": "key", "k": 1, "down": true})).await;
        browser.read().await;
    }
    first.send(json!({"t": "key", "k": 1, "down": false})).await;
    first.read().await;
    assert_eq!(setup.done(), [key(1, true), key(1, true)]);
    second.send(json!({"t": "key", "k": 1, "down": false})).await;
    assert_eq!(setup.next().await, key(1, false));
}

#[tokio::test]
async fn dials_and_strip() {
    let mut setup = Setup::xl().await;
    let mut browser = setup.browser().await;
    browser.send(json!({"t": "dial", "d": 0, "down": true})).await; // this deck has none
    browser.read().await;
    assert_eq!(setup.done(), []);
    setup.page.set_grid(model("plus"), (4, 2));
    let layout = &browser.read().await.0["layout"];
    assert_eq!((&layout["dials"], &layout["strip"], &layout["keys"][7]), (&json!(4), &json!([800, 100]), &json!(7)));
    for message in [
        json!({"t": "turn", "d": 3, "by": -2}),
        json!({"t": "turn", "d": 4, "by": 1}),
        json!({"t": "turn", "d": 0, "by": 0}),
        json!({"t": "turn", "d": 0, "by": 1.5}),
        json!({"t": "strip", "how": "tap", "x": 10, "y": 20}),
        json!({"t": "strip", "how": "swipe", "x": 700, "y": 20}),
        json!({"t": "strip", "how": "smash", "x": 1, "y": 1}),
        json!({"t": "strip", "how": "swipe", "x": 700, "y": 20, "x2": 100, "y2": 30}),
        json!({"t": "dial", "d": 1, "down": false}),
        json!({"t": "dial", "d": 2, "down": true}),
    ] {
        browser.send(message).await;
    }
    browser.read().await;
    assert_eq!(
        setup.done(),
        [
            Action::Turn { dial: 3, steps: -2 },
            Action::Strip(Stroke::Tap((10, 20))),
            Action::Strip(Stroke::Swipe((700, 20), (100, 30))),
            Action::Dial { dial: 2, down: true },
        ]
    );
    drop(browser);
    assert_eq!(setup.next().await, Action::Dial { dial: 2, down: false }); // let go when the page went away
}

#[tokio::test]
async fn touch_points() {
    let mut setup = Setup::new("neo", (4, 2)).await;
    setup.page.set_point(1, [0xA1, 0xC5, 0xFF]);
    let mut browser = setup.browser().await;
    let (messages, _) = browser.read().await;
    assert_eq!(messages["layout"]["points"], 2);
    assert_eq!(messages["points"]["colours"], json!(["#000000", "#a1c5ff"]));
    for key in [9, 10] {
        browser.send(json!({"t": "key", "k": key, "down": true})).await;
    }
    browser.read().await;
    setup.page.set_grid(model("xl"), (8, 4));
    assert_eq!(browser.read().await.0["points"]["colours"], json!([]));
    assert_eq!(setup.done(), [key(9, true), key(9, false)]); // changing the deck lets go
}

#[tokio::test]
async fn the_strip_does_not_grow_for_ever() {
    let setup = Setup::new("plusxl", (9, 4)).await;
    for x in 0..200 {
        setup.page.strip_image([x, 0, 50, 50], b"x");
    }
    let mut browser = setup.browser().await;
    let mut parts = vec![];
    while let Ok(Some(Ok(message))) = timeout(Duration::from_millis(200), browser.0.next()).await {
        if let Message::Binary(bytes) = message {
            parts.push(bytes[2]);
        }
    }
    assert_eq!((parts.len(), parts.last()), (60, Some(&199)));
}

#[tokio::test]
async fn a_new_page_gets_the_strip() {
    let setup = Setup::new("plus", (4, 2)).await;
    setup.page.strip_image([200, 0, 200, 100], b"old");
    setup.page.strip_image([250, 10, 20, 20], b"part");
    setup.page.strip_image([400, 0, 200, 100], b"other");
    setup.page.strip_image([200, 0, 200, 100], b"new"); // covers the first two
    let mut browser = setup.browser().await;
    let mut found = vec![];
    while let Ok(Some(Ok(message))) = timeout(Duration::from_millis(200), browser.0.next()).await {
        if let Message::Binary(bytes) = message {
            found.push(bytes.to_vec());
        }
    }
    let start = [2, 0, 0xC8, 0, 0, 0, 0xC8, 0, 0x64, 0];
    assert_eq!((found.len(), &found[0][10..], &found[1][..]), (2, &b"other"[..], &[&start[..], b"new"].concat()[..]));
}

#[tokio::test]
async fn a_touch_on_the_clock_presses_nothing() {
    let mut setup = Setup::xl().await;
    let mut browser = setup.browser().await;
    assert_eq!(browser.read().await.0["clock"]["text"], Value::Null);
    setup.page.set_clock(Some("23:15".into()));
    assert_eq!(browser.read().await.0["clock"]["text"], "23:15");
    browser.send(json!({"t": "wake"})).await;
    assert_eq!(browser.read().await.0["clock"]["text"], Value::Null);
    assert_eq!(setup.actions.try_recv(), Ok(Action::Touch));
    setup.page.set_clock(Some("23:16".into())); // comes up while a finger is on its way to a key
    for expected in [vec![], vec![key(3, true), key(3, false)]] {
        for down in [true, false] {
            browser.send(json!({"t": "key", "k": 3, "down": down})).await;
        }
        browser.read().await;
        assert_eq!(setup.done(), expected);
    }
}

#[tokio::test]
async fn changing_the_deck_drops_its_pictures() {
    let setup = Setup::xl().await;
    setup.page.image(0, b"xl".to_vec());
    setup.page.set_grid(model("mk2"), (5, 3));
    let (messages, images) = setup.browser().await.read().await;
    assert_eq!((messages["layout"]["keys"].as_array().unwrap().len(), images.len()), (15, 0));
}

#[tokio::test]
async fn clearing() {
    let setup = Setup::xl().await;
    for key in 0..3 {
        setup.page.image(key, vec![key]);
    }
    let mut browser = setup.browser().await;
    browser.read().await;
    setup.page.clear(Some(1));
    assert_eq!(browser.read().await.0["clear"], json!({"t": "clear", "k": 1}));
    assert_eq!(setup.browser().await.read().await.1.into_keys().collect::<Vec<_>>(), [0, 2]);
    setup.page.clear(None);
    assert_eq!(browser.read().await.0["clear"], json!({"t": "clear", "k": null}));
    assert_eq!(setup.browser().await.read().await.1.len(), 0);
}

#[tokio::test]
async fn hidden_counts_only_on_the_hub() {
    let setup = Setup::xl().await;
    let mut browser = setup.browser().await;
    browser.send(json!({"t": "beat", "visible": "hidden"})).await;
    browser.read().await;
    assert_eq!((setup.page.on_hub(), setup.page.hidden_for()), (false, Duration::ZERO));
    setup.page.set_hub("127.0.0.1");
    assert!(setup.page.on_hub() && setup.page.hidden_for() > Duration::ZERO);
    browser.send(json!({"t": "beat", "visible": "visible"})).await;
    browser.read().await;
    assert_eq!(setup.page.hidden_for(), Duration::ZERO);
}

#[tokio::test]
async fn screens_say_how_hard_they_work() {
    let setup = Setup::xl().await;
    let mut browser = setup.browser().await;
    let load = |frames: Value, late: u32, heap: Value| json!({"t": "load", "frames": frames, "late": late, "heap": heap, "pictures": 1000, "stored": 11, "speed": 5, "up": 30});
    browser.send(load(json!(60), 2, json!(7000))).await;
    browser.send(json!({"t": "load", "frames": 60, "late": "much"})).await; // nonsense
    browser.send(load(json!(31), 40, json!(9000))).await;
    browser.send(load(json!(null), 3, json!(-1))).await; // covered, and it does not say its memory
    browser.read().await;
    assert!(setup.page.loads().is_empty()); // this PC is no screen
    setup.page.set_hub("127.0.0.1");
    let loads = setup.page.loads();
    let [loads] = &loads[..] else { panic!("{loads:?}") };
    let now = Load { frames: None, late: 3.0, memory: None, stored: 11.0, speed: 5.0, up: 30.0 };
    assert_eq!((loads.now, &loads.screen), (now, &None));
    assert_eq!((loads.fewest, loads.latest, loads.before), (Some(31.0), 40.0, Some(8000.0)));
}

#[tokio::test]
async fn files_and_strangers() {
    let setup = Setup::xl().await;
    assert!(setup.socket("/ws", &[("Origin", "http://evil.example")]).await.is_err());
    let own = format!("http://{}", setup.address);
    assert!(setup.socket("/ws?view", &[("Origin", &own)]).await.is_ok());
    // Every file of the page is part of the program, just as it is.
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("../web");
    for file in std::fs::read_dir(folder).unwrap() {
        let file = file.unwrap();
        let reply = setup.get(&format!("/{}", file.file_name().to_str().unwrap())).await;
        assert_eq!(reply.status, 200, "{:?}", file.file_name());
        assert_eq!(reply.body, String::from_utf8_lossy(&std::fs::read(file.path()).unwrap()));
        assert!(reply.head.contains("cache-control: no-store") && reply.head.contains("content-type: "));
    }
    assert!(setup.get("/").await.body.contains("deck.js"));
    let part = setup.ask("GET", "/silence.wav", &[("Range", "bytes=0-3")], "").await;
    assert_eq!((part.status, &part.body[..]), (206, "RIFF"));
    assert!(part.head.contains("content-range: bytes 0-3/40044"));
    for path in ["/../data/serials.json", "/data/serials.json", "/nothing", "//index.html"] {
        assert_eq!(setup.get(path).await.status, 404, "{path}");
    }
}

// ---- other screens

fn state(reply: &Reply) -> Value {
    serde_json::from_str(&reply.body).unwrap()
}

/// Everything in these tests comes from this PC, so let another address count as it.
async fn strangers() -> Setup {
    let setup = Setup::xl().await;
    setup.page.set_this_pc("10.0.0.1");
    setup
}

#[tokio::test]
async fn a_stranger_sees_only_the_question() {
    let setup = strangers().await;
    assert!(setup.get("/").await.body.contains("Use this screen with HubMods"));
    for path in ["/deck.js", "/index.html", "/ws", "/join.html"] {
        assert_eq!(setup.get(path).await.status, 403, "{path}");
    }
    assert!(setup.socket("/ws", &[("Cookie", "hubmods=guess")]).await.is_err());
    let evil = setup.ask("POST", "/join", &[("Origin", "http://evil.example")], "").await;
    assert_eq!(evil.status, 403);
    let huge = setup.ask("POST", "/join", &[], &"x".repeat(10_000)).await;
    assert_eq!(huge.status, 413);
}

#[tokio::test]
async fn allowed_and_removed_again() {
    let mut setup = strangers().await;
    let first = state(&setup.ask("POST", "/join", &[("User-Agent", SILK)], "").await);
    let ticket = first["ticket"].as_str().unwrap();
    assert_eq!(state(&setup.ask("POST", "/join", &[], ticket).await), json!({"state": "waiting"}));
    let code = first["code"].as_str().unwrap();
    assert_eq!(setup.page.with_screens(|screens| screens.waiting(Instant::now())), [(String::from(code), "Echo Show")]);
    setup.page.with_screens(|screens| screens.allow(code));
    let allowed = setup.ask("POST", "/join", &[], ticket).await;
    assert_eq!(state(&allowed), json!({"state": "allowed"}));
    assert!(allowed.head.contains("; httponly; max-age=315360000; path=/; samesite=strict"));
    // Lower case is for reading the head only: the secret itself needs its own letters.
    let screen = setup.page.known_screens().remove(0);
    let secret = {
        let (sender, mut asked) = unbounded_channel();
        setup.page.with_screens(|screens| {
            let (ticket, code) = screens.ask(SILK, Instant::now()).unwrap();
            screens.allow(&code);
            sender.send(screens.answer(&ticket, Instant::now())).unwrap();
        });
        let hubmods::screens::Answer::Allowed(secret) = asked.recv().await.unwrap() else { panic!("not allowed") };
        secret
    };
    let second = setup.page.known_screens().remove(1);
    assert_ne!(screen.id, second.id);
    let cookie = format!("other=1; hubmods={secret}");
    assert!(setup.ask("GET", "/", &[("Cookie", &cookie)], "").await.body.contains("browser.js"));
    let mut browser = setup.socket("/ws", &[("Cookie", &cookie)]).await.unwrap();
    browser.send(json!({"t": "key", "k": 3, "down": true})).await;
    assert_eq!(setup.next().await, key(3, true));
    assert_eq!((setup.page.screens_here(), setup.page.on_hub()), ([second.id.clone()].into(), false));
    setup.page.forget_screen(&second.id);
    assert_eq!(setup.next().await, key(3, false)); // let go when it was removed
    let ended = async { while let Some(Ok(_)) = browser.0.next().await {} };
    timeout(Duration::from_secs(2), ended).await.unwrap();
    assert_eq!(setup.ask("GET", "/deck.js", &[("Cookie", &cookie)], "").await.status, 403);
}

#[tokio::test]
async fn refused() {
    let setup = strangers().await;
    let first = state(&setup.ask("POST", "/join", &[], "").await);
    setup.page.with_screens(|screens| screens.refuse(first["code"].as_str().unwrap()));
    for ticket in [first["ticket"].as_str().unwrap(), "made up"] {
        assert_eq!(state(&setup.ask("POST", "/join", &[], ticket).await), json!({"state": "refused"}));
    }
    for _ in 0..5 {
        assert_eq!(state(&setup.ask("POST", "/join", &[], "").await)["state"], "waiting");
    }
    assert_eq!(state(&setup.ask("POST", "/join", &[], "").await), json!({"state": "busy"}));
}

// ---- switching to the display

/// A Windows with one screen, which writes down the touches.
struct Touched(std::sync::mpsc::Sender<(u32, Kind, (i32, i32))>);

struct Blank(Vec<u8>, bool);

impl Pictures for Blank {
    fn grab(&mut self) -> Grab {
        if std::mem::replace(&mut self.1, true) { Grab::Same } else { Grab::New }
    }
    fn pixels(&self) -> &[u8] {
        &self.0
    }
    fn eager(&self) -> bool {
        true
    }
}

impl Windows for Touched {
    type Pictures = Blank;
    fn monitors(&mut self) -> Vec<Monitor> {
        vec![Monitor { device: "A".into(), left: 0, top: 0, width: 2000, height: 1000, main: true }]
    }
    fn pictures(&mut self, _: &Monitor, size: Size) -> Result<Blank, String> {
        Ok(Blank(vec![0; (size.0 * size.1 * 4) as usize], false))
    }
    fn finger(&mut self, number: u32, kind: Kind, at: (i32, i32)) {
        self.0.send((number, kind, at)).unwrap();
    }
    fn hold(&mut self) {}
    fn lift_all(&mut self) {}
    fn shows_our_window(&mut self, _: &Monitor) -> bool {
        false
    }
    fn front_window(&mut self, _: &Monitor) -> Option<(isize, [i32; 4])> {
        None
    }
}

#[tokio::test]
async fn switching_between_deck_and_display() {
    let mut setup = Setup::xl().await;
    let choice = DisplayChoice { monitor: String::new(), touch: true, quality: 70, button: false };
    let (sender, touches) = std::sync::mpsc::channel();
    let (stream, thread) =
        ScreenStream::start(choice, None, move || (Touched(sender), NoExtra), |_| {}, Pace::default());
    setup.page.set_stream(stream.clone());
    let mut browser = setup.browser().await;
    assert_eq!(browser.read().await.0["mode"], json!({"t": "mode", "mode": "deck", "ways": []}));
    browser.send(json!({"t": "mode", "to": "display"})).await; // there is no button for it
    browser.send(json!({"t": "finger", "n": 0, "k": "down", "x": 0.5, "y": 0.5})).await; // nor a picture
    browser.send(json!({"t": "key", "k": 1, "down": true})).await;
    browser.read().await;
    assert_eq!(setup.done(), [key(1, true)]);
    setup.page.set_mode(Mode::Display, vec![Mode::Deck]);
    stream.turn(true);
    assert_eq!(setup.done(), [key(1, false)]); // let go
    let messages = browser.read().await.0;
    assert_eq!(messages["mode"], json!({"t": "mode", "mode": "display", "ways": ["deck"]}));
    assert_eq!(messages["screen"], json!({"t": "screen", "w": 1024, "h": 512}));
    for message in [
        json!({"t": "key", "k": 2, "down": true}),
        json!({"t": "room", "w": 500, "h": 600}),
        json!({"t": "drawn"}),
        json!({"t": "finger", "n": 0, "k": "down", "x": 0.5, "y": 0.5}),
        json!({"t": "finger", "n": 0, "k": "move", "x": 2, "y": 0}),
        json!({"t": "finger", "n": 0, "k": "poke", "x": 0, "y": 0}),
        json!({"t": "finger", "n": 0, "k": "up", "x": 1, "y": 1}),
        json!({"t": "mode", "to": "panel"}), // no button for this one either
        json!({"t": "mode", "to": "deck"}),
    ] {
        browser.send(message).await;
    }
    assert_eq!(browser.read().await.0["screen"], json!({"t": "screen", "w": 500, "h": 250}));
    assert_eq!(setup.done(), [Action::Mode(Mode::Deck)]);
    let mut preview = setup.socket("/ws?view", &[]).await.unwrap();
    preview.send(json!({"t": "finger", "n": 0, "k": "down", "x": 0.5, "y": 0.5})).await; // only looks
    preview.read().await;
    stream.quit();
    sleep(Duration::from_millis(50)).await;
    thread.join().unwrap();
    assert_eq!(touches.iter().collect::<Vec<_>>(), [(0, Kind::Down, (1000, 500)), (0, Kind::Up, (1999, 999))]);
}
