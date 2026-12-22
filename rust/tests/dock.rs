//! Plays the Elgato app's part against the dock, over real connections.

use std::net::SocketAddr;
use std::time::Duration;

use hubmods::cora::{ACK, Frame, FrameReader, OP_GET, OP_SEND, RESULT, VERBATIM, WANTS_ACK};
use hubmods::dock::{Dock, Door, Event, Stroke};
use hubmods::models::Model;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::mpsc::{UnboundedReceiver, unbounded_channel};
use tokio::time::timeout;

const PATIENCE: Duration = Duration::from_secs(5);

fn hex(text: &str) -> Vec<u8> {
    let digits: Vec<u8> = text.bytes().filter(|each| *each != b' ').collect();
    digits.chunks(2).map(|pair| u8::from_str_radix(str::from_utf8(pair).unwrap(), 16).unwrap()).collect()
}

fn pad(bytes: impl AsRef<[u8]>, size: usize) -> Vec<u8> {
    let mut bytes = bytes.as_ref().to_vec();
    bytes.resize(size, 0);
    bytes
}

/// What a real Network Dock with an MK.2 said about itself (serial replaced).
fn real_mk2() -> Vec<u8> {
    let mut data = hex("010b7c0002 0305 00 4800 4800 e001 1001 0405010404 0000000000 d90f 8000");
    data.extend([pad("Elgato", 32), pad("Stream Deck MK.2", 32), pad("ND123456789012", 32), hex("214e")].concat());
    pad(data, 512)
}

fn image_pages(key: u8, jpeg: &[u8]) -> Vec<Vec<u8>> {
    let parts: Vec<_> = jpeg.chunks(1016).collect();
    let page = |(page, part): (usize, &&[u8])| {
        let mut bytes = vec![2, 7, key, u8::from(page == parts.len() - 1)];
        bytes.extend((part.len() as u16).to_le_bytes());
        bytes.extend((page as u16).to_le_bytes());
        bytes.extend(*part);
        pad(bytes, 1024)
    };
    parts.iter().enumerate().map(page).collect()
}

struct App {
    stream: TcpStream,
    frames: FrameReader,
}

impl App {
    async fn send(&mut self, payload: impl Into<Vec<u8>>, flags: u16, op: u8, id: u32) {
        let frame = Frame { payload: payload.into(), flags, op, id };
        self.stream.write_all(&frame.encode()).await.unwrap();
    }

    /// The next frame, or nothing if the dock closed the connection.
    async fn next(&mut self) -> Option<Frame> {
        loop {
            if let Some(frame) = self.frames.next() {
                return Some(frame);
            }
            let mut data = [0; 65536];
            match timeout(PATIENCE, self.stream.read(&mut data)).await.expect("an answer in time") {
                Ok(0) | Err(_) => return None,
                Ok(length) => self.frames.feed(&data[..length]),
            }
        }
    }

    /// The next frame that is not a keepalive.
    async fn receive(&mut self) -> Option<Frame> {
        loop {
            let frame = self.next().await?;
            if !frame.payload.starts_with(&[1, 10]) {
                return Some(frame);
            }
        }
    }

    async fn payload(&mut self) -> Vec<u8> {
        self.receive().await.expect("a frame").payload
    }

    async fn ask(&mut self, report: u8) -> Frame {
        self.send(pad([3, report], 1024), 0, 0, 0).await;
        self.receive().await.expect("an answer")
    }
}

struct Setup {
    dock: Dock,
    events: UnboundedReceiver<Event>,
    ports: [SocketAddr; 2],
}

impl Setup {
    async fn new() -> Self {
        Self::with("mk2", "ND123456789012").await
    }

    async fn with(model: &str, serial: &str) -> Self {
        let (sender, events) = unbounded_channel();
        let dock = Dock::new(Model::find(model).unwrap(), serial, "ND210987654321", 20001, sender);
        let mut ports = vec![];
        for door in [Door::Dock, Door::Deck] {
            let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
            ports.push(listener.local_addr().unwrap());
            let dock = dock.clone();
            tokio::spawn(async move {
                while let Ok((stream, _)) = listener.accept().await {
                    let dock = dock.clone();
                    tokio::spawn(async move { dock.serve(door, stream).await });
                }
            });
        }
        Self { dock, events, ports: [ports[0], ports[1]] }
    }

