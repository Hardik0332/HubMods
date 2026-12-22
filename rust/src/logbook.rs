//! Writes what happens into a file, so that problems can be found later.

use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use log::{LevelFilter, Log, Metadata, Record};
use windows::Win32::System::SystemInformation::GetLocalTime;

const LARGEST: u64 = 1_000_000;
const OLD_ONES: u32 = 2;

struct Logbook {
    path: PathBuf,
    file: Mutex<Option<(File, u64)>>,
}

/// From now on, everything the program notes goes to this file.
pub fn start(path: &Path) {
    let book = Logbook { path: path.into(), file: Mutex::new(open(path)) };
    if log::set_logger(Box::leak(Box::new(book))).is_ok() {
        log::set_max_level(LevelFilter::Info);
    }
    std::panic::set_hook(Box::new(|about| log::error!("a part of HubMods stopped: {about}")));
}

fn open(path: &Path) -> Option<(File, u64)> {
    fs::create_dir_all(path.parent()?).ok()?;
    let file = OpenOptions::new().append(true).create(true).open(path).ok()?;
    let length = file.metadata().ok()?.len();
    Some((file, length))
}

/// hubmods.log becomes hubmods.log.1, and so on. The oldest goes.
fn turn(path: &Path) {
    let old = |number: u32| PathBuf::from(format!("{}.{number}", path.display()));
    for number in (1..OLD_ONES).rev() {
        let _ = fs::rename(old(number), old(number + 1));
    }
    let _ = fs::rename(path, old(1));
}

impl Log for Logbook {
    fn enabled(&self, about: &Metadata) -> bool {
        // Of the libraries only what went wrong.
        about.target().get(..7).is_some_and(|start| start.eq_ignore_ascii_case("hubmods"))
            || about.level() <= LevelFilter::Warn
    }

    fn log(&self, record: &Record) {
        if !self.enabled(record.metadata()) {
            return;
        }
        let now = unsafe { GetLocalTime() };
        let line = format!(
            "{:04}-{:02}-{:02} {:02}:{:02}:{:02},{:03} {} {}: {}\n",
            now.wYear,
            now.wMonth,
            now.wDay,
            now.wHour,
            now.wMinute,
            now.wSecond,
            now.wMilliseconds,
            &record.level().as_str()[..1],
            record.target().replace("::", "."),
            record.args(),
        );
        let mut place = self.file.lock().unwrap_or_else(|broken| broken.into_inner());
        if place.as_ref().is_some_and(|(_, length)| length + line.len() as u64 > LARGEST) {
            *place = None; // or Windows does not let it be renamed
            turn(&self.path);
            *place = open(&self.path);
        }
        if let Some((file, length)) = &mut *place
            && file.write_all(line.as_bytes()).is_ok()
        {
            *length += line.len() as u64;
        }
    }

    fn flush(&self) {}
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn starts_a_new_file_when_one_is_full() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("logs").join("hubmods.log");
        let book = Logbook { path: path.clone(), file: Mutex::new(open(&path)) };
        let say = |target: &str, text: &str| {
            book.log(&Record::builder().target(target).level(log::Level::Info).args(format_args!("{text}")).build());
        };
        let long = "x".repeat(300_000);
        for _ in 0..10 {
            say("hubmods::page", &long);
        }
        say("another", "nobody wants to know");
        say("HubMods", "the last");
        let read = |end: &str| fs::read_to_string(format!("{}{end}", path.display()));
        assert!(read("").unwrap().ends_with(" I HubMods: the last\n"));
        assert!(!read("").unwrap().contains("another"));
        assert!(read(".1").unwrap().len() < 1_000_001 && read(".2").is_ok() && read(".3").is_err());
    }
}
