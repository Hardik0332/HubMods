//! Live video in a browser, to measure how late and how evenly it is shown: play <port>
//! Then open /?rate=24&way=new&uneven=20 and call `report()`. The pictures are painted, on a
//! screen with 60 a second that is looked at every 7 ms. `uneven` is up to how many
//! milliseconds the network needs.

use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use axum::Router;
use axum::extract::RawQuery;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::response::Html;
use axum::routing::get;
use hubmods::mp4;
use hubmods::picture::Area;
use hubmods::video::Encoder;

const SIZE: (u32, u32) = (1024, 600);
const LOOK: f64 = 0.007;

const PAGE: &str = r#"<!DOCTYPE html><body style="margin:0;background:#123;color:#fff"><video id=v muted playsinline></video><script>
const v = document.getElementById('v'), query = new URLSearchParams(location.search), way = query.get('way'), uneven = +query.get('uneven');
const socket = new WebSocket(`ws://${location.host}/ws${location.search}`); socket.binaryType = 'arraybuffer';
let buffer, parts = [], painted = new Map(), late = [], source, newest = 0, last = 0, margins = [], stalls = 0, shown = 0, speeds = 0, coming = [];
v.onwaiting = () => { stalls++; };
function next() { if (buffer && !buffer.updating && parts.length) buffer.appendBuffer(parts.shift()); }
socket.onmessage = ({ data }) => {
  if (typeof data === 'string') {
    source = new MediaSource(); v.src = URL.createObjectURL(source);
    source.onsourceopen = () => { buffer = source.addSourceBuffer(data); buffer.onupdateend = () => { if (way !== 'new') old(); next(); }; next(); v.play(); };
    v.requestVideoFrameCallback(function seen(now, about) {
      shown++; const at = Math.round(about.mediaTime * 90000); let best; for (const [t, p] of painted) if (Math.abs(t - at) < 200) best = p;
      if (best) late.push(performance.timeOrigin + about.expectedDisplayTime - best); v.requestVideoFrameCallback(seen);
    });
    return;
  }
  last = Math.max(last, performance.now() + Math.random() * uneven); coming.push(data); setTimeout(() => take(coming.shift()), last - performance.now()); // never in another order
};
function take(data) {
  const head = new DataView(data), time = head.getUint32(0);
  if (time !== 0xFFFFFFFF) { painted.set(time, head.getFloat64(4)); if (painted.size > 200) painted.delete(painted.keys().next().value); if (way === 'new') steer(time / 90000); }
  parts.push(new Uint8Array(data, 12)); next();
}
function old() {
  if (!v.buffered.length) return; const behind = v.buffered.end(v.buffered.length - 1) - v.currentTime;
  if (behind > 0.4) v.currentTime = v.buffered.end(v.buffered.length - 1) - 0.02; const speed = behind > 0.07 ? 1.1 : 1; if (speed !== v.playbackRate) { speeds++; v.playbackRate = speed; }
}
window.spare = 0.02; window.span = 1000;
// How long before its time does the latest of the last pictures arrive?
function steer(time) {
  const now = performance.now(); margins.push([now, time - v.currentTime]); while (margins[0][0] < now - span) margins.shift();
  if (v.readyState < 3 || margins.length < 5) return; const least = Math.min(...margins.map((m) => m[1])) - spare;
  let speed = v.playbackRate; if (Math.abs(least) < 0.004) speed = 1; else if (least > 0.2) speed = 2; else if (least > 0.012) speed = 1.03; else if (least < -0.012) speed = 0.97;
  if (speed !== v.playbackRate) { speeds++; v.playbackRate = speed; }
}
window.report = () => { if (!late.length) return `nothing: ${document.visibilityState}, ready ${v.readyState}, shown ${shown}`; const s = [...late].sort((a, b) => a - b), at = (part) => s[s.length * part | 0].toFixed(0), q = v.getVideoPlaybackQuality();
  const text = `shown ${shown}, late ${at(.5)} ms, 5-95 %: ${at(.05)}-${at(.95)}, worst ${at(.999)}, dropped ${q.droppedVideoFrames}/${q.totalVideoFrames}, stalls ${stalls}, speeds ${speeds}`; late.length = 0; shown = stalls = speeds = 0; return text; };
