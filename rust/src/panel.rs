//! A web page that no screen shows, for a display alone: its pictures, and the touches on it.
//!
//! The page lives in a browser without a window (WebView2, drawn into a visual that belongs to
//! nothing). Windows hands over every new picture of it on the graphics card. So it needs no
//! monitor, takes no place on the desktop and never moves the mouse.
//!
//! The browser has a thread of its own, because it needs one that handles Windows' messages.

use std::collections::BTreeSet;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use log::{info, warn};
use webview2_com::Microsoft::Web::WebView2::Win32::*;
use webview2_com::{
    CoreWebView2EnvironmentOptions, CreateCoreWebView2CompositionControllerCompletedHandler,
    CreateCoreWebView2EnvironmentCompletedHandler, DownloadStartingEventHandler, NavigationCompletedEventHandler,
    NavigationStartingEventHandler, NewWindowRequestedEventHandler, PermissionRequestedEventHandler,
    ProcessFailedEventHandler, take_pwstr,
};
use windows::Graphics::Capture::{Direct3D11CaptureFramePool, GraphicsCaptureItem, GraphicsCaptureSession};
use windows::Graphics::DirectX::Direct3D11::IDirect3DDevice;
use windows::Graphics::DirectX::DirectXPixelFormat;
use windows::Graphics::SizeInt32;
use windows::System::DispatcherQueueController;
use windows::UI::Composition::Compositor;
use windows::Win32::Foundation::{E_POINTER, HMODULE, HWND, LPARAM, POINT, RECT, WPARAM};
use windows::Win32::Graphics::Direct3D::{D3D_DRIVER_TYPE, D3D_DRIVER_TYPE_HARDWARE, D3D_DRIVER_TYPE_WARP};
use windows::Win32::Graphics::Direct3D11::*;
use windows::Win32::Graphics::Dxgi::IDXGIDevice;
use windows::Win32::System::Com::{COINIT_APARTMENTTHREADED, CoInitializeEx, CoUninitialize};
use windows::Win32::System::WinRT::Direct3D11::{CreateDirect3D11DeviceFromDXGIDevice, IDirect3DDxgiInterfaceAccess};
use windows::Win32::System::WinRT::{
    CreateDispatcherQueueController, DQTAT_COM_NONE, DQTYPE_THREAD_CURRENT, DispatcherQueueOptions,
};
use windows::Win32::UI::Input::Pointer::{
    POINTER_FLAG_DOWN, POINTER_FLAG_INCONTACT, POINTER_FLAG_INRANGE, POINTER_FLAG_UP, POINTER_FLAG_UPDATE,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DestroyWindow, DispatchMessageW, GetMessageW, HWND_MESSAGE, MSG, PT_TOUCH, PostMessageW, SetTimer,
    TOUCH_MASK_CONTACTAREA, TOUCH_MASK_PRESSURE, TranslateMessage, WINDOW_EX_STYLE, WINDOW_STYLE, WM_APP, WM_TIMER,
};
use windows::core::{Error, HSTRING, Interface, PCWSTR, w};
use windows_numerics::Vector2;

use crate::card::texture;
use crate::display::Size;
use crate::grab::Grab;
use crate::touch::Kind;

/// How often it looks whether another size was chosen, in milliseconds.
const LOOK_AGAIN: u32 = 250;
/// Every so many times it also looks whether the page has another address now.
const ADDRESS: u32 = 8;
/// The browser is there within a second. Without an answer it will not come.
const PATIENCE: Duration = Duration::from_secs(20);
/// A page looks like on a Nest Hub on every display. A larger one shows it sharper.
const USUAL: Size = (1024, 600);

/// Where the page is now, or none while there is none. It gets the address of what is shown.
pub type Address = Box<dyn Fn(Option<&str>) -> Option<String> + Send>;

enum Order {
    Finger(u32, Kind, (i32, i32)),
    Quit,
}

/// Sends fingers to the page. Cheap to clone.
#[derive(Clone)]
pub struct Hand {
    orders: Sender<Order>,
    /// The window that gets the browser thread's messages.
    window: isize,
}

