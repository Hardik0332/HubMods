//! Finds and starts PhoneBox, which draws the panel.
//!
//! PhoneBox is a program of its own, by another maker. HubMods contains nothing of it and only
//! shows the page that it has for a panel, so PhoneBox grows and is updated without HubMods.

use std::fs;
use std::io::{Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream};
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::thread::sleep;
use std::time::{Duration, Instant};

use log::info;
use serde_json::Value;

use crate::settings::WEB_PORT;

/// The first one to give it if it would take ours.
const OTHER_PORT: u16 = 8770;
/// Its own programs on this PC answer at once, or not at all.
const PATIENCE: Duration = Duration::from_millis(300);
const TRIES: u32 = 3;
const NO_WINDOW: u32 = 0x0800_0000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum State {
    Missing,
    Stopped,
    /// With the port of its pages.
    Running(u16),
    /// It took the port of HubMods on this PC, which is its usual one too.
    Clash,
}

impl State {
    pub fn name(self) -> &'static str {
        match self {
            Self::Missing => "missing",
            Self::Stopped => "stopped",
            Self::Running(_) => "running",
            Self::Clash => "clash",
        }
    }
}

#[derive(Clone, Debug)]
pub struct PhoneBox {
    /// Its settings and the port it has now.
    data: PathBuf,
    program: PathBuf,
}

impl PhoneBox {
    /// Where its installer puts it, which allows no other place.
    pub fn find() -> Self {
        let folder = |name: &str| PathBuf::from(std::env::var_os(name).unwrap_or_default()).join("PhoneBox");
        Self::at(folder("APPDATA"), folder("LOCALAPPDATA").join("app").join("PhoneBoxAgent.exe"))
    }

    pub fn at(data: PathBuf, program: PathBuf) -> Self {
        Self { data, program }
    }

    pub fn program(&self) -> &Path {
        &self.program
    }

    pub fn state(&self) -> State {
        match self.noted_port().filter(|port| is_there(*port)) {
            Some(WEB_PORT) => State::Clash,
            Some(port) => State::Running(port),
            None if self.program.is_file() => State::Stopped,
            None => State::Missing,
        }
    }

    /// The page to show, if PhoneBox runs. It is not asked again while that is on the screen.
    pub fn panel(&self, shown: Option<&str>) -> Option<String> {
        let port = self.noted_port()?;
        // With a name it is a device of its own in PhoneBox, which can have pages of its own.
        let address = format!("http://127.0.0.1:{port}/panel/?device=hub");
        (shown == Some(&address) || is_there(port)).then_some(address)
    }

    /// Where the user chooses what the panel shows.
    pub fn settings(&self) -> Option<String> {
        self.noted_port().map(|port| format!("http://127.0.0.1:{port}/"))
    }

