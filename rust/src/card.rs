//! Takes pictures of a screen with the graphics card, which also makes them smaller.
//!
//! Windows hands over the finished picture of a screen (DXGI desktop duplication) and says
//! when nothing changed. The card shrinks it, and only the small picture comes to the
//! processor. The mouse pointer is not part of it.

use std::time::{Duration, Instant};

use windows::Win32::Foundation::{E_ACCESSDENIED, HMODULE};
use windows::Win32::Graphics::Direct3D::Fxc::D3DCompile;
use windows::Win32::Graphics::Direct3D::{D3D_DRIVER_TYPE_UNKNOWN, D3D_PRIMITIVE_TOPOLOGY_TRIANGLELIST, ID3DBlob};
use windows::Win32::Graphics::Direct3D11::*;
use windows::Win32::Graphics::Dxgi::Common::{
    DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_MODE_ROTATION_ROTATE90, DXGI_MODE_ROTATION_ROTATE180,
    DXGI_MODE_ROTATION_ROTATE270, DXGI_SAMPLE_DESC,
};
use windows::Win32::Graphics::Dxgi::{
    CreateDXGIFactory1, DXGI_ERROR_ACCESS_LOST, DXGI_ERROR_NOT_FOUND, DXGI_ERROR_UNSUPPORTED, DXGI_ERROR_WAIT_TIMEOUT,
    DXGI_OUTDUPL_FRAME_INFO, IDXGIAdapter1, IDXGIFactory1, IDXGIOutput1, IDXGIOutputDuplication, IDXGIResource,
};
use windows::Win32::System::Performance::{QueryPerformanceCounter, QueryPerformanceFrequency};
use windows::core::{Error, Interface, PCSTR, s};

use crate::display::{Monitor, Size, text};

/// How strongly a shrunk screen is made clearer. More than 1 leaves bright rims around text.
const EDGES: f32 = 0.7;

/// Draws the screen into a small picture. Each of its pixels is the average of all pixels it
/// covers: the card mixes four at a time, and `Taps` says how often that is needed.
const SHADER: &str = r"
Texture2D<float4> Screen : register(t0);
SamplerState Smooth : register(s0);
cbuffer Turn : register(b0) { float4 Across; float4 Origin; float2 Taps; float Edges; float Unused; }

struct Corner { float4 at : SV_Position; float2 place : TEXCOORD; };

Corner vertex(uint number : SV_VertexID) {
    Corner corner;
    corner.place = float2((number << 1) & 2, number & 2);
    corner.at = float4(corner.place * float2(2, -2) + float2(-1, 1), 0, 1);
    return corner;
}

float3 average(float2 middle, float2 covered) {
    float3 sum = 0;
    for (float y = 0; y < Taps.y; y++)
        for (float x = 0; x < Taps.x; x++) {
            float2 place = middle + ((float2(x, y) + 0.5) / Taps - 0.5) * covered;
            float2 turned = Origin.xy + place.x * Across.xy + place.y * Across.zw;
            sum += Screen.SampleLevel(Smooth, turned, 0).rgb;
        }
    return sum / (Taps.x * Taps.y);
}

float4 pixel(Corner corner) : SV_Target {
    float2 covered = float2(ddx(corner.place.x), ddy(corner.place.y));
    float3 here = average(corner.place, covered);
    if (Edges == 0) return float4(here, 1);
    // Averages make text soft. What differs from its neighbours is brought out again.
    float3 around = average(corner.place + float2(covered.x, 0), covered) + average(corner.place - float2(covered.x, 0), covered)
        + average(corner.place + float2(0, covered.y), covered) + average(corner.place - float2(0, covered.y), covered);
    return float4(saturate(here + (here - around / 4) * Edges), 1);
}
";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Frame {
    New,
    Same,
    NotYet,
    Locked,
}

