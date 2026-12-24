//! The picture stream against a painted Windows.

use std::sync::{Arc, Mutex, MutexGuard};
use std::thread::{JoinHandle, sleep};
use std::time::{Duration, Instant};

use axum::extract::ws::Message;
use hubmods::display::{Monitor, Size};
use hubmods::grab::Grab;
use hubmods::settings::DisplayChoice;
use hubmods::stream::{EXTRA, Extra, PANEL, Pace, Pictures, ScreenStream, Windows};
use hubmods::touch::Kind;
use serde_json::{Value, json};
use tokio::sync::mpsc::{UnboundedReceiver, UnboundedSender, unbounded_channel};

type Place = (i32, i32);

fn monitor(device: &str, (left, top): Place, (width, height): Size, main: bool) -> Monitor {
    Monitor { device: device.into(), left, top, width, height, main }
}

fn both() -> Vec<Monitor> {
    vec![monitor("A", (0, 0), (2000, 1000), true), monitor("B", (-800, 100), (800, 600), false)]
}

/// What the painted Windows is like, and what was done to it.
#[derive(Default)]
struct World {
    monitors: Vec<Monitor>,
    painted: Vec<([u32; 4], u8)>,
    /// Instead of the above: a whole picture.
    picture: Option<Vec<u8>>,
    front: Option<(isize, [i32; 4])>,
    locked: bool,
    open: i32,
    /// Which screens were opened, and in which size.
    opened: Vec<(String, Size)>,
    crashed: bool,
    refuses: bool,
    window_here: bool,
    touches: Vec<(u32, Kind, Place)>,
    holds: u32,
    // the extra monitor
    ours: bool,
    on: bool,
    broken: bool,
    asked: Vec<Option<(Size, Place)>>, // none when it was turned off
}

#[derive(Clone)]
struct Shared(Arc<Mutex<World>>);

impl Shared {
    fn get(&self) -> MutexGuard<'_, World> {
        self.0.lock().unwrap()
    }
}

struct Painting {
    world: Shared,
    size: Size,
    pixels: Vec<u8>,
}

impl Drop for Painting {
    fn drop(&mut self) {
        self.world.get().open -= 1;
    }
}

impl Pictures for Painting {
    fn grab(&mut self) -> Grab {
        let world = self.world.get();
        if world.locked {
            return Grab::Locked;
        }
        if let Some(picture) = &world.picture {
            self.pixels.copy_from_slice(picture);
            return Grab::New;
        }
        self.pixels.fill(40);
        for &([left, top, right, bottom], colour) in &world.painted {
            for row in top..bottom.min(self.size.1) {
                let start = ((row * self.size.0 + left) * 4) as usize;
                self.pixels[start..start + ((right - left) * 4) as usize].fill(colour);
            }
        }
        Grab::New // it does not know better, like Windows' old way
    }
    fn pixels(&self) -> &[u8] {
        &self.pixels
    }
    fn eager(&self) -> bool {
        false
    }
    fn broken(&self) -> bool {
        std::mem::take(&mut self.world.get().crashed)
    }
}

impl Windows for Shared {
    type Pictures = Painting;
    fn monitors(&mut self) -> Vec<Monitor> {
        self.get().monitors.clone()
    }
    fn pictures(&mut self, monitor: &Monitor, size: Size) -> Result<Painting, String> {
        self.get().opened.push((monitor.device.clone(), size));
        if self.get().refuses {
            return Err("no".into());
        }
        self.get().open += 1;
        Ok(Painting { world: self.clone(), size, pixels: vec![0; (size.0 * size.1 * 4) as usize] })
    }
    fn finger(&mut self, number: u32, kind: Kind, at: Place) {
        self.get().touches.push((number, kind, at));
    }
    fn hold(&mut self) {
        self.get().holds += 1;
    }
    fn lift_all(&mut self) {}
    fn shows_our_window(&mut self, _: &Monitor) -> bool {
        self.get().window_here
    }
    fn front_window(&mut self, _: &Monitor) -> Option<(isize, [i32; 4])> {
        self.get().front
    }
}

impl Extra for Shared {
    fn ours(&mut self) -> bool {
        self.get().ours
    }
    fn find(&mut self) -> Option<(String, bool)> {
        Some(("X".into(), self.get().on))
    }
    fn size_for(&self, room: Size) -> Size {
        if room.0 >= 1280 { (1280, 800) } else { (1024, 600) }
    }
    fn turn_on(&mut self, size: Size, at: Place) -> Result<(), String> {
        let mut world = self.get();
        world.asked.push(Some((size, at)));
        if world.broken {
            return Err("no".into());
        }
        world.on = true;
        world.monitors = both();
        world.monitors.push(monitor("X", at, size, false));
        Ok(())
    }
    fn turn_off(&mut self) -> Result<(), String> {
        let mut world = self.get();
        if world.on {
            world.asked.push(None);
        }
        world.on = false;
        world.monitors = both();
        Ok(())
    }
}

