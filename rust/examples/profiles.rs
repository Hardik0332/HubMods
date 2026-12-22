//! Shows what HubMods makes for apps: profiles pages | profiles icons <folder> | profiles offer <deck serial>
//! "offer" only asks the real Stream Deck app what is there. It changes nothing.

use hubmods::app_keys::APPS;
use hubmods::elgato::Connector;
use hubmods::profiles::{AppProfiles, Shape, arrange};
use serde_json::json;

const SHAPES: [(u32, u32, u32); 5] = [(8, 4, 0), (5, 3, 0), (4, 2, 0), (4, 2, 4), (9, 4, 6)];

#[tokio::main]
async fn main() {
    let words: Vec<String> = std::env::args().skip(1).collect();
    let words: Vec<&str> = words.iter().map(String::as_str).collect();
    match words[..] {
        ["pages"] => {
            for app in &APPS {
                println!("{}", json!(["app", app.name, app.program()]));
                for (columns, rows, dials) in SHAPES {
                    for default in [None, Some("p0")] {
                        for page in arrange(app.table, app.dials, Shape { columns, rows, dials }, default) {
                            let show = |key: &hubmods::profiles::Key| {
                                json!([key.label, key.symbol, key.colour, key.action, key.settings])
                            };
                            let mut keys: Vec<_> = page.keys.iter().map(|(spot, key)| (*spot, show(key))).collect();
                            keys.sort_by_key(|(spot, _)| *spot);
                            println!("{}", json!([keys, page.dials.iter().map(show).collect::<Vec<_>>()]));
                        }
                    }
                }
            }
        }
        ["icons", folder] => {
            for app in &APPS {
                for page in arrange(app.table, app.dials, Shape { columns: 9, rows: 4, dials: 6 }, Some("p0")) {
                    for key in page.keys.iter().map(|(_, key)| key).chain(&page.dials) {
                        let name: String = key.symbol.bytes().map(|each| format!("{each:02x}")).collect();
                        let file = std::path::Path::new(folder).join(format!("{name}-{}.png", key.colour));
                        std::fs::write(file, key.picture().unwrap()).unwrap();
                    }
                }
            }
        }
        ["offer", serial] => {
            let connector = Connector::default();
            println!("{:?}", AppProfiles::new(&connector, serial.into(), &APPS).offer().await);
        }
        _ => println!("profiles pages | profiles icons <folder> | profiles offer <deck serial>"),
    }
}
