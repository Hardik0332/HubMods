//! Announces the dock, so that the Stream Deck app finds it without an address.
//!
//! Real docks announce themselves over multicast DNS (RFC 6762) as "_elg._tcp". This does the
//! same from inside WSL. It cannot be done on the Windows side: the app looks the name up in a
//! way that ignores answers from its own computer. Only this PC hears it, because WSL has a
//! network of its own.

use std::io;
use std::net::{Ipv4Addr, SocketAddr, SocketAddrV4, UdpSocket};
use std::thread;
use std::time::Duration;

use socket2::{Domain, Protocol, Socket, Type};

const GROUP: Ipv4Addr = Ipv4Addr::new(224, 0, 0, 251);
const PORT: u16 = 5353;
const SERVICE: &str = "_elg._tcp.local";
const A: u16 = 1;
const PTR: u16 = 12;
const TXT: u16 = 16;
const AAAA: u16 = 28;
const SRV: u16 = 33;
const ANY: u16 = 255;
/// "Replaces what you knew", for records that only we have.
const ONLY_ONE: u16 = 0x8000;
// Lifetimes the standard recommends.
const MINUTES_2: u32 = 120;
const MINUTES_75: u32 = 4500;

struct Record {
    name: String,
    kind: u16,
    class: u16,
    life: u32,
    content: Vec<u8>,
}

fn encode_name(name: &str) -> Vec<u8> {
    let mut bytes: Vec<u8> = name.split('.').flat_map(|part| [&[part.len() as u8], part.as_bytes()].concat()).collect();
    bytes.push(0);
    bytes
}

/// The name in lower case, and where it ends. None if it is damaged.
fn read_name(data: &[u8], mut at: usize) -> Option<(String, usize)> {
    let (mut parts, mut end) = (Vec::new(), None);
    for _ in 0..64 {
        // A damaged packet can point in circles.
        let size = usize::from(*data.get(at)?);
        if size >= 0xC0 {
            end = end.or(Some(at + 2));
            at = usize::from(number(data, at)? & 0x3FFF);
        } else if size > 0 {
            parts.push(String::from_utf8_lossy(data.get(at + 1..at + 1 + size)?).to_lowercase());
            at += 1 + size;
        } else {
            return Some((parts.join("."), end.unwrap_or(at + 1)));
        }
    }
    None
}

fn number(data: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_be_bytes([*data.get(at)?, *data.get(at + 1)?]))
}

/// The names and types a packet asks for. None if it is an answer or damaged.
fn questions(data: &[u8]) -> Option<Vec<(String, u16)>> {
    if number(data, 2)? & 0x8000 != 0 {
        return None;
    }
    let (mut found, mut at) = (Vec::new(), 12);
    for _ in 0..number(data, 4)? {
        let (name, end) = read_name(data, at)?;
        found.push((name, number(data, end)?));
        number(data, end + 2)?; // the class, which has to be there
        at = end + 4;
    }
    Some(found)
}

pub struct Announcer {
    address: Ipv4Addr,
    records: Vec<Record>,
}

impl Announcer {
    pub fn new(address: Ipv4Addr, port: u16, serial: &str, firmware: &str) -> Self {
        let host = format!("hubmods-{}.local", serial.to_lowercase());
        let name = format!("HubMods.{SERVICE}"); // one word: the app shows only the last one
        // The app ignores docks that leave out the firmware and hardware versions.
        let details =
            [("dt", "215"), ("md", "HubMods"), ("pv", "1.0"), ("sn", serial), ("fw", firmware), ("hwrev", "0200")];
        let text = details.map(|(key, value)| format!("{key}={value}"));
        let text = text.iter().flat_map(|item| [&[item.len() as u8], item.as_bytes()].concat()).collect();
        let place = [&[0; 4][..], &port.to_be_bytes(), &encode_name(&host)].concat();
        let record = |name: &str, kind, class, life, content| Record { name: name.into(), kind, class, life, content };
        let records = vec![
            record(SERVICE, PTR, 1, MINUTES_75, encode_name(&name)),
            record(&name, SRV, 1 | ONLY_ONE, MINUTES_2, place),
            record(&name, TXT, 1 | ONLY_ONE, MINUTES_75, text),
            record(&host, A, 1 | ONLY_ONE, MINUTES_2, address.octets().to_vec()),
            // Windows asks for this as well, and waits seconds if nobody answers.
            record(&host, AAAA, 1 | ONLY_ONE, MINUTES_2, address.to_ipv6_mapped().octets().to_vec()),
        ];
        Self { address, records }
    }

    /// Everything about the dock, or that it is gone.
    fn packet(&self, gone: bool) -> Vec<u8> {
        let mut bytes: Vec<u8> =
            [0, 0x8400, 0, self.records.len() as u16, 0, 0].into_iter().flat_map(u16::to_be_bytes).collect();
        for each in &self.records {
            bytes.extend(encode_name(&each.name));
            bytes.extend(each.kind.to_be_bytes());
            bytes.extend(each.class.to_be_bytes());
            bytes.extend(if gone { 0 } else { each.life }.to_be_bytes());
            bytes.extend((each.content.len() as u16).to_be_bytes());
            bytes.extend(&each.content);
        }
        bytes
    }

