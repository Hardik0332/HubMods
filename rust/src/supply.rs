//! Gets programs of other makers that HubMods can show, but does not contain, and new versions of
//! all, HubMods too.
//!
//! Only when the user asks for one. The file comes from where its maker publishes it, has to have
//! the checksum that is given there, and is the maker's own installer, which the user sees and
//! answers. Windows' own curl loads it, so proxies and certificates are those of Windows.

use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io;
use std::os::windows::fs::OpenOptionsExt;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread::sleep;
use std::time::{Duration, Instant};

use log::{info, warn};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use windows::Win32::Foundation::{CloseHandle, ERROR_CANCELLED};
use windows::Win32::Storage::FileSystem::FILE_SHARE_READ;
use windows::Win32::System::Threading::{INFINITE, WaitForSingleObject};
use windows::Win32::UI::Shell::{SEE_MASK_NOASYNC, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW, ShellExecuteExW};
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
use windows::core::{HSTRING, PCWSTR, w};

const NO_WINDOW: u32 = 0x0800_0000;
const LOOK: Duration = Duration::from_millis(200);
/// Some installers go on for a moment after they seem to have ended.
const SETTLES: Duration = Duration::from_secs(10);
const LARGEST: u64 = 500 << 20;
/// How the names of the folders begin that files are loaded into.
const FOLDER: &str = "HubMods-get-";

/// A program of another maker, published on GitHub.
#[derive(Debug, PartialEq, Eq)]
pub struct Program {
    pub name: &'static str,
    repository: &'static str,
    /// How the name of its installer for Windows ends.
    installer: &'static str,
    /// What it is told, separated by spaces.
    words: &'static str,
}

/// Its installer asks HubMods to end, shows only how far it is, and starts it again. See
/// installer/HubMods.iss.
pub const HUBMODS: Program =
    Program { name: "HubMods", repository: "Hardik0332/HubMods", installer: ".exe", words: "/SILENT /UPDATE=1" };
pub const PHONEBOX: Program =
    Program { name: "PhoneBox", repository: "ersinkoc/phonebox", installer: "-win-x64-setup.exe", words: "" };
pub const DASHHUB: Program =
    Program { name: "DashHub", repository: "alexistb2904/DashHub", installer: "_x64-setup.exe", words: "" };

