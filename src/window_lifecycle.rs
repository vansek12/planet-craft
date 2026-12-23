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
#[derive(Clone, Copy)]
enum Surface {
    Main(Mode),
}
impl Surface {
    fn initial(self) -> (f64, f64) {
        match self {
            Self::Main(Mode::Command | Mode::Library) => (840., 530.),
            Self::Main(Mode::Workspace) => (1140., 740.),
            Self::Main(Mode::Settings) => (840., 620.),
        }
    }
    fn minimum(self) -> (f64, f64) {
        match self {
            Self::Main(Mode::Settings) => (470., 330.),
            Self::Main(_) => (460., 300.),
        }
    }
}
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
#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct Book {
    command: Option<Geo>,
    library: Option<Geo>,
    workspace: Option<Geo>,
    control: Option<Geo>,
}
impl Book {
    fn slot(&mut self, surface: Surface) -> &mut Option<Geo> {
        match surface {
            Surface::Main(Mode::Command) => &mut self.command,
            Surface::Main(Mode::Library) => &mut self.library,
            Surface::Main(Mode::Workspace) => &mut self.workspace,
            Surface::Main(Mode::Settings) => &mut self.control,
        }
    }
}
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
struct Inner {
    mode: Mode,
    home: bool,
    home_fit: Option<HomeFit>,
    height_revision: u64,
    height_momentum: Option<HeightMomentum>,
    mode_revision: u64,
    settings_origin: Option<SettingsOrigin>,
    morph: Option<ModeMorph>,
    #[cfg(windows)]
    window_theme: Option<crate::window_material::ResolvedTheme>,
    book: Book,
    path: Option<PathBuf>,
}
pub struct Store {
    inner: Mutex<Inner>,
    command_gate: tokio::sync::Mutex<()>,
    persist_gate: Mutex<()>,
}
#[cfg(windows)]
pub(crate) fn main_chrome_state(
    w: &WebviewWindow,
    set_theme: Option<crate::window_material::ResolvedTheme>,
) -> Option<crate::window_material::ChromeProfile> {
    use crate::window_material::{ChromeProfile, ChromeSurface};
    if w.label() != "main" {
        return None;
    }
    let state = w.try_state::<Store>()?;
    let mut i = state.lock();
    if let Some(theme) = set_theme {
        i.window_theme = Some(theme);
    }
    let surface = match i.mode {
        Mode::Command if i.home => ChromeSurface::Home,
        Mode::Command | Mode::Library => ChromeSurface::Compact,
        Mode::Settings => ChromeSurface::Settings,
        Mode::Workspace => ChromeSurface::Workspace,
    };
    i.window_theme.map(|theme| ChromeProfile { theme, surface })
}
#[cfg(windows)]
pub(crate) fn experimental_surface_eligible(w:&WebviewWindow)->bool {
    let active=crate::window_shape::active(w);
    // Keep an already validated common frame throughout morphs. Activation
    // from ordinary DWM waits for the physical animation to settle.
    w.label()=="main" && w.try_state::<Store>().is_some_and(|st| active || st.lock().morph.is_none())
}
impl Store {
    fn lock(&self) -> std::sync::MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }
    fn retarget_height(&self, keep_velocity: bool) -> u64 {
        let mut i = self.lock();
        i.height_revision = i.height_revision.wrapping_add(1);
        if !keep_velocity {
            i.height_momentum = None;
        }
        i.height_revision
    }
    fn cancel_height(&self) -> u64 {
        self.retarget_height(false)
    }
    fn record_height_momentum(&self, revision: u64, momentum: Option<HeightMomentum>) {
        let mut i = self.lock();
        if i.height_revision == revision {
            i.height_momentum = momentum;
        }
    }
    fn new_mode_request(&self) -> u64 {
        let mut i = self.lock();
        i.mode_revision = i.mode_revision.wrapping_add(1);
        i.mode_revision
    }
    fn height_is_current(&self, revision: u64) -> bool {
        let i = self.lock();
        i.mode == Mode::Command && i.home && i.morph.is_none() && i.height_revision == revision
    }
    fn remembered(&self, s: Surface) -> Option<Geo> {
        self.lock().book.slot(s).clone().filter(Geo::valid)
    }
    fn persist(&self, s: Surface, g: Geo) {
        *self.lock().book.slot(s) = Some(g);
        // Keep disk replacement serialized without holding the geometry/motion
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
    surface: Surface,
    saved: Option<&Geo>,
    same_monitor: bool,
) -> Bounds {
    let scale = if scale.is_finite() && scale > 0. {
        scale
    } else {
        1.
    };
    let (dw, dh) = surface.initial();
    let (mw, mh) = surface.minimum();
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
// untouched until a family placement is explicitly requested.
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
    s: Surface,
    g: Option<&Geo>,
    same: bool,
    margins: (u32, u32),
) -> Bounds {
    let available = Bounds {
        w: work.w.saturating_sub(margins.0).max(1),
        h: work.h.saturating_sub(margins.1).max(1),
        ..work
    };
    target(available, scale, s, g, same)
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
fn native_target(w:&WebviewWindow,work:Bounds,scale:f64,surface:Surface,g:Option<&Geo>,same:bool,margins:(u32,u32))->Bounds{
    let b=target_with_frame(work,scale,surface,g,same,margins);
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
    surface: Surface,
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
    let b = native_target(w,area(&m), m.scale_factor(), surface, g, same, margins);
    // Order matters across mixed-DPI displays: enter the target monitor first.
    w.set_position(PhysicalPosition::new(b.x, b.y))
        .map_err(err)?;
    w.set_size(PhysicalSize::new(b.w, b.h)).map_err(err)?;
    if g.is_some_and(|g| g.maximized) {
        w.maximize().map_err(err)?;
    }
    Ok(())
}
// The two compact presentations share an HWND, not saved placements. On the first
// explicit change between them, keep the current monitor/anchor; thereafter use
// the user's own placement for that presentation.
fn next_geometry(previous: Mode, next: Mode, prior: &Geo, saved: Option<Geo>) -> Option<Geo> {
    saved.or_else(|| {
        if matches!(previous, Mode::Workspace | Mode::Settings)
            || matches!(next, Mode::Workspace | Mode::Settings)
        {
            return None;
        }
        let (width, height) = Surface::Main(next).initial();
        Some(Geo {
            width,
            height,
            maximized: false,
            ..prior.clone()
        })
    })
}
fn same_placement(a: &Geo, b: &Geo) -> bool {
    a.monitor == b.monitor
        && a.maximized == b.maximized
        && [
            (a.left, b.left),
            (a.top, b.top),
            (a.width, b.width),
            (a.height, b.height),
        ]
        .iter()
        .all(|(a, b)| (a - b).abs() < 0.5)
}
// Temporary content-driven height: never persisted as a user resize. A different
// width OR height means the user, DPI transition, snap or OS took precedence.
#[derive(Clone, Copy, Debug, PartialEq)]
struct HomeFit {
    width: f64,
    base: f64,
    applied: f64,
}
impl HomeFit {
    fn matches(self, width: f64, height: f64) -> bool {
        (self.width - width).abs() <= 1.5 && (self.applied - height).abs() <= 1.5
    }
}
fn baseline(mut g: Geo, fit: Option<HomeFit>) -> Geo {
    if let Some(f) = fit.filter(|f| f.matches(g.width, g.height)) {
        g.height = f.base;
    }
    g
}
fn fitted_height(request: f64, minimum: f64, base: f64, available: f64) -> Option<f64> {
    let maximum = base.min(available);
    (request.is_finite() && request > 0. && maximum >= minimum)
        .then(|| request.ceil().clamp(minimum, maximum))
}
#[derive(Clone, Copy)]
struct HomeHeightPlan {
    width_px: u32,
    start_px: u32,
    end_px: u32,
    origin: PhysicalPosition<i32>,
    fit: HomeFit,
    scale: f64,
    work: Bounds,
}
fn plan_home_height(
    window: &WebviewWindow,
    st: &Store,
    request: f64,
    restore_only: bool,
) -> Result<Option<HomeHeightPlan>, String> {
    let old = st.lock().home_fit;
    if (restore_only && old.is_none())
        || window.is_maximized().map_err(err)?
        || window.is_minimized().map_err(err)?
        || window.is_fullscreen().map_err(err)?
    {
        return Ok(None);
    }
    let m = monitor(window)?;
    let scale = window.scale_factor().map_err(err)?;
    if !scale.is_finite() || scale <= 0. {
        return Ok(None);
    }
    let work = area(&m);
    let size = window.inner_size().map_err(err)?;
    let (width, height) = (size.width as f64 / scale, size.height as f64 / scale);
    let s = Surface::Main(Mode::Command);
    let normal = target_with_frame(work, scale, s, None, true, frame_margins(window, scale));
    let fit = old.unwrap_or(HomeFit {
        width: normal.w as f64 / scale,
        base: normal.h as f64 / scale,
        applied: normal.h as f64 / scale,
    });
    if !fit.matches(width, height) {
        // A user resize/snap or a changed monitor takes precedence over auto-fit.
        st.lock().home_fit = None;
        return Ok(None);
    }
    let origin = window.outer_position().map_err(err)?;
    let frame = window
        .outer_size()
        .map_err(err)?
        .height
        .saturating_sub(size.height);
    let remaining = (i64::from(work.y) + i64::from(work.h)
        - i64::from(origin.y.max(work.y))
        - i64::from(frame))
    .max(0) as f64
        / scale;
    let wanted = if restore_only { fit.base } else { request };
    let Some(next) = fitted_height(wanted, s.minimum().1, fit.base, remaining) else {
        return Ok(None);
    };
    let end_px = pixel(next * scale);
    if end_px.abs_diff(size.height) <= 1 {
        return Ok(None);
    }
    Ok(Some(HomeHeightPlan {
        width_px: size.width,
        start_px: size.height,
        end_px,
        origin,
        fit,
        scale,
        work,
    }))
}
fn apply_height_frame(
    window: &WebviewWindow,
    st: &Store,
    plan: HomeHeightPlan,
    pixels: u32,
    restore_only: bool,
) -> Result<(), String> {
    window
        .set_size(PhysicalSize::new(plan.width_px, pixels))
        .map_err(err)?;
    let applied = pixels as f64 / plan.scale;
    // Intermediate values are always session-local; lifecycle persistence restores base.
    st.lock().home_fit = if (applied - plan.fit.base).abs() <= 1.5 || restore_only {
        None
    } else {
        Some(HomeFit {
            applied,
            ..plan.fit
        })
    };
    Ok(())
}
fn apply_home_height(
    window: &WebviewWindow,
    st: &Store,
    request: f64,
    restore_only: bool,
) -> Result<bool, String> {
    let Some(plan) = plan_home_height(window, st, request, restore_only)? else {
        return Ok(false);
    };
    apply_height_frame(window, st, plan, plan.end_px, restore_only)?;
    Ok(true)
}
// Analytical critically damped spring (zeta=1), bounded to the requested
// interval. We carry the prior rendered velocity through same-direction retargets,
// not arbitrary momentum from a drag, focus loss or stale frame. A reversal or
// near target must brake before travelling the other way: never bounce the HWND
// outside the available work area.
const HEIGHT_MOTION_MS: u64 = 220;
const HEIGHT_FRAME_COUNT: u64 = 14;
const HEIGHT_SPRING_RATE: f64 = 40.; // inverse seconds
const MOMENTUM_FRESH_MS: u64 = 70;
#[derive(Clone, Copy)]
struct HeightSpring {
    start: u32,
    end: u32,
    initial_velocity: f64,
}
impl HeightSpring {
    fn new(start: u32, end: u32, v: f64) -> Self {
        let delta = end as f64 - start as f64;
        let v = if v.is_finite() && delta * v > 0. {
            delta.signum() * v.abs().min(HEIGHT_SPRING_RATE * delta.abs())
        } else {
            0.
        };
        Self {
            start,
            end,
            initial_velocity: v,
        }
    }
    fn sample(self, elapsed: std::time::Duration) -> (u32, f64) {
        if elapsed.as_millis() >= HEIGHT_MOTION_MS as u128 {
            return (self.end, 0.);
        }
        let t = elapsed.as_secs_f64();
        let d = self.start as f64 - self.end as f64;
        let rate = HEIGHT_SPRING_RATE;
        let k = self.initial_velocity + rate * d;
        let decay = (-rate * t).exp();
        let position = self.end as f64 + (d + k * t) * decay;
        let velocity = (self.initial_velocity - rate * k * t) * decay;
        let pixels = position.round().clamp(
            self.start.min(self.end) as f64,
            self.start.max(self.end) as f64,
        ) as u32;
        (pixels, if pixels == self.end { 0. } else { velocity })
    }
}
#[derive(Clone, Copy)]
struct HeightMomentum {
    width_px: u32,
    height_px: u32,
    origin: PhysicalPosition<i32>,
    scale: f64,
    work: Bounds,
    velocity: f64,
    at: std::time::Instant,
}
impl HeightMomentum {
    fn rendered(plan: HomeHeightPlan, height_px: u32, velocity: f64) -> Self {
        Self {
            width_px: plan.width_px,
            height_px,
            origin: plan.origin,
            scale: plan.scale,
            work: plan.work,
            velocity,
            at: std::time::Instant::now(),
        }
    }
    fn matching_velocity(self, p: HomeHeightPlan, now: std::time::Instant) -> f64 {
        if now.saturating_duration_since(self.at)
            <= std::time::Duration::from_millis(MOMENTUM_FRESH_MS)
            && p.start_px == self.height_px
            && p.width_px == self.width_px
            && p.origin == self.origin
            && (p.scale - self.scale).abs() < 0.001
            && p.work == self.work
        {
            self.velocity
        } else {
            0.
        }
    }
}
fn os_animations_allowed() -> bool {
    #[cfg(windows)]
    {
        windows::UI::ViewManagement::UISettings::new()
            .and_then(|v| v.AnimationsEnabled())
            .unwrap_or(false)
    }
    #[cfg(not(windows))]
    {
        false
    }
}
fn native_move_size(window: &WebviewWindow) -> bool {
    #[cfg(windows)]
    {
        use windows::Win32::UI::WindowsAndMessaging::{
            GetGUIThreadInfo, GetWindowThreadProcessId, GUITHREADINFO, GUI_INMOVESIZE,
        };
        let Ok(hwnd) = window.hwnd() else {
            return true;
        };
        let id = unsafe { GetWindowThreadProcessId(hwnd, None) };
        if id == 0 {
            return true;
        }
        let mut info = GUITHREADINFO {
            cbSize: std::mem::size_of::<GUITHREADINFO>() as u32,
            ..Default::default()
        };
        unsafe { GetGUIThreadInfo(id, &mut info) }
            .map(|_| info.flags.contains(GUI_INMOVESIZE))
            .unwrap_or(true)
    }
    #[cfg(not(windows))]
    {
        let _ = window;
        false
    }
}
enum FrameResult {
    Cancelled,
    Unchanged,
    Applied(u32),
}
fn frame_allowed(
    window: &WebviewWindow,
    plan: HomeHeightPlan,
    expected: u32,
) -> Result<bool, String> {
    if window.is_maximized().map_err(err)?
        || window.is_minimized().map_err(err)?
        || window.is_fullscreen().map_err(err)?
        || !window.is_visible().map_err(err)?
        || !window.is_focused().map_err(err)?
        || native_move_size(window)
    {
        return Ok(false);
    }
    let current = window.inner_size().map_err(err)?;
    Ok(current.width == plan.width_px
        && current.height == expected
        && window.outer_position().map_err(err)? == plan.origin
        && (window.scale_factor().map_err(err)? - plan.scale).abs() < 0.001
        && area(&monitor(window)?) == plan.work)
}
// Each Tauri size write/read runs on the event-loop owner, but timing happens on
// Tokio. No sleep, wait-for-frame loop or held state lock on the GUI thread.
async fn on_gui<T: Send + 'static>(
    window: &WebviewWindow,
    f: impl FnOnce(&WebviewWindow, &Store) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let owner = window.clone();
    let (send, recv) = tokio::sync::oneshot::channel();
    window
        .run_on_main_thread(move || {
            if send.is_closed() {
                return;
            }
            let result = owner
                .try_state::<Store>()
                .ok_or("Window state has closed".to_string())
                .and_then(|st| f(&owner, &st));
            let _ = send.send(result);
        })
        .map_err(err)?;
    // A busy/closing event loop must not leave a queued resize or a hung request.
    match tokio::time::timeout(std::time::Duration::from_millis(400), recv).await {
        Ok(Ok(result)) => result,
        _ => Err("Window resize no longer available".into()),
    }
}
#[tauri::command]
pub async fn set_command_content_height(
    window: WebviewWindow,
    height: f64,
    animated: Option<bool>,
    st: State<'_, Store>,
) -> Result<bool, String> {
    if window.label() != "main" {
        return Err("Only the main launcher can fit its content".into());
    }
    let requested_motion = animated.unwrap_or(false);
    let revision = st.retarget_height(requested_motion);
    let result = async {
        let (plan, spring) = {
            let _guard = st.command_gate.lock().await;
            if !st.height_is_current(revision) {
                return Ok(false);
            }
            let (plan, animatable, inherited) = on_gui(&window, move |w, state| {
                if !state.height_is_current(revision)
                    || native_move_size(w)
                    || !w.is_visible().map_err(err)?
                {
                    return Ok((None, false, 0.));
                }
                let plan = plan_home_height(w, state, height, false)?;
                let can = if let Some(p) = plan {
                    requested_motion && os_animations_allowed() && frame_allowed(w, p, p.start_px)?
                } else {
                    false
                };
                let velocity = if can {
                    let Some(p) = plan else {
                        return Ok((None, false, 0.));
                    };
                    state
                        .lock()
                        .height_momentum
                        .map_or(0., |m| m.matching_velocity(p, std::time::Instant::now()))
                } else {
                    0.
                };
                Ok((plan, can, velocity))
            })
            .await?;
            let Some(plan) = plan else {
                return Ok(false);
            };
            if !animatable {
                return on_gui(&window, move |w, state| {
                    if !state.height_is_current(revision)
                        || native_move_size(w)
                        || !w.is_visible().map_err(err)?
                    {
                        return Ok(false);
                    }
                    state.record_height_momentum(revision, None);
                    apply_home_height(w, state, height, false)
                })
                .await;
            }
            (
                plan,
                HeightSpring::new(plan.start_px, plan.end_px, inherited),
            )
        };
        let start = std::time::Instant::now();
        let mut expected = plan.start_px;
        let mut changed = false;
        // Fixed deadline; every step uses actual elapsed time. Slow dispatch drops
        // samples rather than building a backlog. Only the current request can write.
        for index in 1..=HEIGHT_FRAME_COUNT {
            let deadline = start
                + std::time::Duration::from_millis(HEIGHT_MOTION_MS * index / HEIGHT_FRAME_COUNT);
            tokio::time::sleep_until(tokio::time::Instant::from_std(deadline)).await;
            let _guard = st.command_gate.lock().await;
            if !st.height_is_current(revision) {
                break;
            }
            let frame = on_gui(&window, move |w, state| {
                if !state.height_is_current(revision) || !frame_allowed(w, plan, expected)? {
                    return Ok(FrameResult::Cancelled);
                }
                let (pixels, velocity) = spring.sample(start.elapsed());
                if pixels == expected {
                    state.record_height_momentum(
                        revision,
                        Some(HeightMomentum::rendered(plan, pixels, velocity)),
                    );
                    return Ok(FrameResult::Unchanged);
                }
                apply_height_frame(w, state, plan, pixels, false)?;
                // Don't fight a constrained/snap size. Readback keeps the temporary
                // baseline only for our unchanged width and anchor.
                let measured = w.inner_size().map_err(err)?;
                if measured.height != pixels || measured.width != plan.width_px {
                    if measured.width == plan.width_px
                        && w.outer_position().map_err(err)? == plan.origin
                    {
                        let applied = measured.height as f64 / plan.scale;
                        state.lock().home_fit = if (applied - plan.fit.base).abs() <= 1.5 {
                            None
                        } else {
                            Some(HomeFit {
                                applied,
                                ..plan.fit
                            })
                        };
                    }
                    return Ok(FrameResult::Cancelled);
                }
                state.record_height_momentum(
                    revision,
                    Some(HeightMomentum::rendered(plan, pixels, velocity)),
                );
                Ok(FrameResult::Applied(pixels))
            })
            .await?;
            match frame {
                FrameResult::Cancelled => break,
                FrameResult::Unchanged => {}
                FrameResult::Applied(pixels) => {
                    expected = pixels;
                    changed = true;
                }
            }
            if expected == plan.end_px {
                break;
            }
        }
        Ok(changed)
    }
    .await;
    // A superseded request cannot clear the momentum the newer request inherited.
    st.record_height_momentum(revision, None);
    result
}
// The settings view is a presentation of the *same* HWND. Capture its origin
// separately from persistent mode geometry, including the actual auto-fit height.
#[derive(Clone, Copy, Debug, PartialEq)]
struct NativeFrame {
    bounds: Bounds,
    work: Bounds,
    scale: f64,
    frame_w: u32,
    frame_h: u32,
}
#[cfg(windows)]
#[derive(Clone, Copy)]
struct NativeMaxPlacement {
    value: windows::Win32::UI::WindowsAndMessaging::WINDOWPLACEMENT,
    work: Bounds,
    scale: f64,
    custom_frame:bool,
}
#[cfg(windows)]
fn capture_max_placement(w: &WebviewWindow) -> Option<NativeMaxPlacement> {
    use windows::Win32::UI::WindowsAndMessaging::{GetWindowPlacement, WINDOWPLACEMENT};
    if !w.is_maximized().ok()? {
        return None;
    }
    let m = monitor(w).ok()?;
    let mut value = WINDOWPLACEMENT {
        length: std::mem::size_of::<WINDOWPLACEMENT>() as u32,
        ..Default::default()
    };
    unsafe { GetWindowPlacement(w.hwnd().ok()?, &mut value) }.ok()?;
    Some(NativeMaxPlacement {
        value,
        work: area(&m),
        scale: m.scale_factor(),
        custom_frame:crate::window_shape::active(w),
    })
}
fn restore_saved_max(
    w: &WebviewWindow,
    origin: Option<&SettingsOrigin>,
) -> Option<Result<(), String>> {
    #[cfg(windows)]
    {
        use windows::Win32::UI::WindowsAndMessaging::SetWindowPlacement;
        let old = origin?.max_placement?;
        let valid = old.custom_frame==crate::window_shape::active(w) && w
            .available_monitors()
            .ok()?
            .iter()
            .any(|m| area(m) == old.work && (m.scale_factor() - old.scale).abs() < 0.001);
        if valid {
            return Some(
                w.hwnd()
                    .map_err(err)
                    .and_then(|hwnd| unsafe { SetWindowPlacement(hwnd, &old.value) }.map_err(err)),
            );
        }
        None
    }
    #[cfg(not(windows))]
    {
        let _ = (w, origin);
        None
    }
}
#[derive(Clone)]
struct SettingsOrigin {
    mode: Mode,
    home: bool,
    geo: Geo,
    exact: Option<NativeFrame>,
    #[cfg(windows)]
    max_placement: Option<NativeMaxPlacement>,
    fit: Option<HomeFit>,
}
#[derive(Clone)]
struct ModeMorph {
    expected: NativeFrame,
    end: NativeFrame,
    destination: Geo,
    fit: Option<HomeFit>,
    revision: u64,
}
#[derive(Clone)]
struct ModeRun {
    start: NativeFrame,
    end: NativeFrame,
    revision: u64,
}
fn frame_snapshot(w: &WebviewWindow) -> Result<Option<NativeFrame>, String> {
    if w.is_maximized().map_err(err)?
        || w.is_minimized().map_err(err)?
        || w.is_fullscreen().map_err(err)?
    {
        return Ok(None);
    }
    let pos = w.outer_position().map_err(err)?;
    let inner = w.inner_size().map_err(err)?;
    let outer = w.outer_size().map_err(err)?;
    let m = monitor(w)?;
    let scale = w.scale_factor().map_err(err)?;
    if !scale.is_finite() || scale <= 0. || inner.width == 0 || inner.height == 0 {
        return Ok(None);
    }
    Ok(Some(NativeFrame {
        bounds: Bounds {
            x: pos.x,
            y: pos.y,
            w: inner.width,
            h: inner.height,
        },
        work: area(&m),
        scale,
        frame_w: outer.width.saturating_sub(inner.width),
        frame_h: outer.height.saturating_sub(inner.height),
    }))
}
fn valid_on_same_monitor(frame: NativeFrame, other: NativeFrame) -> bool {
    frame.work == other.work
        && (frame.scale - other.scale).abs() < 0.001
        && frame.frame_w == other.frame_w
        && frame.frame_h == other.frame_h
}
fn frame_for_monitor(
    w: &WebviewWindow,
    s: Surface,
    g: Option<&Geo>,
    fallback: Monitor,
    origin: Option<&SettingsOrigin>,
    reference: NativeFrame,
) -> NativeFrame {
    let desired = g.and_then(|g| g.monitor.as_ref());
    let matched = desired.and_then(|name| {
        w.available_monitors()
            .ok()?
            .into_iter()
            .find(|m| m.name() == Some(name))
    });
    let same = matched.is_some() || desired.is_none();
    let m = matched.unwrap_or(fallback);
    let work = area(&m);
    let scale = m.scale_factor();
    let margins =
        scaled_frame_margins(reference.frame_w, reference.frame_h, reference.scale, scale);
    let candidate = NativeFrame {
        bounds: native_target(w,work, scale, s, g, same, margins),
        work,
        scale,
        frame_w: margins.0,
        frame_h: margins.1,
    };
    // An unchanged display gets the exact previous physical client size and
    // position, including a deliberately off-center or manually resized window.
    if let Some(exact) = origin.and_then(|v| v.exact) {
        if valid_on_same_monitor(exact, candidate) {
            return exact;
        }
    }
    candidate
}
fn geo_for_frame(frame: NativeFrame, monitor: Option<String>, maximized: bool) -> Geo {
    Geo {
        monitor,
        left: (f64::from(frame.bounds.x) - f64::from(frame.work.x)) / frame.scale,
        top: (f64::from(frame.bounds.y) - f64::from(frame.work.y)) / frame.scale,
        width: frame.bounds.w as f64 / frame.scale,
        height: frame.bounds.h as f64 / frame.scale,
        maximized,
    }
}
fn canonical_geo_for_frame(w:&WebviewWindow,frame:NativeFrame,monitor:Option<String>,maximized:bool)->Geo {
    let mut geo=geo_for_frame(frame,monitor,maximized);
    let (x,y)=canonical_origin(w,frame.bounds.x,frame.bounds.y,frame.scale);
    geo.left=(f64::from(x)-f64::from(frame.work.x))/frame.scale;
    geo.top=(f64::from(y)-f64::from(frame.work.y))/frame.scale;
    geo
}
fn morph_bounds(a: Bounds, b: Bounds, p: f64) -> Bounds {
    let t = p.clamp(0., 1.);
    let n = |x: f64, y: f64| (x + (y - x) * t).round();
    Bounds {
        x: n(a.x as f64, b.x as f64) as i32,
        y: n(a.y as f64, b.y as f64) as i32,
        w: n(a.w as f64, b.w as f64) as u32,
        h: n(a.h as f64, b.h as f64) as u32,
    }
}
fn set_frame(w: &WebviewWindow, frame: NativeFrame) -> Result<(), String> {
    #[cfg(windows)]
    {
        // Use the documented atomic native placement API, not per-pixel alpha,
        // shaped regions or separate size/position writes for every visual step.
        use windows::Win32::UI::WindowsAndMessaging::{
            SetWindowPos, SWP_NOACTIVATE, SWP_NOOWNERZORDER, SWP_NOZORDER,
        };
        let b = frame.bounds;
        let width = b.w.saturating_add(frame.frame_w).min(i32::MAX as u32) as i32;
        let height = b.h.saturating_add(frame.frame_h).min(i32::MAX as u32) as i32;
        unsafe {
            SetWindowPos(
                w.hwnd().map_err(err)?,
                None,
                b.x,
                b.y,
                width,
                height,
                SWP_NOACTIVATE | SWP_NOZORDER | SWP_NOOWNERZORDER,
            )
        }
        .map_err(err)
    }
    #[cfg(not(windows))]
    {
        w.set_position(PhysicalPosition::new(frame.bounds.x, frame.bounds.y))
            .map_err(err)?;
        w.set_size(PhysicalSize::new(frame.bounds.w, frame.bounds.h))
            .map_err(err)
    }
}
fn persisted_mode_geometry(
    st: &Store,
    w: &WebviewWindow,
    normal: Geo,
    fit: Option<HomeFit>,
) -> Geo {
    let motion = st.lock().morph.clone();
    if let Some(m) = motion {
        if frame_snapshot(w).ok().flatten() == Some(m.expected) {
            return baseline(m.destination, m.fit);
        }
    }
    baseline(normal, fit)
}
fn remember(w: &WebviewWindow, s: Surface, st: &Store) {
    if let Ok(g) = capture(w, st.remembered(s)) {
        let fit = if matches!(s, Surface::Main(Mode::Command)) {
            st.lock().home_fit
        } else {
            None
        };
        st.persist(
            s,
            if w.label() == "main" {
                persisted_mode_geometry(st, w, g, fit)
            } else {
                baseline(g, fit)
            },
        );
    }
}
// When close is intercepted by the busy guard, an interrupted morph still has a
// stable destination. On return of focus resume it immediately, but never if the
// user/OS changed its actual placement meanwhile.
fn settle_cancelled_morph(w: &WebviewWindow, st: &Store) {
    let motion = {
        let i = st.lock();
        i.morph.clone().filter(|m| m.revision != i.mode_revision)
    };
    let Some(m) = motion else {
        return;
    };
    let current = frame_snapshot(w).ok().flatten();
    let settled = current == Some(m.expected)
        && w.is_visible().unwrap_or(false)
        && !native_move_size(w)
        && set_frame(w, m.end).is_ok()
        && frame_snapshot(w).ok().flatten() == Some(m.end);
    let mut i = st.lock();
    if i.morph.as_ref().is_some_and(|v| v.revision == m.revision) {
        i.home_fit = if settled { m.fit } else { None };
        i.morph = None;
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
            st.new_mode_request();
            st.cancel_height();
            #[cfg(windows)]
            crate::window_shape::deactivate(&owner);
            let surface = Surface::Main(st.lock().mode);
            remember(&owner, surface, &st);
        } else if matches!(ev, tauri::WindowEvent::ScaleFactorChanged { .. }) {
            st.cancel_height();
        } else if let tauri::WindowEvent::Focused(focused) = ev {
            if !focused {
                st.cancel_height();
            } else {
                settle_cancelled_morph(&owner, &st);
            }
            #[cfg(windows)]
            crate::window_material::focus_chrome(&owner, *focused);
        }
    });
}
pub fn setup(app: &tauri::App) {
    let path = app
        .path()
        .app_config_dir()
        .ok()
        .map(|p| p.join("window-geometry-v1.json"));
    let book = path
        .as_ref()
        .and_then(|p| std::fs::read(p).ok())
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default();
    app.manage(Store {
        inner: Mutex::new(Inner {
            mode: Mode::Command,
            home: true,
            home_fit: None,
            height_revision: 0,
            height_momentum: None,
            mode_revision: 0,
            settings_origin: None,
            morph: None,
            #[cfg(windows)]
            window_theme: None,
            book,
            path,
        }),
        command_gate: Default::default(),
        persist_gate: Default::default(),
    });
    if let Some(main) = app.get_webview_window("main") {
        let st = app.state::<Store>();
        let s = Surface::Main(Mode::Command);
        if let Err(e) = monitor(&main).and_then(|m| place(&main, s, st.remembered(s).as_ref(), m)) {
            eprintln!("Using default window position: {e}");
        }
        #[cfg(windows)]
        crate::window_material::prepare_chrome(&main);
        watch(&main);
        // Initial placement takes place while hidden, never showing a giant startup window.
        if let Err(e) = main.show() {
            eprintln!("Window could not be shown: {e}");
        }
    }
}
#[tauri::command]
pub async fn set_main_window_mode(
    window: WebviewWindow,
    mode: Mode,
    home: Option<bool>,
    animated: Option<bool>,
    st: State<'_, Store>,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Only the main window can change mode".into());
    }
    let is_home = mode == Mode::Command && home.unwrap_or(true);
    {
        let i = st.lock();
        if i.mode == mode && i.home == is_home {
            return Ok(());
        }
    }
    let revision = st.new_mode_request();
    st.cancel_height();
    let request_motion = animated.unwrap_or(false);
    let run = {
        let _guard = st.command_gate.lock().await;
        let planned = on_gui(&window, move |w, state| {
            let (current, was_home, old_fit, origin) = {
                let i = state.lock();
                if i.mode_revision != revision {
                    return Ok(None);
                }
                (i.mode, i.home, i.home_fit, i.settings_origin.clone())
            };
            if current == mode {
                if was_home != is_home {
                    state.lock().home = is_home;
                    #[cfg(windows)]
                    crate::window_material::refresh_main_chrome(w);
                    if !is_home && old_fit.is_some() {
                        apply_home_height(w, state, 0., true)?;
                    }
                }
                return Ok(None);
            }
            // Compatible opaque families retain identical native custom frame
            // margins through the whole physical morph. Canonicalizing only
            // persistence/placement coordinates avoids changing actual bounds.
            let old = Surface::Main(current);
            let new = Surface::Main(mode);
            let m = monitor(w)?;
            let prior = capture(w, state.remembered(old))?;
            let physical = frame_snapshot(w)?;
            let saved_prior = persisted_mode_geometry(state, w, prior.clone(), old_fit);
            let next_origin = if mode == Mode::Settings {
                Some(SettingsOrigin {
                    mode: current,
                    home: was_home,
                    geo: prior.clone(),
                    exact: physical,
                    #[cfg(windows)]
                    max_placement: capture_max_placement(w),
                    fit: old_fit,
                })
            } else {
                None
            };
            let returning = origin
                .as_ref()
                .filter(|v| current == Mode::Settings && v.mode == mode && v.home == is_home);
            let desired = returning
                .map(|v| v.geo.clone())
                .or_else(|| next_geometry(current, mode, &saved_prior, state.remembered(new)));
            let destination = physical.map(|reference| {
                frame_for_monitor(w, new, desired.as_ref(), m.clone(), returning, reference)
            });
            let exact_fit = returning.and_then(|v| v.fit).filter(|fit| {
                destination.is_some_and(|f| {
                    fit.matches(f.bounds.w as f64 / f.scale, f.bounds.h as f64 / f.scale)
                })
            });
            let normal_dst = !desired.as_ref().is_some_and(|g| g.maximized);
            let can_morph = request_motion
                && normal_dst
                && w.is_visible().map_err(err)?
                && w.is_focused().map_err(err)?
                && os_animations_allowed()
                && !native_move_size(w);
            let motion = match (physical, destination) {
                (Some(start), Some(end))
                    if can_morph
                        && valid_on_same_monitor(start, end)
                        && start.bounds != end.bounds =>
                {
                    Some((start, end))
                }
                _ => None,
            };
            if motion.is_none() {
                // Existing placement is also the accessible/reduced-motion/maximized and
                // mixed-monitor fallback. Exact physical restore requires a normal HWND.
                let is_settings_transition = current == Mode::Settings || mode == Mode::Settings;
                let placed = if let Some(restored) = restore_saved_max(w, returning) {
                    restored
                } else if !is_settings_transition {
                    if desired.as_ref().is_some_and(|g| same_placement(g, &prior)) {
                        Ok(())
                    } else {
                        place(w, new, desired.as_ref(), m.clone())
                    }
                } else if let (Some(start), Some(end)) = (physical, destination) {
                    if normal_dst && valid_on_same_monitor(start, end) {
                        if start.bounds == end.bounds {
                            Ok(())
                        } else {
                            set_frame(w, end)
                        }
                    } else {
                        place(w, new, desired.as_ref(), m.clone())
                    }
                } else {
                    place(w, new, desired.as_ref(), m.clone())
                };
                if let Err(e) = placed {
                    let rollback = if let Some(source) = physical {
                        set_frame(w, source)
                    } else {
                        place(w, old, Some(&prior), m)
                    };
                    return Err(match rollback {
                        Ok(()) => e,
                        Err(r) => format!("{e}; previous geometry could not be restored: {r}"),
                    });
                }
            }
            let run = motion.map(|(start, end)| ModeRun {
                start,
                end,
                revision,
            });
            {
                let mut i = state.lock();
                // Both modes have a known persisted baseline, never a morph frame.
                *i.book.slot(old) = Some(saved_prior.clone());
                i.mode = mode;
                i.home = is_home;
                i.settings_origin = next_origin;
                i.home_fit = if run.is_none() { exact_fit } else { None };
                i.morph = motion.map(|(start, end)| ModeMorph {
                    expected: start,
                    end,
                    destination: canonical_geo_for_frame(w,end, m.name().cloned(), false),
                    fit: exact_fit,
                    revision,
                });
            }
            #[cfg(windows)]
            crate::window_material::refresh_main_chrome(w);
            Ok(Some((old, saved_prior, run)))
        })
        .await?;
        let Some((old, saved, run)) = planned else {
            return Ok(());
        };
        // Disk work is not performed by the native animation frame or GUI owner.
        st.persist(old, saved);
        run
    };
    let Some(run) = run else {
        return Ok(());
    };
    let started = std::time::Instant::now();
    let mut expected = run.start;
    for index in 1..=HEIGHT_FRAME_COUNT {
        let deadline = started
            + std::time::Duration::from_millis(HEIGHT_MOTION_MS * index / HEIGHT_FRAME_COUNT);
        tokio::time::sleep_until(tokio::time::Instant::from_std(deadline)).await;
        let _guard = st.command_gate.lock().await;
        if st.lock().mode_revision != run.revision {
            break;
        }
        let outcome_result = on_gui(&window, move |w, state| {
            {
                let i = state.lock();
                if i.mode_revision != run.revision
                    || i.morph.as_ref().is_none_or(|m| m.revision != run.revision)
                {
                    return Ok(None);
                }
            }
            if native_move_size(w)
                || !w.is_visible().map_err(err)?
                || frame_snapshot(w)? != Some(expected)
            {
                let mut i = state.lock();
                if i.mode_revision == run.revision {
                    i.morph = None;
                    i.home_fit = None;
                }
                return Ok(None);
            }
            // Focus loss stops motion and completes only the explicitly requested
            // placement, without stealing focus. No move/resize while manual.
            let fraction = if w.is_focused().map_err(err)? {
                HeightSpring::new(0, 10000, 0.).sample(started.elapsed()).0 as f64 / 10000.
            } else {
                1.
            };
            let next = NativeFrame {
                bounds: morph_bounds(run.start.bounds, run.end.bounds, fraction),
                ..run.start
            };
            if next != expected {
                set_frame(w, next)?;
            }
            let actual = frame_snapshot(w)?;
            let mut i = state.lock();
            if i.mode_revision == run.revision {
                if actual != Some(next) {
                    i.morph = None;
                    i.home_fit = None;
                    return Ok(None);
                }
                if next == run.end {
                    i.home_fit = i.morph.as_ref().and_then(|m| m.fit);
                    i.morph = None;
                } else if let Some(m) = i.morph.as_mut() {
                    m.expected = next;
                }
            }
            Ok(Some(next))
        })
        .await;
        let outcome = match outcome_result {
            Ok(v) => v,
            Err(e) => {
                // Keep the intended placement available for close/next route, but
                // invalidate these frames and allow the next focus to settle it.
                if st.lock().mode_revision == run.revision {
                    st.new_mode_request();
                }
                return Err(e);
            }
        };
        let Some(next) = outcome else {
            break;
        };
        expected = next;
        if expected == run.end {
            break;
        }
    }
    #[cfg(windows)]
    {
        // Activate a new compatible shape only after physical animation
        // frames have settled. An already active one stays through the morph.
        let _=on_gui(&window,move |w,state|{
            let current=state.lock().mode_revision==run.revision;
            if current {crate::window_material::refresh_main_chrome(w);}
            Ok(())
        }).await;
    }
    Ok(())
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
            | "set_main_window_mode"
            | "set_command_content_height"
            | "open_control_window"
            | "control_window_ready"
            | "load_launcher_data"
            | "pick_app_dir"
            | "set_app_dir"
            | "physical_memory_mb"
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
    fn default_centers_in_actual_workarea_at_125_percent() {
        let a = Bounds {
            x: -1920,
            y: 48,
            w: 1920,
            h: 1032,
        };
        assert_eq!(
            target(a, 1.25, Surface::Main(Mode::Command), None, true),
            Bounds {
                x: -1485,
                y: 233,
                w: 1050,
                h: 663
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
            target(a, 1.5, Surface::Main(Mode::Settings), Some(&g), true),
            Bounds {
                x: 1245,
                y: -50,
                w: 960,
                h: 675
            }
        );
        assert_eq!(
            target(a, 1.5, Surface::Main(Mode::Settings), Some(&g), false),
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
            target(a, 1.25, Surface::Main(Mode::Workspace), Some(&g), true),
            a
        );
    }
    #[test]
    fn compact_library_contract_is_independent_and_backwards_compatible() {
        let mode: Mode = serde_json::from_str(r#""library""#).unwrap();
        assert!(mode == Mode::Library);
        let s = Surface::Main(mode);
        assert_eq!(s.initial(), (840., 530.));
        assert_eq!(Surface::Main(Mode::Settings).initial(), (840., 620.));
        let old = r#"{"control":{"monitor":"A","left":40,"top":20,"width":940,"height":660,"maximized":false}}"#;
        let mut book: Book = serde_json::from_str(old).unwrap();
        assert!(book.slot(s).is_none());
        let before = book.slot(Surface::Main(Mode::Settings)).clone().unwrap();
        let initial = next_geometry(Mode::Command, mode, &before, None).unwrap();
        assert_eq!(
            (initial.left, initial.top, initial.width, initial.height),
            (40., 20., 840., 530.)
        );
        assert!(same_placement(
            &initial,
            &next_geometry(mode, Mode::Command, &initial, None).unwrap()
        ));
        *book.slot(s) = Some(initial);
        assert!(book.slot(Surface::Main(Mode::Command)).is_none());
        assert_eq!(
            book.slot(Surface::Main(Mode::Settings))
                .as_ref()
                .unwrap()
                .width,
            940.
        );
        assert!(next_geometry(mode, Mode::Workspace, &before, None).is_none());
        assert_eq!(
            next_geometry(Mode::Command, mode, &before, book.slot(s).clone())
                .unwrap()
                .width,
            840.
        );
    }
    #[test]
    fn home_fit_preserves_manual_geometry_and_bounds_content_to_available_space() {
        let f = HomeFit {
            width: 840.,
            base: 530.,
            applied: 380.,
        };
        let g = Geo {
            monitor: None,
            left: 42.,
            top: 30.,
            width: 840.,
            height: 380.,
            maximized: false,
        };
        let old = baseline(g.clone(), Some(f));
        assert_eq!((old.left, old.top, old.height), (42., 30., 530.));
        assert_eq!(
            baseline(
                Geo {
                    width: 900.,
                    ..g.clone()
                },
                Some(f)
            )
            .height,
            380.
        );
        assert_eq!(baseline(Geo { height: 420., ..g }, Some(f)).height, 420.);
        assert_eq!(fitted_height(127., 300., 530., 900.), Some(300.));
        assert_eq!(fitted_height(700., 300., 530., 900.), Some(530.));
        assert_eq!(fitted_height(500., 300., 530., 397.5), Some(397.5));
        assert_eq!(fitted_height(500., 300., 530., 175.), None);
        assert!(fitted_height(f64::NAN, 300., 530., 900.).is_none());
    }
    #[test]
    fn native_height_spring_preserves_velocity_and_never_overshoots_bounds() {
        use std::time::{Duration, Instant};
        let down = HeightSpring::new(530, 438, 0.);
        let up = HeightSpring::new(438, 530, 0.);
        let samples: Vec<_> = (0..=220)
            .map(|ms| down.sample(Duration::from_millis(ms)).0)
            .collect();
        let rise: Vec<_> = (0..=220)
            .map(|ms| up.sample(Duration::from_millis(ms)).0)
            .collect();
        assert_eq!(
            (*samples.first().unwrap(), *samples.last().unwrap()),
            (530, 438)
        );
        assert!(samples.windows(2).all(|p| p[0] >= p[1]));
        assert!(rise.windows(2).all(|p| p[0] <= p[1]));
        let (current, v) = down.sample(Duration::from_millis(54));
        assert!(v < 0.);
        let onward = HeightSpring::new(current, 300, v);
        assert_eq!(onward.initial_velocity, v);
        assert_eq!(onward.sample(Duration::ZERO), (current, v));
        let reverse = HeightSpring::new(current, 530, v);
        assert_eq!(reverse.initial_velocity, 0.);
        for spring in [
            onward,
            reverse,
            HeightSpring::new(530, 529, -1e9),
            HeightSpring::new(300, 301, 1e9),
            HeightSpring::new(530, 438, f64::NAN),
        ] {
            let samples: Vec<_> = (0..=220)
                .map(|ms| spring.sample(Duration::from_millis(ms)).0)
                .collect();
            assert!(samples.iter().all(
                |&px| px >= spring.start.min(spring.end) && px <= spring.start.max(spring.end)
            ));
            assert_eq!(spring.sample(Duration::from_secs(2)), (spring.end, 0.));
        }
        let plan = HomeHeightPlan {
            width_px: 840,
            start_px: current,
            end_px: 300,
            origin: PhysicalPosition::new(50, 40),
            scale: 1.,
            fit: HomeFit {
                width: 840.,
                base: 530.,
                applied: current as f64,
            },
            work: Bounds {
                x: 0,
                y: 0,
                w: 1920,
                h: 1040,
            },
        };
        let now = Instant::now();
        let m = HeightMomentum {
            at: now,
            ..HeightMomentum::rendered(plan, current, v)
        };
        assert_eq!(m.matching_velocity(plan, now), v);
        assert_eq!(
            m.matching_velocity(
                HomeHeightPlan {
                    start_px: current + 1,
                    ..plan
                },
                now
            ),
            0.
        );
        assert_eq!(
            m.matching_velocity(
                HomeHeightPlan {
                    scale: 1.25,
                    ..plan
                },
                now
            ),
            0.
        );
        assert_eq!(
            m.matching_velocity(plan, now + Duration::from_millis(200)),
            0.
        );
        let g = Geo {
            monitor: None,
            left: 50.,
            top: 40.,
            width: 840.,
            height: current as f64,
            maximized: false,
        };
        assert_eq!(baseline(g.clone(), Some(plan.fit)).height, 530.);
        assert_eq!(
            baseline(
                Geo {
                    height: current as f64 + 5.,
                    ..g
                },
                Some(plan.fit)
            )
            .height,
            current as f64 + 5.
        );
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
            "clear_cache",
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
        let b = target_with_frame(work, 1., Surface::Main(Mode::Command), None, true, m);
        assert_eq!((b.w, b.h), (840, 530));
        assert_eq!(b.x, -916);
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
        let b = target_with_frame(work, 2., Surface::Main(Mode::Settings), None, true, m);
        assert_eq!((b.x, b.y, b.w, b.h), (200, 40, 1334, 750));
        assert_eq!(b.w + m.0, work.w);
        assert_eq!(b.h + m.1, work.h);
    }
    #[test]
    fn settings_morph_preserves_exact_origin_and_independent_geometry() {
        let mode: Mode = serde_json::from_str(r#""settings""#).unwrap();
        assert!(mode == Mode::Settings);
        assert_eq!(Surface::Main(mode).initial(), (840., 620.));
        let frame = NativeFrame {
            bounds: Bounds {
                x: 200,
                y: 90,
                w: 840,
                h: 438,
            },
            work: Bounds {
                x: 0,
                y: 0,
                w: 1920,
                h: 1040,
            },
            scale: 1.,
            frame_w: 16,
            frame_h: 9,
        };
        let geo = geo_for_frame(frame, Some("display".into()), false);
        let origin = SettingsOrigin {
            mode: Mode::Command,
            home: true,
            geo,
            exact: Some(frame),
            #[cfg(windows)]
            max_placement: None,
            fit: Some(HomeFit {
                width: 840.,
                base: 530.,
                applied: 438.,
            }),
        };
        let mut book = Book::default();
        *book.slot(Surface::Main(Mode::Command)) = Some(baseline(origin.geo.clone(), origin.fit));
        let goal = Bounds {
            x: 180,
            y: 50,
            w: 840,
            h: 620,
        };
        let settings = NativeFrame {
            bounds: goal,
            ..frame
        };
        *book.slot(Surface::Main(mode)) =
            Some(geo_for_frame(settings, Some("display".into()), false));
        assert_eq!(
            book.slot(Surface::Main(Mode::Command))
                .as_ref()
                .unwrap()
                .height,
            530.
        );
        assert_eq!(
            book.slot(Surface::Main(mode)).as_ref().unwrap().height,
            620.
        );
        assert_eq!(origin.exact.unwrap().bounds.h, 438);
        assert!(valid_on_same_monitor(frame, settings));
        assert!(!valid_on_same_monitor(
            frame,
            NativeFrame {
                scale: 1.25,
                ..settings
            }
        ));
        assert_eq!(morph_bounds(frame.bounds, goal, 0.), frame.bounds);
        assert_eq!(morph_bounds(frame.bounds, goal, 1.), goal);
        for i in 0..=100 {
            let b = morph_bounds(frame.bounds, goal, i as f64 / 100.);
            assert!((438..=620).contains(&b.h));
            assert!((180..=200).contains(&b.x));
        }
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
