//! Looks whether there are new versions of HubMods, PhoneBox and DashHub, and installs them when
//! the user wants that.
//!
//! It only asks GitHub for the number of the newest version, and sends nothing about this PC. Only
//! programs that are installed are looked up.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};

use log::info;
use serde_json::{Value, json};
use windows::Win32::Storage::FileSystem::{
    GetFileVersionInfoSizeW, GetFileVersionInfoW, VS_FIXEDFILEINFO, VerQueryValueW,
};
use windows::core::{HSTRING, w};

use crate::supply::{DASHHUB, HUBMODS, PHONEBOX, Program, Step, Supply};

pub type Version = [u32; 3];

/// "v0.13.7", "0.13.7.0" and "0.13.7+9cc1856" are all the same.
pub fn version(text: &str) -> Option<Version> {
    let number = |part: Option<&str>| part.and_then(|part| part.parse().ok());
    let plain = text.trim().trim_start_matches('v');
    let end = plain.find(|each: char| !each.is_ascii_digit() && each != '.').unwrap_or(plain.len());
    let mut parts = plain[..end].split('.');
    // One that is only a try, such as 1.0.0-beta, is none.
    let is_try = plain[end..].starts_with('-');
    let version = [number(parts.next())?, number(parts.next())?, number(parts.next())?];
    (!is_try).then_some(version)
}

fn text([major, minor, patch]: Version) -> String {
    format!("{major}.{minor}.{patch}")
}

/// What a program says about itself. The list of Windows can be older, because some programs
/// update themselves.
pub fn version_of(program: &Path) -> Option<Version> {
    let name = HSTRING::from(program);
    unsafe {
        let size = GetFileVersionInfoSizeW(&name, None);
        let mut about = vec![0_u8; size as usize];
        GetFileVersionInfoW(&name, None, size, about.as_mut_ptr().cast()).ok()?;
        let (mut place, mut length) = (std::ptr::null_mut(), 0);
        if !VerQueryValueW(about.as_ptr().cast(), w!("\\"), &mut place, &mut length).as_bool()
            || (length as usize) < size_of::<VS_FIXEDFILEINFO>()
        {
            return None;
        }
        let about = place.cast::<VS_FIXEDFILEINFO>().read_unaligned();
        Some([about.dwFileVersionMS >> 16, about.dwFileVersionMS & 0xFFFF, about.dwFileVersionLS >> 16])
    }
}

/// A new version, for the notice.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct News {
    pub name: &'static str,
    pub newest: String,
}

/// Which version of a program is installed, if it is.
type Installed = Box<dyn Fn() -> Option<Version> + Send + Sync>;

pub struct Updates {
    pub supply: Supply,
    programs: Vec<(&'static Program, Installed)>,
    newest: Mutex<BTreeMap<&'static str, Version>>,
}

impl Updates {
    /// Where the installers of the other two put them.
    pub fn new(phonebox: PathBuf, dashhub: PathBuf) -> Self {
        let own = version(env!("CARGO_PKG_VERSION"));
        Self::with(
            Supply::default(),
            vec![
                (&HUBMODS, Box::new(move || own)),
                (&PHONEBOX, Box::new(move || version_of(&phonebox))),
                (&DASHHUB, Box::new(move || version_of(&dashhub))),
            ],
        )
    }

    pub fn with(supply: Supply, programs: Vec<(&'static Program, Installed)>) -> Self {
        Self { supply, programs, newest: Mutex::default() }
    }

    fn newest(&self) -> MutexGuard<'_, BTreeMap<&'static str, Version>> {
        self.newest.lock().unwrap_or_else(|broken| broken.into_inner())
    }

    fn find(&self, name: &str) -> Option<&(&'static Program, Installed)> {
        self.programs.iter().find(|(program, _)| program.name == name)
    }

    /// Asks for the newest versions. Takes a moment. Says what went wrong if none could be asked for.
    pub fn look(&self) -> Result<(), String> {
        let mut problem = Ok(());
        for (program, installed) in &self.programs {
            if installed().is_none() {
                continue;
            }
            match self.supply.newest(program) {
                Ok(tag) => {
                    if let Some(version) = version(&tag) {
                        self.newest().insert(program.name, version);
                    }
                }
                Err(error) => problem = Err(error),
            }
        }
        let news = self.news();
        info!("looked for updates: {news:?}");
        problem
    }

    /// What is newer than what is installed.
    pub fn news(&self) -> Vec<News> {
        let newest = self.newest().clone();
        let new = self.programs.iter().filter_map(|(program, installed)| {
            let newest = *newest.get(program.name)?;
            (newest > installed()?).then(|| News { name: program.name, newest: text(newest) })
        });
        new.collect()
    }

    /// For the window: every installed program with its version, and the new one if there is one.
    pub fn list(&self) -> Value {
        let newest = self.newest().clone();
        let show = |(program, installed): &(&'static Program, Installed)| {
            let installed = installed()?;
            let newest = newest.get(program.name).copied();
            Some(json!({
                "name": program.name,
                "installed": text(installed),
                "newest": newest.filter(|newest| *newest > installed).map(text),
                "known": newest.is_some(),
                "getting": self.supply.step(program).map(Step::to_json),
            }))
        };
        self.programs.iter().filter_map(show).collect()
    }

    pub fn page(&self, name: &str) -> Option<String> {
        self.find(name).map(|(program, _)| program.page())
    }

    /// Loads the new version and lets its installer do the rest. That of HubMods ends this
    /// program, so then this does not return.
    pub fn install(&self, name: &str) -> Result<(), String> {
        let Some((program, installed)) = self.find(name) else { return Err("There is no such program.".into()) };
        let before = installed();
        self.supply.install(program, || installed() > before)
    }
}

/// Looks again after so long, and after a failure sooner.
pub struct Rhythm {
    next: std::time::SystemTime,
}

impl Rhythm {
    const FIRST: u64 = 60;
    const USUAL: u64 = 12 * 3600;
    const AFTER_FAILURE: u64 = 3600;

