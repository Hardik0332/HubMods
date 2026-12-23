//! How often scrolling is recognised in pictures of a real page: scroll <folder with PNG files> [quality]

use hubmods::moves::scrolled;
use hubmods::picture::{Area, pack};
use hubmods::region::Region;

fn load(path: &std::path::Path) -> ((u32, u32), Vec<u8>) {
    let mut reader =
        png::Decoder::new(std::io::BufReader::new(std::fs::File::open(path).unwrap())).read_info().unwrap();
    let mut bytes = vec![0; reader.output_buffer_size().unwrap()];
    let info = reader.next_frame(&mut bytes).unwrap();
    let each = info.color_type.samples();
    let pixels = bytes[..info.buffer_size()].chunks(each).flat_map(|p| [p[2], p[1], p[0], 0]).collect();
    ((info.width, info.height), pixels)
}

fn main() {
    let quality = std::env::args().nth(2).and_then(|word| word.parse().ok()).unwrap_or(90);
    let folder = std::env::args().nth(1).expect("a folder");
    let mut files: Vec<_> = std::fs::read_dir(&folder).unwrap().map(|each| each.unwrap().path()).collect();
    files.sort();
    let (mut large, mut found, mut without, mut with) = (0, 0, 0, 0);
    let (size, mut old) = load(&files[0]);
    for file in &files[1..] {
        let (_, new) = load(file);
        let changed = Region::difference(&old, &new, size);
        if changed.share() > 0.06 {
            large += 1;
            let bytes = |region: &Region| {
                let parts: Vec<_> = region.areas().into_iter().map(|area| (area, quality)).collect();
                pack(&new, size, &[], &parts).len()
            };
            let around = changed.areas().into_iter().reduce(Area::join).unwrap();
            let ways = scrolled(&old, &new, size, around);
            let mut moved = old.clone();
            ways.iter().for_each(|way| way.apply(&mut moved, size));
            let left = Region::difference(&moved, &new, size);
            let worth = !ways.is_empty() && left.share() < changed.share() * 0.7;
            found += u32::from(worth);
            without += bytes(&changed);
            with += bytes(if worth { &left } else { &changed });
            println!(
                "changed {:.2}, {} boxes by {:?}, left {:.2}{}",
                changed.share(),
                ways.len(),
                ways.first().map(|way| way.down),
                left.share(),
                if worth { "" } else { "  NOT USED" }
            );
        }
        old = new;
    }
    println!("{folder}: {found} of {large} large changes moved, {} KB instead of {} KB", with / 1024, without / 1024);
}
