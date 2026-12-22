//! Lets the Elgato app reach HubMods at the address of WSL.
//!
//! Stream Deck 7.6.1 and later refuses a network dock at an address of its own computer. WSL
//! has an address of its own, so the app connects here instead.
//!
//! Windows Firewall normally blocks connections from WSL to Windows. HubMods therefore keeps a
//! spare connection to the tunnel port open for each door, and an app connection is joined to
//! one of those.
//!
//! Only the Windows side of WSL may connect. Stops when its input closes, so it never outlives
//! HubMods.
//!
//! usage: relay <dock port> <deck port> <tunnel port> <dock serial> <dock firmware>
//! Says "address <of WSL> <of Windows>" and then "ready".

mod mdns;

use std::collections::VecDeque;
use std::io::{self, Read, Write, stdin};
use std::net::{IpAddr, Ipv4Addr, Shutdown, TcpListener, TcpStream, UdpSocket};
use std::process::exit;
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::{Duration, Instant};

const PATIENCE: Duration = Duration::from_secs(5);

fn say(text: &str) {
    let mut out = io::stdout().lock();
    let _ = writeln!(out, "{text}").and_then(|()| out.flush()); // nobody may be listening any more
}

/// Spare connections from HubMods, for one door.
#[derive(Default)]
struct Spare {
    waiting: Mutex<VecDeque<TcpStream>>,
    more: Condvar,
}

impl Spare {
    fn put(&self, stream: TcpStream) {
        self.waiting.lock().unwrap().push_back(stream);
        self.more.notify_one();
    }

    /// One that is still open.
    fn take(&self) -> Option<TcpStream> {
        let end = Instant::now() + PATIENCE;
        let mut waiting = self.waiting.lock().unwrap();
        loop {
            while let Some(stream) = waiting.pop_front() {
                if is_open(&stream) {
                    return Some(stream);
                }
            }
            let left = end.checked_duration_since(Instant::now())?;
            waiting = self.more.wait_timeout(waiting, left).unwrap().0;
        }
    }
}

/// HubMods says nothing on a spare connection, so there is something to read only at its end.
fn is_open(stream: &TcpStream) -> bool {
    let quiet = stream.set_nonblocking(true).and_then(|()| stream.peek(&mut [0]));
    let open = matches!(quiet, Err(error) if error.kind() == io::ErrorKind::WouldBlock);
    open && stream.set_nonblocking(false).is_ok()
}

/// Accepts for ever, and only from Windows. Each connection gets a thread.
fn listen(port: u16, windows: Ipv4Addr, act: impl Fn(TcpStream) + Send + Sync + 'static) -> io::Result<()> {
    let listener = TcpListener::bind((Ipv4Addr::UNSPECIFIED, port))?;
    let act = Arc::new(act);
    thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(stream) = stream else {
                thread::sleep(Duration::from_millis(100)); // out of something: do not spin
                continue;
            };
            if stream.peer_addr().is_ok_and(|peer| peer.ip() == IpAddr::V4(windows)) {
                let act = act.clone();
                let _ = stream.set_nodelay(true);
                thread::spawn(move || act(stream));
            }
        }
    });
    Ok(())
}

/// Joins two connections until one of them ends.
fn join(first: TcpStream, second: TcpStream) -> io::Result<()> {
    let (mut from, mut to) = (first.try_clone()?, second.try_clone()?);
    let back = thread::spawn(move || {
        pipe(&mut from, &mut to);
        let _ = from.shutdown(Shutdown::Both);
        let _ = to.shutdown(Shutdown::Both);
    });
    let (mut from, mut to) = (second, first);
    pipe(&mut from, &mut to);
    let _ = from.shutdown(Shutdown::Both);
    let _ = to.shutdown(Shutdown::Both);
    let _ = back.join();
    Ok(())
}

fn pipe(from: &mut TcpStream, to: &mut TcpStream) {
    let mut data = vec![0; 64 * 1024];
    while let Ok(length) = from.read(&mut data) {
        if length == 0 || to.write_all(&data[..length]).is_err() {
            break;
        }
    }
}

