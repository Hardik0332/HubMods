//! Makes H.264 video from pictures, with the encoder that is part of Windows.

use std::mem::ManuallyDrop;
use std::sync::OnceLock;

use windows::Win32::Foundation::HMODULE;
use windows::Win32::Media::MediaFoundation::*;
use windows::Win32::System::Com::{CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx};
use windows::Win32::System::LibraryLoader::{GetProcAddress, LOAD_LIBRARY_SEARCH_SYSTEM32, LoadLibraryExW};
use windows::Win32::System::Variant::VARIANT;
use windows::core::{Error, GUID, HRESULT, Interface, PCSTR, Result, s, w};

use crate::display::Size;
use crate::picture::Area;

/// One picture of a video.
pub struct Picture {
    /// Its parts as H.264 names them, without start codes.
    pub units: Vec<Vec<u8>>,
    /// Whether it can be shown without the ones before it.
    pub whole: bool,
}

/// Some editions of Windows come without these, so they are looked up and not required.
struct Library {
    sample: Make,
    buffer: MakeLarge,
    kind: Make,
}

type Found = unsafe extern "system" fn() -> isize;
type Start = unsafe extern "system" fn(u32, u32) -> HRESULT;
type Make = unsafe extern "system" fn(*mut *mut std::ffi::c_void) -> HRESULT;
type MakeLarge = unsafe extern "system" fn(u32, *mut *mut std::ffi::c_void) -> HRESULT;

impl Library {
    fn get() -> Option<&'static Self> {
        static LIBRARY: OnceLock<Option<Library>> = OnceLock::new();
        LIBRARY.get_or_init(|| unsafe { Self::load() }).as_ref()
    }

    unsafe fn load() -> Option<Self> {
        unsafe {
            let library: HMODULE = LoadLibraryExW(w!("mfplat.dll"), None, LOAD_LIBRARY_SEARCH_SYSTEM32).ok()?;
            let find = |name: PCSTR| GetProcAddress(library, name);
            // SAFETY: these are the types Microsoft documents for these names.
            let start = std::mem::transmute::<Found, Start>(find(s!("MFStartup"))?);
            let library = Self {
                sample: std::mem::transmute::<Found, Make>(find(s!("MFCreateSample"))?),
                buffer: std::mem::transmute::<Found, MakeLarge>(find(s!("MFCreateMemoryBuffer"))?),
                kind: std::mem::transmute::<Found, Make>(find(s!("MFCreateMediaType"))?),
            };
            start(MF_VERSION, MFSTARTUP_LITE).is_ok().then_some(library)
        }
    }
}

fn made<T: Interface>(make: impl FnOnce(*mut *mut std::ffi::c_void) -> HRESULT) -> Result<T> {
    let mut thing = std::ptr::null_mut();
    make(&mut thing).ok()?;
    // SAFETY: the call succeeded, so this is a new object of the type it promises.
    Ok(unsafe { T::from_raw(thing) })
}

pub struct Encoder {
    library: &'static Library,
    encoder: IMFTransform,
    control: ICodecAPI,
    size: Size,
    /// The picture in the colours of video: all of the brightness, then a quarter of the colours.
    colours: Vec<u8>,
    room: u32,
    time: i64,
}

impl Encoder {
    /// Sides have to be even. `quality` goes from 0 to 100.
    pub fn new(size: Size, quality: u32) -> Result<Self> {
        let library = Library::get().ok_or_else(|| Error::from_hresult(HRESULT(0x8007_007E_u32.cast_signed())))?;
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED); // each thread needs it once
            let encoder: IMFTransform = CoCreateInstance(&CLSID_MSH264EncoderMFT, None, CLSCTX_INPROC_SERVER)?;
            let control: ICodecAPI = encoder.cast()?;
            let set = |what: &GUID, value: VARIANT| control.SetValue(what, &value);
            // Every picture comes out at once, and none refers to a later one.
            set(&CODECAPI_AVLowLatencyMode, true.into())?;
            set(&CODECAPI_AVEncCommonRateControlMode, (eAVEncCommonRateControlMode_Quality.0 as u32).into())?;
            set(&CODECAPI_AVEncCommonQuality, quality.into())?;
            let _ = set(&CODECAPI_AVEncCommonQualityVsSpeed, 33_u32.into());

