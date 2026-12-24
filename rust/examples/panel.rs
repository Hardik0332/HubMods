//! Opens a page without a screen and saves what it looks like: panel <address> <folder> [swipe | film | tap <x> <y> | clock]
//! Without a page, with "none" as its address, it waits. The size is that of a Nest Hub, or WIDTH and HEIGHT.
//!
//! "clock" is for a page whose first pixel is the time in milliseconds, red and green: how late its pictures are.

use std::fs::File;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use hubmods::grab::Grab;
use hubmods::panel::Panel;
use hubmods::touch::Kind;

fn save(panel: &Panel, (width, height): (u32, u32), path: &Path) {
    let mut writer = png::Encoder::new(File::create(path).unwrap(), width, height);
    writer.set_color(png::ColorType::Rgb);
    let bytes: Vec<u8> = panel.pixels().chunks(4).flat_map(|p| [p[2], p[1], p[0]]).collect();
    writer.write_header().unwrap().write_image_data(&bytes).unwrap();
}

/// Looks at it for a while. Says how many pictures came, and how long after the start the first one.
fn watch(panel: &mut Panel, what: &str, time: Duration) {
    let (start, mut first, mut count) = (Instant::now(), None, 0);
    while start.elapsed() < time {
        match panel.grab() {
            Grab::New => {
                first.get_or_insert_with(|| start.elapsed());
                count += 1;
            }
            _ => std::thread::sleep(Duration::from_millis(2)),
        }
    }
    println!("{what}: {count} pictures in {:.1} s, the first after {first:?}", time.as_secs_f32());
}

/// Swipes and saves every picture of it, blue first, four bytes for each pixel.
fn film(panel: &mut Panel, size: (u32, u32), folder: &Path) {
    let hand = panel.hand();
    let (start, mut pictures, mut step) = (Instant::now(), vec![], 0);
    let at = |step: i32| (size.0 as i32 * 3 / 4 - step * size.0 as i32 / 40, size.1 as i32 / 12);
    while start.elapsed() < Duration::from_millis(1500) {
        if step <= 20 && start.elapsed() >= Duration::from_millis(16 * step as u64) {
            hand.finger(0, if step == 0 { Kind::Down } else { Kind::Move }, at(step));
            step += 1;
            if step == 21 {
                hand.finger(0, Kind::Up, at(20));
            }
        }
        if panel.grab() == Grab::New {
            pictures.push((start.elapsed().as_millis(), panel.pixels().to_vec()));
        }
        std::thread::sleep(Duration::from_millis(1));
    }
    for (time, picture) in &pictures {
        std::fs::write(folder.join(format!("{time:04}.raw")), picture).unwrap();
    }
    println!("{} pictures", pictures.len());
}

fn clock(panel: &mut Panel) {
    let (start, mut late, mut gaps, mut last) = (Instant::now(), vec![], vec![], Instant::now());
    while start.elapsed() < Duration::from_secs(8) {
        if panel.grab() != Grab::New {
            std::thread::sleep(Duration::from_millis(1));
            continue;
        }
        let now = std::time::UNIX_EPOCH.elapsed().unwrap().as_millis() as u16;
        let first = panel.pixels();
        late.push(now.wrapping_sub(u16::from_be_bytes([first[2], first[1]])));
        gaps.push(last.elapsed().as_millis() as u16);
        last = Instant::now();
    }
    let at = |all: &mut Vec<u16>, part: usize| {
        all.sort_unstable();
        all[(all.len() - 1) * part / 100]
    };
    println!(
        "{} pictures a second, {} ms late (most {} to {}), one after {} ms (most {} to {})",
        late.len() / 8,
        at(&mut late, 50),
        at(&mut late, 5),
        at(&mut late, 95),
        at(&mut gaps, 50),
        at(&mut gaps, 5),
        at(&mut gaps, 95),
    );
}

fn main() {
    let words: Vec<String> = std::env::args().skip(1).collect();
    let (address, folder) = (words[0].clone(), Path::new(&words[1]).to_path_buf());
    std::fs::create_dir_all(&folder).unwrap();
    let start = Instant::now();
    let side = |name: &str, usual| std::env::var(name).ok().and_then(|text| text.parse().ok()).unwrap_or(usual);
    let size = (side("WIDTH", 1024), side("HEIGHT", 600));
    let mut panel = Panel::open(
        folder.join("browser"),
        size,
        Arc::new((side("ZOOM", 100) as u8).into()),
        Box::new(move |_| Some(address.clone()).filter(|address| address != "none")),
    )
    .unwrap();
    println!("open after {:?}", start.elapsed());
    watch(&mut panel, "at first", Duration::from_secs(5));
    save(&panel, size, &folder.join("1.png"));
    let hand = panel.hand();
    match words.get(2).map(String::as_str) {
        Some("swipe") => {
            hand.finger(0, Kind::Down, (800, 40));
            for step in 1..=20 {
                std::thread::sleep(Duration::from_millis(8));
                hand.finger(0, Kind::Move, (800 - step * 30, 40));
            }
            hand.finger(0, Kind::Up, (200, 40));
        }
        Some("film") => return film(&mut panel, size, &folder),
        Some("tap") => {
            let at = (words[3].parse().unwrap(), words[4].parse().unwrap());
            hand.finger(0, Kind::Down, at);
            std::thread::sleep(Duration::from_millis(60));
            hand.finger(0, Kind::Up, at);
        }
        Some("clock") => return clock(&mut panel),
        _ => return,
    }
    watch(&mut panel, "after the touch", Duration::from_secs(2));
    save(&panel, size, &folder.join("2.png"));
    let start = Instant::now();
    drop(panel);
    println!("closed after {:?}", start.elapsed());
}