pub struct Card {
    device: ID3D11Device,
    context: ID3D11DeviceContext,
    output: IDXGIOutput1,
    screen: Option<IDXGIOutputDuplication>,
    size: Size,
    /// A copy of the screen that the shader can read.
    copy: Option<(ID3D11Texture2D, Option<ID3D11ShaderResourceView>)>,
    small: ID3D11Texture2D,
    target: Option<ID3D11RenderTargetView>,
    /// The small picture where the processor can read it.
    readable: ID3D11Texture2D,
    started: bool,
    painted: Option<Instant>,
}

impl Card {
    pub fn new(monitor: &Monitor, size: Size) -> Result<Self, Error> {
        let (adapter, output) = find(&monitor.device)?;
        let (mut device, mut context) = (None, None);
        unsafe {
            D3D11CreateDevice(
                &adapter,
                D3D_DRIVER_TYPE_UNKNOWN,
                HMODULE::default(),
                D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                None,
                D3D11_SDK_VERSION,
                Some(&mut device),
                None,
                Some(&mut context),
            )?;
        }
        let (device, context) = (device.ok_or(DXGI_ERROR_NOT_FOUND)?, context.ok_or(DXGI_ERROR_NOT_FOUND)?);
        let small = texture(&device, size, D3D11_BIND_RENDER_TARGET.0 as u32, D3D11_USAGE_DEFAULT)?;
        let readable = texture(&device, size, 0, D3D11_USAGE_STAGING)?;
        let mut target = None;
        unsafe { device.CreateRenderTargetView(&small, None, Some(&mut target))? };
        let mut card = Self {
            device,
            context,
            output,
            screen: None,
            size,
            copy: None,
            small,
            target,
            readable,
            started: false,
            painted: None,
        };
        card.connect()?;
        card.prepare(monitor)?;
        Ok(card)
    }

    fn connect(&mut self) -> Result<(), Error> {
        self.screen = None; // Windows allows only one for each screen
        self.screen = Some(unsafe { self.output.DuplicateOutput(&self.device)? });
        Ok(())
    }

    /// Sets up the drawing, which stays the same for every picture.
    fn prepare(&mut self, monitor: &Monitor) -> Result<(), Error> {
        let screen = self.screen.as_ref().ok_or(DXGI_ERROR_NOT_FOUND)?;
        let about = unsafe { screen.GetDesc() };
        // A turned screen is stored unturned: how to go across and down the picture in it, and from where.
        let (across, origin) = match about.Rotation {
            DXGI_MODE_ROTATION_ROTATE90 => ([0.0, -1.0, 1.0, 0.0], [0.0, 1.0]),
            DXGI_MODE_ROTATION_ROTATE180 => ([-1.0, 0.0, 0.0, -1.0], [1.0, 1.0]),
            DXGI_MODE_ROTATION_ROTATE270 => ([0.0, 1.0, -1.0, 0.0], [1.0, 0.0]),
            _ => ([1.0, 0.0, 0.0, 1.0], [0.0, 0.0]),
        };
        let taps = |from: u32, to: u32| (from as f32 / to as f32 / 2.0).ceil().max(1.0);
        let mut numbers = [0.0_f32; 12];
        numbers[..4].copy_from_slice(&across);
        numbers[4..6].copy_from_slice(&origin);
        numbers[8] = taps(monitor.width, self.size.0);
        numbers[9] = taps(monitor.height, self.size.1);
        numbers[10] = if monitor.size() == self.size { 0.0 } else { EDGES };

        let about = D3D11_BUFFER_DESC {
            ByteWidth: size_of_val(&numbers) as u32,
            Usage: D3D11_USAGE_IMMUTABLE,
            BindFlags: D3D11_BIND_CONSTANT_BUFFER.0 as u32,
            ..Default::default()
        };
        let first = D3D11_SUBRESOURCE_DATA { pSysMem: numbers.as_ptr().cast(), ..Default::default() };
        let smooth = D3D11_SAMPLER_DESC {
            Filter: D3D11_FILTER_MIN_MAG_LINEAR_MIP_POINT,
            AddressU: D3D11_TEXTURE_ADDRESS_CLAMP,
            AddressV: D3D11_TEXTURE_ADDRESS_CLAMP,
            AddressW: D3D11_TEXTURE_ADDRESS_CLAMP,
            ..Default::default()
        };
        let view = D3D11_VIEWPORT {
            Width: self.size.0 as f32,
            Height: self.size.1 as f32,
            MaxDepth: 1.0,
            ..Default::default()
        };
        let (mut buffer, mut sampler, mut vertex, mut pixel) = (None, None, None, None);
        unsafe {
            self.device.CreateBuffer(&about, Some(&first), Some(&mut buffer))?;
            self.device.CreateSamplerState(&smooth, Some(&mut sampler))?;
            self.device.CreateVertexShader(&compile(s!("vertex"), s!("vs_4_0"))?, None, Some(&mut vertex))?;
            self.device.CreatePixelShader(&compile(s!("pixel"), s!("ps_4_0"))?, None, Some(&mut pixel))?;
            let context = &self.context;
            context.IASetPrimitiveTopology(D3D_PRIMITIVE_TOPOLOGY_TRIANGLELIST);
            context.VSSetShader(vertex.as_ref(), None);
            context.PSSetShader(pixel.as_ref(), None);
            context.PSSetConstantBuffers(0, Some(&[buffer]));
            context.PSSetSamplers(0, Some(&[sampler]));
            context.RSSetViewports(Some(&[view]));
            context.OMSetRenderTargets(Some(std::slice::from_ref(&self.target)), None::<&ID3D11DepthStencilView>);
        }
        Ok(())
    }