struct Setup {
    world: Shared,
    stream: ScreenStream,
    thread: Option<JoinHandle<()>>,
    places: Arc<Mutex<Vec<Place>>>,
    out: UnboundedSender<Message>,
    sent: UnboundedReceiver<Message>,
    seen: Vec<Message>,
    viewer: u64,
}

fn choice(monitor: &str) -> DisplayChoice {
    DisplayChoice { monitor: monitor.into(), touch: true, quality: 70, button: false }
}

fn hurry() -> Pace {
    let ms = Duration::from_millis;
    Pace {
        eager: ms(5),
        quick: ms(5),
        calm: ms(5),
        look_again: ms(20),
        rest: ms(60),
        away: ms(150),
        not_there: ms(10),
        hold: ms(20),
        window: ms(5),
        ..Pace::default()
    }
}

impl Setup {
    /// With one display that shows the screen, 1000 x 600 large.
    fn new(monitor: &str, change: impl FnOnce(&mut World)) -> Self {
        let mut world = World { monitors: both(), ours: true, ..World::default() };
        change(&mut world);
        let world = Shared(Arc::new(Mutex::new(world)));
        let places = Arc::new(Mutex::new(vec![]));
        let (windows, extra, heard) = (world.clone(), world.clone(), places.clone());
        let (stream, thread) = ScreenStream::start(
            choice(monitor),
            None,
            move || (windows, extra),
            move |place| heard.lock().unwrap().push(place),
            hurry(),
        );
        let (out, sent) = unbounded_channel();
        let viewer = stream.join(out.clone(), false, false);
        stream.set_room(viewer, (1000, 600));
        Self { world, stream, thread: Some(thread), places, out, sent, seen: vec![], viewer }
    }

    fn until(&mut self, what: &str, mut wanted: impl FnMut(&mut Self) -> bool) {
        let end = Instant::now() + Duration::from_secs(3);
        while !wanted(self) {
            assert!(Instant::now() < end, "waited in vain: {what}");
            sleep(Duration::from_millis(2));
        }
    }

    fn all(&mut self) -> &[Message] {
        self.seen.extend(std::iter::from_fn(|| self.sent.try_recv().ok()));
        &self.seen
    }

    fn sizes(&mut self) -> Vec<Value> {
        let texts = self.all().iter().filter_map(|each| each.to_text().ok().filter(|text| text.starts_with('{')));
        texts.map(|text| serde_json::from_str(text).unwrap()).collect()
    }

    /// The parts of every picture that was sent: left, top, width and height, and whether its
    /// colours are complete, as only sharp ones are.
    fn pictures(&mut self) -> Vec<Vec<([usize; 4], bool)>> {
        let pictures = self.all().iter().filter_map(|each| match each {
            Message::Binary(bytes) => Some(bytes),
            _ => None,
        });
        let number = |bytes: &[u8]| -> usize { bytes.iter().rev().fold(0, |sum, each| sum << 8 | usize::from(*each)) };
        pictures
            .map(|bytes| {
                assert_eq!(bytes[0], 5);
                let heads = 3 + usize::from(bytes[1]) * 12;
                let mut start = heads + usize::from(bytes[2]) * 12;
                let parts = bytes[heads..start].chunks(12).map(|head| {
                    let place = [0, 2, 4, 6].map(|at| number(&head[at..at + 2]));
                    let jpeg = &bytes[start..start + number(&head[8..])];
                    start += jpeg.len();
                    let mut decoder = jpeg_decoder::Decoder::new(jpeg);
                    decoder.read_info().unwrap();
                    let info = decoder.info().unwrap();
                    assert_eq!([usize::from(info.width), usize::from(info.height)], place[2..]);
                    // The first colour's sampling, right after its number in the frame header.
                    let frame = jpeg.windows(2).position(|two| two == [0xFF, 0xC0]).unwrap();
                    (place, jpeg[frame + 11] == 0x11)
                });
                let parts: Vec<_> = parts.collect();
                assert_eq!(start, bytes.len());
                parts
            })
            .collect()
    }

    /// How many pixels were sent with a picture, and whether all of it was sharp.
    fn amount(&mut self, picture: usize) -> (usize, bool) {
        let parts = &self.pictures()[picture];
        (parts.iter().map(|(place, _)| place[2] * place[3]).sum(), parts.iter().all(|(_, sharp)| *sharp))
    }

    fn first_picture(&mut self) {
        self.until("a picture", |setup| !setup.pictures().is_empty());
    }

    fn drawn(&self) {
        self.stream.drawn(self.viewer, [0.0; 2]);
    }

    fn asked(&self) -> Vec<Option<(Size, Place)>> {
        self.world.get().asked.clone()
    }

    fn on(&self) -> bool {
        self.world.get().on
    }
}

impl Drop for Setup {
    fn drop(&mut self) {
        self.stream.quit();
        let ended = self.thread.take().unwrap().join();
        if !std::thread::panicking() {
            ended.unwrap();
            let world = self.world.get();
            assert_eq!((world.open, world.on), (0, false)); // nothing of Windows is left open
        }
    }
}