    async fn connect(&self, door: Door) -> App {
        let stream = TcpStream::connect(self.ports[door as usize]).await.unwrap();
        App { stream, frames: FrameReader::default() }
    }

    /// A connection to the deck that is certainly open: it has spoken.
    async fn deck(&self) -> App {
        let mut app = self.connect(Door::Deck).await;
        app.next().await.unwrap();
        app
    }

    /// What was shown so far, without the coming and going of the app.
    fn shown(&mut self) -> Vec<Event> {
        std::iter::from_fn(|| self.events.try_recv().ok()).filter(|each| !matches!(each, Event::App { .. })).collect()
    }
}

#[tokio::test]
async fn dock_speaks_first() {
    let setup = Setup::new().await;
    let frame = setup.connect(Door::Dock).await.next().await.unwrap();
    assert_eq!(frame, Frame::new(pad(hex("010a02000100"), 512)));
}

#[tokio::test]
async fn dock_answers_like_the_real_one() {
    let setup = Setup::new().await;
    let mut app = setup.connect(Door::Dock).await;
    for (report, expected) in [
        (0x83, [hex("0383000062856235"), b"1.01.013".to_vec()].concat()),
        (0x87, hex("038700020002")),
        (0x8F, hex("038f020001")),
        (0x84, b"\x03\x84\x00\x0eND210987654321".to_vec()),
        (0x1C, real_mk2()),
    ] {
        assert_eq!(app.ask(report).await, Frame::new(pad(expected, 512)), "report {report:#x}");
    }
}

#[tokio::test]
async fn deck_reports() {
    let setup = Setup::new().await;
    let mut app = setup.connect(Door::Deck).await;
    for (id, report, expected) in [
        (1971, 5, [hex("050cb2cdb135"), b"1.02.000".to_vec()].concat()),
        (1972, 0x0B, hex("0b024004")),
        (1973, 6, b"\x06\x0eND123456789012".to_vec()),
    ] {
        app.send(pad([report], 32), VERBATIM | WANTS_ACK, OP_GET, id).await;
        let wanted = Frame { payload: pad(expected, 32), flags: VERBATIM | RESULT, op: 0, id };
        assert_eq!(app.receive().await, Some(wanted));
    }
}

#[tokio::test]
async fn image_and_acks() {
    let mut setup = Setup::new().await;
    let mut app = setup.connect(Door::Deck).await;
    let jpeg: Vec<u8> = (0..2560).map(|each| each as u8).collect(); // three pages
    for (id, page) in (0..).zip(image_pages(14, &jpeg)) {
        app.send(page, VERBATIM | WANTS_ACK, 0, id).await;
        assert_eq!(app.receive().await, Some(Frame { payload: vec![0; 4], flags: VERBATIM | ACK, op: 0, id }));
    }
    assert_eq!(setup.shown(), [Event::Image { key: 14, jpeg }]);
}

#[tokio::test]
async fn brightness_and_clear() {
    let mut setup = Setup::new().await;
    let mut app = setup.connect(Door::Deck).await;
    app.send(pad([3, 8, 43], 32), VERBATIM | WANTS_ACK, OP_SEND, 5).await;
    app.send(pad([3, 5, 0, 0, 0, 1], 32), VERBATIM | WANTS_ACK, OP_SEND, 6).await;
    assert_eq!([app.receive().await.unwrap().id, app.receive().await.unwrap().id], [5, 6]);
    assert_eq!(setup.shown(), [Event::Brightness(43), Event::Clear(None)]);
}