    /// Writes the picture into `pixels` if there is a new one. An error means that it will not work again.
    pub fn next(&mut self, pixels: &mut [u8]) -> Result<Frame, Error> {
        if self.screen.is_none() {
            // Lost while Windows asked for permission, was locked, or changed its screens.
            match self.connect() {
                Err(error) if [E_ACCESSDENIED, DXGI_ERROR_ACCESS_LOST].contains(&error.code()) => {
                    return Ok(Frame::Locked);
                }
                other => other?,
            }
            self.copy = None;
            self.started = false;
        }
        let screen = self.screen.clone().ok_or(DXGI_ERROR_NOT_FOUND)?;
        let (mut about, mut found) = (DXGI_OUTDUPL_FRAME_INFO::default(), None);
        if let Err(error) = unsafe { screen.AcquireNextFrame(0, &mut about, &mut found) } {
            return match error.code() {
                DXGI_ERROR_WAIT_TIMEOUT if self.started => Ok(Frame::Same),
                DXGI_ERROR_WAIT_TIMEOUT => Ok(Frame::NotYet),
                DXGI_ERROR_ACCESS_LOST => {
                    self.screen = None;
                    drop(screen); // or Windows refuses the next one
                    self.next(pixels)
                }
                _ => Err(error),
            };
        }
        let painted = about.LastPresentTime != 0; // or only the pointer moved
        let kept = if painted { self.keep(found) } else { Ok(()) };
        unsafe { screen.ReleaseFrame()? };
        kept?;
        if !painted {
            return Ok(if self.started { Frame::Same } else { Frame::NotYet });
        }
        self.started = true;
        self.painted = moment(about.LastPresentTime);
        self.draw(pixels)?;
        Ok(Frame::New)
    }

    /// When the last picture came onto the screen.
    pub fn painted(&self) -> Option<Instant> {
        self.painted
    }

    /// Copies the screen within the card, because Windows wants its own back at once.
    fn keep(&mut self, found: Option<IDXGIResource>) -> Result<(), Error> {
        let picture: ID3D11Texture2D = found.ok_or(DXGI_ERROR_NOT_FOUND)?.cast()?;
        if self.copy.is_none() {
            let mut about = D3D11_TEXTURE2D_DESC::default();
            unsafe { picture.GetDesc(&mut about) };
            if about.Format != DXGI_FORMAT_B8G8R8A8_UNORM {
                return Err(DXGI_ERROR_UNSUPPORTED.into());
            }
            let size = (about.Width, about.Height);
            let copy = texture(&self.device, size, D3D11_BIND_SHADER_RESOURCE.0 as u32, D3D11_USAGE_DEFAULT)?;
            let mut view = None;
            unsafe { self.device.CreateShaderResourceView(&copy, None, Some(&mut view))? };
            self.copy = Some((copy, view));
        }
        if let Some((copy, _)) = &self.copy {
            unsafe { self.context.CopyResource(copy, &picture) };
        }
        Ok(())
    }

