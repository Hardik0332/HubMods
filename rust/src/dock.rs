//! Emulates an Elgato Network Dock with one Stream Deck in it.
//!
//! The Elgato app connects to the "dock" port, asks what is attached, and is told the port of
//! the "deck". It then connects there, sends key images and receives key presses. Replies
//! follow a recording of a real dock.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use log::{info, warn};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::mpsc::{UnboundedSender, unbounded_channel};
use tokio::time::{Instant, interval, sleep, sleep_until};
use tokio_util::sync::CancellationToken;

use crate::cora::{ACK, Frame, FrameReader, OP_GET, RESULT, VERBATIM, WANTS_ACK};
use crate::models::Model;

const KEEPALIVE: Duration = Duration::from_secs(2);
const SILENCE: Duration = Duration::from_secs(30);
const SWAP: Duration = Duration::from_millis(700);
const MAX_IMAGE_BYTES: usize = 1024 * 1024;

const ELGATO_VENDOR: u16 = 0x0FD9;
const DOCK_PRODUCT: u16 = 0xFFFF;
// Version strings with the four bytes that precede them on the real devices.
const DOCK_FIRMWARE_HEAD: [u8; 4] = [0x62, 0x85, 0x62, 0x35];
pub const DOCK_FIRMWARE: &str = "1.01.013";
const DECK_FIRMWARE_HEAD: [u8; 4] = [0xB2, 0xCD, 0xB1, 0x35];

const NO_DECK: [u8; 4] = [0x01, 0x0B, 0x7C, 0x00];
const STILL_HERE: [u8; 5] = [0x01, 0x0A, 0x02, 0x00, 0x01];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Door {
    Dock,
    Deck,
}

impl Door {
    fn name(self) -> &'static str {
        match self {
            Self::Dock => "dock",
            Self::Deck => "deck",
        }
    }
}

/// Left, top, width and height of a part of the strip.
pub type Part = [u16; 4];

/// What the Stream Deck app wants to show.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Event {
    Image {
        key: u8,
        jpeg: Vec<u8>,
    },
    Strip {
        part: Part,
        jpeg: Vec<u8>,
    },
    /// The light of a touch point: red, green, blue.
    Point {
        point: u8,
        colour: [u8; 3],
    },
    /// One key, or all of them.
    Clear(Option<u8>),
    Brightness(u8),
    App {
        connected: bool,
    },
}

/// A touch on the strip above the dials.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Stroke {
    Tap((i32, i32)),
    Hold((i32, i32)),
    Swipe((i32, i32), (i32, i32)),
}

#[derive(Clone, Copy, PartialEq, Eq, Hash)]
enum Place {
    Key(u8),
    Strip(Part),
}

/// One connection of the app.
#[derive(Clone)]
struct Line {
    number: u64,
    out: UnboundedSender<Vec<u8>>,
    end: CancellationToken,
}

impl Line {
    fn send(&self, frame: &Frame) {
        let _ = self.out.send(frame.encode()); // it may have ended meanwhile
    }
}

struct State {
    model: &'static Model,
    deck_serial: String,
    dock_serial: String,
    announced_deck_port: u16,
    /// The app opens one dock connection for each way it knows the dock: found by itself, or
    /// added by address. Closing one makes it reconnect for ever.
    docks: Vec<Line>,
    deck: Option<Line>,
    lines: u64,
    pressed: Vec<bool>,
    dials: Vec<bool>,
    /// Images whose pages have not all arrived.
    partial: HashMap<Place, Vec<u8>>,
    events: UnboundedSender<Event>,
}

/// Cheap to clone: all clones are the same dock.
#[derive(Clone)]
pub struct Dock(Arc<Mutex<State>>);

impl Dock {
    pub fn new(
        model: &'static Model,
        deck_serial: &str,
        dock_serial: &str,
        announced_deck_port: u16,
        events: UnboundedSender<Event>,
    ) -> Self {
        let mut state = State {
            model,
            deck_serial: deck_serial.into(),
            dock_serial: dock_serial.into(),
            announced_deck_port,
            docks: Vec::new(),
            deck: None,
            lines: 0,
            pressed: Vec::new(),
            dials: Vec::new(),
            partial: HashMap::new(),
            events,
        };
        state.let_go();
        Self(Arc::new(Mutex::new(state)))
    }

