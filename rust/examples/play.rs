//! Live video in a browser, to measure how long it takes until a picture is shown: play <port> [pictures a second]
//! The pictures are painted.

use std::time::{Duration, Instant};

use axum::Router;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::response::Html;
use axum::routing::get;
use hubmods::mp4;
use hubmods::picture::Area;
use hubmods::video::Encoder;

const SIZE: (u32, u32) = (1024, 600);

const PAGE: &str = r#"<!DOCTYPE html><body style="margin:0;background:#123;color:#fff;font:16px sans-serif"><video id=v muted playsinline></video><pre id=o></pre><script>
const v = document.getElementById('v'), arrived = new Map(), waits = [], lags = []; let shown = 0, buffer, parts = [], source;
const socket = new WebSocket(`ws://${location.host}/ws`); socket.binaryType = 'arraybuffer';
function next() { if (buffer && !buffer.updating && parts.length) buffer.appendBuffer(parts.shift()); }
socket.onmessage = ({ data }) => {
  if (typeof data === 'string') {
    source = new MediaSource(); v.src = URL.createObjectURL(source);
    source.onsourceopen = () => { buffer = source.addSourceBuffer(data); buffer.onupdateend = () => { edge(); next(); }; next(); v.play(); };
    v.requestVideoFrameCallback(function seen(now, about) {
      shown++; const at = Math.round(about.mediaTime * 90000); let best; for (const [t, a] of arrived) if (Math.abs(t - at) < 200) best = a;
      if (best) waits.push(about.expectedDisplayTime - best); v.requestVideoFrameCallback(seen);
    });
    return;
  }
  const head = new DataView(data); const time = head.getUint32(0);
  if (time !== 0xFFFFFFFF) arrived.set(time, performance.now());
  if (arrived.size > 200) arrived.delete(arrived.keys().next().value);
  parts.push(new Uint8Array(data, 4)); next();
};
function edge() {
  if (!v.buffered.length) return; const end = v.buffered.end(v.buffered.length - 1), lag = end - v.currentTime; lags.push(lag * 1000);
  if (lag > (window.jump ?? 0.1)) v.currentTime = end - (window.keep ?? 0.01); v.playbackRate = lag > 0.05 ? 1.1 : 1;
}
window.report = () => { const m = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? `${s[s.length >> 1].toFixed(0)} ms (worst ${s.at(-1).toFixed(0)})` : 'none'; };
  const q = v.getVideoPlaybackQuality(); const text = `shown ${shown}, wait ${m(waits)}, behind ${m(lags)}, state ${v.readyState}, dropped ${q.droppedVideoFrames}/${q.totalVideoFrames}, error ${v.error?.message}`; waits.length = lags.length = shown = 0; return text; };
</script>"#;

/// On a thread of its own, because the encoder has to stay on one.
fn film(rate: u64, out: &tokio::sync::mpsc::UnboundedSender<Message>) {
    let mut encoder = Encoder::new(SIZE, 75).unwrap();
    let mut pixels = vec![0_u8; (SIZE.0 * SIZE.1 * 4) as usize];
    let (begin, mut time, mut last) = (Instant::now(), 0_u64, Instant::now());
    let (mut number, mut spent, mut bytes) = (0_u32, Duration::ZERO, 0);
    loop {
        std::thread::sleep(
            (begin + Duration::from_micros(1_000_000 / rate) * number).saturating_duration_since(Instant::now()),
        );
        let shift = begin.elapsed().as_millis() as u32 / 8;
        for (at, pixel) in pixels.as_chunks_mut::<4>().0.iter_mut().enumerate() {
            let (x, y) = (at as u32 % SIZE.0 + shift, at as u32 / SIZE.0);
            *pixel = [(x ^ y) as u8, (x * 2 + y) as u8, ((x / 40 + y / 40) % 2 * 200) as u8, 0];
        }
        let start = Instant::now();
        for picture in encoder.encode(&pixels, SIZE.0, Area::whole(SIZE), false).unwrap() {
            if number == 0 {
                let (start, name) = mp4::start(&picture, SIZE).unwrap();
                let _ = out.send(Message::text(name));
                let _ = out.send(Message::binary([&u32::MAX.to_be_bytes()[..], &start].concat()));
            }
            let length = ((last.elapsed().as_secs_f64() * 90_000.0) as u32).clamp(750, 4500);
            last = Instant::now();
            number += 1;
            let piece = mp4::piece(&picture, number, time, length);
            bytes += piece.len();
            spent += start.elapsed();
            if out.send(Message::binary([&(time as u32).to_be_bytes()[..], &piece].concat())).is_err() {
                let each = spent.as_secs_f64() * 1000.0 / f64::from(number);
                println!("{number} pictures, {each:.1} ms and {} KB each", bytes / number as usize / 1024);
                return;
            }
            time += u64::from(length);
        }
    }
}

async fn stream(mut socket: WebSocket, rate: u64) {
    let (out, mut waiting) = tokio::sync::mpsc::unbounded_channel();
    std::thread::spawn(move || film(rate, &out));
    while let Some(message) = waiting.recv().await {
        if socket.send(message).await.is_err() {
            return;
        }
    }
}

#[tokio::main]
async fn main() {
    let words: Vec<u64> = std::env::args().skip(1).filter_map(|word| word.parse().ok()).collect();
    let rate = words.get(1).copied().unwrap_or(30);
    let router = Router::new().route("/", get(|| async { Html(PAGE) })).route(
        "/ws",
        get(move |upgrade: WebSocketUpgrade| async move { upgrade.on_upgrade(move |socket| stream(socket, rate)) }),
    );
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", words[0] as u16)).await.unwrap();
    let _ = tokio::time::timeout(Duration::from_secs(100), async { axum::serve(listener, router).await }).await;
}
