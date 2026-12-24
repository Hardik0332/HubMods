//! HubMods without its window, to try it: headless <folder with the settings> [test]
//! With "test" it uses ports of its own and stays silent, so that it can run next to another
//! HubMods. Changes of the settings can be typed as JSON, one in each line. Ends with its input.
//! The folder is used as it is, so give it a copy.

use std::io::{BufRead, stdin};
use std::path::Path;
use std::sync::Arc;
use std::time::Instant;

use hubmods::engine::{Engine, PAGE_PORT};
use hubmods::relay::Ports;
use hubmods::settings::Settings;

struct Say(Instant);

impl log::Log for Say {
    fn enabled(&self, about: &log::Metadata) -> bool {
        about.target().starts_with("hubmods")
    }
    fn log(&self, record: &log::Record) {
        if self.enabled(record.metadata()) {
            println!("{:>8.2} {} {}", self.0.elapsed().as_secs_f32(), &record.level().as_str()[..1], record.args());
        }
    }
    fn flush(&self) {}
}

#[tokio::main]
async fn main() {
    let words: Vec<String> = std::env::args().skip(1).collect();
    let folder = words.first().expect("headless <folder> [test]");
    log::set_logger(Box::leak(Box::new(Say(Instant::now())))).unwrap();
    log::set_max_level(log::LevelFilter::Info);
    let test = words.get(1).is_some_and(|word| word == "test");
    let ports = if test { Ports { dock: 6343, deck: 6344, tunnel: 6345, announce: false } } else { Ports::default() };
    let engine =
        Arc::new(Engine::new(Settings::load(folder.as_ref()), ports, Path::new(folder).join("panel")).unwrap());
    let running = engine.clone();
    let port = if test { 8775 } else { PAGE_PORT };
    let (changing, now) = (engine.clone(), tokio::runtime::Handle::current());
    let input = tokio::task::spawn_blocking(move || {
        for line in stdin().lock().lines().map_while(Result::ok) {
            match serde_json::from_str(&line) {
                Ok(changes) => println!("changed: {:?}", now.block_on(changing.apply(changes))),
                Err(error) => println!("not understood: {error}"),
            }
        }
    });
    tokio::select! {
        result = running.run(port) => println!("ended: {result:?}"),
        _ = input => println!("asked to end"),
    }
    engine.stop();
    std::process::exit(0);
}