#[test]
fn first_all_then_only_what_changed() {
    let mut setup = Setup::new("", |_| {});
    sleep(Duration::from_millis(50));
    assert_eq!(setup.all().len(), 0); // turned off
    setup.stream.turn(true);
    setup.first_picture();
    assert_eq!(setup.sizes(), [json!({"t": "screen", "w": 1000, "h": 500})]);
    assert_eq!(setup.amount(0), (1000 * 500, false)); // all of it, and light
    // When it rests, it turns sharp, bit by bit.
    let (mut sharp, mut count) = (0, 1);
    while sharp < 1000 * 500 {
        setup.drawn();
        setup.until("more of it sharp", |setup| setup.pictures().len() > count);
        let (pixels, all_sharp) = setup.amount(count);
        assert!(all_sharp && pixels < 1000 * 500 / 2);
        sharp += pixels;
        count += 1;
    }
    assert_eq!(sharp, 1000 * 500);
    setup.drawn();
    sleep(Duration::from_millis(150));
    assert_eq!(setup.pictures().len(), count); // nothing moved, nothing sent
    // Small changes are sharp at once, and far ones do not take along what is between them.
    setup.world.get().painted = vec![([100, 50, 140, 70], 200), ([900, 400, 910, 410], 90)];
    setup.until("the change", |setup| setup.pictures().len() > count);
    assert_eq!(setup.pictures()[count], [([100, 50, 40, 20], true), ([900, 400, 10, 10], true)]);
}

#[test]
fn what_rests_turns_sharp_while_something_else_moves() {
    let mut setup = Setup::new("", |_| {});
    setup.stream.turn(true);
    let (mut sharp, end) = (0, Instant::now() + Duration::from_secs(3));
    let mut step = 0;
    while sharp < 1000 * 400 {
        assert!(Instant::now() < end, "only {sharp} pixels turned sharp");
        step += 1;
        setup.world.get().painted = vec![([step % 40 * 20, 450, step % 40 * 20 + 20, 470], 200)]; // like a video in a corner
        sleep(Duration::from_millis(8));
        setup.drawn();
        let pictures = setup.pictures();
        let above = pictures.iter().flatten().filter(|(place, sharp)| *sharp && place[1] < 416);
        sharp = above.map(|(place, _)| place[2] * place[3]).sum();
    }
}

/// The bytes of the largest part of a picture. Small ones that came to rest are sharp in any case.
fn heaviest(message: &[u8]) -> usize {
    let first = 3 + usize::from(message[1]) * 12;
    let heads = message[first..].chunks(12).take(usize::from(message[2]));
    heads.map(|head| u32::from_le_bytes(head[8..12].try_into().unwrap()) as usize).max().unwrap_or(0)
}

/// The largest of the last pictures for a display that needs so long for each of them.
fn settled(needs: Duration) -> usize {
    let mut setup = Setup::new("", |_| {});
    setup.stream.turn(true);
    let mut sizes = vec![];
    for step in 0..20_u32 {
        let next = setup.pictures().len();
        let shift = step % 2 * 10; // all of it moves there and back
        let stripes = (0..48).map(|at| ([at * 20 + shift, 0, at * 20 + shift + 9, 500], 100 + (at * 37 % 140) as u8));
        setup.world.get().painted = stripes.collect();
        setup.until("a picture", |setup| setup.pictures().len() > next);
        let last = setup.all().iter().rev().find_map(|each| match each {
            Message::Binary(bytes) => Some(heaviest(bytes)),
            _ => None,
        });
        sizes.push(last.unwrap());
        sleep(needs);
        setup.drawn();
    }
    // The first ones are still finding their pace.
    sizes[12..].iter().copied().max().unwrap()
}

#[test]
fn a_slow_display_gets_lighter_pictures() {
    let (slow, fast) = (settled(Duration::from_millis(100)), settled(Duration::from_millis(5)));
    assert!(slow * 10 < fast * 9, "{slow} and {fast} bytes"); // painted stripes are light in any case
}

#[test]
fn a_slow_display_skips_pictures_but_misses_nothing() {
    let mut setup = Setup::new("", |_| {});
    setup.stream.turn(true);
    setup.first_picture();
    for left in (0..320).step_by(20) {
        setup.world.get().painted = vec![([left, 0, left + 20, 20], 200)]; // it confirms nothing meanwhile
        sleep(Duration::from_millis(10));
    }
    assert_eq!(setup.pictures().len(), 2);
    let mut seen = [false; 10]; // the tiles it moved over
    setup.until("all of its way", |setup| {
        setup.drawn();
        for ([left, top, width, _], _) in setup.pictures()[1..].iter().flatten() {
            (left / 32..(left + width) / 32).filter(|tile| *top == 0 && *tile < 10).for_each(|tile| seen[tile] = true);
        }
        seen == [true; 10]
    });
    assert!(setup.pictures().len() < 12);
}

