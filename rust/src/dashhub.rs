//! Finds and starts DashHub, a dashboard by another maker.
//!
//! DashHub is a program of its own. HubMods contains nothing of it, so it grows and is updated
//! without HubMods.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::thread::sleep;
use std::time::{Duration, Instant};

use log::info;
use serde_json::Value;

use crate::phonebox::{State, answers};

/// The first start takes longest.
const COMES: Duration = Duration::from_secs(60);
const LOOK: Duration = Duration::from_millis(300);

#[derive(Clone, Debug)]
pub struct DashHub {
    settings: PathBuf,
    program: PathBuf,
}

impl DashHub {
    /// Where its installer puts it.
    pub fn find() -> Self {
        let folder = |name: &str| PathBuf::from(std::env::var_os(name).unwrap_or_default());
        Self::at(
            folder("APPDATA").join("com.dashhub.desktop").join("settings.json"),
            folder("LOCALAPPDATA").join("DashHub").join("dashhub.exe"),
        )
    }

    pub fn at(settings: PathBuf, program: PathBuf) -> Self {
        Self { settings, program }
    }

    pub fn program(&self) -> &Path {
        &self.program
    }

    pub fn state(&self) -> State {
        match self.port().filter(|port| answers(*port, "/manifest.webmanifest", "\"DashHub\"")) {
            Some(port) => State::Running(port),
            None if self.program.is_file() => State::Stopped,
            None => State::Missing,
        }
    }

    /// Its app, where the user chooses what it shows. If it runs already, it only shows its window.
    pub fn app(&self) -> Option<&Path> {
        Some(&*self.program).filter(|program| program.is_file())
    }

    /// Whether it lets the screen with this address in: as its owner allowed it there.
    pub fn allows(&self, address: &str) -> bool {
        let settings = self.saved();
        let known =
            |list: &str| settings[list].as_array().is_some_and(|all| all.iter().any(|each| each["ip"] == address));
        known("clients") || known("casts") || settings["others"].as_str().is_some_and(|others| others != "none")
    }

    /// Starts it if it does not run, without its window if `hidden`. Says what went wrong.
    pub fn start(&self, hidden: bool) -> Result<(), String> {
        match self.state() {
            State::Missing => return Err("DashHub is not installed.".into()),
            State::Stopped => {}
            State::Running(_) | State::Clash => return Ok(()),
        }
        let mut command = Command::new(&self.program);
        if hidden {
            command.arg("--hidden");
        }
        command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        if let Some(folder) = self.program.parent() {
            command.current_dir(folder);
        }
        command.spawn().map_err(|error| format!("DashHub does not start: {error}"))?;
        info!("started DashHub");
        let end = Instant::now() + COMES;
        while Instant::now() < end {
            if matches!(self.state(), State::Running(_)) {
                return Ok(());
            }
            sleep(LOOK);
        }
        Err("DashHub does not answer. Open it from the Start menu to see why.".into())
    }

    /// It takes any free port the first time and keeps it. 0 is none yet.
    fn port(&self) -> Option<u16> {
        self.saved()["port"].as_u64()?.try_into().ok().filter(|port| *port != 0)
    }

    fn saved(&self) -> Value {
        serde_json::from_slice(&fs::read(&self.settings).unwrap_or_default()).unwrap_or_default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::phonebox::tests::server;

    #[test]
    fn knows_whether_it_runs() {
        let folder = tempfile::tempdir().unwrap();
        let (settings, program) = (folder.path().join("settings.json"), folder.path().join("dashhub.exe"));
        let dashhub = DashHub::at(settings.clone(), program.clone());
        assert_eq!((dashhub.state(), dashhub.app()), (State::Missing, None));
        assert!(dashhub.start(true).unwrap_err().contains("not installed"));
        fs::write(&program, "").unwrap();
        for text in ["", "nonsense", "{}", "{\"port\": 0}", "{\"port\": 99999}"] {
            fs::write(&settings, text).unwrap();
            assert_eq!((dashhub.state(), dashhub.app()), (State::Stopped, Some(&*program)), "{text}");
        }
        let note = |port: u16| fs::write(&settings, format!("{{\"language\": \"auto\", \"port\": {port}}}")).unwrap();
        note(server("HTTP/1.1 200 OK\r\n\r\n{\"name\": \"PhoneBox\"}")); // somebody else has its port
        assert_eq!(dashhub.state(), State::Stopped);
        let port = server("HTTP/1.1 200 OK\r\n\r\n{\"id\": \"/\", \"name\": \"DashHub\"}");
        note(port);
        assert_eq!(dashhub.state(), State::Running(port));
        assert_eq!(dashhub.start(false), Ok(()));
    }

    #[test]
    fn knows_whom_its_owner_allowed() {
        let folder = tempfile::tempdir().unwrap();
        let settings = folder.path().join("settings.json");
        let dashhub = DashHub::at(settings.clone(), "none".into());
        assert!(!dashhub.allows("10.0.0.5"));
        for (text, allowed) in [
            (r#"{"casts": [], "clients": [], "others": "none"}"#, false),
            (r#"{"clients": [{"ip": "10.0.0.55", "can": "control"}], "others": "none"}"#, false),
            (r#"{"clients": [{"ip": "10.0.0.5", "can": "control"}], "others": "none"}"#, true),
            (r#"{"casts": [{"ip": "10.0.0.5"}], "others": "none"}"#, true),
            (r#"{"clients": [], "others": "view"}"#, true),
        ] {
            fs::write(&settings, text).unwrap();
            assert_eq!(dashhub.allows("10.0.0.5"), allowed, "{text}");
        }
    }
}