impl Hand {
    fn order(&self, order: Order) {
        if self.orders.send(order).is_ok() {
            let _ = unsafe { PostMessageW(Some(HWND(self.window as _)), WM_APP, WPARAM(0), LPARAM(0)) };
        }
    }

    pub fn finger(&self, number: u32, kind: Kind, at: (i32, i32)) {
        self.order(Order::Finger(number, kind, at));
    }
}

/// How large everything on the page is, in percent. It can change while the page is shown.
pub type Zoom = Arc<AtomicU8>;

/// The page, as the thread of the pictures sees it.
pub struct Panel {
    hand: Hand,
    browser: Option<JoinHandle<()>>,
    /// The browser is gone, and only a new one helps.
    broken: Arc<AtomicBool>,
    eyes: Eyes,
    pixels: Vec<u8>,
}

impl Panel {
    /// `folder` is for what the browser keeps.
    pub fn open(folder: PathBuf, size: Size, zoom: Zoom, address: Address) -> Result<Self, String> {
        let (orders, list) = channel();
        let (tell, told) = channel();
        let broken = Arc::new(AtomicBool::new(false));
        let breaks = broken.clone();
        let browser = thread::Builder::new()
            .name("panel".into())
            .spawn(move || browse(&folder, size, zoom, address, &list, &tell, &breaks))
            .map_err(|error| error.to_string())?;
        let made = told.recv_timeout(PATIENCE).map_err(|_| "cannot open the panel: no answer".to_string())?;
        let (window, item) = made.map_err(|error| format!("cannot open the panel: {error}"))?;
        let hand = Hand { orders, window };
        let eyes = Eyes::new(&item, size).map_err(|error| {
            hand.order(Order::Quit);
            format!("cannot see the panel: {error}")
        })?;
        let pixels = vec![0; (size.0 * size.1 * 4) as usize];
        Ok(Self { hand, browser: Some(browser), broken, eyes, pixels })
    }

    pub fn hand(&self) -> Hand {
        self.hand.clone()
    }

    pub fn broken(&self) -> bool {
        self.broken.load(Ordering::Relaxed)
    }

    pub fn grab(&mut self) -> Grab {
        self.eyes.next(&mut self.pixels).unwrap_or_else(|error| {
            warn!("no picture of the panel: {error}");
            self.broken.store(true, Ordering::Relaxed);
            Grab::Same
        })
    }

    /// Blue first, four bytes for each pixel.
    pub fn pixels(&self) -> &[u8] {
        &self.pixels
    }
}

impl Drop for Panel {
    fn drop(&mut self) {
        self.eyes.close();
        self.hand.order(Order::Quit);
        if let Some(browser) = self.browser.take() {
            let _ = browser.join();
        }
    }
}

// ---- pictures

/// Gets every new picture from the graphics card.
struct Eyes {
    context: ID3D11DeviceContext,
    pool: Direct3D11CaptureFramePool,
    session: GraphicsCaptureSession,
    /// The picture where the processor can read it.
    readable: ID3D11Texture2D,
    line: usize,
}

impl Eyes {
    fn new(item: &GraphicsCaptureItem, size: Size) -> Result<Self, Error> {
        let (device, context) = card(D3D_DRIVER_TYPE_HARDWARE).or_else(|_| card(D3D_DRIVER_TYPE_WARP))?;
        let direct: IDirect3DDevice =
            unsafe { CreateDirect3D11DeviceFromDXGIDevice(&device.cast::<IDXGIDevice>()?)? }.cast()?;
        let whole = SizeInt32 { Width: size.0 as i32, Height: size.1 as i32 };
        let pool = Direct3D11CaptureFramePool::CreateFreeThreaded(
            &direct,
            DirectXPixelFormat::B8G8R8A8UIntNormalized,
            2,
            whole,
        )?;
        let session = pool.CreateCaptureSession(item)?;
        session.StartCapture()?;
        let readable = texture(&device, size, 0, D3D11_USAGE_STAGING)?;
        Ok(Self { context, pool, session, readable, line: size.0 as usize * 4 })
    }

