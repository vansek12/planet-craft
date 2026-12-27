//! Native window geometry lives outside the game library. Store logical sizes and
//! offsets within a monitor's *work area* (not desktop origin or physical pixels).
use serde::{Deserialize, Serialize};
use std::{path::PathBuf, sync::Mutex};
use tauri::{Emitter, Manager, Monitor, PhysicalPosition, PhysicalSize, State, WebviewWindow};

#[derive(Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Command,
    Library,
    Workspace,
    #[serde(alias = "control")]
    Settings,
}
// Routes are contents of a single, user-sized native window. Only hidden
// startup placement may select dimensions; material/chrome may follow a route.
const MAIN_SIZE: (f64, f64) = (920., 580.);
const MAIN_MIN: (f64, f64) = (460., 300.);
#[derive(Clone, Debug, Serialize, Deserialize)]
struct Geo {
    monitor: Option<String>,
    // logical offsets in the original monitor's work area; can be negative while dragging
    left: f64,
    top: f64,
    width: f64,
    height: f64,
    maximized: bool,
}
impl Geo {
    fn valid(&self) -> bool {
        [self.left, self.top, self.width, self.height]
            .iter()
            .all(|v| v.is_finite())
            && self.width > 0.
            && self.height > 0.
    }
}
#[derive(Serialize, Deserialize)]
#[serde(default)]
struct Book {
    launch_size_revision: u8,
    remember: bool,
    command: Option<Geo>,
    library: Option<Geo>,
    workspace: Option<Geo>,
    control: Option<Geo>,
}
impl Default for Book {
    fn default() -> Self {
        Self { launch_size_revision: 0, remember: true, command: None, library: None, workspace: None, control: None }
    }
}
impl Book {
    fn upgrade_launch_size(&mut self) {
        if self.launch_size_revision != 0 { return; }
        self.launch_size_revision = 1;
        if let Some(g) = self.command.as_mut() {
            // Only migrate the previous preset. A later manual 840x530 is intentional.
            if (g.width, g.height) == (840., 530.) {
                g.left -= (MAIN_SIZE.0 - g.width) / 2.;
                g.top -= (MAIN_SIZE.1 - g.height) / 2.;
                (g.width, g.height) = MAIN_SIZE;
            }
        }
    }
}
// Read and write the original Home field so upgrading preserves the person's
// launcher position and size. Old family placements remain intact on disk,
// but never take ownership of the live/shared window.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Navigation {
    tab: String,
    setting_key: Option<String>,
}
impl Navigation {
    fn new(tab: Option<String>, key: Option<String>) -> Result<Self, String> {
        fn id(s: &str) -> bool {
            !s.is_empty()
                && s.len() <= 96
                && s.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'.' | b':'))
        }
        let tab = tab
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "appearance".into());
        if !id(&tab) || key.as_deref().is_some_and(|s| !s.is_empty() && !id(s)) {
            return Err("Invalid preferences destination".into());
        }
        Ok(Self {
            tab,
            setting_key: key.filter(|s| !s.is_empty()),
        })
    }
}
// Single-use presentation gate. No document/module error may strand a hidden
// HWND; the independent native deadline invokes the same presenter.
#[derive(Default)]
struct StartupGate {
    presented: bool,
    maximized: bool,
    live_fallback_scheduled: bool,
}
impl StartupGate {
    fn allows_cached_stage(&self) -> bool { !self.presented && !self.live_fallback_scheduled }
    fn reserve_live_fallback(&mut self) -> bool {
        if self.presented || self.live_fallback_scheduled { return false; }
        self.live_fallback_scheduled = true;
        true
    }
    fn claim(&mut self) -> Option<bool> {
        if self.presented { return None; }
        self.presented = true;
        Some(self.maximized)
    }
}
struct Inner {
    startup: StartupGate,
    #[cfg(windows)]
    corner_radius: u32,
    #[cfg(windows)]
    custom_corners: Option<bool>,
    mode: Mode,
    home: bool,
    #[cfg(windows)]
    window_theme: Option<crate::window_material::ResolvedTheme>,
    book: Book,
    path: Option<PathBuf>,
}
pub struct Store {
    inner: Mutex<Inner>,
    persist_gate: Mutex<()>,
}
#[cfg(windows)]
pub(crate) fn main_chrome_state(
    w: &WebviewWindow,
    set_theme: Option<crate::window_material::ResolvedTheme>,
) -> Option<crate::window_material::ChromeProfile> {
    use crate::window_material::ChromeProfile;
    if w.label() != "main" {
        return None;
    }
    let state = w.try_state::<Store>()?;
    let mut i = state.lock();
    if let Some(theme) = set_theme {
        if i.window_theme != Some(theme) { i.custom_corners = None; }
        i.window_theme = Some(theme);
    }
    i.window_theme.map(|theme| ChromeProfile { theme, surface: chrome_surface(i.mode, i.home) })
}
#[cfg(windows)]
fn chrome_surface(mode: Mode, home: bool) -> crate::window_material::ChromeSurface {
    use crate::window_material::ChromeSurface;
    match mode {
        Mode::Command if home => ChromeSurface::Home,
        Mode::Command | Mode::Library => ChromeSurface::Compact,
        Mode::Settings => ChromeSurface::Settings,
        Mode::Workspace => ChromeSurface::Workspace,
    }
}
impl Store {
    fn lock(&self) -> std::sync::MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }
    fn remembered(&self) -> Option<Geo> {
        let i=self.lock();
        i.book.remember.then(|| i.book.command.clone()).flatten().filter(Geo::valid)
    }
    fn persist(&self, g: Geo) {
        {
            let mut i=self.lock();
            if !i.book.remember { return; }
            i.book.command = Some(g);
        }
        self.persist_book();
    }
    fn persist_book(&self) {
        // Keep disk replacement serialized without holding the window state
        // mutex while waiting for filesystem I/O. GUI reads remain short.
        let _writer = self.persist_gate.lock().unwrap_or_else(|e| e.into_inner());
        let serialized = {
            let i = self.lock();
            i.path.as_ref().and_then(|path| {
                serde_json::to_vec(&i.book)
                    .ok()
                    .map(|bytes| (path.clone(), bytes))
            })
        };
        if let Some((path, bytes)) = serialized {
            if let Err(e) = crate::storage::atomic(&path, &bytes) {
                eprintln!("Window geometry was not saved: {e}");
            }
        }
    }
}
#[cfg(windows)]
pub(crate) fn main_corner_radius(w: &WebviewWindow, value: Option<u32>) -> u32 {
    use crate::window_shape::{COMPACT_RADIUS_DP, MIN_RADIUS_DP, MAX_RADIUS_DP};
    let Some(state) = w.try_state::<Store>() else { return COMPACT_RADIUS_DP; };
    let mut i = state.lock();
    if let Some(radius) = value {
        i.corner_radius = radius.clamp(MIN_RADIUS_DP, MAX_RADIUS_DP);
    }
    i.corner_radius
}
// The requested geometry mode is independent of temporary Acrylic availability/focus.
#[cfg(windows)]
pub(crate) fn main_custom_corners(w: &WebviewWindow, value: Option<bool>, default: bool) -> bool {
    if w.label() != "main" { return value.unwrap_or(default); }
    let Some(state) = w.try_state::<Store>() else { return value.unwrap_or(default); };
    let mut i = state.lock();
    if let Some(custom) = value { i.custom_corners = Some(custom); }
    i.custom_corners.unwrap_or(default)
}
pub(crate) fn set_remember_geometry(w: &WebviewWindow, value: Option<bool>) {
    if w.label() != "main" { return; }
    if let (Some(remember),Some(st)) = (value,w.try_state::<Store>()) {
        let changed = {
            let mut i = st.lock();
            let changed = i.book.remember != remember;
            i.book.remember = remember;
            changed
        };
        if changed { st.persist_book(); }
    }
}
pub(crate) fn startup_pending(w: &WebviewWindow) -> bool {
    w.label() == "main" && w.try_state::<Store>().is_some_and(|s| !s.lock().startup.presented)
}
pub(crate) fn startup_cached_stage_allowed(w: &WebviewWindow) -> bool {
    w.label() == "main" && w.try_state::<Store>().is_some_and(|s| s.lock().startup.allows_cached_stage())
}
#[cfg(windows)]
pub(crate) fn startup_maximized(w: &WebviewWindow) -> bool {
    w.try_state::<Store>().is_some_and(|s| s.lock().startup.maximized)
}
// Only called on the GUI owner. Claim before ShowWindow sends nested events.
pub(crate) fn present_startup(w: &WebviewWindow) -> Result<(), String> {
    let Some(st) = w.try_state::<Store>() else { return Err("Startup state unavailable".into()); };
    let Some(maximized) = st.lock().startup.claim() else { return Ok(()); };
    if maximized {
        // Maximize is allowed to make a previously hidden HWND visible;
        // it must run AFTER material/outline preparation.
        if let Err(e) = w.maximize() { eprintln!("Initial maximized placement unavailable: {e}"); }
    }
    if let Err(e) = w.show() {
        st.lock().startup.presented = false;
        return Err(err(e));
    }
    eprintln!("Startup frame presented.");
    let _ = w.emit("pc-startup-presented", ());
    Ok(())
}
#[tauri::command]
pub fn startup_frame(window: WebviewWindow, theme: String, dark: bool, ready: bool, corner_radius: Option<u32>) -> Result<(), String> {
    if window.label() != "main" { return Err("Only the main window has a startup frame".into()); }
    if !startup_pending(&window) || (!ready && !startup_cached_stage_allowed(&window)) { return Ok(()); }
    #[cfg(windows)]
    {
        crate::window_material::prepare_startup_frame(
            &window, Some(crate::window_material::ResolvedTheme::resolve(Some(theme.as_str()), dark)), corner_radius, ready
        )
    }
    #[cfg(not(windows))]
    {
        let _ = (theme, dark, corner_radius);
        if ready { present_startup(&window) } else { Ok(()) }
    }
}
// This IPC is sent only after the real Vue DOM has committed and the
// startup splash has been made inert. A hidden/nonforeground WebView can
// clamp both rAF and its nominal 150ms timeout to nearly a second. Preserve
// that same paint grace, but on the native runtime; the renderer's two-RAF
// path may still present first. Do not disturb the 3s recovery deadline.
#[tauri::command]
pub fn schedule_startup_frame(window: WebviewWindow, theme: String, dark: bool, corner_radius: Option<u32>) -> Result<(), String> {
    if window.label() != "main" { return Err("Only the main window has a startup frame".into()); }
    let Some(st) = window.try_state::<Store>() else { return Err("Startup state unavailable".into()); };
    let reserved = {
        let mut i = st.lock();
        if i.startup.presented { return Ok(()); }
        #[cfg(windows)]
        {
            use crate::window_shape::{MIN_RADIUS_DP, MAX_RADIUS_DP};
            // Store the live preference rather than replaying a stale captured
            // splash theme/radius from the timer. Later live material reads or
            // the renderer's own ready notification can still supersede it.
            i.window_theme = Some(crate::window_material::ResolvedTheme::resolve(Some(theme.as_str()), dark));
            if let Some(radius) = corner_radius { i.corner_radius = radius.clamp(MIN_RADIUS_DP, MAX_RADIUS_DP); }
        }
        #[cfg(not(windows))]
        let _ = (theme, dark, corner_radius);
        i.startup.reserve_live_fallback()
    };
    if !reserved { return Ok(()); }
    drop(st);
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(150)).await;
        if !startup_pending(&window) { return; }
        #[cfg(windows)]
        if let Err(e) = crate::window_material::prepare_startup_frame(&window, None, None, true) {
            eprintln!("Live startup fallback unavailable: {e}");
        }
        #[cfg(not(windows))]
        {
            let owner = window.clone();
            let _ = window.run_on_main_thread(move || { let _ = present_startup(&owner); });
        }
    });
    Ok(())
}
fn err<T: std::fmt::Display>(e: T) -> String {
    e.to_string()
}
fn monitor(w: &WebviewWindow) -> Result<Monitor, String> {
    w.current_monitor()
        .map_err(err)?
        .or(w.primary_monitor().map_err(err)?)
        .ok_or_else(|| "No connected monitor".into())
}
#[derive(Clone, Copy, Debug, PartialEq)]
struct Bounds {
    x: i32,
    y: i32,
    w: u32,
    h: u32,
}
fn pixel(v: f64) -> u32 {
    v.round().clamp(1., i32::MAX as f64) as u32
}
fn target(
    work: Bounds,
    scale: f64,
    saved: Option<&Geo>,
    same_monitor: bool,
) -> Bounds {
    let scale = if scale.is_finite() && scale > 0. {
        scale
    } else {
        1.
    };
    let (dw, dh) = MAIN_SIZE;
    let (mw, mh) = MAIN_MIN;
    let g = saved.filter(|s| s.valid());
    let w = pixel(g.map_or(dw, |s| s.width).max(mw) * scale).min(work.w.max(1));
    let h = pixel(g.map_or(dh, |s| s.height).max(mh) * scale).min(work.h.max(1));
    let dx = work.w.saturating_sub(w);
    let dy = work.h.saturating_sub(h);
    let offset = |n: f64, max: u32| n.round().clamp(0., max as f64) as i32;
    let pos = g.filter(|_| same_monitor);
    Bounds {
        x: work
            .x
            .saturating_add(offset(pos.map_or(dx as f64 / 2., |g| g.left * scale), dx)),
        y: work
            .y
            .saturating_add(offset(pos.map_or(dy as f64 / 2., |g| g.top * scale), dy)),
        w,
        h,
    }
}
// Tauri's size is the client area, while positions and native shadow/resize
// gutters use the outer HWND. Budget those real measured margins before placing
// or centering, including at a different monitor DPI. Manual geometry remains
// untouched on navigation.
fn scaled_frame_margins(width: u32, height: u32, from: f64, to: f64) -> (u32, u32) {
    let ratio = if from.is_finite() && to.is_finite() && from > 0. && to > 0. {
        to / from
    } else {
        1.
    };
    let px = |n: u32| ((n as f64 * ratio).ceil()).clamp(0., 512.) as u32;
    (px(width), px(height))
}
fn frame_margins(w: &WebviewWindow, target_scale: f64) -> (u32, u32) {
    let (Ok(inner), Ok(outer), Ok(scale)) = (w.inner_size(), w.outer_size(), w.scale_factor())
    else {
        return (0, 0);
    };
    if inner.width == 0 || inner.height == 0 {
        return (0, 0);
    }
    scaled_frame_margins(
        outer.width.saturating_sub(inner.width),
        outer.height.saturating_sub(inner.height),
        scale,
        target_scale,
    )
}
fn target_with_frame(
    work: Bounds,
    scale: f64,
    g: Option<&Geo>,
    same: bool,
    margins: (u32, u32),
) -> Bounds {
    let available = Bounds {
        w: work.w.saturating_sub(margins.0).max(1),
        h: work.h.saturating_sub(margins.1).max(1),
        ..work
    };
    target(available, scale, g, same)
}
fn area(m: &Monitor) -> Bounds {
    let a = m.work_area();
    Bounds {
        x: a.position.x,
        y: a.position.y,
        w: a.size.width,
        h: a.size.height,
    }
}
fn canonical_origin(w:&WebviewWindow,x:i32,y:i32,scale:f64)->(i32,i32){
    #[cfg(windows)]
    {let (dx,dy)=crate::window_shape::offset(w,scale);(x.saturating_sub(dx),y.saturating_sub(dy))}
    #[cfg(not(windows))]
    {let _=(w,scale);(x,y)}
}
fn translate_saved_bounds(mut b:Bounds,work:Bounds,margins:(u32,u32),offset:(i32,i32))->Bounds {
    // When the custom frame is active its outer origin equals the visible
    // client position, unlike the ordinary DWM invisible resize insets.
    // Saved geometry still uses its existing canonical native outer origin.
    let max_x=work.x.saturating_add(work.w.saturating_sub(b.w.saturating_add(margins.0)).min(i32::MAX as u32) as i32);
    let max_y=work.y.saturating_add(work.h.saturating_sub(b.h.saturating_add(margins.1)).min(i32::MAX as u32) as i32);
    b.x=b.x.saturating_add(offset.0).clamp(work.x,max_x);
    b.y=b.y.saturating_add(offset.1).clamp(work.y,max_y);
    b
}
fn native_target(w:&WebviewWindow,work:Bounds,scale:f64,g:Option<&Geo>,same:bool,margins:(u32,u32))->Bounds{
    let b=target_with_frame(work,scale,g,same,margins);
    #[cfg(windows)]
    if same&&g.is_some() {
        let offset=crate::window_shape::offset(w,scale);
        return translate_saved_bounds(b,work,margins,offset);
    }
    let _=w;
    b
}
fn capture(w: &WebviewWindow, previous: Option<Geo>) -> Result<Geo, String> {
    let m = monitor(w)?;
    let scale = m.scale_factor();
    let a = area(&m);
    let max = w.is_maximized().map_err(err)?;
    let min = w.is_minimized().map_err(err)?;
    if max || min {
        #[cfg(windows)]
        {
            use windows::Win32::UI::WindowsAndMessaging::{
                GetWindowPlacement, WINDOWPLACEMENT, WPF_RESTORETOMAXIMIZED,
            };
            let mut p = WINDOWPLACEMENT {
                length: std::mem::size_of::<WINDOWPLACEMENT>() as u32,
                ..Default::default()
            };
            if unsafe { GetWindowPlacement(w.hwnd().map_err(err)?, &mut p) }.is_ok() {
                // WINDOWPLACEMENT.rcNormalPosition is in workspace coordinates for a normal top-level window.
                let r = p.rcNormalPosition;
                if r.right > r.left && r.bottom > r.top {
                    let (x,y)=canonical_origin(w,r.left,r.top,scale);
                    return Ok(Geo {
                        monitor: m.name().cloned(),
                        left: (f64::from(x) - f64::from(m.position().x)) / scale,
                        top: (f64::from(y) - f64::from(m.position().y)) / scale,
                        width: f64::from(r.right - r.left) / scale,
                        height: f64::from(r.bottom - r.top) / scale,
                        maximized: max || (min && p.flags.0 & WPF_RESTORETOMAXIMIZED.0 != 0),
                    });
                }
            }
        }
        let mut g = previous.ok_or("Window has no normal placement")?;
        g.maximized = max || g.maximized;
        return Ok(g);
    }
    let p = w.outer_position().map_err(err)?;
    let size = w.inner_size().map_err(err)?;
    if size.width == 0 || size.height == 0 {
        return Err("Window has no visible client area".into());
    }
    let (x,y)=canonical_origin(w,p.x,p.y,scale);
    Ok(Geo {
        monitor: m.name().cloned(),
        left: (f64::from(x) - f64::from(a.x)) / scale,
        top: (f64::from(y) - f64::from(a.y)) / scale,
        width: f64::from(size.width) / scale,
        height: f64::from(size.height) / scale,
        maximized: false,
    })
}
fn place(
    w: &WebviewWindow,
    g: Option<&Geo>,
    fallback: Monitor,
) -> Result<(), String> {
    let desired = g.and_then(|g| g.monitor.as_ref());
    let matched = desired.and_then(|n| {
        w.available_monitors()
            .ok()?
            .into_iter()
            .find(|m| m.name() == Some(n))
    });
    let same = matched.is_some() || desired.is_none();
    let m = matched.unwrap_or(fallback);
    if w.is_minimized().map_err(err)? {
        w.unminimize().map_err(err)?;
    }
    if w.is_maximized().map_err(err)? {
        w.unmaximize().map_err(err)?;
    }
    let margins = frame_margins(w, m.scale_factor());
    let b = native_target(w,area(&m), m.scale_factor(), g, same, margins);
    // Order matters across mixed-DPI displays: enter the target monitor first.
    w.set_position(PhysicalPosition::new(b.x, b.y))
        .map_err(err)?;
    w.set_size(PhysicalSize::new(b.w, b.h)).map_err(err)?;
    // Maximize may show a hidden Windows HWND before its first painted frame.
    // The startup gate restores that state at presentation instead.
    Ok(())
}
fn remember(w: &WebviewWindow, st: &Store) {
    if let Ok(g) = capture(w, st.remembered()) {
        st.persist(g);
    }
}
fn watch(w: &WebviewWindow) {
    // One lifecycle subscription for the single launcher WebView.
    let app = w.app_handle().clone();
    w.on_window_event(move |ev| {
        let Some(owner) = app.get_webview_window("main") else {
            return;
        };
        let st = app.state::<Store>();
        if let tauri::WindowEvent::CloseRequested { api, .. } = ev {
            // Normally the frontend handles the busy-close guard. A fatal
            // renderer cannot answer it; keep an active Java process/prepare
            // operation alive until completion rather than exiting the launcher.
            #[cfg(windows)]
            if crate::desktop::fatal_renderer_failed()
                && app
                    .try_state::<crate::AppState>()
                    .is_some_and(|s| s.running.lock().map(|r| !r.is_empty()).unwrap_or(true))
            {
                api.prevent_close();
                return;
            }
            #[cfg(not(windows))]
            let _ = api;
            // The busy guard may intercept CloseRequested. Leave the live
            // shell untouched; the HWND subclass releases its shadow at NCDESTROY.
            remember(&owner, &st);
        } else if let tauri::WindowEvent::Focused(focused) = ev {
            #[cfg(windows)]
            crate::window_material::focus_chrome(&owner, *focused);
        } else {
            // A native restore after starting maximized or changing material
            // while snapped may be the first safe occasion to install the
            // custom region. The existing active subclass needs no help here.
            #[cfg(windows)]
            if matches!(ev, tauri::WindowEvent::Resized(_) | tauri::WindowEvent::Moved(_)
                | tauri::WindowEvent::ScaleFactorChanged { .. })
            {
                crate::window_shape::retry_deferred(&owner);
            }
        }
    });
}
pub fn setup(app: &tauri::App) {
    let path = app
        .path()
        .app_config_dir()
        .ok()
        .map(|p| p.join("window-geometry-v1.json"));
    let mut book: Book = path
        .as_ref()
        .and_then(|p| std::fs::read(p).ok())
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default();
    book.upgrade_launch_size();
    let maximized = book.remember && book.command.as_ref().is_some_and(|g| g.valid() && g.maximized);
    app.manage(Store {
        inner: Mutex::new(Inner {
            startup: StartupGate { maximized, ..Default::default() },
            #[cfg(windows)]
            corner_radius: crate::window_shape::COMPACT_RADIUS_DP,
            #[cfg(windows)]
            custom_corners: None,
            mode: Mode::Command,
            home: true,
            #[cfg(windows)]
            window_theme: Some(crate::window_material::ResolvedTheme::Dark),
            book,
            path,
        }),
        persist_gate: Default::default(),
    });
    if let Some(main) = app.get_webview_window("main") {
        let st = app.state::<Store>();
        if let Err(e) = monitor(&main).and_then(|m| place(&main, st.remembered().as_ref(), m)) {
            eprintln!("Using default window position: {e}");
        }
        #[cfg(windows)]
        crate::window_material::prepare_chrome(&main);
        watch(&main);
        crate::window_activity::setup(&main);
        // The controller and native HWND are prepared while hidden. The
        // inline splash/renderer sends its ready frame; do not reveal a bare
        // transparent WebView. A bounded independent fail-open remains even
        // when scripts, fonts, renderer or data loading fail.
        let owner = main.clone();
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_secs(3)).await;
            if !startup_pending(&owner) { return; }
            eprintln!("Startup deadline reached; presenting the recovery frame.");
            #[cfg(windows)]
            {
                let _ = crate::window_material::prepare_startup_frame(&owner, None, None, true);
                tokio::time::sleep(std::time::Duration::from_millis(300)).await;
            }
            if startup_pending(&owner) {
                let fallback = owner.clone();
                let _ = owner.run_on_main_thread(move || {
                    if let Err(e) = present_startup(&fallback) { eprintln!("Window could not be shown: {e}"); }
                });
            }
        });
    }
}
#[tauri::command]
pub fn set_main_window_mode(
    window: WebviewWindow,
    mode: Mode,
    home: Option<bool>,
    st: State<'_, Store>,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Only the main window can change mode".into());
    }
    let is_home = mode == Mode::Command && home.unwrap_or(true);
    let _refresh_chrome = {
        let mut i = st.lock();
        if (i.mode, i.home) == (mode, is_home) {
            return Ok(());
        }
        #[cfg(windows)]
        let refresh = i.window_theme.is_some_and(|theme| {
            use crate::window_material::ChromeProfile;
            let previous = ChromeProfile { theme, surface: chrome_surface(i.mode, i.home) };
            let next = ChromeProfile { theme, surface: chrome_surface(mode, is_home) };
            !previous.same_visuals(next)
        });
        #[cfg(not(windows))]
        let refresh = false;
        // Never place/resize/recenter/unmaximize here. The OS already owns
        // the authoritative live rectangle, including a manual drag, Windows
        // Snap, a monitor/DPI change and a user resize in any presentation.
        i.mode = mode;
        i.home = is_home;
        refresh
    };
    #[cfg(windows)]
    if _refresh_chrome {
        crate::window_material::refresh_main_chrome(&window);
    }
    Ok(())
}
// Mixed-version frontend compatibility. Old clients can still submit content
// heights; growing/shrinking lists now scroll within the shared window.
#[tauri::command]
pub fn set_command_content_height(window: WebviewWindow) -> Result<bool, String> {
    if window.label() != "main" {
        return Err("Only the launcher owns its window placement".into());
    }
    Ok(false)
}
// Compatibility command for older call sites. Settings lives in main and never
// creates another HWND or writer now. Main's existing router receives navigation.
#[tauri::command]
pub async fn open_control_window(
    window: WebviewWindow,
    tab: Option<String>,
    setting_key: Option<String>,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Only the launcher opens preferences".into());
    }
    let nav = Navigation::new(tab, setting_key)?;
    window
        .emit_to(
            tauri::EventTarget::webview_window("main"),
            "pc-control-navigate",
            &nav,
        )
        .map_err(err)
}
#[tauri::command]
pub fn control_window_ready() -> Result<Option<Navigation>, String> {
    Err("Preferences are integrated in the main window".into())
}
// When the configured custom drive is absent, base_dir is only a placeholder.
// Permit repair and non-library commands, never silently use the default library.
fn allowed_without_root(cmd: &str) -> bool {
    matches!(
        cmd,
        "set_window_material"
            | "startup_frame"
            | "schedule_startup_frame"
            | "get_main_window_activity"
            | "set_main_window_mode"
            | "set_command_content_height"
            | "open_control_window"
            | "control_window_ready"
            | "load_launcher_data"
            | "pick_app_dir"
            | "set_app_dir"
            | "physical_memory_mb"
            | "get_hardware_info"
            | "open_gpu_preferences"
            | "pick_java"
            | "check_java"
            | "check_app_update"
            | "get_launch_on_boot"
            | "set_launch_on_boot"
            | "set_window_icon"
            | "open_url"
            | "search_mods"
            | "get_project_detail"
            | "get_project_versions"
            | "get_tags"
            | "elyby_login"
            | "set_discord_presence"
            | "clear_discord_presence"
            | "stop_instance"
            | "control_pack"
            | "cancel_local_input"
    )
}
/// Only the launcher has authoritative storage/game operations.
pub fn guard<F>(
    handler: F,
) -> impl Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync + 'static
where
    F: Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync + 'static,
{
    move |invoke| {
        let cmd = invoke.message.command();
        let webview = invoke.message.webview();
        if webview.label() != "main" {
            invoke
                .resolver
                .reject("This operation is only available to the main launcher");
            true
        } else if webview
            .try_state::<crate::AppState>()
            .is_some_and(|s| s.root_unavailable)
            && !allowed_without_root(cmd)
        {
            invoke.resolver.reject("ROOT_UNAVAILABLE");
            true
        } else {
            handler(invoke)
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn startup_claim_is_single_use_and_retains_saved_maximize() {
        let mut gate = StartupGate { maximized: true, ..Default::default() };
        assert!(gate.allows_cached_stage());
        assert!(gate.reserve_live_fallback());
        assert!(!gate.allows_cached_stage()); // stale cached splash can no longer replace the live theme
        assert!(!gate.reserve_live_fallback()); // duplicates never create multiple native timers
        assert_eq!(gate.claim(), Some(true));
        assert_eq!(gate.claim(), None); // renderer and native timer may race
        assert!(!gate.reserve_live_fallback());
        let mut fresh = StartupGate::default();
        assert_eq!(fresh.claim(), Some(false));
        assert!(!fresh.reserve_live_fallback()); // RAF won before an optional native notification
        assert!(allowed_without_root("startup_frame"));
        assert!(allowed_without_root("schedule_startup_frame"));
        assert!(allowed_without_root("get_main_window_activity"));
        assert!(allowed_without_root("get_hardware_info"));
        assert!(allowed_without_root("open_gpu_preferences"));
    }
    #[test]
    fn default_centers_in_actual_workarea_at_125_percent() {
        let a = Bounds {
            x: -1920,
            y: 48,
            w: 1920,
            h: 1032,
        };
        assert_eq!(
            target(a, 1.25, None, true),
            Bounds {
                x: -1535,
                y: 202,
                w: 1150,
                h: 725
            }
        );
    }
    #[test]
    fn changes_dpi_and_recovers_removed_monitor() {
        let a = Bounds {
            x: 1200,
            y: -80,
            w: 1100,
            h: 760,
        };
        let g = Geo {
            monitor: Some("old".into()),
            left: 30.,
            top: 20.,
            width: 640.,
            height: 450.,
            maximized: false,
        };
        assert_eq!(
            target(a, 1.5, Some(&g), true),
            Bounds {
                x: 1245,
                y: -50,
                w: 960,
                h: 675
            }
        );
        assert_eq!(
            target(a, 1.5, Some(&g), false),
            Bounds {
                x: 1270,
                y: -37,
                w: 960,
                h: 675
            }
        );
    }
    #[test]
    fn oversized_saved_window_is_kept_within_workarea() {
        let a = Bounds {
            x: 10,
            y: 15,
            w: 800,
            h: 540,
        };
        let g = Geo {
            monitor: None,
            left: 9999.,
            top: -420.,
            width: 4000.,
            height: 3000.,
            maximized: true,
        };
        assert_eq!(
            target(a, 1.25, Some(&g), true),
            a
        );
    }
    #[test]
    fn upgrade_preset_preserves_center_and_manual_sizes() {
        let initial = r#"{"command":{"monitor":"A","left":100,"top":80,"width":840,"height":530,"maximized":false}}"#;
        let mut book: Book = serde_json::from_str(initial).unwrap();
        book.upgrade_launch_size();
        let g = book.command.as_mut().unwrap();
        assert_eq!((g.left,g.top,g.width,g.height),(60.,55.,920.,580.));
        (g.width,g.height) = (840.,530.);
        let mut again: Book = serde_json::from_slice(&serde_json::to_vec(&book).unwrap()).unwrap();
        again.upgrade_launch_size();
        assert_eq!(again.command.unwrap().width,840.);
        let mut custom: Book = serde_json::from_str(&initial.replace("840","867")).unwrap();
        custom.upgrade_launch_size();
        assert_eq!(custom.command.unwrap().width,867.);
    }
    #[test]
    fn one_launch_size_and_legacy_home_placement_survive_upgrades() {
        let config: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let window = &config["app"]["windows"][0];
        assert_eq!((window["width"].as_f64().unwrap(),window["height"].as_f64().unwrap()), MAIN_SIZE);
        assert_eq!((window["minWidth"].as_f64().unwrap(),window["minHeight"].as_f64().unwrap()), MAIN_MIN);
        let old=r#"{"command":{"monitor":"A","left":32,"top":16,"width":912,"height":581,"maximized":true},"workspace":{"monitor":"A","left":4,"top":2,"width":1140,"height":740,"maximized":false}}"#;
        let mut book:Book=serde_json::from_str(old).unwrap();
        assert!(book.remember);
        let g=book.command.as_mut().unwrap();
        assert_eq!((g.left,g.top,g.width,g.height,g.maximized),(32.,16.,912.,581.,true));
        // A manual resize from any view replaces only the shared home slot.
        g.width=864.; g.height=543.;
        let reopened:Book=serde_json::from_slice(&serde_json::to_vec(&book).unwrap()).unwrap();
        assert_eq!(reopened.command.unwrap().height,543.);
        assert_eq!(reopened.workspace.unwrap().height,740.);
        let disabled:Book=serde_json::from_str(r#"{"remember":false}"#).unwrap();
        assert!(!disabled.remember);
        assert!(!serde_json::to_value(disabled).unwrap()["remember"].as_bool().unwrap());
    }
    #[test]
    fn unavailable_root_allows_repair_not_fallback_library_mutation() {
        for name in [
            "set_main_window_mode",
            "pick_app_dir",
            "set_app_dir",
            "load_launcher_data",
        ] {
            assert!(allowed_without_root(name));
        }
        for name in [
            "get_default_mc_dir",
            "get_storage_stats",
            "launch_instance",
            "save_launcher_data",
            "cleanup_storage",
            "open_folder",
            "finish_local_input",
            "delete_instance_dir",
            "apply_live_pack",
            "unknown_command",
        ] {
            assert!(!allowed_without_root(name));
        }
    }
    #[test]
    fn custom_frame_saved_origin_translates_without_drift_and_clamps_workarea() {
        let work=Bounds{x:-1920,y:20,w:1920,h:1040};
        let saved=Bounds{x:-1500,y:100,w:840,h:530};
        let actual=translate_saved_bounds(saved,work,(0,0),(8,1));
        assert_eq!((actual.x,actual.y),(-1492,101));
        assert_eq!((actual.x-8,actual.y-1),(saved.x,saved.y));
        assert_eq!((actual.w,actual.h),(saved.w,saved.h));
        let at_edge=Bounds{x:-840,y:530,w:840,h:530};
        let clamped=translate_saved_bounds(at_edge,work,(0,0),(16,2));
        assert_eq!((clamped.x,clamped.y),(-840,530));
    }

    #[test]
    fn native_frame_margins_keep_client_inside_small_and_high_dpi_workarea() {
        let work = Bounds {
            x: -1000,
            y: 40,
            w: 1024,
            h: 760,
        };
        let m = scaled_frame_margins(16, 9, 1., 1.);
        let b = target_with_frame(work, 1., None, true, m);
        assert_eq!((b.w, b.h), (920, 580));
        assert_eq!(b.x, -956);
        assert!((b.x - work.x) as u32 + b.w + m.0 <= work.w);
        assert!((b.y - work.y) as u32 + b.h + m.1 <= work.h);
        let work = Bounds {
            x: 200,
            y: 40,
            w: 1366,
            h: 768,
        };
        let m = scaled_frame_margins(16, 9, 1., 2.);
        assert_eq!(m, (32, 18));
        let b = target_with_frame(work, 2., None, true, m);
        assert_eq!((b.x, b.y, b.w, b.h), (200, 40, 1334, 750));
        assert_eq!(b.w + m.0, work.w);
        assert_eq!(b.h + m.1, work.h);
    }
    #[test]
    fn deep_link_is_only_to_a_local_preferences_target() {
        assert!(Navigation::new(Some("../../index".into()), None).is_err());
        assert!(Navigation::new(None, Some("a&inject=true".into())).is_err());
        let n = Navigation::new(Some("java".into()), Some("memory".into())).unwrap();
        let payload = serde_json::to_value(n).unwrap();
        assert_eq!(payload["tab"], "java");
        assert_eq!(payload["settingKey"], "memory");
    }
}