            let common = |what: &GUID| -> Result<IMFMediaType> {
                let kind: IMFMediaType = made(|place| (library.kind)(place))?;
                kind.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video)?;
                kind.SetGUID(&MF_MT_SUBTYPE, what)?;
                kind.SetUINT64(&MF_MT_FRAME_SIZE, u64::from(size.0) << 32 | u64::from(size.1))?;
                kind.SetUINT64(&MF_MT_FRAME_RATE, 60 << 32 | 1)?;
                kind.SetUINT64(&MF_MT_PIXEL_ASPECT_RATIO, 1 << 32 | 1)?;
                kind.SetUINT32(&MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive.0 as u32)?;
                Ok(kind)
            };
            let coming_out = common(&MFVideoFormat_H264)?;
            coming_out.SetUINT32(&MF_MT_AVG_BITRATE, 12_000_000)?;
            coming_out.SetUINT32(&MF_MT_MPEG2_PROFILE, eAVEncH264VProfile_Main.0 as u32)?;
            encoder.SetOutputType(0, &coming_out, 0)?;
            encoder.SetInputType(0, &common(&MFVideoFormat_NV12)?, 0)?;
            let _ = set(&CODECAPI_AVEncMPVGOPSize, 600_u32.into());
            encoder.ProcessMessage(MFT_MESSAGE_NOTIFY_BEGIN_STREAMING, 0)?;
            encoder.ProcessMessage(MFT_MESSAGE_NOTIFY_START_OF_STREAM, 0)?;
            let room = encoder.GetOutputStreamInfo(0)?.cbSize.max(size.0 * size.1 * 2);
            let colours = vec![0; (size.0 * size.1 * 3 / 2) as usize];
            Ok(Self { library, encoder, control, size, colours, room, time: 0 })
        }
    }

    pub fn size(&self) -> Size {
        self.size
    }

    /// Encodes a part of a picture, blue first and four bytes for each pixel. `area` is as large
    /// as this video. `whole` asks for a picture that needs none before it.
    pub fn encode(&mut self, pixels: &[u8], width: u32, area: Area, whole: bool) -> Result<Vec<Picture>> {
        to_video_colours(pixels, width, area, &mut self.colours);
        unsafe {
            if whole {
                self.control.SetValue(&CODECAPI_AVEncVideoForceKeyFrame, &1_u32.into())?;
            }
            let buffer: IMFMediaBuffer = made(|place| (self.library.buffer)(self.colours.len() as u32, place))?;
            let mut place = std::ptr::null_mut();
            buffer.Lock(&mut place, None, None)?;
            std::ptr::copy_nonoverlapping(self.colours.as_ptr(), place, self.colours.len());
            buffer.Unlock()?;
            buffer.SetCurrentLength(self.colours.len() as u32)?;
            let sample: IMFSample = made(|place| (self.library.sample)(place))?;
            sample.AddBuffer(&buffer)?;
            const TICK: i64 = 10_000_000 / 60;
            sample.SetSampleTime(self.time)?;
            sample.SetSampleDuration(TICK)?;
            self.time += TICK;
            self.encoder.ProcessInput(0, &sample, 0)?;
        }
        let mut pictures = Vec::new();
        while let Some(picture) = self.take()? {
            pictures.push(picture);
        }
        Ok(pictures)
    }

    fn take(&self) -> Result<Option<Picture>> {
        unsafe {
            let sample: IMFSample = made(|place| (self.library.sample)(place))?;
            let buffer: IMFMediaBuffer = made(|place| (self.library.buffer)(self.room, place))?;
            sample.AddBuffer(&buffer)?;
            let mut output =
                [MFT_OUTPUT_DATA_BUFFER { pSample: ManuallyDrop::new(Some(sample.clone())), ..Default::default() }];
            let mut status = 0;
            let done = self.encoder.ProcessOutput(0, &mut output, &mut status);
            let [mut output] = output;
            ManuallyDrop::drop(&mut output.pSample);
            ManuallyDrop::drop(&mut output.pEvents);
            match done {
                Err(error) if error.code() == MF_E_TRANSFORM_NEED_MORE_INPUT => return Ok(None),
                other => other?,
            }
            let whole = sample.GetUINT32(&MFSampleExtension_CleanPoint).unwrap_or(0) != 0;
            let buffer = sample.ConvertToContiguousBuffer()?;
            let (mut place, mut length) = (std::ptr::null_mut(), 0);
            buffer.Lock(&mut place, None, Some(&mut length))?;
            // SAFETY: Windows says that so many bytes are here, until the buffer is unlocked.
            let units = split(std::slice::from_raw_parts(place, length as usize));
            buffer.Unlock()?;
            Ok(Some(Picture { units, whole }))
        }
    }
}