    /// Writes the newest picture into `pixels`, if there is one. Windows also says when it was made,
    /// but not the truth.
    fn next(&self, pixels: &mut [u8]) -> Result<Grab, Error> {
        let mut last = None;
        while let Ok(frame) = self.pool.TryGetNextFrame() {
            last = Some(frame);
        }
        let Some(frame) = last else { return Ok(Grab::Same) };
        let picture: ID3D11Texture2D =
            unsafe { frame.Surface()?.cast::<IDirect3DDxgiInterfaceAccess>()?.GetInterface()? };
        let mut mapped = D3D11_MAPPED_SUBRESOURCE::default();
        unsafe {
            self.context.CopyResource(&self.readable, &picture);
            self.context.Map(&self.readable, 0, D3D11_MAP_READ, 0, Some(&mut mapped))?;
            for (row, to) in pixels.chunks_exact_mut(self.line).enumerate() {
                // SAFETY: the card gives `RowPitch` bytes for each row, which is at least `line`.
                let from = mapped.pData.cast::<u8>().add(row * mapped.RowPitch as usize);
                to.copy_from_slice(std::slice::from_raw_parts(from, self.line));
            }
            self.context.Unmap(&self.readable, 0);
        }
        Ok(Grab::New)
    }

    fn close(&self) {
        let _ = self.session.Close();
        let _ = self.pool.Close();
    }
}

fn card(kind: D3D_DRIVER_TYPE) -> Result<(ID3D11Device, ID3D11DeviceContext), Error> {
    let (mut device, mut context) = (None, None);
    unsafe {
        D3D11CreateDevice(
            None,
            kind,
            HMODULE::default(),
            D3D11_CREATE_DEVICE_BGRA_SUPPORT,
            None,
            D3D11_SDK_VERSION,
            Some(&mut device),
            None,
            Some(&mut context),
        )?;
    }
    device.zip(context).ok_or(E_POINTER.into())
}

// ---- the browser

type Made = Result<(isize, GraphicsCaptureItem), Error>;

/// The thread of the browser, until it is told to quit.
fn browse(
    folder: &std::path::Path,
    size: Size,
    zoom: Zoom,
    address: Address,
    orders: &Receiver<Order>,
    tell: &Sender<Made>,
    broken: &Arc<AtomicBool>,
) {
    unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        match Browser::open(folder, size, zoom, address, broken.clone()) {
            Err(error) => _ = tell.send(Err(error)),
            Ok((mut browser, item)) => {
                let _ = tell.send(Ok((browser.window.0 as isize, item)));
                browser.run(orders);
                browser.close();
            }
        }
        CoUninitialize();
    }
}

struct Browser {
    window: HWND,
    environment: ICoreWebView2Environment3,
    composition: ICoreWebView2CompositionController,
    controller: ICoreWebView2Controller,
    page: ICoreWebView2,
    /// The fingers on it.
    down: BTreeSet<u32>,
    /// How much larger the display is than usual.
    scale: f64,
    zoom: Zoom,
    /// The zoom it has now.
    zoomed: u8,
    address: Address,
    /// What it shows now. None while it shows that it waits.
    shown: Arc<Mutex<Option<String>>>,
    /// The visuals only live as long as these.
    _compositor: Compositor,
    _queue: DispatcherQueueController,
}

