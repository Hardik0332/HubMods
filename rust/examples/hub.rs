//! Looks at real devices and changes nothing: hub search | hub watch <address> [seconds]

use std::time::{Duration, Instant};

use hubmods::{cast, find};

#[tokio::main]
async fn main() {
    let words: Vec<String> = std::env::args().skip(1).collect();
    let words: Vec<&str> = words.iter().map(String::as_str).collect();
    match words[..] {
        ["search"] => {
            for each in find::search().await {
                println!("{:<16} {:<24} {} ({})", each.host, each.name, each.about(), each.id);
            }
        }
        ["locate", id] => println!("{:?}", find::locate(id).await),
        ["watch", host] | ["watch", host, _] => {
            let seconds = words.get(2).and_then(|each| each.parse().ok()).unwrap_or(10);
            let (start, mut last) = (Instant::now(), None);
            println!("id: {:?} after {:.1?}", cast::identify(host).await, start.elapsed());
            let (hub, start) = (cast::Hub::new(host), Instant::now());
            while start.elapsed() < Duration::from_secs(seconds) {
                let showing = hub.showing();
                if showing != last {
                    let what = showing.as_ref().map(|each| (each.app.clone(), each.name.clone()));
                    println!("{:>5.1?} {what:?}", start.elapsed());
                    last = showing;
                }
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        }
        _ => println!("hub search | hub locate <id> | hub watch <address> [seconds]"),
    }
}