#[tokio::test]
async fn malformed_images_are_ignored() {
    let mut setup = Setup::new().await;
    let mut app = setup.connect(Door::Deck).await;
    for bad in [
        &b"\x02\x07\x0f\x01\x04\x00\x00\x00jpeg"[..], // no such key
        b"\x02\x07\x01\x01\x0f\x27\x00\x00jpeg",      // longer than the message
        b"\x02\x07\x01\x01\x04\x00\x03\x00jpeg",      // the start is missing
        b"\x02\x07",
        b"",
    ] {
        app.send(bad, VERBATIM, 0, 0).await;
    }
    app.send(image_pages(0, b"fine").remove(0), VERBATIM | WANTS_ACK, 0, 1).await;
    app.receive().await.unwrap();
    assert_eq!(setup.shown(), [Event::Image { key: 0, jpeg: b"fine".to_vec() }]);
}

#[tokio::test]
async fn keys() {
    let setup = Setup::new().await;
    let mut app = setup.deck().await;
    for (key, down) in [(1, true), (14, true), (14, true), (1, false)] {
        setup.dock.set_key(key, down);
    }
    for pressed in [&[1][..], &[1, 14], &[14]] {
        let mut payload = hex("01000f00");
        payload.extend((0..15).map(|key| u8::from(pressed.contains(&key))));
        assert_eq!(app.receive().await, Some(Frame { flags: VERBATIM, ..Frame::new(pad(payload, 512)) }));
    }
}

#[tokio::test]
async fn changing_the_model_is_like_plugging_in_another_deck() {
    let setup = Setup::new().await;
    let (mut dock, mut deck) = (setup.connect(Door::Dock).await, setup.deck().await);
    dock.next().await.unwrap();
    setup.dock.change_model(Model::find("xl").unwrap(), "NDXL").await;
    assert_eq!(dock.payload().await[..5], hex("010b7c0000")); // empty
    let plugged = dock.payload().await;
    assert_eq!((&plugged[..7], plugged.len(), &plugged[94..98]), (&hex("010b7c00020408")[..], 512, &b"NDXL"[..]));
    assert_eq!(deck.receive().await, None); // closed
    let mut again = setup.deck().await;
    setup.dock.set_key(31, true);
    let mut expected = vec![0x20, 0];
    expected.extend([0; 31]);
    expected.push(1);
    assert_eq!(again.payload().await[2..36], expected);
}

#[tokio::test]
async fn found_by_itself_and_by_address_at_once() {
    let setup = Setup::new().await;
    let mut apps = [setup.connect(Door::Dock).await, setup.connect(Door::Dock).await];
    for app in &mut apps {
        assert_eq!(app.ask(0x1C).await.payload[94..108], *b"ND123456789012");
    }
    setup.dock.change_model(Model::find("xl").unwrap(), "NDXL").await;
    for app in &mut apps {
        app.payload().await; // empty
        assert_eq!(app.payload().await[94..98], *b"NDXL");
    }
}

#[tokio::test]
async fn dials_and_strip() {
    let mut setup = Setup::with("plus", "NDPLUS").await;
    let (mut dock, mut deck) = (setup.connect(Door::Dock).await, setup.deck().await);
    let plugged = dock.ask(0x1C).await.payload;
    assert_eq!((&plugged[5..7], &plugged[28..30]), (&[2, 4][..], &[0x84, 0][..]));
    deck.send(pad([5], 32), VERBATIM | WANTS_ACK, OP_GET, 1).await;
    assert_eq!(deck.payload().await[6..14], *b"2.00.026"); // the app refuses 1.x for this one

    setup.dock.press_dial(1, true);
    setup.dock.press_dial(1, true); // nothing new
    setup.dock.turn_dial(2, -3);
    setup.dock.touch_strip(Stroke::Tap((300, 40)));
    setup.dock.touch_strip(Stroke::Swipe((700, 40), (-5, 200)));
    setup.dock.press_dial(4, true); // there are only four
    setup.dock.touch_strip(Stroke::Hold((0, 0)));
    for expected in [
        "01 03 0500 00 00010000",
        "01 03 0500 01 0000fd00",
        "01 02 0a00 01 00 2c01 2800 0000 0000",
        "01 02 0e00 03 00 bc02 2800 0000 6300",
        "01 02 0a00 02 00 0000 0000 0000 0000",
    ] {
        let expected = hex(expected);
        assert_eq!(deck.payload().await[..expected.len()], expected);
    }

    let jpeg: Vec<u8> = (0..2000).map(|each| (each % 250) as u8).collect();
    let part = |place: [u16; 4], last: u8, page: u16, bytes: &[u8]| {
        let mut message = vec![2, 12];
        message.extend(place.into_iter().flat_map(u16::to_le_bytes));
        message.push(last);
        message.extend([page, bytes.len() as u16].into_iter().flat_map(u16::to_le_bytes));
        message.push(0);
        message.extend(bytes);
        pad(message, 1024)
    };
    for message in [
        part([200, 0, 200, 100], 0, 0, &jpeg[..1008]),
        part([200, 0, 200, 100], 1, 1, &jpeg[1008..]),
        pad(b"\x02\x0b\x00\x01\x04\x00\x00\x00full", 1024),
        part([700, 0, 200, 100], 1, 0, b"x"), // reaches over the edge
    ] {
        deck.send(message, VERBATIM | WANTS_ACK, 0, 0).await;
        deck.receive().await.unwrap();
    }
    let strip = |part, jpeg: &[u8]| Event::Strip { part, jpeg: jpeg.to_vec() };
    assert_eq!(setup.shown(), [strip([200, 0, 200, 100], &jpeg), strip([0, 0, 800, 100], b"full")]);
}

