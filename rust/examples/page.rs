//! The page server alone, for a look in a browser: page <port> [rest | scroll [fast] | film | waves]
//! With "scroll" all of the painted screen moves, which is the hardest case.
//! Takes what the dock and the settings would do as JSON lines, and prints what was done on a
//! page. The Windows screen it shows is painted, so nothing of the real one is seen.

use std::io::{BufRead, stdin};
use std::time::Instant;

use hubmods::display::{Monitor, Size};
use hubmods::dock::Stroke;
use hubmods::grab::Grab;
use hubmods::models::Model;
use hubmods::page::{Action, HubPage};
use hubmods::screens::Screens;
use hubmods::settings::{DisplayChoice, Mode};
use hubmods::stream::{NoExtra, Pace, Pictures, ScreenStream, Windows};
use hubmods::touch::Kind;
use serde_json::{Value, json};
use tokio::sync::mpsc::unbounded_channel;
use tokio_util::sync::CancellationToken;

struct Painted;

struct Painting {
    size: Size,
    pixels: Vec<u8>,
    start: Instant,
    last: u32,
    scroll: bool,
    fast: bool,
    film: bool,
}

impl Painting {
    /// A video in the middle of a page: 24 pictures a second for 56 seconds, then 4 seconds of rest.
    fn film(&mut self) -> Grab {
        let now = self.start.elapsed().as_millis() as u32;
        let picture = (now / 60_000 * 1344) + (now % 60_000).min(56_000) * 24 / 1000;
        if picture == self.last {
            return Grab::Same;
        }
        self.last = picture;
        let width = self.size.0;
        for (at, pixel) in self.pixels.as_chunks_mut::<4>().0.iter_mut().enumerate() {
            let (x, y) = (at as u32 % width, at as u32 / width);
            *pixel = if (192..832).contains(&x) && (96..448).contains(&y) {
                let (x, y) = (x - 192 + picture * 5, y - 96 + picture * 2);
                let ring = ((x % 160).abs_diff(80).pow(2) + (y % 120).abs_diff(60).pow(2)) / 40;
                [(ring * 3) as u8, (x / 3 + ring) as u8, (y / 2) as u8 ^ 90, 0]
            } else {
                let letter = (x / 3).wrapping_mul(0x9E37_79B1) ^ (y / 2).wrapping_mul(0x85EB_CA6B);
                let text = y % 22 < 13 && (letter ^ letter >> 15).wrapping_mul(0xC2B2_AE3D) >> 30 > 1;
                if text { [30, 30, 30, 0] } else { [245, 245, 245, 0] }
            };
        }
        Grab::New
    }
}

impl Painting {
    /// Soft colours that change slowly everywhere, like a moving wallpaper. The number of the
    /// picture stands in the middle, as bright and dark tiles, so that a script can compare.
    fn waves(&mut self) -> Grab {
        let number = self.start.elapsed().as_millis() as u32 / 33;
        if number == self.last {
            return Grab::Same;
        }
        self.last = number;
        let width = self.size.0;
        let wave = |at: f32| (at.sin() * 40.0 + 0.5).floor();
        for (at, pixel) in self.pixels.as_chunks_mut::<4>().0.iter_mut().enumerate() {
            let (x, y, time) = (at as u32 % width, at as u32 / width, number as f32 * 0.012);
            *pixel = if (320..704).contains(&x) && (288..320).contains(&y) {
                if number >> ((x - 320) / 32) & 1 == 1 { [230, 230, 230, 0] } else { [20, 20, 20, 0] }
            } else {
                let time = if (32..width - 32).contains(&x) { time } else { 0.0 }; // the edges stand still
                let (x, y) = (x as f32, y as f32);
                let (one, two) = (wave(x * 0.004 + y * 0.003 + time), wave(y * 0.005 - x * 0.002 - time * 0.7));
                [(120.0 - one + two * 0.5) as u8, (155.0 + one * 0.5) as u8, (185.0 + one * 0.8 + two * 0.4) as u8, 0]
            };
        }
        Grab::New
    }
}

impl Pictures for Painting {
    /// A box that runs across a dark screen with a grid.
    fn grab(&mut self) -> Grab {
        if self.film {
            return self.film();
        }
        if std::env::args().any(|word| word == "waves") {
            return self.waves();
        }
        let (width, height) = self.size;
        let rests = std::env::args().any(|word| word == "rest");
        let left = if rests { 200 } else { (self.start.elapsed().as_millis() / 6) as u32 % (width - 120) };
        if left == self.last {
            return Grab::Same;
        }
        self.last = left;
        let left = if self.fast { 400 } else { left }; // like a button that stands still
        let scrolled = self.start.elapsed().as_millis() as u32 * if self.fast { 24 } else { 1 } / 4 % 40_000;
        for (at, pixel) in self.pixels.as_chunks_mut::<4>().0.iter_mut().enumerate() {
            let (x, y) = (at as u32 % width, at as u32 / width);
            let inside = (left..left + 100).contains(&x) && (height - 160..height - 60).contains(&y);
            // Something like lines of text, no two of them alike.
            let down = if self.scroll { y + scrolled } else { y };
            let letter = (x / 4).wrapping_mul(0x9E37_79B1) ^ (down / 2).wrapping_mul(0x85EB_CA6B);
            let text =
                self.scroll && x > 60 && down % 22 < 14 && (letter ^ letter >> 15).wrapping_mul(0xC2B2_AE3D) >> 30 > 1;
            let line = text || (!self.scroll && (x % 64 == 0 || y % 64 == 0));
            *pixel = if inside {
                [84, 180, 255, 0]
            } else if line {
                [106, 72, 49, 0]
            } else {
                [74, 50, 32, 0]
            };
        }
        Grab::New
    }
    fn pixels(&self) -> &[u8] {
        &self.pixels
    }
    fn eager(&self) -> bool {
        true
    }
}