    /// Makes the kept screen smaller and fetches it.
    pub fn draw(&self, pixels: &mut [u8]) -> Result<(), Error> {
        let Some((_, view)) = &self.copy else { return Ok(()) };
        let line = self.size.0 as usize * 4;
        let mut mapped = D3D11_MAPPED_SUBRESOURCE::default();
        unsafe {
            self.context.PSSetShaderResources(0, Some(std::slice::from_ref(view)));
            self.context.Draw(3, 0);
            self.context.CopyResource(&self.readable, &self.small);
            self.context.Map(&self.readable, 0, D3D11_MAP_READ, 0, Some(&mut mapped))?;
            for (row, to) in pixels.chunks_exact_mut(line).enumerate() {
                // SAFETY: the card gives `RowPitch` bytes for each row, which is at least `line`.
                let from = mapped.pData.cast::<u8>().add(row * mapped.RowPitch as usize);
                to.copy_from_slice(std::slice::from_raw_parts(from, line));
            }
            self.context.Unmap(&self.readable, 0);
        }
        Ok(())
    }
}

/// A time as Windows counts it. None if it is not just over, and so cannot be right.
fn moment(count: i64) -> Option<Instant> {
    let (mut now, mut each_second) = (0, 0);
    unsafe {
        QueryPerformanceCounter(&mut now).ok()?;
        QueryPerformanceFrequency(&mut each_second).ok()?;
    }
    let ago = Duration::try_from_secs_f64((now - count) as f64 / each_second as f64).ok()?;
    Instant::now().checked_sub(ago).filter(|_| ago < Duration::from_millis(200))
}

/// The graphics card a screen belongs to, and the screen as the card knows it.
fn find(device: &str) -> Result<(IDXGIAdapter1, IDXGIOutput1), Error> {
    unsafe {
        let factory: IDXGIFactory1 = CreateDXGIFactory1()?;
        for adapter in (0..).map_while(|number| factory.EnumAdapters1(number).ok()) {
            for output in (0..).map_while(|number| adapter.EnumOutputs(number).ok()) {
                if text(&output.GetDesc()?.DeviceName) == device {
                    return Ok((adapter, output.cast()?));
                }
            }
        }
    }
    Err(DXGI_ERROR_NOT_FOUND.into())
}

pub(crate) fn texture(
    device: &ID3D11Device,
    size: Size,
    bind: u32,
    usage: D3D11_USAGE,
) -> Result<ID3D11Texture2D, Error> {
    let about = D3D11_TEXTURE2D_DESC {
        Width: size.0,
        Height: size.1,
        MipLevels: 1,
        ArraySize: 1,
        Format: DXGI_FORMAT_B8G8R8A8_UNORM,
        SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
        Usage: usage,
        BindFlags: bind,
        CPUAccessFlags: if usage == D3D11_USAGE_STAGING { D3D11_CPU_ACCESS_READ.0 as u32 } else { 0 },
        MiscFlags: 0,
    };
    let mut made = None;
    unsafe { device.CreateTexture2D(&about, None, Some(&mut made))? };
    made.ok_or(DXGI_ERROR_NOT_FOUND.into())
}

fn compile(entry: PCSTR, target: PCSTR) -> Result<Vec<u8>, Error> {
    let mut code: Option<ID3DBlob> = None;
    unsafe {
        D3DCompile(SHADER.as_ptr().cast(), SHADER.len(), None, None, None, entry, target, 0, 0, &mut code, None)?;
        let code = code.ok_or(DXGI_ERROR_NOT_FOUND)?;
        // SAFETY: the blob holds this many bytes and lives until the end of this block.
        Ok(std::slice::from_raw_parts(code.GetBufferPointer().cast::<u8>(), code.GetBufferSize()).to_vec())
    }
}