    /// Starts it if it does not run, on a port that HubMods does not use. Says what went wrong.
    pub fn start(&self) -> Result<(), String> {
        match self.state() {
            State::Running(_) => return Ok(()),
            State::Missing => return Err("PhoneBox is not installed.".into()),
            State::Stopped => {}
            State::Clash => {
                let program = self.program.file_name().unwrap_or_default();
                let _ = run(Command::new("taskkill").arg("/F").arg("/IM").arg(program));
                self.wait(|state| state == State::Stopped)
                    .map_err(|()| "PhoneBox does not close. Quit it from its icon next to the clock.")?;
            }
        }
        if self.saved_port() == WEB_PORT {
            let port =
                (OTHER_PORT..OTHER_PORT + 100).find(|port| TcpListener::bind((Ipv4Addr::LOCALHOST, *port)).is_ok());
            let port = port.ok_or("There is no free port for PhoneBox.")?;
            info!("PhoneBox gets the port {port}");
            // Its installer sets the port the same way.
            run(Command::new(&self.program).args(["--print-install-dir", "--save-port", &port.to_string()]))?;
        }
        let mut command = Command::new(&self.program);
        command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).creation_flags(NO_WINDOW);
        if let Some(folder) = self.program.parent() {
            command.current_dir(folder);
        }
        command.spawn().map_err(|error| format!("PhoneBox does not start: {error}"))?;
        info!("started PhoneBox");
        self.wait(|state| matches!(state, State::Running(_)))
            .map_err(|()| "PhoneBox does not answer. Open it from the Start menu to see why.".into())
    }

    /// Whether the clock on the panel counts to 12. None while PhoneBox decides by itself.
    pub fn counts_to_12(&self) -> Option<bool> {
        self.saved()["display"]["hour12"].as_bool()
    }

    /// Changes only that, the way PhoneBox' own settings page saves: with the number of the
    /// version that was read, so that nothing is lost that somebody else changes meanwhile. Keys
    /// and paired phones are not in what PhoneBox sends, and it keeps them.
    pub fn count_to_12(&self, wanted: bool) -> Result<(), String> {
        let State::Running(port) = self.state() else { return Err("PhoneBox is not running.".into()) };
        let refused = |why: &str| Err(format!("PhoneBox did not accept it: {why}"));
        for _ in 0..TRIES {
            let Ok((200, head, body)) = ask(port, "GET", "", "") else { return refused("no settings") };
            let Ok(mut settings) = serde_json::from_str::<Value>(&body) else { return refused("unknown settings") };
            let Some(display) = settings["display"].as_object_mut() else { return refused("unknown settings") };
            display.insert("hour12".into(), wanted.into());
            let version = header(&head, "x-config-version").map(|each| format!("X-Config-Version: {each}\r\n"));
            match ask(port, "PUT", &version.unwrap_or_default(), &settings.to_string()) {
                Ok((200, ..)) => return Ok(()),
                Ok((409, ..)) => {} // somebody else was faster
                Ok((code, ..)) => return refused(&format!("code {code}")),
                Err(error) => return refused(&error.to_string()),
            }
        }
        refused("its settings change all the time")
    }

    fn wait(&self, wanted: impl Fn(State) -> bool) -> Result<(), ()> {
        let end = Instant::now() + Duration::from_secs(20);
        while Instant::now() < end {
            if wanted(self.state()) {
                return Ok(());
            }
            sleep(PATIENCE);
        }
        Err(())
    }

    /// Where its pages are, if that is not here.
    pub fn port(&self) -> Option<u16> {
        self.noted_port().filter(|port| *port != WEB_PORT)
    }

    /// The port it had when it last started.
    fn noted_port(&self) -> Option<u16> {
        fs::read_to_string(self.data.join("running-port")).ok()?.trim().parse().ok()
    }

    fn saved(&self) -> Value {
        let settings = fs::read(self.data.join("config.json")).unwrap_or_default();
        serde_json::from_slice(&settings).unwrap_or_default()
    }

    /// The port it will have when it starts. Without one in its settings it is the same as ours.
    fn saved_port(&self) -> u16 {
        self.saved()["port"].as_u64().and_then(|port| port.try_into().ok()).unwrap_or(WEB_PORT)
    }
}

fn run(command: &mut Command) -> Result<(), String> {
    let output = command.stdin(Stdio::null()).creation_flags(NO_WINDOW).output().map_err(|error| error.to_string())?;
    let problem = String::from_utf8_lossy(&output.stderr).trim().to_string();
    if output.status.success() { Ok(()) } else { Err(format!("PhoneBox reported a problem: {problem}")) }
}

/// Asks for its settings or sends new ones. Returns the code, the head and the body of the answer.
fn ask(port: u16, how: &str, more: &str, body: &str) -> std::io::Result<(u16, String, String)> {
    let mut stream = TcpStream::connect_timeout(&SocketAddr::from((Ipv4Addr::LOCALHOST, port)), PATIENCE)?;
    stream.set_read_timeout(Some(Duration::from_secs(5)))?; // saving takes longer than answering
    // In version 1.0 the answer comes in one piece.
    let question = format!(
        "{how} /api/settings HTTP/1.0\r\nHost: 127.0.0.1:{port}\r\nContent-Type: application/json\r\n\
         Content-Length: {}\r\n{more}\r\n{body}",
        body.len()
    );
    stream.write_all(question.as_bytes())?;
    let mut answer = Vec::new();
    stream.take(4 << 20).read_to_end(&mut answer)?;
    let answer = String::from_utf8_lossy(&answer);
    let (head, body) = answer.split_once("\r\n\r\n").unwrap_or((&answer, ""));
    let code = head.split(' ').nth(1).and_then(|code| code.parse().ok()).unwrap_or(0);
    Ok((code, head.into(), body.into()))
}