#[test]
fn follows_the_screens() {
    let mut setup = Setup::new("B", |_| {});
    setup.stream.turn(true);
    setup.first_picture();
    assert_eq!(setup.sizes(), [json!({"t": "screen", "w": 800, "h": 600})]);
    setup.drawn();
    setup.world.get().monitors.truncate(1); // unplugged
    setup.until("the main screen", |setup| setup.sizes().contains(&json!({"t": "screen", "w": 1000, "h": 500})));
    setup.world.get().locked = true;
    sleep(Duration::from_millis(50));
    setup.world.get().locked = false;
    setup.stream.turn(false);
    setup.until("the end", |setup| setup.world.get().open == 0);
}

#[test]
fn a_new_choice_counts_at_once() {
    let mut setup = Setup::new("", |_| {});
    setup.stream.turn(true);
    setup.first_picture();
    setup.stream.choose(choice("B"));
    setup.until("the other screen", |setup| setup.sizes().len() == 2);
    assert_eq!(setup.sizes()[1], json!({"t": "screen", "w": 800, "h": 600}));
    assert_eq!(setup.world.get().open, 1); // the first one was closed
}

#[test]
fn the_preview_is_slow_only_while_it_shows_itself() {
    let mut counts = vec![];
    for here in [false, true] {
        let setup = Setup::new("", |world| world.window_here = here);
        let (out, mut sent) = unbounded_channel();
        let preview = setup.stream.join(out, true, false);
        setup.stream.turn(true);
        let mut count = 0;
        for step in 0..60 {
            setup.world.get().painted = vec![([step * 10, 0, step * 10 + 20, 20], 200)];
            sleep(Duration::from_millis(10));
            while let Ok(message) = sent.try_recv() {
                if matches!(message, Message::Binary(_)) {
                    count += 1;
                    setup.stream.drawn(preview, [0.0; 2]);
                }
            }
        }
        counts.push(count);
    }
    assert!(counts[0] > 20 && counts[1] <= 3, "{counts:?}");
}

#[test]
fn touches() {
    let mut setup = Setup::new("B", |_| {});
    setup.stream.turn(true);
    setup.first_picture();
    let (stream, me, other) = (setup.stream.clone(), setup.viewer, setup.stream.join(setup.out.clone(), false, false));
    stream.finger(me, 0, Kind::Down, (0.5, 0.5));
    stream.finger(other, 0, Kind::Down, (1.0, 1.0)); // another device, so another finger for Windows
    stream.finger(me, 0, Kind::Move, (0.0, 0.0));
    stream.finger(me, 7, Kind::Move, (0.0, 0.0)); // never went down
    setup.until("holding", |setup| setup.world.get().holds > 1); // or Windows forgets them
    stream.finger(me, 0, Kind::Up, (0.0, 0.0));
    stream.leave(other);
    stream.choose(DisplayChoice { touch: false, ..choice("B") });
    stream.finger(me, 0, Kind::Down, (0.5, 0.5));
    setup.until("five touches", |setup| setup.world.get().touches.len() == 5);
    assert_eq!(
        setup.world.get().touches,
        [
            (0, Kind::Down, (-400, 400)),
            (1, Kind::Down, (-1, 699)),
            (0, Kind::Move, (-800, 100)),
            (0, Kind::Up, (-800, 100)),
            (1, Kind::Up, (-800, 100)),
        ]
    );
}

#[test]
fn the_panel_is_as_large_as_the_display_and_there_only_while_somebody_looks() {
    let mut setup = Setup::new(PANEL, |_| {});
    setup.stream.turn(true);
    setup.first_picture();
    assert_eq!(setup.sizes(), [json!({"t": "screen", "w": 1000, "h": 600})]);
    assert_eq!(setup.world.get().opened, [(PANEL.into(), (1000, 600))]);
    assert_eq!(setup.asked(), []); // no monitor for it
    setup.stream.finger(setup.viewer, 0, Kind::Down, (0.5, 0.5));
    setup.stream.finger(setup.viewer, 0, Kind::Up, (1.0, 1.0));
    setup.until("the touch", |setup| setup.world.get().touches.len() == 2);
    assert_eq!(setup.world.get().touches, [(0, Kind::Down, (500, 300)), (0, Kind::Up, (999, 599))]);
    // A display that loads its page again finds it as it was.
    setup.stream.leave(setup.viewer);
    sleep(Duration::from_millis(50));
    assert_eq!(setup.world.get().open, 1);
    setup.until("the end", |setup| setup.world.get().open == 0);
    // The preview in the window is enough for it.
    let (out, mut sent) = unbounded_channel();
    setup.stream.join(out, true, false);
    setup.until("a picture", |_| {
        std::iter::from_fn(|| sent.try_recv().ok()).any(|each| matches!(each, Message::Binary(_)))
    });
}