/// The units between start codes, which are 0 0 1 with or without another 0 before.
fn split(stream: &[u8]) -> Vec<Vec<u8>> {
    let mut starts: Vec<usize> = Vec::new();
    let mut at = 0;
    while at + 3 <= stream.len() {
        if stream[at..at + 3] == [0, 0, 1] {
            starts.push(at + 3);
            at += 3;
        } else {
            at += 1;
        }
    }
    let ends = starts.iter().skip(1).map(|next| next - 3).chain([stream.len()]);
    let unit = |(start, end): (&usize, usize)| {
        let unit = &stream[*start..end];
        let used = unit.iter().rposition(|each| *each != 0).map_or(0, |last| last + 1);
        unit[..used].to_vec()
    };
    starts.iter().zip(ends).map(unit).filter(|unit| !unit.is_empty()).collect()
}

/// Brightness for each pixel, colours for each four. As BT.709 says, with the range of video.
fn to_video_colours(pixels: &[u8], width: u32, area: Area, into: &mut [u8]) {
    let (columns, rows) = ((area.right - area.left) as usize, (area.bottom - area.top) as usize);
    let (bright, colours) = into.split_at_mut(columns * rows);
    let line = |row: usize| {
        let start = (((area.top as usize + row) * width as usize) + area.left as usize) * 4;
        pixels[start..start + columns * 4].as_chunks::<4>().0
    };
    for (row, into) in bright.chunks_exact_mut(columns).enumerate() {
        for (value, [blue, green, red, _]) in into.iter_mut().zip(line(row)) {
            let sum = 47 * u32::from(*red) + 157 * u32::from(*green) + 16 * u32::from(*blue);
            *value = ((sum + 128) >> 8) as u8 + 16;
        }
    }
    for (row, into) in colours.chunks_exact_mut(columns).enumerate() {
        let (upper, lower) = (line(row * 2).as_chunks::<2>().0, line(row * 2 + 1).as_chunks::<2>().0);
        for (pair, (upper, lower)) in into.as_chunks_mut::<2>().0.iter_mut().zip(upper.iter().zip(lower)) {
            let sum = |part: usize| {
                i32::from(upper[0][part])
                    + i32::from(upper[1][part])
                    + i32::from(lower[0][part])
                    + i32::from(lower[1][part])
            };
            let (blue, green, red) = (sum(0), sum(1), sum(2));
            pair[0] = (((-26 * red - 86 * green + 112 * blue + 512) >> 10) + 128) as u8;
            pair[1] = (((112 * red - 102 * green - 10 * blue + 512) >> 10) + 128) as u8;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_a_stream_into_units() {
        let stream = [0, 0, 0, 1, 0x67, 1, 2, 0, 0, 1, 0x68, 3, 0, 0, 0, 1, 0x65, 0, 0, 3, 1, 9];
        assert_eq!(split(&stream), [vec![0x67, 1, 2], vec![0x68, 3], vec![0x65, 0, 0, 3, 1, 9]]);
        assert!(split(&[1, 2, 3]).is_empty());
    }

    #[test]
    fn colours_of_video() {
        let area = Area { left: 0, top: 0, right: 2, bottom: 2 };
        for ([blue, green, red], wanted) in [
            ([255, 255, 255], [235, 128, 128]),
            ([0, 0, 0], [16, 128, 128]),
            ([0, 0, 255], [63, 102, 240]),
            ([255, 0, 0], [32, 240, 118]),
        ] {
            let mut into = [0; 6];
            to_video_colours(&[blue, green, red, 0].repeat(4), 2, area, &mut into);
            for (got, wanted) in [into[0], into[4], into[5]].into_iter().zip(wanted) {
                assert!(got.abs_diff(wanted) <= 1, "{into:?}");
            }
        }
    }

    #[test]
    fn every_picture_comes_out_at_once() {
        let (size, mut pixels) = ((320, 192), vec![60_u8; 320 * 192 * 4]);
        let mut encoder = Encoder::new(size, 75).unwrap();
        for step in 0..20 {
            pixels[step * 4000..][..2000].fill(200);
            let pictures = encoder.encode(&pixels, 320, Area::whole(size), step == 10).unwrap();
            assert_eq!(pictures.len(), 1, "picture {step}");
            let kinds: Vec<u8> = pictures[0].units.iter().map(|unit| unit[0] & 31).collect();
            assert_eq!(pictures[0].whole, step == 0 || step == 10, "{step} {kinds:?}");
            // A whole one comes with what a player has to know first.
            assert_eq!(kinds.contains(&7) && kinds.contains(&8) && kinds.contains(&5), pictures[0].whole, "{kinds:?}");
        }
    }
}