/// The address of Windows: where everything goes that is not for WSL itself.
fn gateway(routes: &str) -> Option<Ipv4Addr> {
    routes.lines().skip(1).find_map(|line| {
        let fields: Vec<&str> = line.split_whitespace().collect();
        let (target, gateway) = (fields.get(1)?, fields.get(2)?);
        let number = u32::from_str_radix(gateway, 16).ok()?;
        (*target == "00000000" && number != 0).then(|| Ipv4Addr::from(number.to_le_bytes()))
    })
}

/// The own address towards another one. Sends nothing.
fn address_towards(other: Ipv4Addr) -> io::Result<Ipv4Addr> {
    let probe = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0))?;
    probe.connect((other, 9))?;
    match probe.local_addr()?.ip() {
        IpAddr::V4(address) => Ok(address),
        IpAddr::V6(_) => Err(io::ErrorKind::AddrNotAvailable.into()),
    }
}

fn run(ports: [u16; 3], serial: &str, firmware: &str) -> io::Result<()> {
    let [dock, deck, tunnel] = ports;
    let routes = std::fs::read_to_string("/proc/net/route")?;
    let no_network = || io::Error::other("WSL has no network connection");
    let windows = gateway(&routes).ok_or_else(no_network)?;
    let own = address_towards(windows)?;
    say(&format!("address {own} {windows}"));

    let spare: Arc<[Spare; 2]> = Arc::default();
    let doors = spare.clone();
    listen(tunnel, windows, move |mut stream| {
        let mut door = [0];
        let _ = stream.set_read_timeout(Some(PATIENCE));
        if stream.read_exact(&mut door).is_ok() && stream.set_read_timeout(None).is_ok() {
            match door {
                [b'1'] => doors[0].put(stream),
                [b'2'] => doors[1].put(stream),
                _ => {}
            }
        }
    })?;
    for (door, (name, port)) in [("dock", dock), ("deck", deck)].into_iter().enumerate() {
        let spare = spare.clone();
        listen(port, windows, move |app| {
            let Some(mut far) = spare[door].take() else {
                say(&format!("{name}: HubMods is not there"));
                return;
            };
            // Tells HubMods that this connection is now in use.
            if far.write_all(b"!").is_ok() {
                let _ = join(app, far);
            }
        })?;
    }
    say("ready");
    // Without a serial number, as in tests next to another HubMods, it stays silent.
    let leave = (serial != "-").then(|| mdns::Announcer::new(own, dock, serial, firmware).start());
    if let Some(Err(error)) = &leave {
        say(&format!("cannot announce the deck: {error}")); // adding it by its address still works
    }
    let _ = io::copy(&mut stdin().lock(), &mut io::sink());
    if let Some(Ok(leave)) = leave {
        leave();
    }
    Ok(())
}

fn main() {
    let words: Vec<String> = std::env::args().skip(1).collect();
    let [dock, deck, tunnel, serial, firmware] = &words[..] else {
        say("usage: relay <dock port> <deck port> <tunnel port> <dock serial> <dock firmware>");
        exit(2);
    };
    let ports = [dock, deck, tunnel].map(|port| port.parse().unwrap_or(0));
    if let Err(error) = run(ports, serial, firmware) {
        say(&error.to_string());
        exit(1);
    }
    exit(0); // without waiting for connections that are still open
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_windows_in_the_routes() {
        let routes = "Iface\tDestination\tGateway \tFlags\n\
            eth0\t0040AC1F\t00000000\t0001\t0\t0\t0\t00F0FFFF\n\
            eth0\t00000000\t014012AC\t0003\t0\t0\t0\t00000000\n";
        assert_eq!(gateway(routes), Some(Ipv4Addr::new(172, 18, 64, 1)));
        assert_eq!(gateway("Iface\tDestination\tGateway\n"), None);
    }

    #[test]
    fn hands_out_only_connections_that_are_open() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let connect = || {
            let ours = TcpStream::connect(listener.local_addr().unwrap()).unwrap();
            (ours, listener.accept().unwrap().0)
        };
        let ((dead, dead_end), (mut alive, alive_end), spare) = (connect(), connect(), Spare::default());
        drop(dead);
        thread::sleep(Duration::from_millis(50));
        spare.put(dead_end);
        spare.put(alive_end);
        let mut taken = spare.take().unwrap();
        taken.write_all(b"!").unwrap();
        let mut heard = [0];
        alive.read_exact(&mut heard).unwrap();
        assert_eq!(heard, *b"!");
    }
}