impl Browser {
    unsafe fn open(
        folder: &std::path::Path,
        size: Size,
        zoom: Zoom,
        address: Address,
        broken: Arc<AtomicBool>,
    ) -> Result<(Self, GraphicsCaptureItem), Error> {
        unsafe {
            let queue = CreateDispatcherQueueController(DispatcherQueueOptions {
                dwSize: size_of::<DispatcherQueueOptions>() as u32,
                threadType: DQTYPE_THREAD_CURRENT,
                apartmentType: DQTAT_COM_NONE,
            })?;
            // Only for messages: nobody can ever see it.
            let window = CreateWindowExW(
                WINDOW_EX_STYLE(0),
                w!("STATIC"),
                PCWSTR::null(),
                WINDOW_STYLE(0),
                0,
                0,
                0,
                0,
                Some(HWND_MESSAGE),
                None,
                None,
                None,
            )?;
            let compositor = Compositor::new()?;
            let root = compositor.CreateContainerVisual()?;
            let area = Vector2 { X: size.0 as f32, Y: size.1 as f32 };
            root.SetSize(area)?;
            root.SetIsVisible(true)?;
            let inside = compositor.CreateContainerVisual()?;
            inside.SetSize(area)?;
            root.Children()?.InsertAtTop(&inside)?;

            let environment = environment(folder)?;
            let composition = composition(&environment, window)?;
            composition.SetRootVisualTarget(&inside)?;
            let controller: ICoreWebView2Controller = composition.cast()?;
            controller.SetBounds(RECT { left: 0, top: 0, right: size.0 as i32, bottom: size.1 as i32 })?;
            let exact: ICoreWebView2Controller3 = controller.cast()?;
            exact.SetShouldDetectMonitorScaleChanges(false)?;
            let larger = |side: u32, usual: u32| f64::from(side) / f64::from(usual);
            let scale = larger(size.0, USUAL.0).min(larger(size.1, USUAL.1)).max(1.0);
            exact.SetDefaultBackgroundColor(COREWEBVIEW2_COLOR { A: 255, R: 0, G: 0, B: 0 })?;
            controller.SetIsVisible(true)?;
            let page = controller.CoreWebView2()?;
            let shown = Arc::new(Mutex::new(None));
            prepare(&page, &shown, broken)?;
            let item = GraphicsCaptureItem::CreateFromVisual(&root)?;
            SetTimer(Some(window), 1, LOOK_AGAIN, None);
            let mut browser = Self {
                window,
                environment,
                composition,
                controller,
                page,
                down: BTreeSet::new(),
                scale,
                zoom,
                zoomed: 0,
                address,
                shown,
                _compositor: compositor,
                _queue: queue,
            };
            browser.fit();
            browser.look();
            if browser.lock().is_none() {
                browser.wait_page();
            }
            Ok((browser, item))
        }
    }

    fn run(&mut self, orders: &Receiver<Order>) {
        let (mut message, mut looks) = (MSG::default(), 0);
        while unsafe { GetMessageW(&mut message, None, 0, 0) }.as_bool() {
            if message.hwnd == self.window && message.message == WM_APP {
                while let Ok(order) = orders.try_recv() {
                    match order {
                        Order::Quit => return,
                        Order::Finger(number, kind, at) => {
                            if let Err(error) = self.finger(number, kind, at) {
                                warn!("the panel refused a touch: {error}");
                            }
                        }
                    }
                }
            } else if message.hwnd == self.window && message.message == WM_TIMER {
                self.fit();
                looks += 1;
                if looks % ADDRESS == 0 {
                    self.look();
                }
            } else {
                unsafe {
                    let _ = TranslateMessage(&message);
                    DispatchMessageW(&message);
                }
            }
        }
    }

