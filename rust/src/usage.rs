//! How much of this PC HubMods uses: memory, processor and storage.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

use windows::Win32::Foundation::{CloseHandle, FILETIME};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::ProcessStatus::{
    GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS, PROCESS_MEMORY_COUNTERS_EX,
};
use windows::Win32::System::Threading::{GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};

use crate::display::text;

/// The size of the folders is looked up again after so long.
const FOLDERS_AGAIN: Duration = Duration::from_secs(60);

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Usage {
    /// Bytes of HubMods itself, and of the browser that draws its window and the panel.
    pub own: u64,
    pub browser: u64,
    /// Bytes of PhoneBox, which is a program of its own. 0 if it does not run.
    pub phonebox: u64,
    /// Percent of the whole processor, since the last look. None the first time.
    pub processor: Option<f64>,
    /// Bytes in its folders.
    pub storage: u64,
}

pub(crate) struct Process {
    pub(crate) number: u32,
    parent: u32,
    name: String,
}

/// Remembers the last look.
#[derive(Default)]
struct Last {
    /// When it was, and how long the processes had worked by then.
    work: Option<(Instant, HashMap<u32, Duration>)>,
    folders: Option<(Instant, u64)>,
}

pub struct Meter {
    /// Where HubMods keeps things.
    folders: Vec<PathBuf>,
    last: Mutex<Last>,
}

impl Meter {
    pub fn new(folders: Vec<PathBuf>) -> Self {
        Self { folders, last: Mutex::default() }
    }

    fn last(&self) -> MutexGuard<'_, Last> {
        self.last.lock().unwrap_or_else(|broken| broken.into_inner())
    }

    pub fn look(&self) -> Usage {
        let (all, me, mut usage) = (processes(), std::process::id(), Usage::default());
        let ours = family(&all, me);
        let mut work = HashMap::new();
        for process in &all {
            let own = ours.contains(&process.number);
            if !own && !process.name.eq_ignore_ascii_case("PhoneBoxAgent.exe") {
                continue;
            }
            let Some((memory, worked)) = ask(process.number) else { continue };
            match process.name.to_lowercase().as_str() {
                "phoneboxagent.exe" => usage.phonebox += memory,
                "msedgewebview2.exe" => usage.browser += memory,
                _ => usage.own += memory,
            }
            if own {
                work.insert(process.number, worked);
            }
        }
        let (now, mut last) = (Instant::now(), self.last());
        if let Some((then, before)) = &last.work {
            // Of a process that is new, all its work. One that ended counts no more.
            let done: Duration =
                work.iter().map(|(each, now)| now.saturating_sub(before.get(each).copied().unwrap_or_default())).sum();
            let cores = std::thread::available_parallelism().map_or(1, usize::from) as f64;
            let time = (now - *then).as_secs_f64();
            usage.processor = (time > 0.2).then(|| done.as_secs_f64() / time / cores * 100.0);
        }
        last.work = Some((now, work));
        usage.storage = match last.folders {
            Some((then, size)) if then.elapsed() < FOLDERS_AGAIN => size,
            _ => {
                let size = self.folders.iter().map(|folder| size(folder)).sum();
                last.folders = Some((now, size));
                size
            }
        };
        usage
    }
}

/// Bytes of all files in a folder.
fn size(folder: &Path) -> u64 {
    let inside = folder.read_dir().into_iter().flatten().flatten();
    inside
        .map(|each| match each.metadata() {
            Ok(about) if about.is_dir() => size(&each.path()),
            Ok(about) if about.is_file() => about.len(),
            _ => 0,
        })
        .sum()
}

pub(crate) fn processes() -> Vec<Process> {
    let mut found = Vec::new();
    unsafe {
        let Ok(list) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return found };
        let mut entry = PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
        let mut more = Process32FirstW(list, &mut entry).is_ok();
        while more {
            let name = text(&entry.szExeFile);
            found.push(Process { number: entry.th32ProcessID, parent: entry.th32ParentProcessID, name });
            more = Process32NextW(list, &mut entry).is_ok();
        }
        let _ = CloseHandle(list);
    }
    found
}

/// A process and all that it started, but not PhoneBox, which only looks like one of them if
/// HubMods started it.
fn family(all: &[Process], first: u32) -> HashSet<u32> {
    let (mut found, mut waiting) = (HashSet::new(), vec![first]);
    while let Some(next) = waiting.pop() {
        if found.insert(next) {
            let others = all.iter().filter(|each| !each.name.eq_ignore_ascii_case("PhoneBoxAgent.exe"));
            waiting.extend(others.filter(|each| each.parent == next && each.number != next).map(|each| each.number));
        }
    }
    found
}

/// The memory only this process has, in bytes, and how long it has worked.
fn ask(process: u32) -> Option<(u64, Duration)> {
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, process).ok()?;
        let mut memory = PROCESS_MEMORY_COUNTERS_EX::default();
        let size = size_of::<PROCESS_MEMORY_COUNTERS_EX>() as u32;
        let place = (&raw mut memory).cast::<PROCESS_MEMORY_COUNTERS>();
        let [mut began, mut ended, mut system, mut own] = [FILETIME::default(); 4];
        let done = GetProcessMemoryInfo(process, place, size)
            .and_then(|()| GetProcessTimes(process, &mut began, &mut ended, &mut system, &mut own));
        let _ = CloseHandle(process);
        done.ok()?;
        let time = |time: FILETIME| u64::from(time.dwHighDateTime) << 32 | u64::from(time.dwLowDateTime);
        Some((memory.PrivateUsage as u64, Duration::from_nanos((time(system) + time(own)) * 100)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn measures_itself() {
        let folder = tempfile::tempdir().unwrap();
        std::fs::create_dir(folder.path().join("in")).unwrap();
        std::fs::write(folder.path().join("a"), [0; 1000]).unwrap();
        std::fs::write(folder.path().join("in").join("b"), [0; 234]).unwrap();
        let meter = Meter::new(vec![folder.path().into(), "missing".into()]);
        let first = meter.look();
        assert!((500_000..2_000_000_000).contains(&first.own), "{first:?}");
        assert_eq!((first.browser, first.processor, first.storage), (0, None, 1234));
        // Something to do for one core, and some memory that is really used.
        let (start, mut kept) = (Instant::now(), vec![1_u8; 50_000_000]);
        while start.elapsed() < Duration::from_millis(400) {
            kept.iter_mut().step_by(4096).for_each(|each| *each = each.wrapping_mul(3));
        }
        let second = meter.look();
        assert!(second.own > 50_000_000, "{second:?}"); // the other tests give theirs back meanwhile
        let cores = std::thread::available_parallelism().unwrap().get() as f64;
        let of_one = second.processor.unwrap() * cores;
        assert!(of_one > 50.0, "{of_one} % of one core"); // the other tests work as well
        assert!(kept[0] > 0);
    }

    #[test]
    fn knows_who_belongs_to_it() {
        let process = |number, parent, name: &str| Process { number, parent, name: name.into() };
        let all = [
            process(1, 0, "a"),
            process(2, 1, "msedgewebview2.exe"),
            process(3, 2, "msedgewebview2.exe"),
            process(4, 0, "msedgewebview2.exe"), // of another program
            process(5, 1, "PhoneBoxAgent.exe"),
            process(6, 5, "adb.exe"),
            process(7, 7, "its own parent"),
        ];
        assert_eq!(family(&all, 1), HashSet::from([1, 2, 3]));
        assert_eq!(family(&all, 7), HashSet::from([7]));
    }
}