#[test]
fn a_page_that_draws_the_panel_itself_gets_no_pictures_of_it() {
    let mut setup = Setup::new(PANEL, |_| {});
    setup.stream.turn(true);
    setup.first_picture();
    setup.drawn();
    setup.stream.draws_panel(setup.viewer, true);
    setup.until("the end of the browser", |setup| setup.world.get().open == 0);
    let sent = setup.pictures().len();
    setup.world.get().painted = vec![([100, 50, 140, 70], 200)];
    sleep(Duration::from_millis(100));
    assert_eq!((setup.pictures().len(), setup.world.get().opened.len()), (sent, 1));
    // A preview that needs pictures gets them all the same, and only it.
    let (out, mut preview) = unbounded_channel();
    let number = setup.stream.join(out, true, false);
    setup.until("a picture for the preview", |_| {
        std::iter::from_fn(|| preview.try_recv().ok()).any(|each| matches!(each, Message::Binary(_)))
    });
    assert_eq!(setup.pictures().len(), sent);
    setup.stream.leave(number);
    // Of a Windows screen it needs pictures like everyone.
    setup.stream.choose(choice("A"));
    setup.until("the screen", |setup| setup.pictures().len() > sent);
    setup.drawn();
    // Back on the panel, no browser is opened for it, until it gives up.
    setup.world.get().opened.clear();
    setup.stream.choose(choice(PANEL));
    setup.until("no more screen", |setup| setup.world.get().open == 0);
    sleep(Duration::from_millis(50));
    assert_eq!(setup.world.get().opened, []);
    let sent = setup.pictures().len();
    setup.stream.draws_panel(setup.viewer, false);
    setup.until("pictures again", |setup| setup.pictures().len() > sent);
    assert_eq!(setup.world.get().opened, [(PANEL.into(), (1000, 600))]);
}

#[test]
fn a_panel_that_crashed_comes_back() {
    let mut setup = Setup::new(PANEL, |_| {});
    setup.stream.turn(true);
    setup.first_picture();
    setup.world.get().crashed = true;
    setup.until("another one", |setup| setup.world.get().opened.len() == 2);
    setup.until("its size again", |setup| setup.sizes().iter().filter(|each| each["t"] == "screen").count() >= 2);
    assert_eq!(setup.world.get().open, 1);
}

#[test]
fn a_panel_that_does_not_open_is_tried_again_but_not_all_the_time() {
    let mut setup = Setup::new(PANEL, |world| world.refuses = true);
    setup.stream.turn(true);
    sleep(Duration::from_millis(200)); // it looks every 10, and may try every 20
    let tries = setup.world.get().opened.len();
    assert!((2..=11).contains(&tries), "{tries}");
    setup.world.get().refuses = false;
    setup.first_picture();
}

#[test]
fn the_extra_monitor_is_there_only_while_a_display_shows_it() {
    let mut setup = Setup::new(EXTRA, |_| {});
    setup.stream.leave(setup.viewer);
    let (preview, _kept) = unbounded_channel();
    setup.stream.join(preview, true, false);
    setup.stream.turn(true);
    sleep(Duration::from_millis(50));
    assert_eq!(setup.asked(), []); // the preview in the window is not enough
    setup.viewer = setup.stream.join(setup.out.clone(), false, false);
    setup.first_picture();
    assert_eq!(setup.asked(), [Some(((1024, 600), (2000, 0)))]);
    assert_eq!(*setup.places.lock().unwrap(), [(2000, 0)]);
    setup.stream.set_room(setup.viewer, (1280, 800)); // another display
    setup.until("the larger size", |setup| setup.asked().len() == 2);
    *setup.world.get().monitors.last_mut().unwrap() = monitor("X", (0, 1000), (1280, 720), false); // moved and changed in Windows
    setup.until("the new place", |setup| setup.places.lock().unwrap().len() == 2);
    assert_eq!((setup.places.lock().unwrap()[1], setup.asked().len()), ((0, 1000), 2));
    assert_eq!(setup.asked()[1], Some(((1280, 800), (2000, 0))));
    setup.stream.leave(setup.viewer);
    sleep(Duration::from_millis(50));
    assert!(setup.on()); // a page may load again
    setup.until("being put away", |setup| !setup.on());
    setup.viewer = setup.stream.join(setup.out.clone(), false, false);
    setup.stream.set_room(setup.viewer, (1280, 800));
    setup.until("coming back", |setup| setup.on());
    assert_eq!(setup.asked().iter().rev().flatten().next().unwrap().1, (0, 1000)); // where the user had put it
    setup.stream.turn(false);
    setup.until("going away", |setup| !setup.on());
}

#[test]
fn the_extra_monitor_is_never_replaced_by_another_screen() {
    let mut setup = Setup::new(EXTRA, |world| world.ours = false); // gone, or of another program
    setup.stream.turn(true);
    sleep(Duration::from_millis(100));
    assert_eq!((setup.pictures().len(), setup.asked().len()), (0, 0));
    setup.world.get().ours = true;
    setup.first_picture();
    {
        let mut world = setup.world.get();
        (world.on, world.monitors) = (false, both()); // disconnected in Windows' settings
    }
    sleep(Duration::from_millis(100));
    assert_eq!((setup.asked().len(), setup.world.get().open), (1, 0)); // and that stays so
    setup.stream.choose(choice(""));
    setup.until("the main screen", |setup| setup.world.get().open == 1);
}

