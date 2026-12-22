//! Wraps H.264 video so that a browser can play it while it is made: an MP4 file whose end is
//! open, and to which each picture is added as a piece of its own (ISO/IEC 14496-12 and 14496-15).

use crate::display::Size;
use crate::video::Picture;

/// Parts of a second in which times are counted.
pub const CLOCK: u32 = 90_000;

const SETTINGS: u8 = 7; // of the whole video
const PICTURE_SETTINGS: u8 = 8;

fn kind(unit: &[u8]) -> u8 {
    unit[0] & 31
}

fn boxed(name: &[u8; 4], parts: &[&[u8]]) -> Vec<u8> {
    let length = 8 + parts.iter().map(|part| part.len()).sum::<usize>();
    let mut bytes = Vec::with_capacity(length);
    bytes.extend((length as u32).to_be_bytes());
    bytes.extend(name);
    parts.iter().for_each(|part| bytes.extend(*part));
    bytes
}

/// A box with a version and flags.
fn full(name: &[u8; 4], version: u8, flags: u32, parts: &[&[u8]]) -> Vec<u8> {
    let head = (u32::from(version) << 24 | flags).to_be_bytes();
    boxed(name, &[&[&head[..]], parts].concat())
}

/// The start of the file, and what a browser calls this kind of video. From a picture that is
/// whole. None if it does not say what a player has to know.
pub fn start(picture: &Picture, size: Size) -> Option<(Vec<u8>, String)> {
    let find = |wanted: u8| picture.units.iter().find(|unit| kind(unit) == wanted);
    let (settings, picture_settings) = (at_once(find(SETTINGS)?)?, find(PICTURE_SETTINGS)?);
    let name = format!("video/mp4; codecs=\"avc1.{:02X}{:02X}{:02X}\"", settings[1], settings[2], settings[3]);

    let turned = [0x0001_0000_u32, 0, 0, 0, 0x0001_0000, 0, 0, 0, 0x4000_0000].map(u32::to_be_bytes).concat();
    let clock = CLOCK.to_be_bytes();
    let sides = [(size.0 as u16).to_be_bytes(), (size.1 as u16).to_be_bytes()].concat();
    let length = |bytes: &[u8]| (bytes.len() as u16).to_be_bytes();
    let known = boxed(
        b"avcC",
        &[
            &[1, settings[1], settings[2], settings[3], 0xFF, 0xE1],
            &length(&settings),
            &settings,
            &[1],
            &length(picture_settings),
            picture_settings,
        ],
    );
    let inches = 0x0048_0000_u32.to_be_bytes();
    let video = boxed(
        b"avc1",
        &[
            &[0, 0, 0, 0, 0, 0, 0, 1],
            &[0; 16],
            &sides,
            &inches,
            &inches,
            &[0, 0, 0, 0, 0, 1],
            &[0; 32],
            &[0, 24, 0xFF, 0xFF],
            &known,
        ],
    );
    let table = boxed(
        b"stbl",
        &[
            &full(b"stsd", 0, 0, &[&[0, 0, 0, 1], &video]),
            &full(b"stts", 0, 0, &[&[0; 4]]),
            &full(b"stsc", 0, 0, &[&[0; 4]]),
            &full(b"stsz", 0, 0, &[&[0; 8]]),
            &full(b"stco", 0, 0, &[&[0; 4]]),
        ],
    );
    let here = boxed(b"dinf", &[&full(b"dref", 0, 0, &[&[0, 0, 0, 1], &full(b"url ", 0, 1, &[])])]);
    let media = boxed(
        b"mdia",
        &[
            &full(b"mdhd", 0, 0, &[&[0; 8], &clock, &[0; 4], &[0x55, 0xC4, 0, 0]]),
            &full(b"hdlr", 0, 0, &[&[0; 4], b"vide", &[0; 12], b"HubMods\0"]),
            &boxed(b"minf", &[&full(b"vmhd", 0, 1, &[&[0; 8]]), &here, &table]),
        ],
    );
    let wide = [(size.0 << 16).to_be_bytes(), (size.1 << 16).to_be_bytes()].concat();
    let track =
        boxed(b"trak", &[&full(b"tkhd", 0, 3, &[&[0; 8], &[0, 0, 0, 1], &[0; 8], &[0; 16], &turned, &wide]), &media]);
    let movie = boxed(
        b"moov",
        &[
            // Without a length: it goes on for as long as pieces come.
            &full(
                b"mvhd",
                0,
                0,
                &[&[0; 8], &clock, &[0; 4], &[0, 1, 0, 0, 1, 0], &[0; 10], &turned, &[0; 24], &[0, 0, 0, 2]],
            ),
            &track,
            &boxed(b"mvex", &[&full(b"trex", 0, 0, &[&[0, 0, 0, 1], &[0, 0, 0, 1], &[0; 12]])]),
        ],
    );
    let file = boxed(b"ftyp", &[b"iso5", &[0, 0, 2, 0], b"iso5iso6avc1mp41"]);
    Some(([file, movie].concat(), name))
}

