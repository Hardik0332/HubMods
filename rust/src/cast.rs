//! Speaks Google Cast with one Hub: which app it shows, opening our page, closing it.
//!
//! The Hub closes the page when the program that opened it disconnects, so the connection is
//! held, and made again when it breaks. Messages are small protobuf records with JSON inside.

use std::collections::BTreeSet;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use log::{info, warn};
use serde_json::{Map, Value, json};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::mpsc::{UnboundedReceiver, UnboundedSender, unbounded_channel};
use tokio::time::{interval, sleep, timeout};
use tokio_util::sync::{CancellationToken, DropGuard};

/// The app that shows any web page. HubMods needs no app of its own.
pub const DASHCAST: &str = "84912283";

const PORT: u16 = 8009;
const ME: &str = "sender-0";
const HUB: &str = "receiver-0";
const CONNECTION: &str = "urn:x-cast:com.google.cast.tp.connection";
const HEARTBEAT: &str = "urn:x-cast:com.google.cast.tp.heartbeat";
const RECEIVER: &str = "urn:x-cast:com.google.cast.receiver";
const LOAD: &str = "urn:x-cast:com.madmod.dashcast";

const PATIENCE: Duration = Duration::from_secs(10);
const PING: Duration = Duration::from_secs(5);
const SILENCE: Duration = Duration::from_secs(20);
const RETRY: Duration = Duration::from_secs(5);
const LARGEST: usize = 64 * 1024;

// ---- the record around each message

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Record {
    pub from: String,
    pub to: String,
    pub space: String,
    pub text: String,
}

impl Record {
    /// With its length in front.
    pub fn encode(&self) -> Vec<u8> {
        let mut body = vec![0x08, 0]; // field 1: version 0
        for (field, text) in [(2, &self.from), (3, &self.to), (4, &self.space)] {
            put_text(&mut body, field, text);
        }
        body.extend([0x28, 0]); // field 5: the payload is text
        put_text(&mut body, 6, &self.text);
        [&(body.len() as u32).to_be_bytes()[..], &body].concat()
    }

    /// Without the length. None if it is damaged; other fields are skipped.
    pub fn decode(mut body: &[u8]) -> Option<Self> {
        let mut texts: [String; 4] = Default::default();
        while !body.is_empty() {
            let key = number(&mut body)?;
            match key & 7 {
                0 => _ = number(&mut body)?,
                2 => {
                    let length = usize::try_from(number(&mut body)?).ok()?;
                    let (value, rest) = body.split_at_checked(length)?;
                    body = rest;
                    let place = match key >> 3 {
                        2 => 0,
                        3 => 1,
                        4 => 2,
                        6 => 3,
                        _ => continue,
                    };
                    texts[place] = String::from_utf8_lossy(value).into_owned();
                }
                _ => return None,
            }
        }
        let [from, to, space, text] = texts;
        Some(Self { from, to, space, text })
    }
}

fn put_text(into: &mut Vec<u8>, field: u8, text: &str) {
    into.push(field << 3 | 2);
    let mut length = text.len();
    while length >= 0x80 {
        into.push(length as u8 | 0x80);
        length >>= 7;
    }
    into.push(length as u8);
    into.extend(text.as_bytes());
}

fn number(from: &mut &[u8]) -> Option<u64> {
    let mut value = 0;
    for shift in (0..64).step_by(7) {
        let (&byte, rest) = from.split_first()?;
        *from = rest;
        value |= u64::from(byte & 0x7F) << shift;
        if byte < 0x80 {
            return Some(value);
        }
    }
    None
}

// ---- the Hub

/// What the Hub shows, while there is a connection.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Showing {
    /// The id of the app, if there is one.
    pub app: Option<String>,
    pub name: String,
    /// What the app itself wants in messages to it.
    pub session: String,
    pub transport: String,
}

enum Order {
    Open(String),
    Close,
}

/// A held connection to one Hub. It ends when this is dropped.
pub struct Hub {
    host: String,
    showing: Arc<Mutex<Option<Showing>>>,
    orders: UnboundedSender<Order>,
    _end: DropGuard,
}

impl Hub {
    /// Connects in the background and keeps trying. Needs a running tokio.
    pub fn new(host: &str) -> Self {
        Self::with(host, PORT, true, RETRY)
    }