    fn lock(&self) -> MutexGuard<'_, Option<String>> {
        self.shown.lock().unwrap_or_else(|broken| broken.into_inner())
    }

    /// Makes the page as large as was chosen.
    fn fit(&mut self) {
        let zoom = self.zoom.load(Ordering::Relaxed);
        if zoom != self.zoomed {
            self.zoomed = zoom;
            let scale = self.scale * f64::from(zoom) / 100.0;
            let done = self.controller.cast::<ICoreWebView2Controller3>();
            if let Err(error) = done.and_then(|exact| unsafe { exact.SetRasterizationScale(scale) }) {
                warn!("the panel keeps its size: {error}");
            }
        }
    }

    /// Goes to the page if it is elsewhere now, or came back.
    fn look(&self) {
        let mut shown = self.lock();
        let now = (self.address)(shown.as_deref());
        if now == *shown {
            return;
        }
        *shown = now.clone();
        drop(shown);
        match now {
            Some(address) => {
                info!("the panel shows {address}");
                let _ = unsafe { self.page.Navigate(&HSTRING::from(address)) };
            }
            None => self.wait_page(),
        }
    }

    fn wait_page(&self) {
        let _ = unsafe { self.page.NavigateToString(&HSTRING::from(WAITING)) };
    }

    fn finger(&mut self, number: u32, kind: Kind, (x, y): (i32, i32)) -> Result<(), Error> {
        // Its beginning can have been on what was shown before.
        let known = match kind {
            Kind::Down => self.down.insert(number),
            Kind::Move => self.down.contains(&number),
            Kind::Up => self.down.remove(&number),
        };
        if !known {
            return Ok(());
        }
        let near = POINTER_FLAG_INRANGE | POINTER_FLAG_INCONTACT;
        let (event, flags) = match kind {
            Kind::Down => (COREWEBVIEW2_POINTER_EVENT_KIND_DOWN, POINTER_FLAG_DOWN | near),
            Kind::Move => (COREWEBVIEW2_POINTER_EVENT_KIND_UPDATE, POINTER_FLAG_UPDATE | near),
            Kind::Up => (COREWEBVIEW2_POINTER_EVENT_KIND_UP, POINTER_FLAG_UP),
        };
        let (at, around) = (POINT { x, y }, RECT { left: x - 2, top: y - 2, right: x + 2, bottom: y + 2 });
        unsafe {
            let about = self.environment.CreateCoreWebView2PointerInfo()?;
            about.SetPointerKind(PT_TOUCH.0 as u32)?;
            about.SetPointerId(number + 1)?;
            about.SetPointerFlags(flags.0)?;
            about.SetPixelLocation(at)?;
            about.SetPixelLocationRaw(at)?;
            about.SetTouchContact(around)?;
            about.SetTouchContactRaw(around)?;
            about.SetTouchMask(TOUCH_MASK_CONTACTAREA | TOUCH_MASK_PRESSURE)?;
            about.SetTouchPressure(512)?;
            self.composition.SendPointerInput(event, &about)
        }
    }

    fn close(self) {
        unsafe {
            let _ = self.controller.Close();
            let _ = DestroyWindow(self.window);
        }
    }
}

const WAITING: &str = "<!doctype html><meta charset=utf-8><style>html{height:100%;background:#000;color:#9a9a9a;\
     font:28px system-ui,sans-serif;display:grid;place-content:center}</style>Waiting for PhoneBox…";

fn environment(folder: &std::path::Path) -> Result<ICoreWebView2Environment3, Error> {
    let (tell, told) = channel();
    let folder = HSTRING::from(folder.as_os_str());
    CreateCoreWebView2EnvironmentCompletedHandler::wait_for_async_operation(
        Box::new(move |done| unsafe {
            let options = CoreWebView2EnvironmentOptions::default();
            // It would stop drawing, because it is on no screen.
            options.set_additional_browser_arguments("--disable-features=CalculateNativeWinOcclusion".into());
            // As on a phone: thin, and only while something is scrolled.
            options.set_scroll_bar_style(COREWEBVIEW2_SCROLLBAR_STYLE_FLUENT_OVERLAY);
            let options: ICoreWebView2EnvironmentOptions = options.into();
            CreateCoreWebView2EnvironmentWithOptions(PCWSTR::null(), &folder, &options, &done)
                .map_err(webview2_com::Error::WindowsError)
        }),
        Box::new(move |result, made| {
            let _ = tell.send(result.and_then(|()| made.ok_or(E_POINTER.into())));
            Ok(())
        }),
    )
    .map_err(plain)?;
    told.recv().map_err(|_| Error::from(E_POINTER))??.cast()
}

fn composition(
    environment: &ICoreWebView2Environment3,
    window: HWND,
) -> Result<ICoreWebView2CompositionController, Error> {
    let (tell, told) = channel();
    let environment = environment.clone();
    CreateCoreWebView2CompositionControllerCompletedHandler::wait_for_async_operation(
        Box::new(move |done| unsafe {
            environment
                .CreateCoreWebView2CompositionController(window, &done)
                .map_err(webview2_com::Error::WindowsError)
        }),
        Box::new(move |result, made| {
            let _ = tell.send(result.and_then(|()| made.ok_or(E_POINTER.into())));
            Ok(())
        }),
    )
    .map_err(plain)?;
    told.recv().map_err(|_| Error::from(E_POINTER))?
}