impl Windows for Painted {
    type Pictures = Painting;
    fn monitors(&mut self) -> Vec<Monitor> {
        vec![Monitor { device: "painted".into(), left: 0, top: 0, width: 2560, height: 1440, main: true }]
    }
    fn pictures(&mut self, _: &Monitor, size: Size) -> Result<Painting, String> {
        let pixels = vec![0; (size.0 * size.1 * 4) as usize];
        Ok(Painting {
            size,
            pixels,
            start: Instant::now(),
            last: u32::MAX,
            scroll: std::env::args().any(|word| word == "scroll"),
            fast: std::env::args().any(|word| word == "fast"),
            film: std::env::args().any(|word| word == "film"),
        })
    }
    fn finger(&mut self, number: u32, kind: Kind, at: (i32, i32)) {
        println!("{}", json!(["finger", number, format!("{kind:?}").to_lowercase(), at.0, at.1]));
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

fn others(mode: Mode) -> Vec<Mode> {
    Mode::ALL.into_iter().filter(|each| *each != mode).collect()
}

fn say(action: &Action) {
    let line = match *action {
        Action::Key { key, down } => json!(["key", key, down]),
        Action::Dial { dial, down } => json!(["dial", dial, down]),
        Action::Turn { dial, steps } => json!(["turn", dial, steps]),
        Action::Strip(Stroke::Tap((x, y))) => json!(["strip", "tap", x, y]),
        Action::Strip(Stroke::Hold((x, y))) => json!(["strip", "hold", x, y]),
        Action::Strip(Stroke::Swipe((x, y), (x2, y2))) => json!(["strip", "swipe", x, y, x2, y2]),
        Action::Touch => json!(["touch"]),
        Action::Mode(mode) => json!(["mode", mode.name()]),
    };
    println!("{line}");
}

#[tokio::main]
async fn main() {
    let port: u16 = std::env::args().nth(1).and_then(|port| port.parse().ok()).expect("page <port>");
    let (sender, mut actions) = unbounded_channel();
    let look = json!({"gap": 12, "radius": 14, "background": "#000000"}).as_object().unwrap().clone();
    let page = HubPage::new(Model::find("xl").unwrap(), (8, 4), look, Screens::new(vec![], |_| {}), sender);
    let choice = DisplayChoice { monitor: String::new(), touch: true, quality: 70, button: true };
    let (stream, thread) = ScreenStream::start(choice, None, || (Painted, NoExtra), |_| {}, Pace::default());
    page.set_stream(stream.clone());
    let end = CancellationToken::new();
    println!("{}", page.start(([127, 0, 0, 1], port).into(), end.clone()).await.unwrap().port());
    let (deck, screen) = (page.clone(), stream.clone());
    tokio::spawn(async move {
        while let Some(action) = actions.recv().await {
            say(&action);
            if let Action::Mode(mode) = action {
                deck.set_mode(mode, others(mode));
                screen.turn(mode != Mode::Deck);
            }
        }
    });
    let screen = stream.clone();
    tokio::task::spawn_blocking(move || {
        for line in stdin().lock().lines().map_while(Result::ok) {
            let command: Vec<Value> = serde_json::from_str(&line).expect("a list");
            let number = |at: usize| command[at].as_u64().unwrap_or(0);
            let bytes = |at: usize| -> Vec<u8> {
                let text = command[at].as_str().unwrap_or("").as_bytes();
                text.chunks(2).map(|two| u8::from_str_radix(str::from_utf8(two).unwrap(), 16).unwrap()).collect()
            };
            match command[0].as_str().unwrap_or("") {
                "image" => page.image(number(1) as u8, bytes(2)),
                "strip" => page.strip_image([1, 2, 3, 4].map(|at| number(at) as u16), &bytes(5)),
                "point" => page.set_point(number(1) as u8, bytes(2).try_into().unwrap()),
                "clear" => page.clear(command[1].as_u64().map(|key| key as u8)),
                "brightness" => page.set_brightness(number(1) as u8),
                "app" => page.set_app(command[1] == true),
                "clock" => page.set_clock(command[1].as_str().map(String::from)),
                "grid" => {
                    page.set_grid(
                        Model::find(command[1].as_str().unwrap()).unwrap(),
                        (number(2) as u8, number(3) as u8),
                    );
                }
                "look" => page.set_look(command[1].as_object().unwrap().clone()),
                "mode" => {
                    let mode = Mode::find(command[1].as_str().unwrap()).unwrap();
                    page.set_mode(mode, if command[2] == true { others(mode) } else { vec![] });
                    screen.turn(mode != Mode::Deck);
                }
                other => panic!("what is {other}?"),
            }
        }
    })
    .await
    .unwrap();
    end.cancel();
    stream.quit();
    thread.join().unwrap();
}