    /// `safe` is false only for tests, which play a Hub that does not encrypt.
    pub fn with(host: &str, port: u16, safe: bool, retry: Duration) -> Self {
        let (orders, mut waiting) = unbounded_channel();
        let (showing, end) = (Arc::new(Mutex::new(None)), CancellationToken::new());
        let (address, seen, ended) = ((String::from(host), port), showing.clone(), end.clone());
        tokio::spawn(async move {
            let mut said = String::new();
            loop {
                let talk = async {
                    let stream = connect(&address.0, address.1, safe).await?;
                    said.clear();
                    Talk::new(stream, &seen).run(&mut waiting).await
                };
                let error = tokio::select! {
                    result = talk => result.err().unwrap_or_else(|| "it hung up".into()),
                    () = ended.cancelled() => break,
                };
                *seen.lock().unwrap_or_else(|broken| broken.into_inner()) = None;
                if said != error {
                    info!("no connection to the Hub at {}: {error}", address.0); // once, not every few seconds
                    said = error;
                }
                while waiting.try_recv().is_ok() {} // what was ordered then may be wrong later
                tokio::select! {
                    () = sleep(retry) => {}
                    () = ended.cancelled() => break,
                }
            }
        });
        Self { host: host.into(), showing, orders, _end: end.drop_guard() }
    }

    pub fn host(&self) -> &str {
        &self.host
    }

    /// Nothing while there is no connection.
    pub fn showing(&self) -> Option<Showing> {
        self.showing.lock().unwrap_or_else(|broken| broken.into_inner()).clone()
    }

    pub fn open(&self, url: &str) {
        let _ = self.orders.send(Order::Open(url.into()));
    }

    pub fn close(&self) {
        let _ = self.orders.send(Order::Close);
    }
}

trait Stream: AsyncRead + AsyncWrite + Send + Unpin {}
impl<T: AsyncRead + AsyncWrite + Send + Unpin> Stream for T {}

/// Every Hub has a certificate of its own that nobody can check, so none is asked for.
async fn connect(host: &str, port: u16, safe: bool) -> Result<Box<dyn Stream>, String> {
    let dial = async {
        let stream = TcpStream::connect((host, port)).await.map_err(|error| error.to_string())?;
        let _ = stream.set_nodelay(true);
        if !safe {
            return Ok(Box::new(stream) as Box<dyn Stream>);
        }
        let connector = native_tls::TlsConnector::builder()
            .danger_accept_invalid_certs(true)
            .danger_accept_invalid_hostnames(true)
            .build()
            .map_err(|error| error.to_string())?;
        let stream = tokio_native_tls::TlsConnector::from(connector).connect(host, stream).await;
        Ok(Box::new(stream.map_err(|error| error.to_string())?) as Box<dyn Stream>)
    };
    timeout(PATIENCE, dial).await.unwrap_or_else(|_| Err("no answer".into()))
}

/// One connection.
struct Talk<'a> {
    stream: Box<dyn Stream>,
    seen: &'a Mutex<Option<Showing>>,
    showing: Showing,
    asked: u32,
    /// Whom we have greeted. The Hub ignores messages from strangers.
    greeted: BTreeSet<String>,
    /// The page to load once the app has started: its address, the number of the question,
    /// and whether to ask again if the Hub changes its mind.
    loading: Option<(String, u32, bool)>,
}

impl<'a> Talk<'a> {
    fn new(stream: Box<dyn Stream>, seen: &'a Mutex<Option<Showing>>) -> Self {
        Self { stream, seen, showing: Showing::default(), asked: 0, greeted: BTreeSet::new(), loading: None }
    }

    /// Until the connection breaks.
    async fn run(mut self, orders: &mut UnboundedReceiver<Order>) -> Result<(), String> {
        self.ask(json!({"type": "GET_STATUS"})).await?;
        let (mut beat, mut heard) = (interval(PING), Instant::now());
        let (mut buffer, mut part) = (Vec::new(), vec![0; 8192]);
        loop {
            tokio::select! {
                read = self.stream.read(&mut part) => {
                    let length = read.map_err(|error| error.to_string())?;
                    if length == 0 {
                        return Ok(());
                    }
                    heard = Instant::now();
                    buffer.extend_from_slice(&part[..length]);
                    while let Some(head) = buffer.first_chunk::<4>() {
                        let length = u32::from_be_bytes(*head) as usize;
                        if length > LARGEST {
                            return Err("it sent something that is no Cast message".into());
                        }
                        let Some(body) = buffer.get(4..4 + length) else { break };
                        let record = Record::decode(body);
                        buffer.drain(..4 + length);
                        if let Some(record) = record {
                            self.receive(record).await?;
                        }
                    }
                }
                Some(order) = orders.recv() => self.follow(order).await?,
                _ = beat.tick() => {
                    if heard.elapsed() > SILENCE {
                        return Err("it fell silent".into());
                    }
                    self.send(HUB, HEARTBEAT, &json!({"type": "PING"})).await?;
                }
            }
        }
    }

