//! Compares the graphics card with Windows' old way on every screen. Keeps, shows and saves
//! nothing of the pictures: it prints only times and how far the two ways differ.

use std::time::{Duration, Instant};

use hubmods::card::{Card, Frame};
use hubmods::display::{fit, monitors, use_real_pixels};
use hubmods::grab::{Grab, Grabber};
use hubmods::picture::{Area, pack};
use hubmods::region::Region;

fn middle(mut times: Vec<Duration>) -> f64 {
    times.sort();
    times[times.len() / 2].as_secs_f64() * 1000.0
}

fn time(mut what: impl FnMut()) -> f64 {
    middle(
        (0..40)
            .map(|_| {
                let start = Instant::now();
                what();
                start.elapsed()
            })
            .collect(),
    )
}

/// Private memory of this process in MB.
fn memory() -> f64 {
    use windows::Win32::System::{ProcessStatus::*, Threading::GetCurrentProcess};
    let mut about = PROCESS_MEMORY_COUNTERS_EX::default();
    unsafe { GetProcessMemoryInfo(GetCurrentProcess(), (&raw mut about).cast(), size_of_val(&about) as u32).unwrap() };
    about.PrivateUsage as f64 / 1048576.0
}

fn main() {
    use_real_pixels();
    println!("memory at the start: {:.1} MB", memory());
    for monitor in monitors() {
        if let Ok(mut grabber) = Grabber::new(monitor.clone(), fit((monitor.width, monitor.height), (1024, 600))) {
            let (mut ages, end) = (vec![], Instant::now() + Duration::from_secs(2));
            while Instant::now() < end {
                if grabber.grab() == Grab::New {
                    ages.extend(grabber.at().map(|at| at.elapsed()));
                }
                std::thread::sleep(Duration::from_millis(5));
            }
            let age = if ages.is_empty() { "none".into() } else { format!("{:.1} ms old", middle(ages.clone())) };
            println!("{} new pictures with a time in 2 s, {age}", ages.len());
        }
        let size = fit(monitor.size(), (1024, 600));
        println!("{} {:?} at {},{} as {size:?}", monitor.device, monitor.size(), monitor.left, monitor.top);
        let mut old = Grabber::plain(monitor.clone(), size).unwrap();
        let slow = time(|| {
            old.grab();
        });
        println!("  old way: {slow:.1} ms");
        let mut card = match Card::new(&monitor, size) {
            Ok(card) => card,
            Err(error) => {
                println!("  no card: {error}");
                continue;
            }
        };
        let mut pixels = vec![0; (size.0 * size.1 * 4) as usize];
        let until = Instant::now() + Duration::from_secs(4);
        let mut state = card.next(&mut pixels);
        while !matches!(state, Ok(Frame::New)) && Instant::now() < until {
            std::thread::sleep(Duration::from_millis(5));
            state = card.next(&mut pixels);
        }
        println!("  card, first picture: {state:?}");
        if !matches!(state, Ok(Frame::New)) {
            continue;
        }
        println!("  card, shrink and fetch: {:.2} ms", time(|| card.draw(&mut pixels).unwrap()));
        println!(
            "  card, ask when nothing changed: {:.3} ms",
            time(|| {
                let _ = card.next(&mut pixels);
            })
        );
        println!("  memory with the card: {:.1} MB", memory());
        drop(card);
        println!("  memory after it: {:.1} MB", memory());

        let mut new = Grabber::new(monitor.clone(), size).unwrap();
        let first = new.grab();
        for _ in 0..30 {
            new.grab();
            std::thread::sleep(Duration::from_millis(10));
        }
        old.grab();
        new.grab();
        let apart = |a: &[u8], b: &[u8]| {
            let sum: u64 = a
                .as_chunks::<4>()
                .0
                .iter()
                .zip(b.as_chunks::<4>().0)
                .flat_map(|(a, b)| (0..3).map(move |i| u64::from(a[i].abs_diff(b[i]))))
                .sum();
            sum as f64 / (a.len() / 4 * 3) as f64
        };
        println!(
            "  first grab {first:?}, uses the card: {}, differs from the old way by {:.2} of 255 on average",
            new.uses_card(),
            apart(old.pixels(), new.pixels())
        );
        let upside_down: Vec<u8> = new.pixels().as_chunks::<4>().0.iter().rev().flatten().copied().collect();
        println!("  upside down it would differ by {:.2}", apart(old.pixels(), &upside_down));
        let mut changed = old.pixels().to_vec();
        let last = changed.len() - 4;
        changed[0] ^= 1;
        changed[last] ^= 1;
        println!(
            "  compare: {:.2} ms",
            time(|| { assert!(!Region::difference(old.pixels(), &changed, size).is_empty()) })
        );
        for quality in [70, 92] {
            let mut length = 0;
            let took = time(|| length = pack(new.pixels(), size, &[], &[(Area::whole(size), quality)], &[]).len());
            println!("  pack all, quality {quality}: {took:.1} ms, {} KB", length / 1024);
        }
        let (mut fresh, start) = (0, Instant::now());
        while start.elapsed() < Duration::from_secs(2) {
            fresh += u32::from(new.grab() == Grab::New);
            std::thread::sleep(Duration::from_millis(33));
        }
        println!("  in 2 s of looking 30 times a second: {fresh} new pictures");
    }
}
