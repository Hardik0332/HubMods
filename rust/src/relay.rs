//! Runs the relay inside WSL (see rust/relay) and keeps it running.
//!
//! Stream Deck reaches the deck only through an address that is not this PC's own. The relay
//! gives it that of WSL, and passes each connection on through one that was opened from here.

use std::net::{Ipv4Addr, SocketAddr, ToSocketAddrs};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use log::{info, warn};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::net::TcpStream;
use tokio::process::Command;
use tokio::task::JoinSet;
use tokio::time::{sleep, timeout};

use crate::dock::{DOCK_FIRMWARE, Dock, Door};

const RETRY: Duration = Duration::from_secs(10);
const PATIENCE: Duration = Duration::from_secs(60);
const NO_WINDOW: u32 = 0x0800_0000;

/// What went wrong, for the user.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Trouble {
    pub text: String,
    /// Whether installing WSL with a Linux system helps.
    pub missing: bool,
}

fn trouble(text: impl Into<String>) -> Trouble {
    Trouble { text: text.into(), missing: false }
}

fn missing(text: &str) -> Trouble {
    Trouble { text: text.into(), missing: true }
}

async fn wsl(words: &[&str]) -> Result<String, Trouble> {
    let mut command = Command::new("wsl.exe");
    command.args(words).stdin(Stdio::null()).creation_flags(NO_WINDOW).kill_on_drop(true);
    let output = match timeout(PATIENCE, command.output()).await {
        Err(_) => return Err(trouble("WSL does not answer. Restarting the PC usually helps.")),
        Ok(Err(_)) => return Err(missing("WSL is not installed.")),
        Ok(Ok(output)) => output,
    };
    let text = readable(&output.stdout);
    match output.status.code() {
        Some(0) => Ok(text),
        code if text.is_empty() => Err(trouble(format!("WSL reported a problem: code {}", code.unwrap_or(-1)))),
        _ => Err(trouble(format!("WSL reported a problem: {}", text.chars().take(200).collect::<String>()))),
    }
}

/// WSL's own messages are UTF-16, what Linux programs print is UTF-8.
fn readable(bytes: &[u8]) -> String {
    let bytes: Vec<u8> = bytes.iter().copied().filter(|each| *each != 0).collect();
    String::from_utf8_lossy(&bytes).trim().into()
}

/// The Linux system to use, `wanted` or the first one that starts, and its processor.
pub async fn find_distro(
    wanted: &str,
    wsl: impl AsyncFn(&[&str]) -> Result<String, Trouble>,
) -> Result<(String, String), Trouble> {
    let processor = async |name: &str| wsl(&["-d", name, "--exec", "uname", "-m"]).await;
    if !wanted.is_empty() {
        return Ok((wanted.into(), processor(wanted).await?));
    }
    let names = wsl(&["--list", "--quiet"]).await.map_err(|error| {
        // Windows has a wsl.exe even where WSL is not installed or is empty.
        info!("{}", error.text);
        missing("WSL is not installed, or has no Linux system.")
    })?;
    for name in names.lines().map(str::trim) {
        if name.is_empty() || name.starts_with("docker-desktop") {
            continue;
        }
        if let Ok(processor) = processor(name).await {
            return Ok((name.into(), processor));
        }
    }
    Err(missing("WSL has no Linux system that starts."))
}

/// The relay for this processor: next to the program, or where cargo puts it.
fn program(processor: &str) -> Result<PathBuf, Trouble> {
    let beside = std::env::current_exe().ok().and_then(|own| Some(own.parent()?.join("relay")));
    let built = Path::new(env!("CARGO_MANIFEST_DIR")).join("relay/target");
    let built = built.join(format!("{processor}-unknown-linux-musl/release/relay"));
    let places = beside.map(|folder| folder.join(format!("relay-{processor}"))).into_iter().chain([built]);
    places
        .into_iter()
        .find(|path| path.is_file())
        .ok_or_else(|| trouble(format!("HubMods has no relay for the processor {processor}.")))
}