    pub fn new(now: std::time::SystemTime) -> Self {
        Self { next: now + std::time::Duration::from_secs(Self::FIRST) }
    }

    /// By the clock on the wall, which goes on while the PC sleeps.
    pub fn is_due(&self, now: std::time::SystemTime) -> bool {
        // Or the clock was set back by days.
        let far = self.next.duration_since(now).is_ok_and(|left| left.as_secs() > Self::USUAL);
        now >= self.next || far
    }

    pub fn looked(&mut self, now: std::time::SystemTime, fine: bool) {
        let pause = if fine { Self::USUAL } else { Self::AFTER_FAILURE };
        self.next = now + std::time::Duration::from_secs(pause);
    }
}

pub type Shared = Arc<Updates>;

#[cfg(test)]
mod tests {
    use std::time::{Duration, SystemTime};

    use super::*;
    use crate::supply::tests::github;

    #[test]
    fn reads_versions() {
        for (word, wanted) in [
            ("v0.13.7", Some([0, 13, 7])),
            ("0.13.7.0", Some([0, 13, 7])),
            ("0.13.7+9cc18567", Some([0, 13, 7])),
            ("1.10.0", Some([1, 10, 0])),
            ("v2.0.0-beta.1", None),
            ("server-v0.1.15", None),
            ("1.2", None),
            ("", None),
        ] {
            assert_eq!(version(word), wanted, "{word}");
        }
        assert!(version("0.13.10") > version("0.13.9") && version("0.14.0") > version("0.13.99"));
        // Windows' own programs have one, and what is not there has none.
        let windows = PathBuf::from(std::env::var_os("SystemRoot").unwrap());
        assert!(version_of(&windows.join("explorer.exe")).is_some_and(|version| version[0] >= 10));
        assert_eq!((version_of(&windows.join("nothing.exe")), version_of(&windows.join("win.ini"))), (None, None));
    }

    /// The played GitHub has DashHub 1.2.3 and nothing else.
    fn updates(installed: Option<Version>) -> Updates {
        Updates::with(github(|_| ()), vec![(&DASHHUB, Box::new(move || installed))])
    }

    #[test]
    fn tells_only_of_what_is_newer() {
        for (installed, new) in [
            (Some([1, 2, 2]), true),
            (Some([0, 9, 9]), true),
            (Some([1, 2, 3]), false),
            (Some([1, 3, 0]), false),
            (None, false), // not installed, so nobody asks
        ] {
            let updates = updates(installed);
            assert_eq!((updates.news(), updates.look()), (vec![], Ok(())));
            let wanted = if new { vec![News { name: "DashHub", newest: "1.2.3".into() }] } else { vec![] };
            assert_eq!(updates.news(), wanted, "{installed:?}");
            let list = updates.list();
            assert_eq!(list.as_array().unwrap().len(), usize::from(installed.is_some()));
            if installed.is_some() {
                let newest = if new { json!("1.2.3") } else { Value::Null };
                assert_eq!((&list[0]["newest"], &list[0]["known"]), (&newest, &json!(true)));
            }
        }
        // Without GitHub there is nothing new, and it says why.
        let gone = Updates::with(Supply::at("http://127.0.0.1:9", "x"), vec![(&DASHHUB, Box::new(|| Some([1, 0, 0])))]);
        assert!(gone.look().unwrap_err().contains("internet") && gone.news().is_empty());
        assert_eq!(gone.list()[0]["known"], false);
        assert!(gone.install("Other").is_err() && gone.page("Other").is_none());
    }

    #[test]
    fn looks_twice_a_day() {
        let start = SystemTime::now();
        let at = |seconds: u64| start + Duration::from_secs(seconds);
        let mut rhythm = Rhythm::new(start);
        assert!(!rhythm.is_due(at(59)) && rhythm.is_due(at(60)));
        rhythm.looked(at(60), false);
        assert!(!rhythm.is_due(at(3600)) && rhythm.is_due(at(3660)));
        rhythm.looked(at(3660), true);
        assert!(!rhythm.is_due(at(12 * 3600)) && rhythm.is_due(at(13 * 3600 + 60)));
        assert!(rhythm.is_due(start - Duration::from_secs(5 * 24 * 3600)));
    }
}
