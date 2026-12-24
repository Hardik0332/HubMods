//! Passes the page of PhoneBox on to a screen that draws the panel itself.
//!
//! PhoneBox trusts everything that comes from this PC, so what is passed on has to be chosen here.
//! A screen gets what PhoneBox itself lets a browser on another device have, and nothing else: no
//! settings, no terminal, no mouse or keyboard, no clipboard. Who may ask at all is decided in
//! page.rs.

use std::io::{Error, ErrorKind, Write};
use std::net::Ipv4Addr;
use std::time::Duration;

use axum::body::{Body, Bytes, to_bytes};
use axum::extract::Request;
use axum::http::{HeaderMap, HeaderName, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use flate2::Compression;
use flate2::write::GzEncoder;
use futures_util::{StreamExt, stream};
use log::debug;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::time::timeout;
use tokio_util::io::ReaderStream;

/// Where the page asks its questions.
pub const QUESTIONS: &str = "/agent/api/";
pub const FILES: &str = "/panel/";

/// What the page may ask for, with everything below it, and what only by exactly this name. It is
/// the list of PhoneBox 0.13.0 for browsers on other devices (AllowedForBrowser in its
/// BrowserPanel.cs). `allowed` knows the exceptions.
const BELOW: &[&str] = &[
    "apps",
    "approvals",
    "art",
    "batteries",
    "calendar",
    "config",
    "controls/command",
    "controls/obs",
    "controls/plex/action",
    "controls/radio-logo",
    "controls/spotify/action",
    "discord",
    "docker",
    "feeds",
    "ha/states",
    "ha/toggle",
    "media",
    "mqtt/action",
    "obs",
    "photos",
    "procs",
    "quotas",
    "rules/pause",
    "run",
    "shortcuts/icon",
    "sound",
    "state",
    "stream",
    "volume",
    "widget",
    "work",
];
const EXACTLY: &[&str] = &[
    "bambu",
    "bambu/camera",
    "browser/session",
    "camera",
    "computer-time",
    "controls/levels",
    "controls/plex/state",
    "controls/spotify/library",
    "controls/spotify/state",
    "controls/state",
    "font",
    "gitea",
    "github-stars",
    "guba",
    "jellyfin",
    "jellyfin/poster",
    "klipper",
    "llamaswap",
    "lyrics",
    "mail",
    "mqtt/status",
    "octoprint",
    "plugin",
    "slack",
    "slack/refresh",
    "spectrum",
    "steam",
    "steam/avatar",
    "steam/cover",
    "steam/launch",
    "steam/library",
    "stocks",
    "stocks/minutes",
    "trello",
    "trello/open",
    "truenas",
    "wallpaper",
    "websites",
];

/// What PhoneBox hears of a question. Everything else, such as our own cookies, stays here.
const PASSED: [HeaderName; 5] =
    [header::ACCEPT, header::ACCEPT_LANGUAGE, header::CONTENT_TYPE, header::RANGE, header::USER_AGENT];
const ITS_OWN: &str = "x-phonebox-";
/// Only about the way from PhoneBox to here.
const NOT_BACK: [HeaderName; 4] =
    [header::CONNECTION, header::TRANSFER_ENCODING, header::SET_COOKIE, HeaderName::from_static("keep-alive")];

const LARGEST_QUESTION: usize = 1 << 20;
const LARGEST_HEAD: usize = 1 << 16;
const LARGEST_FILE: u64 = 1 << 25;
/// Until an answer begins. Some take PhoneBox seconds, because it asks others itself.
const PATIENCE: Duration = Duration::from_secs(60);
/// Text gets a third as large. More effort would not make it much smaller.
const EFFORT: Compression = Compression::new(3);

pub fn reads(method: &Method) -> bool {
    *method == Method::GET || *method == Method::HEAD
}

/// Whether a screen may have this. `path` is as it was asked for.
pub fn allowed(method: &Method, path: &str) -> bool {
    // PhoneBox reads the path its own way, so nothing in it may lead elsewhere.
    let harmless = |path: &str| {
        !path.contains(|each: char| each.is_control() || ['\\', '%'].contains(&each))
            && path.split('/').all(|part| !["", ".", ".."].contains(&part))
    };
    let Some(path) = decoded(path) else { return false };
    if let Some(file) = path.strip_prefix(FILES) {
        return reads(method) && (file.is_empty() || harmless(file));
    }
    let Some(what) = path.strip_prefix(QUESTIONS).filter(|what| harmless(what)) else { return false };
    let is_below = |name: &str| what.strip_prefix(name).is_some_and(|rest| rest.is_empty() || rest.starts_with('/'));
    if is_below("widget") && what.to_ascii_lowercase().ends_with("/place") {
        return false; // moves a card for good
    }
    // Values that other programs sent may be read. The list of all pets belongs to the settings.
    let read = is_below("push") && reads(method) && what.matches('/').count() < 2;
    read || what.starts_with("pets/") || EXACTLY.contains(&what) || BELOW.iter().any(|name| is_below(name))
}

/// Without the percent signs, or none if it is no text.
fn decoded(path: &str) -> Option<String> {
    let mut bytes = path.bytes();
    let mut plain = Vec::with_capacity(path.len());
    while let Some(byte) = bytes.next() {
        plain.push(match byte {
            b'%' => {
                let two = [bytes.next()?, bytes.next()?];
                u8::from_str_radix(std::str::from_utf8(&two).ok()?, 16).ok()?
            }
            byte => byte,
        });
    }
    String::from_utf8(plain).ok()
}

/// Asks PhoneBox, and hands its answer on while it comes.
pub async fn pass(port: u16, question: Request) -> Response {
    let path = question.uri().path().to_string();
    match timeout(PATIENCE, ask(port, question)).await {
        Ok(Ok(answer)) => answer,
        problem => {
            debug!("PhoneBox does not answer {path}: {problem:?}");
            StatusCode::BAD_GATEWAY.into_response()
        }
    }
}

async fn ask(port: u16, question: Request) -> Result<Response, Error> {
    let (head, body) = question.into_parts();
    let body = to_bytes(body, LARGEST_QUESTION).await.map_err(Error::other)?;
    let path = head.uri.path_and_query().map_or("/", |path| path.as_str());
    // In version 1.0 an answer ends where the connection ends.
    let mut text =
        format!("{} {path} HTTP/1.0\r\nHost: 127.0.0.1:{port}\r\nContent-Length: {}\r\n", head.method, body.len());
    for (name, value) in &head.headers {
        if let Ok(value) = value.to_str()
            && (PASSED.contains(name) || name.as_str().starts_with(ITS_OWN))
        {
            text += &format!("{name}: {value}\r\n");
        }
    }
    let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).await?;
    stream.write_all((text + "\r\n").as_bytes()).await?;
    stream.write_all(&body).await?;

    let wrong = || Error::from(ErrorKind::InvalidData);
    let mut begins = Vec::with_capacity(8192);
    let end = loop {
        if let Some(end) = begins.windows(4).position(|four| four == b"\r\n\r\n") {
            break end;
        }
        if begins.len() > LARGEST_HEAD || stream.read_buf(&mut begins).await? == 0 {
            return Err(wrong());
        }
    };
    let begun = begins.split_off(end + 4);
    let lines = String::from_utf8_lossy(&begins[..end]).into_owned();
    let mut lines = lines.split("\r\n");
    let code = lines.next().and_then(|line| line.split(' ').nth(1)?.parse().ok()).ok_or_else(wrong)?;
    let mut answer = StatusCode::from_u16(code).map_err(|_| wrong())?.into_response();
    for (name, value) in lines.filter_map(|line| line.split_once(':')) {
        if let (Ok(name), Ok(value)) = (name.parse::<HeaderName>(), value.trim().parse::<HeaderValue>())
            && !NOT_BACK.contains(&name)
        {
            answer.headers_mut().append(name, value);
        }
    }
    let has = |headers: &HeaderMap, name: HeaderName, word: &str| {
        headers.get(name).and_then(|value| value.to_str().ok()).is_some_and(|value| value.contains(word))
    };
    // Not of what goes on and on, which is text as well.
    let file = head.uri.path().starts_with(FILES) && has(answer.headers(), header::CONTENT_TYPE, "text/");
    let packs = file || has(answer.headers(), header::CONTENT_TYPE, "json");
    if packs && has(&head.headers, header::ACCEPT_ENCODING, "gzip") && code == 200 && head.method == Method::GET {
        let mut file = begun;
        stream.take(LARGEST_FILE).read_to_end(&mut file).await?;
        let mut packed = GzEncoder::new(Vec::with_capacity(file.len() / 2), EFFORT);
        packed.write_all(&file)?;
        let packed = packed.finish()?;
        answer.headers_mut().insert(header::CONTENT_ENCODING, HeaderValue::from_static("gzip"));
        answer.headers_mut().insert(header::CONTENT_LENGTH, packed.len().into());
        *answer.body_mut() = packed.into();
    } else {
        let begun = stream::once(async { Ok::<_, Error>(Bytes::from(begun)) });
        *answer.body_mut() = Body::from_stream(begun.chain(ReaderStream::new(stream)));
    }
    Ok(answer)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_screen_gets_what_a_panel_needs() {
        for path in [
            "/panel/",
            "/panel/main.js",
            "/panel/widgets/time.js",
            "/panel/fonts/Terminal.woff2",
            "/agent/api/state",
            "/agent/api/config",
            "/agent/api/photos/summer%20at%20the%20sea.jpg",
            "/agent/api/shortcuts/icon",
            "/agent/api/pets/cat/1.png",
            "/agent/api/push",
            "/agent/api/push/door",
            "/agent/api/browser/session",
        ] {
            assert!(allowed(&Method::GET, path), "{path}");
        }
        for path in ["/agent/api/media/next", "/agent/api/run/2", "/agent/api/volume", "/agent/api/discord/mute"] {
            assert!(allowed(&Method::POST, path), "{path}");
        }
    }

    #[test]
    fn a_screen_gets_nothing_else() {
        for path in [
            "/",
            "/panel",
            "/panels/main.js",
            "/api/state",
            "/agent/api/",
            "/agent/api/settings",
            "/agent/api/statement",
            "/agent/api/STATE",
            "/agent/api/console",
            "/agent/api/trackpad",
            "/agent/api/numpad",
            "/agent/api/clipboard",
            "/agent/api/dictate",
            "/agent/api/conversation/process",
            "/agent/api/camera/video",
            "/agent/api/controls/listen",
            "/agent/api/pair/claim",
            "/agent/api/bridge/stream",
            "/agent/api/wake/macs",
            "/agent/api/pets",
            "/agent/api/widget/home/clock/place",
            "/agent/api/widget/home/clock/Place",
            // Other ways to write other places.
            "/agent/api/state/../settings",
            "/agent/api/state/%2e%2e/settings",
            "/agent/api/state%2f..%2fsettings",
            "/agent/api/state/..%5csettings",
            "/agent/api/state/%252e%252e/settings",
            "/agent/api//settings",
            "/agent/api/state/",
            "/agent/api/state/%0d%0aX: y",
            "/agent/api/state/%zz",
            "/agent/api/state/%",
            "/panel/../api/settings",
            "/panel/%2e%2e/api/settings",
        ] {
            assert!(!allowed(&Method::GET, path), "{path}");
        }
        for (method, path) in [
            (Method::POST, "/panel/main.js"),
            (Method::POST, "/agent/api/push/door"),
            (Method::DELETE, "/agent/api/push"),
        ] {
            assert!(!allowed(&method, path), "{method} {path}");
        }
        assert!(!allowed(&Method::GET, "/agent/api/push/door/history"));
    }
}