/// One more picture, shown from `time` for `length`, both in parts of `CLOCK`.
pub fn piece(picture: &Picture, number: u32, time: u64, length: u32) -> Vec<u8> {
    let mut data = Vec::new();
    // What the start says already, and notes for other players, are left out.
    for unit in picture.units.iter().filter(|unit| (1..=5).contains(&kind(unit))) {
        data.extend((unit.len() as u32).to_be_bytes());
        data.extend(unit);
    }
    let flags: u32 = if picture.whole { 0x0200_0000 } else { 0x0101_0000 };
    let head = |offset: u32| {
        let run = [1, offset, length, data.len() as u32, flags].map(u32::to_be_bytes).concat();
        let track = boxed(
            b"traf",
            &[
                &full(b"tfhd", 0, 0x02_0000, &[&[0, 0, 0, 1]]),
                &full(b"tfdt", 1, 0, &[&time.to_be_bytes()]),
                &full(b"trun", 0, 0x0701, &[&run]),
            ],
        );
        boxed(b"moof", &[&full(b"mfhd", 0, 0, &[&number.to_be_bytes()]), &track])
    };
    let length = head(0).len() as u32;
    [head(length + 8), boxed(b"mdat", &[&data])].concat()
}

// ---- telling the player not to wait

struct Bits<'a> {
    bytes: &'a [u8],
    at: usize,
}

impl Bits<'_> {
    fn bit(&mut self) -> Option<u32> {
        let byte = *self.bytes.get(self.at / 8)?;
        let bit = byte >> (7 - self.at % 8) & 1;
        self.at += 1;
        Some(bit.into())
    }

    fn number(&mut self, bits: u32) -> Option<u32> {
        (0..bits).try_fold(0, |sum, _| Some(sum << 1 | self.bit()?))
    }

    /// A number whose length is written in front of it, in zeros.
    fn free(&mut self) -> Option<u32> {
        let mut zeros = 0;
        while self.bit()? == 0 {
            zeros += 1;
            if zeros > 31 {
                return None;
            }
        }
        Some((1 << zeros) - 1 + self.number(zeros)?)
    }
}

#[derive(Default)]
struct Writer {
    bytes: Vec<u8>,
    length: usize,
}

impl Writer {
    fn number(&mut self, value: u32, bits: u32) {
        for bit in (0..bits).rev() {
            if self.length.is_multiple_of(8) {
                self.bytes.push(0);
            }
            let last = self.bytes.last_mut().expect("just added");
            *last |= ((value >> bit & 1) as u8) << (7 - self.length % 8);
            self.length += 1;
        }
    }

    fn free(&mut self, value: u32) {
        let bits = u32::BITS - (value + 1).leading_zeros();
        self.number(0, bits - 1);
        self.number(value + 1, bits);
    }
}