#[tokio::test]
async fn info_bar_and_touch_points() {
    let mut setup = Setup::with("neo", "NDNEO").await;
    let mut deck = setup.deck().await;
    setup.dock.set_key(9, true);
    setup.dock.set_key(10, true); // there is no such key
    setup.dock.turn_dial(0, 1); // and no dial
    setup.dock.touch_strip(Stroke::Tap((1, 1))); // and the bar only shows
    setup.dock.set_key(0, true);
    for expected in ["0100 0a00 0000000000000000 0001", "0100 0a00 0100000000000000 0001"] {
        assert_eq!(deck.payload().await[..14], hex(expected));
    }
    for message in [
        pad(hex("0306 09 a1c5ff"), 32), // as the app sends it
        pad(hex("0306 03 000000"), 32),
        pad(b"\x02\x0b\x00\x01\x03\x00\x00\x00bar", 1024),
    ] {
        deck.send(message, VERBATIM | WANTS_ACK, 0, 0).await;
        deck.receive().await.unwrap();
    }
    assert_eq!(
        setup.shown(),
        [
            Event::Point { point: 1, colour: [0xA1, 0xC5, 0xFF] },
            Event::Clear(Some(3)),
            Event::Strip { part: [0, 0, 248, 58], jpeg: b"bar".to_vec() },
        ]
    );
}

#[tokio::test]
async fn nine_columns_and_six_dials() {
    let setup = Setup::with("plusxl", "NDPLUSXL").await;
    let mut deck = setup.deck().await;
    setup.dock.set_key(35, true);
    let keys = deck.payload().await;
    assert_eq!((&keys[..4], &keys[4..39], keys[39]), (&hex("01002400")[..], &[0; 35][..], 1));
    setup.dock.turn_dial(5, 2);
    assert_eq!(deck.payload().await[..11], hex("01030700 01 000000000002"));
    setup.dock.touch_strip(Stroke::Tap((5000, 50)));
    assert_eq!(deck.payload().await[6..10], [1199_u16.to_le_bytes(), 50_u16.to_le_bytes()].concat());
}

#[tokio::test]
async fn reconnect() {
    let mut setup = Setup::new().await;
    let first = setup.deck().await;
    setup.dock.set_key(3, true);
    let mut second = setup.deck().await;
    assert!(setup.dock.app_connected());
    setup.dock.set_key(4, true);
    assert_eq!(second.payload().await[4..9], [0, 0, 0, 0, 1]); // key 3 is not stuck
    drop((first, second));
    let mut seen = vec![];
    while seen.last() != Some(&false) {
        match timeout(PATIENCE, setup.events.recv()).await.unwrap() {
            Some(Event::App { connected }) => seen.push(connected),
            other => panic!("{other:?}"),
        }
    }
    assert_eq!((seen, setup.dock.app_connected()), (vec![true, true, false], false));
}
