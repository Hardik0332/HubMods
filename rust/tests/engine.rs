//! The engine with a real page server, next to whatever else runs on this PC.

use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures_util::StreamExt;
use hubmods::dashhub::DashHub;
use hubmods::display::{Monitor, Size};
use hubmods::engine::Engine;
use hubmods::grab::Grab;
use hubmods::phonebox::PhoneBox;
use hubmods::relay::Ports;
use hubmods::settings::Settings;
use hubmods::stream::{Desktop, NoExtra, PANEL, Pictures, Windows};
use hubmods::touch::Kind;
use serde_json::{Map, Value, json};
use tokio::time::timeout;
use tokio_tungstenite::connect_async;

fn changes(value: Value) -> Map<String, Value> {
    value.as_object().unwrap().clone()
}

#[tokio::test]
async fn the_deck_gets_its_button_when_the_display_was_used() {
    let folder = tempfile::tempdir().unwrap();
    // Nothing of the real screens is taken: nobody looks at them here.
    let engine = Engine::with(Settings::load(folder.path()), Ports::default(), || {
        (Desktop::new("".into(), Default::default()), NoExtra)
    })
    .unwrap();
    let address = engine.page.start("127.0.0.1:0".parse().unwrap(), Default::default()).await.unwrap();
    let mut modes = vec![];
    let panel = json!({"panel": {"button": true, "zoom": 125}});
    for change in [json!({}), json!({"mode": "display"}), json!({"mode": "deck"}), panel] {
        engine.apply(changes(change)).await.unwrap();
        let (mut page, _) = connect_async(format!("ws://{address}/ws?view")).await.unwrap();
        while let Ok(Some(Ok(message))) = timeout(Duration::from_secs(2), page.next()).await {
            let message: Value =
                message.to_text().ok().and_then(|text| serde_json::from_str(text).ok()).unwrap_or_default();
            if message["t"] == "mode" {
                modes.push((message["mode"].clone(), message["ways"].clone()));
                break;
            }
        }
    }
    engine.stop();
    let mode = |mode: &str, ways: &[&str]| (json!(mode), json!(ways));
    // The panel gets no button, because PhoneBox does not run.
    let wanted = [mode("deck", &[]), mode("display", &["deck"]), mode("deck", &["display"])];
    assert_eq!((&modes[..3], &modes[3]), (&wanted[..], &mode("deck", &["display"])));
}

/// Answers so many questions as PhoneBox and DashHub do, and is gone then.
fn answers(name: &'static str, times: usize) -> (u16, std::thread::JoinHandle<()>) {
    let door = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = door.local_addr().unwrap().port();
    let thread = std::thread::spawn(move || {
        for _ in 0..times {
            let (mut asks, _) = door.accept().unwrap();
            let _ = asks.read(&mut [0; 1024]);
            write!(asks, "HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n{{\"name\": \"{name}\"}}").unwrap();
        }
    });
    (port, thread)
}

#[tokio::test]
async fn only_programs_that_run_have_a_button() {
    let folder = tempfile::tempdir().unwrap();
    let mut engine = Engine::with(Settings::load(folder.path()), Ports::default(), || {
        (Desktop::new("".into(), Default::default()), NoExtra)
    })
    .unwrap();
    engine.phonebox = PhoneBox::at(folder.path().into(), folder.path().join("missing.exe"));
    engine.dashhub = DashHub::at(folder.path().join("dashhub.json"), folder.path().join("missing.exe"));
    let address = engine.page.start("127.0.0.1:0".parse().unwrap(), Default::default()).await.unwrap();
    engine.apply(changes(json!({"panel": {"button": true}, "dashhub": {"button": true}}))).await.unwrap();
    let (mut page, _) = connect_async(format!("ws://{address}/ws?view")).await.unwrap();
    // The buttons of each message that comes within a moment.
    let mut buttons = async || {
        let mut found = vec![];
        while let Ok(Some(Ok(message))) = timeout(Duration::from_millis(400), page.next()).await {
            let message: Value =
                message.to_text().ok().and_then(|text| serde_json::from_str(text).ok()).unwrap_or_default();
            if message["t"] == "mode" {
                found.push(message["ways"].clone());
            }
        }
        found
    };
    assert_eq!(buttons().await, [json!([])]);

    let (port, dashhub) = answers("DashHub", 3);
    std::fs::write(folder.path().join("dashhub.json"), json!({"port": port}).to_string()).unwrap();
    engine.look_for_buttons().await;
    assert_eq!(buttons().await, [json!(["dashhub"])]);
    let (port, phonebox) = answers("PhoneBox", 1);
    std::fs::write(folder.path().join("running-port"), port.to_string()).unwrap();
    engine.look_for_buttons().await;
    assert_eq!(buttons().await, [json!(["panel", "dashhub"])]);

    // PhoneBox is gone now. One missed answer changes nothing, and nothing new is not sent.
    phonebox.join().unwrap();
    engine.look_for_buttons().await;
    assert_eq!(buttons().await, [json!(null); 0]);
    dashhub.join().unwrap();
    engine.look_for_buttons().await;
    engine.look_for_buttons().await;
    assert_eq!(buttons().await, [json!(["dashhub"])]);
    engine.look_for_buttons().await;
    assert_eq!(buttons().await, [json!([])]);
    // It stays so when something else is changed.
    engine.apply(changes(json!({"mode": "display"}))).await.unwrap();
    assert_eq!(buttons().await, [json!(["deck"])]);
    engine.stop();
}

/// Writes down what is opened, and shows nothing.
struct Noted(Arc<Mutex<Vec<String>>>);

struct Black(Vec<u8>);

impl Pictures for Black {
    fn grab(&mut self) -> Grab {
        Grab::New
    }
    fn pixels(&self) -> &[u8] {
        &self.0
    }
    fn eager(&self) -> bool {
        true
    }
}

impl Windows for Noted {
    type Pictures = Black;
    fn monitors(&mut self) -> Vec<Monitor> {
        vec![Monitor { device: "desktop".into(), left: 0, top: 0, width: 800, height: 600, main: true }]
    }
    fn pictures(&mut self, monitor: &Monitor, size: Size) -> Result<Black, String> {
        self.0.lock().unwrap().push(monitor.device.clone());
        Ok(Black(vec![0; (size.0 * size.1 * 4) as usize]))
    }
    fn finger(&mut self, _: u32, _: Kind, _: (i32, i32)) {}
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
async fn the_desktop_is_never_shown_on_the_way_from_the_panel_to_the_deck() {
    let (folder, opened) = (tempfile::tempdir().unwrap(), Arc::new(Mutex::new(vec![])));
    let noted = Noted(opened.clone());
    let engine = Engine::with(Settings::load(folder.path()), Ports::default(), || (noted, NoExtra)).unwrap();
    let address = engine.page.start("127.0.0.1:0".parse().unwrap(), Default::default()).await.unwrap();
    let (_page, _) = connect_async(format!("ws://{address}/ws")).await.unwrap();
    let mode = async |name: &str| {
        engine.apply(changes(json!({"mode": name}))).await.unwrap();
        tokio::time::sleep(Duration::from_millis(60)).await;
        std::mem::take(&mut *opened.lock().unwrap())
    };
    for _ in 0..5 {
        assert_eq!(mode("panel").await, [PANEL]);
        assert_eq!(mode("deck").await, [""; 0]);
    }
    // And the other way round, when the display was chosen.
    assert_eq!(mode("display").await, ["desktop"]);
    assert_eq!(mode("panel").await, [PANEL]);
    engine.stop();
}