impl Program {
    /// Where the user can get it without HubMods.
    pub fn page(&self) -> String {
        format!("https://github.com/{}/releases/latest", self.repository)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Step {
    /// How much of it is here, of 100.
    Loading(u64),
    /// Its installer is open.
    Installing,
}

impl Step {
    pub fn to_json(self) -> Value {
        match self {
            Self::Loading(percent) => json!({"step": "loading", "percent": percent}),
            Self::Installing => json!({"step": "installing"}),
        }
    }
}

struct Installer {
    name: String,
    address: String,
    size: u64,
    /// SHA-256 in small letters.
    checksum: String,
}

#[derive(Clone)]
pub struct Supply {
    /// Where releases are looked up, and where their files have to be.
    releases: String,
    files: String,
    working: Arc<Mutex<BTreeMap<&'static str, Step>>>,
}

impl Default for Supply {
    fn default() -> Self {
        Self::at("https://api.github.com/repos", "https://github.com")
    }
}

impl Supply {
    /// Of another place, for tests.
    pub fn at(releases: &str, files: &str) -> Self {
        Self { releases: releases.into(), files: files.into(), working: Arc::default() }
    }

    fn working(&self) -> MutexGuard<'_, BTreeMap<&'static str, Step>> {
        self.working.lock().unwrap_or_else(|broken| broken.into_inner())
    }

    /// What is being done for this program, if anything.
    pub fn step(&self, program: &Program) -> Option<Step> {
        self.working().get(program.name).copied()
    }

    /// Loads the newest version, checks it and lets its installer do the rest. Says what went wrong.
    pub fn install(&self, program: &Program, is_there: impl Fn() -> bool) -> Result<(), String> {
        self.install_with(program, is_there, |file| open_and_wait(file, program.words))
    }

    /// With another way to open the installer, for tests.
    pub fn install_with(
        &self,
        program: &Program,
        is_there: impl Fn() -> bool,
        open: impl FnOnce(&Path) -> Result<(), String>,
    ) -> Result<(), String> {
        {
            let mut working = self.working();
            if working.contains_key(program.name) {
                return Ok(()); // the same button twice
            }
            working.insert(program.name, Step::Loading(0));
        }
        let done = self.load_and_open(program, is_there, open);
        self.working().remove(program.name);
        if let Err(problem) = &done {
            warn!("{} was not installed: {problem}", program.name);
        }
        done
    }

    fn load_and_open(
        &self,
        program: &Program,
        is_there: impl Fn() -> bool,
        open: impl FnOnce(&Path) -> Result<(), String>,
    ) -> Result<(), String> {
        let release = self.ask(&format!("{}/{}/releases/latest", self.releases, program.repository))?;
        let installer = self.installer(program, &release)?;
        let folder = tempfile::Builder::new()
            .prefix(FOLDER)
            .tempdir()
            .map_err(|error| format!("There is no place for the file: {error}"))?;
        let file = folder.path().join(&installer.name);
        info!("loading {} ({} bytes)", installer.address, installer.size);
        self.load(program, &installer, &file)?;
        // From here on nobody can change it, until its installer has ended.
        let held = fs::OpenOptions::new().read(true).share_mode(FILE_SHARE_READ.0).open(&file);
        let held = held.map_err(|error| error.to_string())?;
        if checksum(&held).map_err(|error| error.to_string())? != installer.checksum {
            return Err("The file is not the one its maker published, so HubMods did not open it. Try again.".into());
        }
        info!("{} has the right checksum, opening it", installer.name);
        self.working().insert(program.name, Step::Installing);
        let opened = open(&file);
        drop(held);
        opened?;
        let end = Instant::now() + SETTLES;
        while !is_there() {
            if Instant::now() > end {
                return Err(format!("{} was not installed.", program.name));
            }
            sleep(LOOK);
        }
        info!("{} is installed", program.name);
        Ok(())
    }

    /// The name of the newest version, if it has an installer that can be checked.
    pub fn newest(&self, program: &Program) -> Result<String, String> {
        let release = self.ask(&format!("{}/{}/releases/latest", self.releases, program.repository))?;
        self.installer(program, &release)?;
        Ok(release["tag_name"].as_str().unwrap_or("").into())
    }

    /// The installer of a release, if it can be checked.
    fn installer(&self, program: &Program, release: &Value) -> Result<Installer, String> {
        let nothing = || format!("The newest {} has no installer that HubMods can check.", program.name);
        let start = format!("{}/{}/releases/download/", self.files, program.repository);
        let files = release["assets"].as_array().ok_or_else(nothing)?;
        let fitting = files.iter().filter_map(|file| {
            let (name, address) = (file["name"].as_str()?, file["browser_download_url"].as_str()?);
            let checksum = file["digest"].as_str()?.strip_prefix("sha256:")?.to_ascii_lowercase();
            let size = file["size"].as_u64()?;
            let harmless = |each: char| each.is_ascii_alphanumeric() || "._-".contains(each);
            let right = name.ends_with(program.installer)
                && name.chars().all(harmless)
                && address.strip_prefix(&start).is_some_and(|rest| rest.ends_with(name))
                && checksum.len() == 64
                && (1..=LARGEST).contains(&size);
            right.then(|| Installer { name: name.into(), address: address.into(), size, checksum })
        });
        fitting.into_iter().next().ok_or_else(nothing)
    }

    fn curl(&self) -> Command {
        let windows = PathBuf::from(std::env::var_os("SystemRoot").unwrap_or_else(|| r"C:\Windows".into()));
        let mut command = Command::new(windows.join("System32").join("curl.exe"));
        let only = if self.releases.starts_with("https:") { "=https" } else { "=http" };
        // Not the user's own settings of curl. It gives up when almost nothing comes for a while.
        command.args(["--disable", "--fail", "--silent", "--show-error", "--location", "--user-agent", "HubMods"]);
        command.args(["--proto", only, "--proto-redir", only, "--connect-timeout", "15"]);
        command.args(["--speed-limit", "1000", "--speed-time", "30"]);
        command.stdin(Stdio::null()).creation_flags(NO_WINDOW);
        command
    }

    fn ask(&self, address: &str) -> Result<Value, String> {
        let answer = self.curl().args(["--max-time", "30", address]).output().map_err(|error| unreachable(&error))?;
        if !answer.status.success() {
            return Err(unreachable(&String::from_utf8_lossy(&answer.stderr).trim()));
        }
        serde_json::from_slice(&answer.stdout).map_err(|error| unreachable(&error))
    }

    fn load(&self, program: &Program, installer: &Installer, file: &Path) -> Result<(), String> {
        let mut curl = self.curl();
        curl.arg("--max-filesize").arg(installer.size.to_string()).arg("--output").arg(file).arg(&installer.address);
        let mut curl = curl.stdout(Stdio::null()).stderr(Stdio::null()).spawn().map_err(|error| unreachable(&error))?;
        let ended = loop {
            if let Some(ended) = curl.try_wait().map_err(|error| error.to_string())? {
                break ended;
            }
            let here = fs::metadata(file).map_or(0, |file| file.len());
            self.working().insert(program.name, Step::Loading((here * 100 / installer.size).min(100)));
            sleep(LOOK);
        };
        if ended.success() { Ok(()) } else { Err(unreachable(&ended)) }
    }
}

/// Removes what an update of HubMods left behind, which ended the program that would have done it.
pub fn tidy() {
    for each in fs::read_dir(std::env::temp_dir()).into_iter().flatten().flatten() {
        if each.file_name().to_string_lossy().starts_with(FOLDER) {
            let _ = fs::remove_dir_all(each.path()); // not while its installer still runs
        }
    }
}

fn unreachable(why: &dyn std::fmt::Display) -> String {
    warn!("loading did not work: {why}");
    "The download did not work. Check your internet connection and try again.".into()
}

fn checksum(mut file: &File) -> io::Result<String> {
    let mut sum = Sha256::new();
    io::copy(&mut file, &mut sum)?;
    Ok(sum.finalize().iter().map(|byte| format!("{byte:02x}")).collect())
}

/// As a double click does, so Windows asks for permission if the installer needs it.
fn open_and_wait(file: &Path, words: &str) -> Result<(), String> {
    let (program, words) = (HSTRING::from(file), HSTRING::from(words));
    let mut started = SHELLEXECUTEINFOW {
        cbSize: size_of::<SHELLEXECUTEINFOW>() as u32,
        fMask: SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC,
        lpVerb: w!("open"),
        lpFile: PCWSTR(program.as_ptr()),
        lpParameters: PCWSTR(words.as_ptr()),
        nShow: SW_SHOWNORMAL.0,
        ..Default::default()
    };
    unsafe {
        ShellExecuteExW(&mut started).map_err(|error| {
            if error.code() == ERROR_CANCELLED.to_hresult() {
                return "Windows did not get your permission, so nothing was installed.".into();
            }
            format!("Windows did not open the installer: {error}")
        })?;
        WaitForSingleObject(started.hProcess, INFINITE);
        let _ = CloseHandle(started.hProcess);
    }
    Ok(())
}

#[cfg(test)]
pub(crate) mod tests {
    use std::io::{Read, Write};
    use std::net::TcpListener;

    use super::*;

    const FILE: &[u8] = b"this plays an installer";

    /// Plays GitHub: a release, and its file behind a redirection as there.
    pub(crate) fn github(change: impl Fn(&mut Value)) -> Supply {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let here = format!("http://{}", listener.local_addr().unwrap());
        let name = "DashHub_1.2.3_x64-setup.exe";
        let mut release = json!({"tag_name": "v1.2.3", "assets": [
            {"name": "DashHub-1.2.3.rpm", "size": 1, "digest": "sha256:0", "browser_download_url": "x"},
            {
                "name": name, "size": FILE.len(),
                "digest": format!("sha256:{}", Sha256::digest(FILE).iter().map(|each| format!("{each:02x}")).collect::<String>()),
                "browser_download_url": format!("{here}/alexistb2904/DashHub/releases/download/v1.2.3/{name}"),
            },
        ]});
        change(&mut release["assets"][1]);
        let base = here.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let (mut stream, mut question) = (stream.unwrap(), [0; 4096]);
                let length = stream.read(&mut question).unwrap_or(0);
                let question = String::from_utf8_lossy(&question[..length]).into_owned();
                let (head, body) = match question.split(' ').nth(1).unwrap_or("") {
                    "/repos/alexistb2904/DashHub/releases/latest" => {
                        ("200 OK".into(), release.to_string().into_bytes())
                    }
                    "/file" => ("200 OK".into(), FILE.to_vec()),
                    path if path.contains("/download/") => (format!("302 Found\r\nLocation: {base}/file"), vec![]),
                    _ => ("404 Not Found".into(), vec![]),
                };
                let _ =
                    write!(stream, "HTTP/1.1 {head}\r\nConnection: close\r\nContent-Length: {}\r\n\r\n", body.len());
                let _ = stream.write_all(&body);
            }
        });
        Supply::at(&format!("{here}/repos"), &here)
    }

    #[test]
    fn opens_what_the_maker_published() {
        let supply = github(|_| ());
        let mut opened = None;
        let done = supply.install_with(
            &DASHHUB,
            || true,
            |file| {
                assert_eq!(supply.step(&DASHHUB), Some(Step::Installing));
                assert_eq!(supply.step(&PHONEBOX), None);
                assert_eq!(fs::read(file).unwrap(), FILE);
                // Nobody can put another one in its place now.
                assert!(fs::write(file, "other").is_err() && fs::remove_file(file).is_err());
                assert!(fs::rename(file.parent().unwrap(), file.parent().unwrap().with_extension("x")).is_err());
                opened = Some(file.to_path_buf());
                Ok(())
            },
        );
        assert_eq!((done, supply.step(&DASHHUB)), (Ok(()), None));
        let opened = opened.unwrap();
        assert!(opened.ends_with("DashHub_1.2.3_x64-setup.exe") && !opened.exists()); // nothing is left behind
    }

    #[test]
    fn opens_nothing_else() {
        type Change = fn(&mut Value);
        let changes: [Change; 9] = [
            |file| file["digest"] = format!("sha256:{}", "0".repeat(64)).into(),
            |file| file["digest"] = Value::Null,
            |file| file["digest"] = "md5:12".into(),
            |file| file["size"] = 5.into(), // more comes than was said
            |file| file["size"] = (LARGEST + 1).into(),
            |file| file["name"] = r"..\DashHub_1_x64-setup.exe".into(),
            |file| file["name"] = "DashHub_1.2.3_arm64-setup.exe".into(),
            |file| file["browser_download_url"] = "https://example.com/DashHub_1.2.3_x64-setup.exe".into(),
            |file| {
                let other = file["browser_download_url"].as_str().unwrap().replace("alexistb2904", "somebody");
                file["browser_download_url"] = other.into();
            },
        ];
        for (number, change) in changes.into_iter().enumerate() {
            let supply = github(change);
            let done = supply.install_with(&DASHHUB, || true, |_| panic!("opened {number}"));
            assert!(done.is_err() && supply.step(&DASHHUB).is_none(), "{number}");
        }
        // Not published at all, and nobody there.
        assert!(github(|_| ()).install_with(&PHONEBOX, || true, |_| panic!()).is_err());
        let gone = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap();
        let problem = Supply::at(&format!("http://{gone}"), "x").install_with(&DASHHUB, || true, |_| panic!());
        assert!(problem.unwrap_err().contains("internet"));
    }

    #[test]
    fn one_click_is_enough() {
        let supply = github(|_| ());
        let again = supply.clone();
        let done = supply.install_with(
            &DASHHUB,
            || true,
            |_| {
                assert_eq!(again.install_with(&DASHHUB, || true, |_| panic!("opened twice")), Ok(()));
                Err("closed by the user".into())
            },
        );
        assert_eq!(done, Err("closed by the user".into()));
    }

    /// Asks GitHub, so it only runs when it is wanted: cargo test -- --ignored makers
    #[test]
    #[ignore]
    fn the_makers_publish_what_is_expected() {
        let supply = Supply::default();
        for program in [HUBMODS, PHONEBOX, DASHHUB] {
            let release = supply.ask(&format!("{}/{}/releases/latest", supply.releases, program.repository)).unwrap();
            let installer = supply.installer(&program, &release).unwrap();
            println!("{} {} {}", installer.address, installer.size, installer.checksum);
        }
    }

    #[test]
    fn the_programs_are_looked_up_at_their_makers() {
        assert_eq!(PHONEBOX.page(), "https://github.com/ersinkoc/phonebox/releases/latest");
        assert_eq!(DASHHUB.page(), "https://github.com/alexistb2904/DashHub/releases/latest");
    }
}
