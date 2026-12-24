//! Plays a recorded swipe of the panel (from the example "panel … film") to a display as slow as a
//! Nest Hub, with and without moving it sideways: swipe <folder with .raw files>

use std::path::Path;
use std::thread::sleep;
use std::time::{Duration, Instant};

use axum::extract::ws::Message;
use hubmods::display::{Monitor, Size};
use hubmods::grab::Grab;
use hubmods::settings::DisplayChoice;
use hubmods::stream::{NoExtra, PANEL, Pace, Pictures, ScreenStream, Windows};
use hubmods::touch::Kind;

const SIZE: Size = (1024, 600);

type Film = Vec<(u64, Vec<u8>)>;

struct Played {
    film: Film,
    start: Instant,
    at: usize,
}

impl Pictures for Played {
    fn grab(&mut self) -> Grab {
        let now = self.start.elapsed().as_millis() as u64;
        let next = self.film.iter().rposition(|(time, _)| *time <= now).unwrap_or(0);
        if std::mem::replace(&mut self.at, next) == next { Grab::Same } else { Grab::New }
    }
    fn pixels(&self) -> &[u8] {
        &self.film[self.at].1
    }
    fn eager(&self) -> bool {
        true
    }
}

struct Player(&'static str, Film);

impl Windows for Player {
    type Pictures = Played;
    fn monitors(&mut self) -> Vec<Monitor> {
        vec![Monitor { device: self.0.into(), left: 0, top: 0, width: SIZE.0, height: SIZE.1, main: true }]
    }
    fn pictures(&mut self, _: &Monitor, _: Size) -> Result<Played, String> {
        Ok(Played { film: self.1.clone(), start: Instant::now(), at: usize::MAX })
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

/// Draws a message as the page does. Returns how many pixels came as a picture, and how many moves.
fn draw(pixels: &mut [u8], message: &[u8]) -> (usize, usize) {
    let number = |at: usize| usize::from(u16::from_le_bytes([message[at], message[at + 1]]));
    let (moves, parts, line) = (usize::from(message[1]), usize::from(message[2]), SIZE.0 as usize * 3);
    for at in (0..moves).map(|each| 3 + each * 12) {
        let [x, y, width, height, to_x, to_y] = [0, 2, 4, 6, 8, 10].map(|part| number(at + part));
        let old = pixels.to_vec();
        for row in 0..height {
            let (from, to) = ((y + row) * line + x * 3, (to_y + row) * line + to_x * 3);
            pixels[to..to + width * 3].copy_from_slice(&old[from..from + width * 3]);
        }
    }
    let (mut start, mut unpacked) = (3 + (moves + parts) * 12, 0);
    for at in (0..parts).map(|each| 3 + (moves + each) * 12) {
        let [x, y, width, height] = [0, 2, 4, 6].map(|part| number(at + part));
        let length = u32::from_le_bytes(message[at + 8..at + 12].try_into().unwrap()) as usize;
        let picture = jpeg_decoder::Decoder::new(&message[start..start + length]).decode().unwrap();
        (start, unpacked) = (start + length, unpacked + width * height);
        for row in 0..height {
            let to = (y + row) * line + x * 3;
            pixels[to..to + width * 3].copy_from_slice(&picture[row * width * 3..][..width * 3]);
        }
    }
    (unpacked, moves)
}

fn play(device: &'static str, film: &Film) {
    let choice = DisplayChoice { monitor: device.into(), touch: true, quality: 85, button: false };
    let player = Player(device, film.clone());
    let (stream, thread) = ScreenStream::start(choice, None, || (player, NoExtra), |_| {}, Pace::default());
    let (out, mut sent) = tokio::sync::mpsc::unbounded_channel();
    let viewer = stream.join(out, false, false);
    stream.set_room(viewer, SIZE);
    stream.turn(true);
    let mut pixels = vec![0; (SIZE.0 * SIZE.1 * 3) as usize];
    let (mut times, mut bytes, mut moved, start) = (vec![], 0, 0, Instant::now());
    let mut busy = start; // the display unpacks one after the other
    while start.elapsed() < Duration::from_millis(3000) {
        let Ok(message) = sent.try_recv() else {
            sleep(Duration::from_millis(1));
            continue;
        };
        let Message::Binary(message) = message else { continue };
        let (unpacked, moves) = draw(&mut pixels, &message);
        // The Hub: about 25 ms to unpack a whole picture, and 8 on the way.
        let whole = (SIZE.0 * SIZE.1) as f32;
        busy = busy.max(Instant::now()) + Duration::from_secs_f32((0.003 + 0.025 * unpacked as f32 / whole) + 0.008);
        sleep(busy.saturating_duration_since(Instant::now()));
        stream.drawn(viewer, [0.0; 2]);
        times.push(start.elapsed().as_millis() as i64);
        (bytes, moved) = (bytes + message.len(), moved + usize::from(moves > 0));
    }
    stream.quit();
    thread.join().unwrap();
    let swipe: Vec<_> = times.iter().filter(|time| (150..1050).contains(*time)).collect();
    let mut gaps: Vec<_> = swipe.windows(2).map(|two| two[1] - two[0]).collect();
    gaps.sort_unstable();
    let last = &film.last().unwrap().1;
    let pairs = pixels.as_chunks::<3>().0.iter().zip(last.as_chunks::<4>().0);
    let apart: Vec<u8> = pairs.map(|(seen, real)| seen[1].abs_diff(real[1])).collect();
    println!(
        "{device:8} {:3.0} pictures a second in the swipe, one after {} ms (most {} to {}), {} of {} moved, {} KB; \
         at the end {:.2} apart, {} at worst",
        swipe.len() as f32 / 0.9,
        gaps[gaps.len() / 2],
        gaps[gaps.len() / 20],
        gaps[gaps.len() * 19 / 20],
        moved,
        times.len(),
        bytes / 1024,
        apart.iter().map(|each| f64::from(*each)).sum::<f64>() / apart.len() as f64,
        apart.iter().max().unwrap(),
    );
}

fn main() {
    let folder = std::env::args().nth(1).expect("a folder");
    let mut files: Vec<_> = std::fs::read_dir(Path::new(&folder)).unwrap().map(|each| each.unwrap().path()).collect();
    files.retain(|path| path.extension().is_some_and(|kind| kind == "raw"));
    files.sort();
    let time = |path: &Path| path.file_stem().unwrap().to_string_lossy().parse().unwrap();
    let film: Film = files.iter().map(|path| (time(path), std::fs::read(path).unwrap())).collect();
    println!("{} pictures", film.len());
    for _ in 0..2 {
        play("pictures", &film);
        play(PANEL, &film);
    }
    // How long it takes to find the way.
    let area = hubmods::picture::Area::whole(SIZE);
    let start = Instant::now();
    let found = film.windows(2).filter(|two| hubmods::moves::slid(&two[0].1, &two[1].1, SIZE, area).is_some()).count();
    println!("{found} ways found, {:.1} ms each", start.elapsed().as_secs_f64() * 1000.0 / (film.len() - 1) as f64);
}
