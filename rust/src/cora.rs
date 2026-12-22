//! Framing of the Elgato Network Dock protocol ("CORA").
//!
//! A frame is a 16-byte little-endian header followed by the payload:
//! magic(4) flags(2) op(1) reserved(1) message id(4) payload length(4)

const MAGIC: [u8; 4] = [0x43, 0x93, 0x8A, 0x41];
const HEADER: usize = 16;

pub const VERBATIM: u16 = 0x8000;
pub const WANTS_ACK: u16 = 0x4000;
pub const ACK: u16 = 0x0200;
pub const RESULT: u16 = 0x0100;

pub const OP_SEND: u8 = 1;
pub const OP_GET: u8 = 2;

/// Real frames carry at most 1024 bytes; anything far above that is garbage.
const MAX_PAYLOAD: usize = 64 * 1024;

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Frame {
    pub payload: Vec<u8>,
    pub flags: u16,
    pub op: u8,
    pub id: u32,
}

impl Frame {
    pub fn new(payload: impl Into<Vec<u8>>) -> Self {
        Self { payload: payload.into(), ..Self::default() }
    }

    pub fn encode(&self) -> Vec<u8> {
        let mut bytes = Vec::with_capacity(HEADER + self.payload.len());
        bytes.extend(MAGIC);
        bytes.extend(self.flags.to_le_bytes());
        bytes.extend([self.op, 0]);
        bytes.extend(self.id.to_le_bytes());
        bytes.extend((self.payload.len() as u32).to_le_bytes());
        bytes.extend(&self.payload);
        bytes
    }
}

/// Turns a TCP byte stream into frames, whatever way it was split.
#[derive(Default)]
pub struct FrameReader {
    buffer: Vec<u8>,
}

impl FrameReader {
    pub fn feed(&mut self, data: &[u8]) {
        self.buffer.extend_from_slice(data);
    }
}

impl Iterator for FrameReader {
    type Item = Frame;

    /// The next complete frame of what was fed so far.
    fn next(&mut self) -> Option<Frame> {
        let buffer = &mut self.buffer;
        loop {
            let Some(start) = buffer.windows(MAGIC.len()).position(|each| each == MAGIC) else {
                // Keep a tail that could be the first bytes of the next magic.
                buffer.drain(..buffer.len().saturating_sub(MAGIC.len() - 1));
                return None;
            };
            buffer.drain(..start);
            let head = buffer.first_chunk::<HEADER>()?;
            let length = u32::from_le_bytes([head[12], head[13], head[14], head[15]]) as usize;
            if length > MAX_PAYLOAD {
                buffer.drain(..MAGIC.len()); // not a real header: look for the next one
                continue;
            }
            let mut frame = Frame {
                payload: Vec::new(),
                flags: u16::from_le_bytes([head[4], head[5]]),
                op: head[6],
                id: u32::from_le_bytes([head[8], head[9], head[10], head[11]]),
            };
            frame.payload = buffer.get(HEADER..HEADER + length)?.to_vec();
            buffer.drain(..HEADER + length);
            return Some(frame);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_frames_however_they_were_split() {
        let frames = [
            Frame { payload: b"abc".to_vec(), flags: 0x8200, op: 1, id: 7 },
            Frame { payload: vec![], flags: 0, op: 0, id: 1 },
            Frame { payload: vec![0; 1024], flags: 0xC000, op: 2, id: 99 },
        ];
        let stream: Vec<u8> = frames.iter().flat_map(Frame::encode).collect();
        for size in [1, 3, 17, 1000, stream.len()] {
            let (mut reader, mut found) = (FrameReader::default(), vec![]);
            for part in stream.chunks(size) {
                reader.feed(part);
                found.extend(&mut reader);
            }
            assert_eq!(found, frames, "in parts of {size}");
        }
    }

    #[test]
    fn recovers_from_garbage() {
        let good = Frame::new(*b"ok");
        let mut stream = b"junk\x43\x93".to_vec();
        stream.extend(&Frame::default().encode()[..12]);
        stream.extend([0xFF, 0xFF, 0xFF, 0x7F]); // a length that cannot be
        stream.extend(good.encode());
        let mut reader = FrameReader::default();
        reader.feed(&stream);
        assert_eq!(reader.collect::<Vec<_>>(), [good]);
    }
}