fn header<'a>(head: &'a str, name: &str) -> Option<&'a str> {
    head.lines()
        .filter_map(|line| line.split_once(':'))
        .find(|(each, _)| each.eq_ignore_ascii_case(name))
        .map(|(_, value)| value.trim())
}

fn is_there(port: u16) -> bool {
    answers(port, "/panel/manifest.webmanifest", "\"PhoneBox\"")
}

/// Whether a certain program is what listens there: its page says its name. The port is only noted,
/// and another program can have it now.
pub(crate) fn answers(port: u16, page: &str, name: &str) -> bool {
    let ask = || {
        let mut stream = TcpStream::connect_timeout(&SocketAddr::from((Ipv4Addr::LOCALHOST, port)), PATIENCE)?;
        stream.set_read_timeout(Some(PATIENCE))?;
        let question = format!("GET {page} HTTP/1.1\r\nConnection: close\r\nHost: 127.0.0.1:{port}\r\n\r\n");
        stream.write_all(question.as_bytes())?;
        let mut answer = Vec::new();
        stream.take(4096).read_to_end(&mut answer)?;
        std::io::Result::Ok(String::from_utf8_lossy(&answer).into_owned())
    };
    ask().is_ok_and(|answer| answer.starts_with("HTTP/1.1 200") && answer.contains(name))
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    /// Something that answers every question on a port of its own.
    pub(crate) fn server(answer: &'static str) -> u16 {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let mut stream = stream.unwrap();
                let _ = stream.read(&mut [0; 1024]);
                let _ = stream.write_all(answer.as_bytes());
            }
        });
        port
    }

    #[test]
    fn knows_whether_it_runs() {
        let folder = tempfile::tempdir().unwrap();
        let program = folder.path().join("PhoneBoxAgent.exe");
        let phonebox = PhoneBox::at(folder.path().into(), program.clone());
        assert_eq!((phonebox.state(), phonebox.panel(None), phonebox.settings()), (State::Missing, None, None));
        assert!(phonebox.start().unwrap_err().contains("not installed"));
        fs::write(&program, "").unwrap();
        assert_eq!(phonebox.state(), State::Stopped);

        let note = |port: u16| fs::write(folder.path().join("running-port"), port.to_string()).unwrap();
        // Another program has the port that PhoneBox had.
        note(server("HTTP/1.1 200 OK\r\n\r\n{\"name\": \"Other\"}"));
        assert_eq!((phonebox.state(), phonebox.panel(None)), (State::Stopped, None));
        note(server("HTTP/1.1 404 Not Found\r\n\r\n\"PhoneBox\""));
        assert_eq!(phonebox.state(), State::Stopped);
        let port = server("HTTP/1.1 200 OK\r\n\r\n{\"name\": \"PhoneBox\"}");
        note(port);
        assert_eq!(phonebox.state(), State::Running(port));
        assert_eq!(phonebox.panel(None), Some(format!("http://127.0.0.1:{port}/panel/?device=hub")));
        assert_eq!(phonebox.start(), Ok(()));

        // What is on the screen stays there: PhoneBox' own page says when it has lost PhoneBox.
        let gone = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        note(gone);
        let page = format!("http://127.0.0.1:{gone}/panel/?device=hub");
        assert_eq!((phonebox.panel(None), phonebox.panel(Some(&page))), (None, Some(page)));
    }

    #[test]
    fn without_a_port_of_its_own_it_would_take_ours() {
        let folder = tempfile::tempdir().unwrap();
        let phonebox = PhoneBox::at(folder.path().into(), "none".into());
        assert_eq!(phonebox.saved_port(), WEB_PORT);
        for (settings, port) in [("{}", WEB_PORT), ("{\"port\": 8770}", 8770), ("nonsense", WEB_PORT)] {
            fs::write(folder.path().join("config.json"), settings).unwrap();
            assert_eq!(phonebox.saved_port(), port);
        }
    }
}