fn plain(error: webview2_com::Error) -> Error {
    match error {
        webview2_com::Error::WindowsError(error) => error,
        _ => E_POINTER.into(),
    }
}

/// Takes from the page what only makes sense in front of a PC, and keeps it on its own site.
unsafe fn prepare(
    page: &ICoreWebView2,
    shown: &Arc<Mutex<Option<String>>>,
    broken: Arc<AtomicBool>,
) -> Result<(), Error> {
    let mut token = 0;
    unsafe {
        let settings = page.Settings()?;
        settings.SetAreDefaultContextMenusEnabled(false)?;
        settings.SetAreDefaultScriptDialogsEnabled(false)?;
        settings.SetAreDevToolsEnabled(false)?;
        settings.SetIsStatusBarEnabled(false)?;
        settings.SetIsZoomControlEnabled(false)?;
        settings.SetIsBuiltInErrorPageEnabled(false)?;
        page.add_NewWindowRequested(
            &NewWindowRequestedEventHandler::create(Box::new(|_, about| {
                about.map_or(Ok(()), |about| about.SetHandled(true))
            })),
            &mut token,
        )?;
        page.add_PermissionRequested(
            &PermissionRequestedEventHandler::create(Box::new(|_, about| {
                about.map_or(Ok(()), |about| about.SetState(COREWEBVIEW2_PERMISSION_STATE_DENY))
            })),
            &mut token,
        )?;
        page.cast::<ICoreWebView2_4>()?.add_DownloadStarting(
            &DownloadStartingEventHandler::create(Box::new(|_, about| {
                about.map_or(Ok(()), |about| about.SetCancel(true))
            })),
            &mut token,
        )?;
        let allowed = shown.clone();
        page.add_NavigationStarting(
            &NavigationStartingEventHandler::create(Box::new(move |_, about| {
                let Some(about) = about else { return Ok(()) };
                let mut address = windows::core::PWSTR::null();
                about.Uri(&mut address)?;
                let address = take_pwstr(address);
                let allowed = allowed.lock().unwrap_or_else(|broken| broken.into_inner());
                if address.starts_with("data:") || allowed.as_ref().is_some_and(|own| site(own) == site(&address)) {
                    return Ok(());
                }
                warn!("the panel wanted to go to {}", site(&address));
                about.SetCancel(true)
            })),
            &mut token,
        )?;
        let tried = shown.clone();
        page.add_NavigationCompleted(
            &NavigationCompletedEventHandler::create(Box::new(move |page, about| {
                let Some((page, about)) = page.zip(about) else { return Ok(()) };
                let mut worked = windows::core::BOOL::default();
                about.IsSuccess(&mut worked)?;
                let mut problem = COREWEBVIEW2_WEB_ERROR_STATUS_UNKNOWN;
                about.WebErrorStatus(&mut problem)?;
                // Canceled is what another page came instead of.
                if !worked.as_bool() && problem != COREWEBVIEW2_WEB_ERROR_STATUS_OPERATION_CANCELED {
                    // The timer tries again.
                    *tried.lock().unwrap_or_else(|broken| broken.into_inner()) = None;
                    return page.NavigateToString(&HSTRING::from(WAITING));
                }
                Ok(())
            })),
            &mut token,
        )?;
        page.add_ProcessFailed(
            &ProcessFailedEventHandler::create(Box::new(move |_, _| {
                warn!("the browser of the panel stopped");
                broken.store(true, Ordering::Relaxed);
                Ok(())
            })),
            &mut token,
        )?;
    }
    Ok(())
}

/// The part of an address that names the site.
fn site(address: &str) -> &str {
    let start = address.find("://").map_or(0, |at| at + 3);
    let end = address[start..].find(['/', '?', '#']).map_or(address.len(), |at| start + at);
    &address[..end]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn knows_the_site_of_an_address() {
        assert_eq!(site("http://127.0.0.1:8770/panel/?device=hub"), "http://127.0.0.1:8770");
        assert_eq!(site("http://127.0.0.1:8770"), "http://127.0.0.1:8770");
        assert_ne!(site("http://127.0.0.1:87701/panel/"), "http://127.0.0.1:8770");
    }
}