#[test]
fn quitting_puts_the_extra_monitor_away() {
    let mut setup = Setup::new(EXTRA, |_| {});
    setup.stream.turn(true);
    setup.first_picture();
    assert!(setup.on()); // and `drop` sees that it is gone
}

#[test]
fn a_monitor_left_from_a_crash_is_put_away() {
    let mut setup = Setup::new("", |world| world.on = true);
    setup.until("being put away", |setup| !setup.on());
}

#[test]
fn a_problem_with_the_extra_monitor_ends_nothing() {
    let mut setup = Setup::new(EXTRA, |world| world.broken = true);
    setup.stream.turn(true);
    setup.until("several tries", |setup| setup.asked().len() > 3);
    setup.world.get().broken = false;
    setup.first_picture();
}

// ---- moves

/// A display that draws what it gets, and answers after a moment.
struct Display {
    size: Size,
    pixels: Vec<u8>, // three bytes for each
    moves: usize,
    bytes: usize,
    /// Whether it can play video, whether it does, how often one began, and its pieces.
    films: (bool, bool, usize, usize),
}

impl Display {
    /// Plays video as the page does. Returns what it answers.
    fn video(&mut self, message: &Message) -> Option<&'static str> {
        let (_, plays, begun, pieces) = &mut self.films;
        if let Message::Text(text) = message {
            let text: Value = serde_json::from_str(text).unwrap();
            if text["t"] != "video" {
                return None;
            }
            *plays = false;
            if text["kind"].is_null() {
                return Some("over");
            }
            assert_eq!([&text["x"], &text["y"], &text["w"], &text["h"]], [448, 320, 320, 224]);
            (*begun, *pieces) = (*begun + 1, 0);
            return None;
        }
        *pieces += 1;
        Some(if *pieces == 12 { "plays" } else { "taken" })
    }

    fn draw(&mut self, message: &[u8]) {
        let number = |at: usize| usize::from(u16::from_le_bytes([message[at], message[at + 1]]));
        let (moves, parts, line) = (usize::from(message[1]), usize::from(message[2]), self.size.0 as usize * 3);
        self.moves += moves;
        self.bytes += message.len();
        for at in (0..moves).map(|each| 3 + each * 12) {
            let [x, y, width, height, to_x, to_y] = [0, 2, 4, 6, 8, 10].map(|part| number(at + part));
            let old = self.pixels.clone();
            for row in 0..height {
                let (from, to) = ((y + row) * line + x * 3, (to_y + row) * line + to_x * 3);
                self.pixels[to..to + width * 3].copy_from_slice(&old[from..from + width * 3]);
            }
        }
        let mut start = 3 + (moves + parts) * 12;
        for at in (0..parts).map(|each| 3 + (moves + each) * 12) {
            let [x, y, width, height] = [0, 2, 4, 6].map(|part| number(at + part));
            let length = u32::from_le_bytes(message[at + 8..at + 12].try_into().unwrap()) as usize;
            let picture = jpeg_decoder::Decoder::new(&message[start..start + length]).decode().unwrap();
            start += length;
            for row in 0..height {
                let to = (y + row) * line + x * 3;
                self.pixels[to..to + width * 3].copy_from_slice(&picture[row * width * 3..][..width * 3]);
            }
        }
    }

    /// How far it is from the screen: on average, and at the worst place.
    fn apart(&self, screen: &[u8]) -> (f64, u8) {
        let pairs = self.pixels.as_chunks::<3>().0.iter().zip(screen.as_chunks::<4>().0);
        let apart: Vec<u8> =
            pairs.map(|(seen, real)| seen[0].abs_diff(real[2]).max(seen[2].abs_diff(real[0]))).collect();
        (apart.iter().map(|each| f64::from(*each)).sum::<f64>() / apart.len() as f64, *apart.iter().max().unwrap())
    }
}

/// A desk with a page that can be scrolled and a window that can be dragged.
struct Desk {
    page: Vec<u8>,
    scrolled: u32,
    window: Place,
    typed: u32,
    /// A video in the corner: its picture.
    film: Option<u32>,
}

const DESK: Size = (800, 600);
const WINDOW: (i32, i32) = (320, 240);
const FILM: [u32; 4] = [448, 320, 768, 544];

impl Desk {
    fn new() -> Self {
        let mut number = 12345_u32;
        let mut random = || {
            number = number.wrapping_mul(1_103_515_245).wrapping_add(12345);
            (number >> 16) as u8
        };
        Self {
            page: (0..400 * 2000).map(|_| random()).collect(),
            scrolled: 500,
            window: (300, 200),
            typed: 0,
            film: None,
        }
    }

