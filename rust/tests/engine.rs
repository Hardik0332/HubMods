//! The engine with a real page server, next to whatever else runs on this PC.

use std::time::Duration;

use futures_util::StreamExt;
use hubmods::engine::Engine;
use hubmods::relay::Ports;
use hubmods::settings::Settings;
use hubmods::stream::{Desktop, NoExtra};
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
    let engine =
        Engine::with(Settings::load(folder.path()), Ports::default(), || (Desktop::default(), NoExtra)).unwrap();
    let address = engine.page.start("127.0.0.1:0".parse().unwrap(), Default::default()).await.unwrap();
    let mut modes = vec![];
    for change in [json!({}), json!({"mode": "display"}), json!({"mode": "deck"})] {
        engine.apply(changes(change)).await.unwrap();
        let (mut page, _) = connect_async(format!("ws://{address}/ws?view")).await.unwrap();
        while let Ok(Some(Ok(message))) = timeout(Duration::from_secs(2), page.next()).await {
            let message: Value =
                message.to_text().ok().and_then(|text| serde_json::from_str(text).ok()).unwrap_or_default();
            if message["t"] == "mode" {
                modes.push((message["mode"].clone(), message["button"].clone()));
                break;
            }
        }
    }
    engine.stop();
    assert_eq!(modes, [(json!("deck"), json!(false)), (json!("display"), json!(true)), (json!("deck"), json!(true))]);
}