/// How Linux names a file of Windows.
fn linux_path(path: &Path) -> String {
    let text = path.to_string_lossy().replace('\\', "/");
    match text.split_once(':') {
        Some((drive, rest)) => format!("/mnt/{}{rest}", drive.to_lowercase()),
        None => text,
    }
}

/// Whether this PC has the address itself. Then Stream Deck refuses a deck there.
fn is_this_pc(address: Ipv4Addr) -> bool {
    let name = std::env::var("COMPUTERNAME").unwrap_or_default();
    let all = (name.as_str(), 0).to_socket_addrs();
    all.is_ok_and(|mut all| all.any(|each| matches!(each, SocketAddr::V4(each) if *each.ip() == address)))
}

/// Keeps a spare connection ready for the app, until it is cancelled.
pub async fn keep_tunnel(host: &str, port: u16, door: Door, dock: &Dock) {
    let mut connections = JoinSet::new();
    let sign = match door {
        Door::Dock => b"1",
        Door::Deck => b"2",
    };
    loop {
        let spare = async {
            let mut stream = TcpStream::connect((host, port)).await?;
            stream.write_all(sign).await?;
            let mut used = [0];
            let used = stream.read(&mut used).await? > 0;
            std::io::Result::Ok(used.then_some(stream))
        };
        match spare.await {
            Ok(Some(stream)) => {
                let dock = dock.clone();
                connections.spawn(async move { dock.serve(door, stream).await });
            }
            other => {
                if let Err(error) = other {
                    warn!("no tunnel to the relay: {error}");
                }
                sleep(Duration::from_secs(1)).await;
            }
        }
        while connections.try_join_next().is_some() {}
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct RelayState {
    /// To add in the Stream Deck app. Empty while the relay is not running.
    pub address: String,
    pub trouble: Option<Trouble>,
}

#[derive(Clone, Copy)]
pub struct Ports {
    pub dock: u16,
    pub deck: u16,
    pub tunnel: u16,
    /// Whether Stream Deck finds the deck by itself. Off in tests next to another HubMods.
    pub announce: bool,
}

impl Default for Ports {
    fn default() -> Self {
        Self { dock: 5343, deck: 5344, tunnel: 5345, announce: true }
    }
}

pub struct Relay {
    dock: Dock,
    distro: String,
    ports: Ports,
    state: Mutex<RelayState>,
}

impl Relay {
    pub fn new(dock: Dock, distro: String, ports: Ports) -> Self {
        Self { dock, distro, ports, state: Mutex::default() }
    }

    fn lock(&self) -> MutexGuard<'_, RelayState> {
        self.state.lock().unwrap_or_else(|broken| broken.into_inner())
    }

    pub fn state(&self) -> RelayState {
        self.lock().clone()
    }

    /// After it was cancelled.
    pub fn forget(&self) {
        *self.lock() = RelayState::default();
    }

    /// Until it is cancelled.
    pub async fn run(&self) {
        loop {
            let trouble = self.once().await;
            warn!("{}", trouble.text);
            *self.lock() = RelayState { address: String::new(), trouble: Some(trouble) };
            sleep(RETRY).await;
        }
    }

    /// Returns why it stopped.
    async fn once(&self) -> Trouble {
        let (distro, file) =
            match find_distro(&self.distro, wsl).await.and_then(|(name, processor)| Ok((name, program(&processor)?))) {
                Ok(found) => found,
                Err(trouble) => return trouble,
            };
        let Ports { dock, deck, tunnel, announce } = self.ports;
        let serial = if announce { self.dock.serials().0 } else { "-".into() };
        let started = Command::new("wsl.exe")
            .args(["-d", &distro, "--exec", &linux_path(&file)])
            .args([dock, deck, tunnel].map(|port| port.to_string()))
            .args([&serial, DOCK_FIRMWARE])
            .stdin(Stdio::piped()) // the relay ends by itself when this closes
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .creation_flags(NO_WINDOW)
            .spawn();
        let mut process = match started {
            Ok(process) => process,
            Err(error) => return trouble(format!("WSL did not start: {error}")),
        };
        let mut lines = BufReader::new(process.stdout.take().expect("asked for above")).split(b'\n');
        let (mut last, mut own, mut tunnels) = (String::new(), String::new(), JoinSet::new());
        while let Ok(Some(line)) = lines.next_segment().await {
            let line = readable(&line);
            if line.is_empty() {
                continue;
            }
            info!("relay: {line}");
            if let Some(addresses) = line.strip_prefix("address ") {
                own = addresses.split(' ').next().unwrap_or("").into();
                if own.parse().is_ok_and(is_this_pc) {
                    return trouble(
                        "WSL shares the address of this PC. Set networkingMode=NAT in .wslconfig and restart WSL.",
                    );
                }
            } else if line == "ready" {
                for door in [Door::Dock, Door::Deck] {
                    let (own, dock) = (own.clone(), self.dock.clone());
                    tunnels.spawn(async move { keep_tunnel(&own, tunnel, door, &dock).await });
                }
                info!("address for the Stream Deck app: {own}");
                *self.lock() = RelayState { address: own.clone(), trouble: None };
            }
            last = line;
        }
        let reason = if last.is_empty() { "no reason given" } else { &last };
        trouble(format!("The way to the Stream Deck app broke off: {reason}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn utf16(text: &str) -> String {
        readable(&text.encode_utf16().flat_map(u16::to_le_bytes).collect::<Vec<_>>())
    }

    /// Stands in for wsl.exe: the first words of a question and the answer.
    async fn find(wanted: &str, answers: &[(&str, &str)]) -> Result<(String, String), Trouble> {
        find_distro(wanted, async |words: &[&str]| {
            let question = words.join(" ");
            let answer = answers.iter().find(|(start, _)| question.starts_with(start));
            answer.map(|(_, text)| String::from(*text)).ok_or_else(|| trouble("code 1"))
        })
        .await
    }

    #[tokio::test]
    async fn finds_a_system_that_starts() {
        let names = utf16("docker-desktop\r\nDebian\r\nUbuntu\r\n");
        let found = find("", &[("--list", &names), ("-d Ubuntu", "x86_64")]).await;
        assert_eq!(found, Ok(("Ubuntu".into(), "x86_64".into())));
        assert_eq!(find("Mine", &[("-d Mine", "aarch64")]).await, Ok(("Mine".into(), "aarch64".into())));
        assert_eq!(find("Mine", &[]).await, Err(trouble("code 1")));
    }

    #[tokio::test]
    async fn says_when_installing_wsl_helps() {
        let only_broken = utf16("docker-desktop\r\nDebian\r\n");
        for answers in [&[][..], &[("--list", "")], &[("--list", only_broken.as_str())]] {
            assert!(find("", answers).await.unwrap_err().missing, "{answers:?}");
        }
    }

    #[test]
    fn paths_and_addresses() {
        assert_eq!(linux_path(Path::new(r"C:\Program Files\HubMods\relay")), "/mnt/c/Program Files/HubMods/relay");
        assert!(program("riscv64").unwrap_err().text.contains("riscv64"));
        assert!(!is_this_pc(Ipv4Addr::new(192, 0, 2, 1)));
        if let IpAddrText(Some(own)) = own_address() {
            assert!(is_this_pc(own));
        }
    }

    struct IpAddrText(Option<Ipv4Addr>);

    /// An address this PC has on its network, if it is on one.
    fn own_address() -> IpAddrText {
        match crate::keeper::address_towards("192.0.2.1") {
            std::net::IpAddr::V4(own) if !own.is_loopback() => IpAddrText(Some(own)),
            _ => IpAddrText(None),
        }
    }
}
