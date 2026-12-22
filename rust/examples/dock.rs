//! A dock on two free ports, for tools/compare_docks.py: dock <model> <deck serial> <dock serial> <announced port>
//! Prints the ports, then what the app wants to show. Reads inputs from its own input.

use std::io::{BufRead, stdin};

use hubmods::dock::{Dock, Door, Event, Stroke};
use hubmods::models::Model;
use tokio::net::TcpListener;
use tokio::sync::mpsc::unbounded_channel;

#[tokio::main]
async fn main() {
    let words: Vec<String> = std::env::args().skip(1).collect();
    let [model, deck, serial, port] = &words[..] else { panic!("dock <model> <deck serial> <dock serial> <port>") };
    let (sender, mut events) = unbounded_channel();
    let dock = Dock::new(Model::find(model).expect("a model"), deck, serial, port.parse().expect("a port"), sender);
    for door in [Door::Dock, Door::Deck] {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        println!("{}", listener.local_addr().unwrap().port());
        let dock = dock.clone();
        tokio::spawn(async move {
            while let Ok((stream, _)) = listener.accept().await {
                let dock = dock.clone();
                tokio::spawn(async move { dock.serve(door, stream).await });
            }
        });
    }
    tokio::spawn(async move {
        let sum = |jpeg: &[u8]| jpeg.iter().fold(7_u32, |sum, &each| sum.wrapping_mul(31).wrapping_add(each.into()));
        while let Some(event) = events.recv().await {
            match event {
                Event::Image { key, jpeg } => println!("image {key} {} {}", jpeg.len(), sum(&jpeg)),
                Event::Strip { part: [x, y, w, h], jpeg } => {
                    println!("strip {x} {y} {w} {h} {} {}", jpeg.len(), sum(&jpeg))
                }
                Event::Point { point, colour: [r, g, b] } => println!("point {point} {r} {g} {b}"),
                Event::Clear(key) => println!("clear {}", key.map_or(-1, i32::from)),
                Event::Brightness(percent) => println!("brightness {percent}"),
                Event::App { connected } => println!("app {}", u8::from(connected)),
            }
        }
    });
    // Ends with its input.
    tokio::task::spawn_blocking(move || {
        for line in stdin().lock().lines().map_while(Result::ok) {
            let (what, numbers) = line.split_once(' ').unwrap_or((&line, ""));
            let numbers: Vec<i32> = numbers.split(' ').filter_map(|each| each.parse().ok()).collect();
            match (what, &numbers[..]) {
                ("key", &[key, down]) => dock.set_key(key as u8, down != 0),
                ("dial", &[dial, down]) => dock.press_dial(dial as u8, down != 0),
                ("turn", &[dial, steps]) => dock.turn_dial(dial as u8, steps),
                ("tap", &[x, y]) => dock.touch_strip(Stroke::Tap((x, y))),
                ("hold", &[x, y]) => dock.touch_strip(Stroke::Hold((x, y))),
                ("swipe", &[a, b, c, d]) => dock.touch_strip(Stroke::Swipe((a, b), (c, d))),
                _ => eprintln!("what is {line}?"),
            }
        }
    })
    .await
    .unwrap();
}
