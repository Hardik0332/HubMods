//! The engine with a real page server, next to whatever else runs on this PC.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures_util::StreamExt;
use hubmods::display::{Monitor, Size};
use hubmods::engine::Engine;
use hubmods::grab::Grab;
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
    // The panel's button comes at once when it is asked for.
    let wanted = [mode("deck", &[]), mode("display", &["deck"]), mode("deck", &["display"])];
    assert_eq!((&modes[..3], &modes[3]), (&wanted[..], &mode("deck", &["display", "panel"])));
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