    /// Whether a packet asks for something that is ours.
    fn asked(&self, data: &[u8]) -> bool {
        questions(data).unwrap_or_default().iter().any(|(name, kind)| {
            self.records.iter().any(|each| each.name.to_lowercase() == *name && (each.kind == *kind || *kind == ANY))
        })
    }

    fn open(&self) -> io::Result<UdpSocket> {
        let socket = Socket::new(Domain::IPV4, Type::DGRAM, Some(Protocol::UDP))?;
        socket.set_reuse_address(true)?;
        #[cfg(unix)]
        socket.set_reuse_port(true)?; // next to avahi
        socket.bind(&SocketAddr::from((Ipv4Addr::UNSPECIFIED, PORT)).into())?;
        socket.join_multicast_v4(&GROUP, &self.address)?;
        socket.set_multicast_if_v4(&self.address)?;
        socket.set_multicast_ttl_v4(255)?;
        Ok(socket.into())
    }

    /// Announces in the background. Call the result when the dock goes away.
    pub fn start(self) -> io::Result<impl FnOnce()> {
        let (socket, group) = (self.open()?, SocketAddrV4::new(GROUP, PORT));
        let (first, last) = (socket.try_clone()?, socket.try_clone()?);
        let (here, gone) = (self.packet(false), self.packet(true));
        let again = here.clone();
        thread::spawn(move || {
            for pause in [0, 1, 2] {
                thread::sleep(Duration::from_secs(pause)); // packets can get lost
                let _ = first.send_to(&again, group);
            }
        });
        thread::spawn(move || {
            let mut data = [0; 9000];
            loop {
                match socket.recv_from(&mut data) {
                    Ok((length, SocketAddr::V4(sender))) if *sender.ip() != self.address => {
                        if self.asked(&data[..length]) {
                            let _ = socket.send_to(&here, group);
                        }
                    }
                    Ok(_) => {}
                    Err(_) => thread::sleep(Duration::from_millis(100)),
                }
            }
        });
        Ok(move || _ = last.send_to(&gone, group))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SERIAL: &str = "NDTEST456789";
    const NAME: &str = "HubMods._elg._tcp.local";
    const HOST: &str = "hubmods-ndtest456789.local";

    fn announcer() -> Announcer {
        Announcer::new(Ipv4Addr::LOCALHOST, 5343, SERIAL, "1.01.013")
    }

    fn query(asked: &[(&str, u16)]) -> Vec<u8> {
        let mut bytes: Vec<u8> = [0, 0, asked.len() as u16, 0, 0, 0].into_iter().flat_map(u16::to_be_bytes).collect();
        for (name, kind) in asked {
            bytes.extend(encode_name(name));
            bytes.extend([*kind, 1].into_iter().flat_map(u16::to_be_bytes));
        }
        bytes
    }

    #[test]
    fn answers_only_what_is_ours() {
        let loud = HOST.to_uppercase();
        for ours in [(SERVICE, PTR), (NAME, SRV), (NAME, TXT), (HOST, A), (HOST, AAAA), (loud.as_str(), A), (HOST, ANY)]
        {
            assert!(announcer().asked(&query(&[ours])), "{ours:?}");
        }
        assert!(announcer().asked(&query(&[("_googlecast._tcp.local", PTR), (SERVICE, PTR)])));
        for other in [("_googlecast._tcp.local", PTR), (HOST, PTR), ("hub.local", A)] {
            assert!(!announcer().asked(&query(&[other])), "{other:?}");
        }
        assert!(!announcer().asked(&announcer().packet(false))); // an answer is not a question
    }

    #[test]
    fn damaged_packets() {
        let good = query(&[(SERVICE, PTR)]);
        let endless = [&good[..12], &[0xC0, 0x0C, 0, 12, 0, 1]].concat(); // a name that points at itself
        for bad in [&[][..], &[0], &good[..14], &good[..good.len() - 3], &endless] {
            assert!(!announcer().asked(bad), "{bad:?}");
        }
        // A name may point at an earlier one.
        let short = [&query(&[(SERVICE, PTR), (SERVICE, PTR)])[..12 + good.len() - 12], &[0xC0, 0x0C, 0, 12, 0, 1]];
        assert_eq!(questions(&short.concat()).unwrap(), [(SERVICE.into(), PTR), (SERVICE.into(), PTR)]);
    }

    #[test]
    fn says_the_same_as_the_python_version() {
        let hex = |bytes: Vec<u8>| bytes.iter().map(|each| format!("{each:02x}")).collect::<String>();
        assert_eq!(hex(announcer().packet(false)), include_str!("../packet.hex").trim());
    }
}
