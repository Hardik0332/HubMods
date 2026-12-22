//! Taps at a place, moves 50 pixels to the right and lets go: finger <x> <y>
//! Only for tests that check first what is at that place.

use std::{env, thread::sleep, time::Duration};

use hubmods::touch::{Kind, Touch};

fn main() {
    hubmods::display::use_real_pixels();
    let numbers: Vec<i32> = env::args().skip(1).map(|each| each.parse().expect("a number")).collect();
    let [x, y] = numbers[..] else { panic!("finger <x> <y>") };
    let mut touch = Touch::new().unwrap();
    touch.finger(0, Kind::Down, (x, y)).unwrap();
    for step in 1..=5 {
        sleep(Duration::from_millis(40));
        touch.finger(0, Kind::Move, (x + 10 * step, y)).unwrap();
    }
    touch.finger(0, Kind::Up, (0, 0)).unwrap();
    assert!(!touch.holds_any());
}