    fn state(&self) -> MutexGuard<'_, State> {
        self.0.lock().unwrap_or_else(|broken| broken.into_inner())
    }

    pub fn app_connected(&self) -> bool {
        self.state().deck.is_some()
    }

    pub fn serials(&self) -> (String, String) {
        let state = self.state();
        (state.dock_serial.clone(), state.deck_serial.clone())
    }

    /// Puts another deck into the dock, the way unplugging and plugging does.
    pub async fn change_model(&self, model: &'static Model, deck_serial: &str) {
        let told: Vec<u64> = {
            let mut state = self.state();
            for dock in &state.docks {
                dock.send(&Frame::new(pad(NO_DECK, 512)));
            }
            if let Some(deck) = &state.deck {
                deck.end.cancel();
            }
            state.model = model;
            state.deck_serial = deck_serial.into();
            state.let_go();
            state.partial.clear();
            state.docks.iter().map(|dock| dock.number).collect()
        };
        sleep(SWAP).await;
        let state = self.state();
        let attached = Frame::new(state.attached_deck());
        for dock in state.docks.iter().filter(|dock| told.contains(&dock.number)) {
            dock.send(&attached);
        }
    }

    pub fn set_key(&self, key: u8, down: bool) {
        let mut state = self.state();
        match state.pressed.get_mut(usize::from(key)) {
            Some(pressed) if *pressed != down => *pressed = down,
            _ => return,
        }
        let body = bytes(&state.pressed);
        state.tell(0, &body, body.len());
    }

    pub fn press_dial(&self, dial: u8, down: bool) {
        let mut state = self.state();
        match state.dials.get_mut(usize::from(dial)) {
            Some(pressed) if *pressed != down => *pressed = down,
            _ => return,
        }
        let body = [vec![0], bytes(&state.dials)].concat();
        state.tell(3, &body, body.len());
    }

    /// `steps` to the right, or to the left if negative.
    pub fn turn_dial(&self, dial: u8, steps: i32) {
        let state = self.state();
        if dial < state.model.dials && steps != 0 {
            let mut body = vec![0; usize::from(state.model.dials) + 1];
            body[0] = 1;
            body[usize::from(dial) + 1] = (steps.clamp(-127, 127) as i8).cast_unsigned();
            state.tell(3, &body, body.len());
        }
    }

    pub fn touch_strip(&self, stroke: Stroke) {
        let state = self.state();
        if state.model.dials == 0 {
            return;
        }
        let (width, height) = state.model.strip;
        let inside =
            |(x, y): (i32, i32)| [x.clamp(0, i32::from(width) - 1) as u16, y.clamp(0, i32::from(height) - 1) as u16];
        // The app is told a length that covers one place or two.
        let (kind, start, end, length) = match stroke {
            Stroke::Tap(at) => (1, inside(at), [0, 0], 10),
            Stroke::Hold(at) => (2, inside(at), [0, 0], 10),
            Stroke::Swipe(from, to) => (3, inside(from), inside(to), 14),
        };
        let mut body = vec![kind, 0];
        body.extend([start, end].concat().into_iter().flat_map(u16::to_le_bytes));
        state.tell(2, &body, length);
    }

    /// Talks to the app until the connection ends.
    pub async fn serve(&self, door: Door, stream: TcpStream) {
        let name = door.name();
        info!("{name} connection opened");
        let _ = stream.set_nodelay(true);
        let (mut reader, mut writer) = stream.into_split();
        let (out, mut waiting) = unbounded_channel::<Vec<u8>>();
        let end = CancellationToken::new();
        let line = self.state().open(door, out, end.clone());
        // Ends when nothing can send any more, after all has been sent.
        let sending = tokio::spawn(async move {
            while let Some(bytes) = waiting.recv().await {
                if writer.write_all(&bytes).await.is_err() {
                    break;
                }
            }
            let _ = writer.shutdown().await;
        });

        let keepalive = Frame::new(pad(STILL_HERE, 512));
        let (mut beat, mut heard) = (interval(KEEPALIVE), Instant::now());
        let (mut frames, mut buffer) = (FrameReader::default(), vec![0; 64 * 1024]);
        loop {
            tokio::select! {
                () = end.cancelled() => break,
                _ = beat.tick() => line.send(&keepalive),
                () = sleep_until(heard + SILENCE) => {
                    warn!("{name} connection was silent for {} s", SILENCE.as_secs());
                    break;
                }
                read = reader.read(&mut buffer) => match read {
                    Ok(0) => break,
                    Ok(length) => {
                        heard = Instant::now();
                        frames.feed(&buffer[..length]);
                        let mut state = self.state();
                        for frame in &mut frames {
                            state.handle(door, &frame, &line);
                        }
                    }
                    Err(error) => {
                        info!("{name} connection broke: {error}");
                        break;
                    }
                },
            }
        }
        self.state().close(&line);
        drop(line);
        let _ = tokio::time::timeout(KEEPALIVE, sending).await; // the app may not read any more
        info!("{name} connection closed");
    }
}

