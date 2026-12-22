//! The tunnel: HubMods opens it, the relay hands it to the app.

use std::time::Duration;

use hubmods::cora::{Frame, FrameReader};
use hubmods::dock::{Dock, Door};
use hubmods::models::Model;
use hubmods::relay::keep_tunnel;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::mpsc::unbounded_channel;
use tokio::time::timeout;

async fn next(listener: &TcpListener, door: u8) -> TcpStream {
    let (mut stream, _) = timeout(Duration::from_secs(5), listener.accept()).await.expect("a tunnel").unwrap();
    assert_eq!(stream.read_u8().await.unwrap(), door);
    stream
}

#[tokio::test]
async fn there_is_always_a_spare_connection() {
    let (sender, _events) = unbounded_channel();
    let dock = Dock::new(Model::find("xl").unwrap(), "NDDECK", "NDDOCK", 5344, sender);
    let relay = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = relay.local_addr().unwrap().port();
    let tunnel = tokio::spawn({
        let dock = dock.clone();
        async move { keep_tunnel("127.0.0.1", port, Door::Dock, &dock).await }
    });
    let mut used = vec![];
    for _ in 0..3 {
        let mut stream = next(&relay, b'1').await;
        stream.write_u8(b'!').await.unwrap(); // the app is here
        stream.write_all(&Frame::new([3, 0x1C].to_vec()).encode()).await.unwrap();
        let (mut frames, mut data) = (FrameReader::default(), [0; 4096]);
        let answer = async {
            loop {
                let length = stream.read(&mut data).await.unwrap();
                assert!(length > 0);
                frames.feed(&data[..length]);
                if let Some(frame) = frames.find(|frame| frame.payload[62..76] == *b"Stream Deck XL") {
                    return frame;
                }
            }
        };
        timeout(Duration::from_secs(5), answer).await.expect("the dock to answer");
        used.push(stream); // stays open while the next one comes
    }
    drop(next(&relay, b'1').await); // the relay ended: it tries again after a moment
    drop(next(&relay, b'1').await);
    tunnel.abort();
}