    async fn follow(&mut self, order: Order) -> Result<(), String> {
        match order {
            Order::Open(url) if self.showing.app.as_deref() == Some(DASHCAST) => self.load(&url).await,
            Order::Open(url) => self.launch(url, true).await,
            Order::Close => {
                self.loading = None;
                let session = self.showing.session.clone();
                self.ask(json!({"type": "STOP", "sessionId": session})).await.map(|_| ())
            }
        }
    }

    async fn launch(&mut self, url: String, again: bool) -> Result<(), String> {
        let number = self.ask(json!({"type": "LAUNCH", "appId": DASHCAST})).await?;
        self.loading = Some((url, number, again));
        Ok(())
    }

    async fn load(&mut self, url: &str) -> Result<(), String> {
        let (transport, session) = (self.showing.transport.clone(), self.showing.session.clone());
        self.asked += 1;
        // force: the page replaces the DashCast page instead of sitting in a frame.
        let message = json!({
            "url": url, "force": true, "reload": false, "reload_time": 0,
            "requestId": self.asked, "sessionId": session,
        });
        self.send(&transport, LOAD, &message).await
    }

    async fn receive(&mut self, record: Record) -> Result<(), String> {
        let message: Map<String, Value> = serde_json::from_str(&record.text).unwrap_or_default();
        let answers = message.get("requestId").and_then(Value::as_u64);
        match (record.space.as_str(), message.get("type").and_then(Value::as_str).unwrap_or("")) {
            (HEARTBEAT, "PING") => return self.send(&record.from, HEARTBEAT, &json!({"type": "PONG"})).await,
            (CONNECTION, "CLOSE") => {
                self.greeted.remove(&record.from);
                if record.from == HUB {
                    return Err("it closed the connection".into());
                }
            }
            (RECEIVER, "RECEIVER_STATUS") => {
                self.see(message.get("status").unwrap_or(&Value::Null));
                let ready = self.showing.app.as_deref() == Some(DASHCAST);
                let ours = self.loading.as_ref().is_some_and(|(_, number, _)| answers == Some(u64::from(*number)));
                if ours && let Some((url, ..)) = self.loading.take_if(|_| ready) {
                    self.load(&url).await?;
                }
            }
            (RECEIVER, "LAUNCH_ERROR") => {
                let reason = message.get("reason").and_then(Value::as_str).unwrap_or("no reason given");
                match self.loading.take() {
                    Some((url, _, true)) if reason == "CANCELLED" => self.launch(url, false).await?,
                    _ => warn!("the Hub did not open the page: {reason}"),
                }
            }
            _ => {}
        }
        Ok(())
    }

    fn see(&mut self, status: &Value) {
        let app = &status["applications"][0];
        let text = |name: &str| String::from(app[name].as_str().unwrap_or(""));
        self.showing = Showing {
            app: app["appId"].as_str().map(String::from),
            name: text("displayName"),
            session: text("sessionId"),
            transport: text("transportId"),
        };
        *self.seen.lock().unwrap_or_else(|broken| broken.into_inner()) = Some(self.showing.clone());
    }

    /// Asks the Hub itself. Returns the number its answer will carry.
    async fn ask(&mut self, mut message: Value) -> Result<u32, String> {
        self.asked += 1;
        message["requestId"] = self.asked.into();
        self.send(HUB, RECEIVER, &message).await?;
        Ok(self.asked)
    }

    async fn send(&mut self, to: &str, space: &str, message: &Value) -> Result<(), String> {
        if self.greeted.insert(to.into()) {
            let hello = json!({"type": "CONNECT", "origin": {}, "userAgent": "HubMods"});
            self.write(to, CONNECTION, &hello).await?;
        }
        self.write(to, space, message).await
    }

    async fn write(&mut self, to: &str, space: &str, message: &Value) -> Result<(), String> {
        let record = Record { from: ME.into(), to: to.into(), space: space.into(), text: message.to_string() };
        let write = async {
            self.stream.write_all(&record.encode()).await?;
            self.stream.flush().await
        };
        let written = timeout(PATIENCE, write).await.map_err(|_| "it takes no messages")?;
        written.map_err(|error| error.to_string())
    }
}