impl State {
    fn open(&mut self, door: Door, out: UnboundedSender<Vec<u8>>, end: CancellationToken) -> Line {
        self.lines += 1;
        let line = Line { number: self.lines, out, end };
        match door {
            Door::Dock => self.docks.push(line.clone()),
            Door::Deck => {
                if let Some(previous) = self.deck.replace(line.clone()) {
                    previous.end.cancel();
                }
                self.partial.clear();
                self.let_go();
                self.report(Event::App { connected: true });
            }
        }
        line
    }

    fn close(&mut self, line: &Line) {
        self.docks.retain(|dock| dock.number != line.number);
        if self.deck.as_ref().is_some_and(|deck| deck.number == line.number) {
            self.deck = None;
            self.let_go();
            self.report(Event::App { connected: false });
        }
    }

    fn let_go(&mut self) {
        self.pressed = vec![false; usize::from(self.model.inputs())];
        self.dials = vec![false; usize::from(self.model.dials)];
    }

    fn report(&self, event: Event) {
        let _ = self.events.send(event);
    }

    /// Sends an input report: 0 keys, 2 touch strip, 3 dials.
    fn tell(&self, what: u8, body: &[u8], length: usize) {
        let Some(deck) = &self.deck else { return }; // nobody to tell
        let mut payload = vec![1, what];
        payload.extend((length as u16).to_le_bytes());
        payload.extend(body);
        deck.send(&Frame { flags: VERBATIM, ..Frame::new(pad(payload, 512)) });
    }

    // ---- messages

    fn handle(&mut self, door: Door, frame: &Frame, line: &Line) {
        let payload = &frame.payload[..];
        let (&[first, second, ..], id) = (payload, frame.id) else { return };
        if [first, second] == [0x03, 0x1A] {
            return; // answers our keepalive
        }
        let start = &payload[..payload.len().min(8)];
        if frame.op == OP_GET {
            match (door == Door::Deck).then(|| self.answer(first)).flatten() {
                Some(reply) => line.send(&Frame { payload: pad(reply, 32), flags: VERBATIM | RESULT, op: 0, id }),
                None => info!("{}: unanswered report request {start:02x?}", door.name()),
            }
        } else if frame.flags & VERBATIM != 0 {
            // Acknowledge first: the app holds back the next image until then.
            if frame.flags & WANTS_ACK != 0 {
                line.send(&Frame { payload: vec![0; 4], flags: VERBATIM | ACK, op: 0, id });
            }
            if door == Door::Deck {
                self.show(payload);
            }
        } else {
            match (first == 3).then(|| self.feature(second)).flatten() {
                Some(reply) => line.send(&Frame { id, ..Frame::new(pad(reply, 512)) }),
                None => info!("{}: unknown message {start:02x?}", door.name()),
            }
        }
    }

    fn feature(&self, report: u8) -> Option<Vec<u8>> {
        let serial = self.dock_serial.as_bytes();
        let body = match report {
            0x80 => [&[0; 10][..], &ELGATO_VENDOR.to_le_bytes(), &DOCK_PRODUCT.to_le_bytes()].concat(),
            0x83 => [&[0; 2][..], &DOCK_FIRMWARE_HEAD, DOCK_FIRMWARE.as_bytes()].concat(),
            0x84 => [&[0, serial.len() as u8], serial].concat(),
            // A hardware address; 02 marks it as made up.
            0x85 => [&[0, 6, 2], &serial[serial.len().saturating_sub(5)..]].concat(),
            0x87 => vec![0, 2, 0, 2],
            0x8F => vec![2, 0, 1],
            0x1C => return Some(self.attached_deck()),
            _ => return None,
        };
        Some([vec![3, report], body].concat())
    }

    fn attached_deck(&self) -> Vec<u8> {
        let model = self.model;
        let mut data = vec![0; 512];
        let mut put = |at: usize, bytes: &[u8]| data[at..at + bytes.len()].copy_from_slice(bytes);
        put(0, &[0x01, 0x0B, 0x7C, 0x00, 0x02, model.rows, model.columns]);
        for (place, number) in [model.key_size, model.key_size, model.panel.0, model.panel.1].into_iter().enumerate() {
            put(8 + place * 2, &number.to_le_bytes());
        }
        put(16, model.caps_tail);
        put(26, &ELGATO_VENDOR.to_le_bytes());
        put(28, &model.product_id.to_le_bytes());
        put(30, b"Elgato");
        put(62, model.name.as_bytes());
        put(94, self.deck_serial.as_bytes());
        put(126, &self.announced_deck_port.to_le_bytes());
        data
    }