/// The settings of a video, with a note that no picture waits for another, and which colours it
/// has. None for kinds this program does not make.
fn at_once(settings: &[u8]) -> Option<Vec<u8>> {
    // Inside a unit, two zeros are followed by a 3 where they could be taken for its end.
    let mut plain = Vec::new();
    for byte in settings {
        if !(*byte == 3 && plain.ends_with(&[0, 0])) {
            plain.push(*byte);
        }
    }
    let mut bits = Bits { bytes: &plain, at: 8 };
    let profile = bits.number(8)?;
    if ![66, 77].contains(&profile) {
        return None;
    }
    bits.number(16)?; // limits and level
    bits.free()?; // its number
    bits.free()?; // how pictures are counted
    match bits.free()? {
        0 => _ = bits.free()?,
        2 => {}
        _ => return None,
    }
    bits.free()?; // pictures to keep
    bits.bit()?;
    bits.free()?; // width
    bits.free()?; // height
    if bits.bit()? == 0 {
        bits.bit()?;
    }
    bits.bit()?;
    if bits.bit()? == 1 {
        for _ in 0..4 {
            bits.free()?; // what is cut off
        }
    }
    let mut writer = Writer::default();
    let mut copy = Bits { bytes: &plain, at: 0 };
    for _ in 0..bits.at {
        writer.number(copy.bit()?, 1);
    }
    writer.number(1, 1); // there are notes
    writer.number(0, 2); // nothing about the shape of a pixel, nor about overscan
    writer.number(1, 1); // but about the signal:
    writer.number(5, 3); // of no special kind
    writer.number(0, 1); // with the range of video
    writer.number(1, 1);
    [1, 1, 1].iter().for_each(|bt709| writer.number(*bt709, 8));
    writer.number(0, 5); // no places of colours, times, limits, nor their structure
    writer.number(1, 1); // but what a player has to expect:
    writer.number(1, 1);
    [2, 1, 13, 11].iter().for_each(|usual| writer.free(*usual));
    writer.free(0); // no picture comes out of order
    writer.free(1); // and only the last one is kept
    writer.number(1, 1); // the end
    let mut unit: Vec<u8> = Vec::new();
    let mut zeros = 0;
    for byte in writer.bytes {
        if zeros == 2 && byte <= 3 {
            unit.push(3);
            zeros = 0;
        }
        zeros = if byte == 0 { zeros + 1 } else { 0 };
        unit.push(byte);
    }
    Some(unit)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::picture::Area;
    use crate::video::Encoder;

    #[test]
    fn free_numbers_are_the_same_after_writing() {
        let mut writer = Writer::default();
        let all = [0, 1, 2, 3, 7, 8, 100, 4095];
        all.iter().for_each(|each| writer.free(*each));
        let mut bits = Bits { bytes: &writer.bytes, at: 0 };
        assert_eq!(all.map(|_| bits.free().unwrap()), all);
        assert_eq!(Bits { bytes: &[0; 8], at: 0 }.free(), None);
    }

    #[test]
    fn boxes_fit_into_each_other() {
        fn check(bytes: &[u8], names: &mut Vec<String>) {
            let mut at = 0;
            while at < bytes.len() {
                let length = u32::from_be_bytes(bytes[at..at + 4].try_into().unwrap()) as usize;
                let name = String::from_utf8_lossy(&bytes[at + 4..at + 8]).into_owned();
                assert!(length >= 8 && at + length <= bytes.len(), "{name} is {length} long");
                if ["moov", "trak", "mdia", "minf", "stbl", "mvex", "moof", "traf", "dinf"].contains(&name.as_str()) {
                    check(&bytes[at + 8..at + length], names);
                }
                names.push(name);
                at += length;
            }
        }
        let (size, mut pixels) = ((320, 192), vec![60_u8; 320 * 192 * 4]);
        let mut encoder = Encoder::new(size, 75).unwrap();
        let mut names = vec![];
        for number in 0..3 {
            pixels[number * 4000..][..2000].fill(200);
            let picture = encoder.encode(&pixels, 320, Area::whole(size), false).unwrap().remove(0);
            if number == 0 {
                let (start, name) = start(&picture, size).unwrap();
                assert!(name.starts_with("video/mp4; codecs=\"avc1.4D"), "{name}");
                check(&start, &mut names);
                assert!(["ftyp", "moov", "stsd", "trex"].iter().all(|name| names.iter().any(|each| each == name)));
            }
            let piece = piece(&picture, number as u32 + 1, number as u64 * 1500, 1500);
            check(&piece, &mut names);
            // The place it names is where the data begins.
            let place = piece.windows(4).position(|four| four == b"trun").unwrap();
            let offset = u32::from_be_bytes(piece[place + 12..place + 16].try_into().unwrap()) as usize;
            assert_eq!(&piece[offset - 4..offset], b"mdat");
        }
    }
}