    fn paint(&self) -> Vec<u8> {
        let mut pixels = vec![0; (DESK.0 * DESK.1 * 4) as usize];
        // Letters of four by two pixels in lines, dark on light.
        let ink = |x: u32, y: u32, seed: u32| {
            y % 22 < 14 && self.page[((y / 2 * 400 + x / 4 + seed) % self.page.len() as u32) as usize] > 140
        };
        for y in 0..DESK.1 {
            for x in 0..DESK.0 {
                let (in_x, in_y) = (x as i32 - self.window.0, y as i32 - self.window.1);
                let in_film = (FILM[0]..FILM[2]).contains(&x) && (FILM[1]..FILM[3]).contains(&y);
                let value = if let Some(film) = self.film.filter(|_| in_film) {
                    ((x * (4 + film % 5) / 4 + y) % 400).abs_diff(200) as u8 // not just moved
                } else if (0..WINDOW.0).contains(&in_x) && (0..WINDOW.1).contains(&in_y) {
                    if ink(in_x as u32, in_y as u32, 999) { 200 } else { 40 }
                } else if x < 120 {
                    if (40..60).contains(&y) && x < 20 + self.typed * 6 { 220 } else { 90 }
                } else if ink(x, y + self.scrolled, 0) {
                    30
                } else {
                    245
                };
                pixels[((y * DESK.0 + x) * 4) as usize..][..4].fill(value);
            }
        }
        pixels
    }

    fn place(&self) -> [i32; 4] {
        let (left, top) = self.window;
        [left, top, left + WINDOW.0, top + WINDOW.1]
    }
}

/// Lets a desk change, and returns the display after it has come to rest.
fn play(steps: usize, act: impl FnMut(&mut Desk, usize)) -> Display {
    play_on(false, steps, act)
}

fn play_on(can_film: bool, steps: usize, mut act: impl FnMut(&mut Desk, usize)) -> Display {
    let mut desk = Desk::new();
    let mut setup = Setup::new("B", |world| world.picture = Some(desk.paint()));
    setup.stream.turn(true);
    let mut display = Display {
        size: DESK,
        pixels: vec![0; (DESK.0 * DESK.1 * 3) as usize],
        moves: 0,
        bytes: 0,
        films: (false, false, 0, 0),
    };
    display.films.0 = can_film;
    if can_film {
        setup.stream.video(setup.viewer, "can");
    }
    let mut drawn = 0;
    let mut draw = |setup: &mut Setup, display: &mut Display| {
        let new = setup.all()[drawn..].to_vec();
        drawn += new.len();
        for message in new {
            if let Message::Binary(bytes) = &message
                && bytes[0] == 5
            {
                display.draw(bytes);
                setup.drawn();
            } else if let Some(answer) = display.video(&message) {
                assert!(display.films.0);
                setup.stream.video(setup.viewer, "taken");
                setup.stream.video(setup.viewer, answer);
                display.films.1 |= answer == "plays";
            }
        }
    };
    let rest = |setup: &mut Setup, display: &mut Display, draw: &mut dyn FnMut(&mut Setup, &mut Display)| {
        for _ in 0..60 {
            sleep(Duration::from_millis(10));
            draw(setup, display);
        }
    };
    rest(&mut setup, &mut display, &mut draw);
    (display.moves, display.bytes) = (0, 0);
    for step in 0..steps {
        act(&mut desk, step);
        {
            let mut world = setup.world.get();
            world.picture = Some(desk.paint());
            world.front = Some((7, desk.place()));
        }
        sleep(Duration::from_millis(16));
        draw(&mut setup, &mut display);
    }
    rest(&mut setup, &mut display, &mut draw);
    let (average, worst) = display.apart(&desk.paint());
    assert!(average < 2.0 && worst < 70, "{average:.2} on average, {worst} at worst");
    display
}

#[test]
fn a_scrolled_page_is_moved_and_comes_out_right() {
    let display = play(25, |desk, step| desk.scrolled = 500 + step as u32 * 23);
    assert!(display.moves >= 15, "{} moves", display.moves);
    let still = play(25, |desk, step| desk.scrolled = if step % 2 == 0 { 500 } else { 1100 }); // pages apart: nothing to move
    assert!(display.bytes * 2 < still.bytes, "{} and {} bytes", display.bytes, still.bytes);
}

#[test]
fn a_dragged_window_is_moved_and_comes_out_right() {
    let display = play(25, |desk, step| desk.window = (300 + step as i32 * 6, 200 - step as i32 * 5));
    assert!(display.moves >= 15, "{} moves", display.moves);
}

/// The panel after its page slid so far: cards with letters, and a glow that stands still behind them.
fn panel(from: i32) -> Vec<u8> {
    let mut pixels = vec![0; 1000 * 600 * 4];
    for (at, pixel) in pixels.as_chunks_mut::<4>().0.iter_mut().enumerate() {
        let (x, y) = (at as u32 % 1000, at as u32 / 1000);
        let across = (x as i32 + from + 100_000) as u32;
        let card = across % 330 > 15 && y % 190 > 12;
        let letter = ((y / 3 * 911 + across / 4).wrapping_mul(2_654_435_761) >> 24) as u8;
        let ink = card && y % 30 < 14 && letter > 150;
        pixel[..3].fill(if ink { 210 } else { (x / 25 + y / 30) as u8 + 20 * u8::from(card) });
    }
    pixels
}