    fn answer(&self, report: u8) -> Option<Vec<u8>> {
        let serial = self.deck_serial.as_bytes();
        Some(match report {
            0x05 => [&[0x05, 0x0C], &DECK_FIRMWARE_HEAD[..], self.model.firmware.as_bytes()].concat(),
            0x06 => [&[0x06, serial.len() as u8], serial].concat(),
            0x08 => [&[0x08], &self.attached_deck()[5..21]].concat(),
            0x0B => vec![0x0B, 0x02, 0x40, 0x04],
            _ => return None,
        })
    }

    fn show(&mut self, payload: &[u8]) {
        let (keys, inputs) = (self.model.keys(), self.model.inputs());
        match *payload {
            [2, 7, ..] => self.image_page(payload),
            [2, 0x0B | 0x0C, ..] if self.model.strip.0 > 0 => self.strip_page(payload), // the whole strip, or a part
            [3, 2 | 5, ..] => {
                self.partial.clear(); // show logo, or fill the screen
                self.report(Event::Clear(None));
            }
            [3, 6, key, ..] if key < keys => self.report(Event::Clear(Some(key))),
            [3, 6, input, red, green, blue, ..] if input < inputs => {
                self.report(Event::Point { point: input - keys, colour: [red, green, blue] });
            }
            [3, 8, percent, ..] => self.report(Event::Brightness(percent.min(100))),
            [3, 0x0D, ..] => {} // sleep timer: the page has no use for it
            _ => info!("deck: unknown message {:02x?}", &payload[..payload.len().min(8)]),
        }
    }

    fn image_page(&mut self, payload: &[u8]) {
        let &[_, _, key, last, s0, s1, p0, p1, ref rest @ ..] = payload else { return };
        let (size, page) = (u16::from_le_bytes([s0, s1]), u16::from_le_bytes([p0, p1]));
        let Some(part) = rest.get(..usize::from(size)).filter(|_| key < self.model.inputs()) else {
            warn!("ignored a malformed image page for key {key}");
            return;
        };
        if let Some(jpeg) = self.collect(Place::Key(key), page, last != 0, part) {
            self.report(Event::Image { key, jpeg });
        }
    }

    fn strip_page(&mut self, payload: &[u8]) {
        if payload.len() < 16 {
            return;
        }
        let number = |at: usize| u16::from_le_bytes([payload[at], payload[at + 1]]);
        let (width, height) = self.model.strip;
        let (part, last, page, size, start) = if payload[1] == 0x0B {
            ([0, 0, width, height], payload[3], number(6), number(4), 8)
        } else {
            ([number(2), number(4), number(6), number(8)], payload[10], number(11), number(13), 16)
        };
        let ends = |at: usize| u32::from(part[at]) + u32::from(part[at + 2]);
        let fits = part[2] > 0 && part[3] > 0 && ends(0) <= width.into() && ends(1) <= height.into();
        let Some(bytes) = payload[start..].get(..usize::from(size)).filter(|_| fits) else {
            warn!("ignored a malformed page for the strip at {part:?}");
            return;
        };
        if let Some(jpeg) = self.collect(Place::Strip(part), page, last != 0, bytes) {
            self.report(Event::Strip { part, jpeg });
        }
    }

    /// Puts the pages of an image together. Returns it with the last one.
    fn collect(&mut self, place: Place, page: u16, last: bool, part: &[u8]) -> Option<Vec<u8>> {
        if page == 0 {
            self.partial.insert(place, Vec::new());
        }
        let image = self.partial.get_mut(&place)?; // or the start of this image was missed
        image.extend_from_slice(part);
        if image.len() > MAX_IMAGE_BYTES {
            warn!("dropped an oversized image");
            self.partial.remove(&place);
            return None;
        }
        if last { self.partial.remove(&place).filter(|image| !image.is_empty()) } else { None }
    }
}

fn pad(data: impl Into<Vec<u8>>, size: usize) -> Vec<u8> {
    let mut data = data.into();
    data.resize(size.max(data.len()), 0);
    data
}

fn bytes(states: &[bool]) -> Vec<u8> {
    states.iter().map(|&state| state.into()).collect()
}