</script>"#;

/// On a thread of its own, because the encoder has to stay on one.
fn film(rate: f64, exact: bool, out: &tokio::sync::mpsc::UnboundedSender<Message>) {
    let mut encoder = Encoder::new(SIZE, 75).unwrap();
    let mut pixels = vec![0_u8; (SIZE.0 * SIZE.1 * 4) as usize];
    let (begin, begin_clock) = (Instant::now(), SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs_f64());
    let (mut time, mut last, mut last_change) = (0_u64, 0.0_f64, 0.0_f64);
    for number in 0_u32.. {
        // When it is on the screen, and when a look finds it.
        let change = (f64::from(number) / rate * 60.0 - 0.001).ceil() / 60.0;
        let found = (change / LOOK).ceil() * LOOK;
        std::thread::sleep((begin + Duration::from_secs_f64(found)).saturating_duration_since(Instant::now()));
        let shift = number * 5;
        for (at, pixel) in pixels.as_chunks_mut::<4>().0.iter_mut().enumerate() {
            let (x, y) = (at as u32 % SIZE.0 + shift, at as u32 / SIZE.0);
            *pixel = [(x ^ y) as u8, (x * 2 + y) as u8, ((x / 40 + y / 40) % 2 * 200) as u8, 0];
        }
        let picture = encoder.encode(&pixels, SIZE.0, Area::whole(SIZE), false).unwrap().remove(0);
        let send = |time: u32, data: &[u8]| {
            let painted = (begin_clock + change) * 1000.0;
            out.send(Message::binary([&time.to_be_bytes()[..], &painted.to_be_bytes(), data].concat())).is_ok()
        };
        if number == 0 {
            let (start, name) = mp4::start(&picture, SIZE).unwrap();
            let _ = out.send(Message::text(name));
            send(u32::MAX, &start);
        }
        let now = begin.elapsed().as_secs_f64();
        let length = if exact {
            time += ((change - last_change).min(0.1) * 90_000.0) as u64;
            9000 // longer than until the next one, so that the player does not stop
        } else {
            ((now - last) * 90_000.0).clamp(630.0, 4500.0) as u32
        };
        (last, last_change) = (now, change);
        if !send(time as u32, &mp4::piece(&picture, number + 1, time, length)) {
            return;
        }
        if !exact {
            time += u64::from(length);
        }
    }
}

async fn stream(mut socket: WebSocket, rate: f64, exact: bool) {
    let (out, mut waiting) = tokio::sync::mpsc::unbounded_channel();
    std::thread::spawn(move || {
        unsafe { windows::Win32::Media::timeBeginPeriod(1) };
        film(rate, exact, &out);
    });
    while let Some(message) = waiting.recv().await {
        if socket.send(message).await.is_err() {
            return;
        }
    }
}

fn word<'a>(query: &'a Option<String>, name: &str) -> Option<&'a str> {
    query.as_deref()?.split('&').filter_map(|each| each.split_once('=')).find(|each| each.0 == name).map(|each| each.1)
}

#[tokio::main]
async fn main() {
    let port = std::env::args().nth(1).and_then(|word| word.parse().ok()).expect("a port");
    let router = Router::new().route("/", get(|| async { Html(PAGE) })).route(
        "/ws",
        get(|RawQuery(query): RawQuery, upgrade: WebSocketUpgrade| async move {
            let rate = word(&query, "rate").and_then(|rate| rate.parse().ok()).unwrap_or(30.0);
            let exact = word(&query, "way") == Some("new");
            upgrade.on_upgrade(move |socket| stream(socket, rate, exact))
        }),
    );
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", port)).await.unwrap();
    let _ = tokio::time::timeout(Duration::from_secs(150), async { axum::serve(listener, router).await }).await;
}