/// Slides it to the side and back, and returns the display after it has come to rest.
fn slide(monitor: &str) -> Display {
    let mut setup = Setup::new(monitor, |world| {
        world.ours = false; // putting the extra monitor away would bring back the usual screens
        world.monitors[0] = self::monitor("A", (0, 0), (1000, 600), true);
        world.picture = Some(panel(0));
    });
    setup.stream.turn(true);
    let pixels = vec![0; 1000 * 600 * 3];
    let mut display = Display { size: (1000, 600), pixels, moves: 0, bytes: 0, films: (false, false, 0, 0) };
    let (mut drawn, mut at) = (0, 0);
    for step in 0..100 {
        if step == 30 {
            (display.moves, display.bytes) = (0, 0);
        }
        at += match step {
            30..40 => 45,
            40..50 => 90 - (step - 40) * 8,
            50..60 => -61,
            _ => 0,
        };
        setup.world.get().picture = Some(panel(at));
        sleep(Duration::from_millis(12));
        let new = setup.all()[drawn..].to_vec();
        drawn += new.len();
        for message in new.iter().filter_map(|each| if let Message::Binary(bytes) = each { Some(bytes) } else { None })
        {
            display.draw(message);
            setup.drawn();
        }
    }
    let (average, worst) = display.apart(&panel(at));
    assert!(average < 1.0 && worst < 50, "{average:.2} on average, {worst} at worst");
    display
}

#[test]
fn a_panel_that_slides_is_moved_although_it_glows() {
    let (moved, sent) = (slide(PANEL), slide("A"));
    assert!(moved.moves >= 12 && sent.moves == 0, "{} and {} moves", moved.moves, sent.moves);
    assert!(moved.bytes * 3 < sent.bytes * 2, "{} and {} bytes", moved.bytes, sent.bytes);
}

#[test]
fn whatever_happens_the_picture_ends_right() {
    let display = play(90, |desk, step| match step / 6 % 7 {
        0 => desk.scrolled += 40,
        1 => desk.window.0 -= 25,
        2 => desk.typed = (desk.typed + 1) % 16,
        3 => (desk.scrolled, desk.window.1) = (desk.scrolled - 17, desk.window.1 + 9), // both at once
        4 => desk.scrolled = (desk.scrolled * 7) % 1200,
        5 => desk.window = (desk.window.0 + 60, desk.window.1 - 20), // partly over the edge later
        _ => {}
    });
    assert!(display.moves > 5, "{} moves", display.moves);
}

// ---- video

#[test]
fn a_video_is_filmed_and_a_sharp_picture_replaces_it() {
    let film = |desk: &mut Desk, step: usize| {
        desk.film = Some(step as u32);
        desk.typed = step as u32 / 8 % 16; // the rest goes on
    };
    let (filmed, pictures) = (play_on(true, 130, film), play_on(false, 130, film));
    assert_eq!((filmed.films.2, pictures.films.2), (1, 0));
    assert!(filmed.films.3 > 20, "{} pieces", filmed.films.3);
    assert!(filmed.bytes * 3 < pictures.bytes * 2, "{} and {} bytes", filmed.bytes, pictures.bytes);
}

#[test]
fn a_display_that_cannot_play_a_video_gets_pictures() {
    let mut setup = Setup::new("B", |_| {});
    setup.stream.video(setup.viewer, "can");
    setup.stream.turn(true);
    let mut desk = Desk::new();
    let mut paint = |setup: &mut Setup, step: u32| {
        desk.film = Some(step);
        setup.world.get().picture = Some(desk.paint());
        sleep(Duration::from_millis(10));
        setup.drawn();
    };
    let is_film = |each: &Message| matches!(each, Message::Binary(bytes) if bytes[0] == 6);
    let mut step = 0;
    setup.until("the video", |setup| {
        step += 1;
        paint(setup, step);
        setup.all().iter().any(is_film)
    });
    setup.stream.video(setup.viewer, "cannot");
    let off = |setup: &mut Setup| setup.sizes().iter().filter(|each| **each == json!({"t": "video"})).count();
    setup.until("its end", |setup| off(setup) == 1);
    let films = setup.all().iter().filter(|each| is_film(each)).count();
    setup.stream.video(setup.viewer, "over");
    for _ in 0..100 {
        step += 1;
        paint(&mut setup, step);
    }
    assert_eq!(setup.all().iter().filter(|each| is_film(each)).count(), films); // never again
}

#[test]
fn fast_scrolling_is_no_video() {
    // Now and then a page is scrolled so far that nothing of it is left on the screen.
    let display = play_on(true, 130, |desk, step| {
        desk.window = (0, 0);
        desk.scrolled = if step % 4 == 0 { 300 + step as u32 * 7 } else { desk.scrolled + 300 * (step as u32 % 4) };
    });
    assert!(display.moves > 5, "{} moves", display.moves);
    assert_eq!(display.films.2, 0);
}
