//! The picture stream against a painted Windows.

use std::sync::{Arc, Mutex, MutexGuard};
use std::thread::{JoinHandle, sleep};
use std::time::{Duration, Instant};

use axum::extract::ws::Message;
use hubmods::display::{Monitor, Size};
use hubmods::grab::Grab;
use hubmods::settings::DisplayChoice;
use hubmods::stream::{EXTRA, Extra, Pace, Pictures, ScreenStream, Windows};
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
    locked: bool,
    open: i32,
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
}

impl Windows for Shared {
    type Pictures = Painting;
    fn monitors(&mut self) -> Vec<Monitor> {
        self.get().monitors.clone()
    }
    fn pictures(&mut self, _: &Monitor, size: Size) -> Result<Painting, String> {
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
        still: ms(60),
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
        let viewer = stream.join(out.clone(), false);
        stream.set_room(viewer, (1000, 600));
        Self { world, stream, thread: Some(thread), places, out, sent, seen: vec![], viewer }
    }

    fn until(&mut self, what: &str, wanted: impl Fn(&mut Self) -> bool) {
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

    /// Left, top, width and height of every picture that was sent.
    fn pictures(&mut self) -> Vec<[u16; 4]> {
        let pictures = self.all().iter().filter_map(|each| match each {
            Message::Binary(bytes) => Some(bytes),
            _ => None,
        });
        let number = |bytes: &[u8], at: usize| u16::from_le_bytes([bytes[at], bytes[at + 1]]);
        pictures
            .map(|bytes| {
                assert_eq!(bytes[0], 3);
                let mut decoder = jpeg_decoder::Decoder::new(&bytes[10..]);
                decoder.read_info().unwrap();
                let (info, part) = (decoder.info().unwrap(), [2, 4, 6, 8].map(|at| number(bytes, at)));
                assert_eq!([info.width, info.height], part[2..]);
                part
            })
            .collect()
    }

    fn first_picture(&mut self) {
        self.until("a picture", |setup| !setup.pictures().is_empty());
    }

    fn drawn(&self) {
        self.stream.drawn(self.viewer);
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
    assert_eq!(
        (setup.sizes(), setup.pictures()),
        (vec![json!({"t": "screen", "w": 1000, "h": 500})], vec![[0, 0, 1000, 500]])
    );
    setup.drawn();
    setup.until("a sharp one", |setup| setup.pictures().len() == 2);
    assert_eq!(setup.pictures()[1], [0, 0, 1000, 500]);
    setup.drawn();
    sleep(Duration::from_millis(150));
    assert_eq!(setup.pictures().len(), 2); // nothing moved, nothing sent
    setup.world.get().painted = vec![([100, 50, 140, 70], 200)];
    setup.until("the change", |setup| setup.pictures().len() == 3);
    assert_eq!(setup.pictures()[2], [80, 32, 80, 48]); // whole blocks around it
}

#[test]
fn a_slow_display_skips_pictures_but_misses_nothing() {
    let mut setup = Setup::new("", |_| {});
    setup.stream.turn(true);
    setup.first_picture();
    for left in (0..300).step_by(20) {
        setup.world.get().painted = vec![([left, 0, left + 20, 20], 200)]; // it confirms nothing meanwhile
        sleep(Duration::from_millis(10));
    }
    assert_eq!(setup.pictures().len(), 2);
    setup.drawn();
    setup.until("what changed since", |setup| setup.pictures().len() == 3);
    let [left, _, width, _] = setup.pictures()[2];
    assert!(left <= 40 && left + width >= 288, "{left} {width}"); // all of it in one picture
    // The last step may have come too late for that one.
    setup.until("the end of it", |setup| {
        setup.drawn();
        setup.pictures()[2..].iter().any(|[left, _, width, _]| left + width == 320)
    });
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
        let preview = setup.stream.join(out, true);
        setup.stream.turn(true);
        let mut count = 0;
        for step in 0..60 {
            setup.world.get().painted = vec![([step * 10, 0, step * 10 + 20, 20], 200)];
            sleep(Duration::from_millis(10));
            while let Ok(message) = sent.try_recv() {
                if matches!(message, Message::Binary(_)) {
                    count += 1;
                    setup.stream.drawn(preview);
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
    let (stream, me, other) = (setup.stream.clone(), setup.viewer, setup.stream.join(setup.out.clone(), false));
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
fn the_extra_monitor_is_there_only_while_a_display_shows_it() {
    let mut setup = Setup::new(EXTRA, |_| {});
    setup.stream.leave(setup.viewer);
    let (preview, _kept) = unbounded_channel();
    setup.stream.join(preview, true);
    setup.stream.turn(true);
    sleep(Duration::from_millis(50));
    assert_eq!(setup.asked(), []); // the preview in the window is not enough
    setup.viewer = setup.stream.join(setup.out.clone(), false);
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
    setup.viewer = setup.stream.join(setup.out.clone(), false);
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