// ---- which device it is

/// The id the device at this address gives itself, or nothing if it does not say.
pub async fn identify(host: &str) -> Option<String> {
    about(host, "device_info,name", id_in).await
}

/// For how many seconds the device has been on. If it had too much to do, it would start anew.
pub async fn uptime(host: &str) -> Option<f64> {
    about(host, "uptime", |answer| said(answer)?["uptime"].as_f64()).await
}

/// Asks the device about itself. `read` gets what came so far, until it finds something.
async fn about<T>(host: &str, what: &str, read: impl Fn(&str) -> Option<T>) -> Option<T> {
    for (port, safe) in [(8443, true), (8008, false)] {
        let answer = async {
            let mut stream = connect(host, port, safe).await.ok()?;
            let question =
                format!("GET /setup/eureka_info?params={what} HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n");
            stream.write_all(question.as_bytes()).await.ok()?;
            stream.flush().await.ok()?;
            // Not every device hangs up afterwards, so read only until the answer is complete.
            let (mut answer, mut part) = (Vec::new(), [0; 4096]);
            while answer.len() < LARGEST {
                let length = stream.read(&mut part).await.ok().filter(|length| *length > 0)?;
                answer.extend_from_slice(&part[..length]);
                if let Some(found) = read(&String::from_utf8_lossy(&answer)) {
                    return Some(found);
                }
            }
            None
        };
        if let Ok(Some(found)) = timeout(Duration::from_secs(3), answer).await {
            return Some(found);
        }
    }
    None
}

/// The answer, once all of it is there.
fn said(answer: &str) -> Option<Value> {
    let body = &answer[answer.find("\r\n\r\n")? + 4..];
    serde_json::from_str(body.get(body.find('{')?..=body.rfind('}')?)?).ok()
}

fn id_in(answer: &str) -> Option<String> {
    let about = said(answer)?;
    let id = about["device_info"]["ssdp_udn"].as_str().or(about["ssdp_udn"].as_str())?;
    tidy_id(id)
}

/// The usual way to write an id: small letters, with lines between the groups.
pub fn tidy_id(id: &str) -> Option<String> {
    let digits: String = id.chars().filter(|each| *each != '-').map(|each| each.to_ascii_lowercase()).collect();
    if digits.len() != 32 || !digits.bytes().all(|each| each.is_ascii_hexdigit()) {
        return None;
    }
    let part = |from: usize, to: usize| &digits[from..to];
    Some([part(0, 8), part(8, 12), part(12, 16), part(16, 20), part(20, 32)].join("-"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn records_are_the_ones_google_describes() {
        let record = Record { from: "a".into(), to: "bc".into(), space: "n".into(), text: "x".repeat(200) };
        let bytes = record.encode();
        let start = [0, 0, 0, 217, 8, 0, 0x12, 1, b'a', 0x1A, 2, b'b', b'c', 0x22, 1, b'n', 0x28, 0, 0x32, 0xC8, 1];
        assert_eq!((&bytes[..21], bytes.len()), (&start[..], 221));
        assert_eq!(Record::decode(&bytes[4..]), Some(record.clone()));
        // Newer fields are skipped: a number and some bytes.
        let newer = [&bytes[4..], &[0x40, 0x96, 1, 0x4A, 2, 9, 9]].concat();
        assert_eq!(Record::decode(&newer), Some(record));
        assert_eq!(Record::decode(&bytes[4..100]), None);
        assert_eq!(Record::decode(&[0xFF; 20]), None);
    }

    #[test]
    fn reads_the_id_of_a_device() {
        let id = "3083479e-0000-4000-8000-00000000000a";
        let plain = "HTTP/1.0 200 OK\r\nA: b\r\n\r\n{\"device_info\": {\"ssdp_udn\": \"3083479E-0000-4000-8000-00000000000A\"}}";
        assert_eq!(id_in(plain).as_deref(), Some(id));
        let in_parts =
            "HTTP/1.1 200 OK\r\n\r\n3a\r\n{\"ssdp_udn\": \"3083479e000040008000 00000000000a\"}\r\n0\r\n\r\n"
                .replace(' ', "");
        let in_parts = in_parts.replace("HTTP/1.1200OK", "HTTP/1.1 200 OK");
        assert_eq!(id_in(&in_parts).as_deref(), Some(id));
        assert_eq!(id_in("HTTP/1.0 404 Not Found\r\n\r\n"), None);
        assert_eq!(tidy_id("mine"), None);
    }
}
