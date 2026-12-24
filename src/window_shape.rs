//! Opt-in Windows experiment. Actual HWND region, not a transparent HTML shell.
//! The existing Tauri shadow-off route supplies native resize hit strips on all
//! four client edges. The owned auxiliary window paints only the bounded shadow
//! and exact inset perimeter; never UI, input, taskbar or topmost content.
use std::{
    cell::{Cell, RefCell},
    ffi::c_void,
    mem::size_of,
    ptr,
    sync::OnceLock,
};
use tauri::WebviewWindow;

type Handle = isize;
type Bool = i32;
type Wparam = usize;
type Lparam = isize;
type Lresult = isize;
pub(crate) const COMPACT_RADIUS_DP: u32 = 30;
/// Native clip radius in logical pixels; shape and hit-testing share this range.
pub(crate) const MIN_RADIUS_DP: u32 = 8;
pub(crate) const MAX_RADIUS_DP: u32 = 40;
#[cfg(test)]
const LARGE_RADIUS_DP: u32 = 26;
const SHADOW_PAD_DP: f64 = 28.0;
const SUBCLASS_ID: usize = 0x504352;
const WM_SIZE: u32 = 0x0005;
const WM_ACTIVATE: u32 = 0x0006;
const WM_SHOWWINDOW: u32 = 0x0018;
const WM_WINDOWPOSCHANGED: u32 = 0x0047;
const WM_NCHITTEST: u32 = 0x0084;
const WM_NCDESTROY: u32 = 0x0082;
const WM_MOUSEACTIVATE: u32 = 0x0021;
const WM_DPICHANGED: u32 = 0x02e0;
const SWP_NOSIZE: u32 = 1;
const SWP_NOMOVE: u32 = 2;
const SWP_NOZORDER: u32 = 4;
const SWP_NOACTIVATE: u32 = 0x10;
const SWP_FRAMECHANGED: u32 = 0x20;
const SWP_NOOWNERZORDER: u32 = 0x200;
const QUIET_POS: u32 = SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOOWNERZORDER;
const SW_HIDE: i32 = 0;
const SW_SHOWNOACTIVATE: i32 = 4;
const WS_POPUP: u32 = 0x80000000;
const WS_EX_TRANSPARENT: u32 = 0x20;
const WS_EX_TOOLWINDOW: u32 = 0x80;
const WS_EX_LAYERED: u32 = 0x80000;
const WS_EX_NOACTIVATE: u32 = 0x08000000;
const HTTRANSPARENT: Lresult = -1;
const MA_NOACTIVATE: Lresult = 3;

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
struct Rect {
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
}
impl Rect {
    fn width(self) -> i32 {
        self.right - self.left
    }
    fn height(self) -> i32 {
        self.bottom - self.top
    }
}
#[repr(C)]
#[derive(Clone, Copy, Default)]
struct Point {
    x: i32,
    y: i32,
}
#[repr(C)]
#[derive(Clone, Copy)]
struct Size {
    cx: i32,
    cy: i32,
}
#[repr(C)]
struct MonitorInfo {
    size: u32,
    monitor: Rect,
    work: Rect,
    flags: u32,
}
#[repr(C)]
struct RegionHeader {
    size: u32,
    kind: u32,
    count: u32,
    data_size: u32,
    bounds: Rect,
}
#[repr(C)]
struct BitmapHeader {
    size: u32,
    width: i32,
    height: i32,
    planes: u16,
    bit_count: u16,
    compression: u32,
    image_size: u32,
    x_ppm: i32,
    y_ppm: i32,
    colors_used: u32,
    colors_important: u32,
}
#[repr(C)]
struct BitmapInfo {
    header: BitmapHeader,
    color: [u8; 4],
}
#[repr(C)]
struct Blend {
    op: u8,
    flags: u8,
    alpha: u8,
    format: u8,
}
#[repr(C)]
struct WindowClass {
    style: u32,
    proc: Option<unsafe extern "system" fn(Handle, u32, Wparam, Lparam) -> Lresult>,
    class_extra: i32,
    window_extra: i32,
    instance: Handle,
    icon: Handle,
    cursor: Handle,
    background: Handle,
    menu: *const u16,
    class: *const u16,
}
type Subclass = unsafe extern "system" fn(Handle, u32, Wparam, Lparam, usize, usize) -> Lresult;
#[link(name = "user32")]
extern "system" {
    fn GetWindowRect(h: Handle, r: *mut Rect) -> Bool;
    fn GetClientRect(h: Handle, r: *mut Rect) -> Bool;
    fn ClientToScreen(h: Handle, p: *mut Point) -> Bool;
    fn GetDpiForWindow(h: Handle) -> u32;
    fn IsWindow(h: Handle) -> Bool;
    fn IsWindowVisible(h: Handle) -> Bool;
    fn IsZoomed(h: Handle) -> Bool;
    fn IsIconic(h: Handle) -> Bool;
    fn GetForegroundWindow() -> Handle;
    fn MonitorFromWindow(h: Handle, flags: u32) -> Handle;
    fn GetMonitorInfoW(m: Handle, p: *mut MonitorInfo) -> Bool;
    fn SetWindowRgn(h: Handle, r: Handle, redraw: Bool) -> i32;
    fn GetWindowRgn(h: Handle, r: Handle) -> i32;
    fn SetWindowPos(
        h: Handle,
        after: Handle,
        x: i32,
        y: i32,
        w: i32,
        height: i32,
        flags: u32,
    ) -> Bool;
    fn RegisterClassW(class: *const WindowClass) -> u16;
    fn CreateWindowExW(
        ex: u32,
        class: *const u16,
        name: *const u16,
        style: u32,
        x: i32,
        y: i32,
        w: i32,
        height: i32,
        owner: Handle,
        menu: Handle,
        instance: Handle,
        params: *mut c_void,
    ) -> Handle;
    fn DefWindowProcW(h: Handle, msg: u32, wp: Wparam, lp: Lparam) -> Lresult;
    fn DestroyWindow(h: Handle) -> Bool;
    fn ShowWindow(h: Handle, command: i32) -> Bool;
    fn UpdateLayeredWindow(
        h: Handle,
        dst_dc: Handle,
        dst: *const Point,
        size: *const Size,
        src_dc: Handle,
        src: *const Point,
        key: u32,
        blend: *const Blend,
        flags: u32,
    ) -> Bool;
}
#[link(name = "gdi32")]
extern "system" {
    fn ExtCreateRegion(transform: *const c_void, size: u32, data: *const c_void) -> Handle;
    fn CreateRectRgn(l: i32, t: i32, r: i32, b: i32) -> Handle;
    fn PtInRegion(r: Handle, x: i32, y: i32) -> Bool;
    fn DeleteObject(o: Handle) -> Bool;
    fn CreateCompatibleDC(h: Handle) -> Handle;
    fn DeleteDC(h: Handle) -> Bool;
    fn CreateDIBSection(
        dc: Handle,
        info: *const BitmapInfo,
        usage: u32,
        bits: *mut *mut c_void,
        section: Handle,
        offset: u32,
    ) -> Handle;
    fn SelectObject(dc: Handle, o: Handle) -> Handle;
}
#[link(name = "comctl32")]
extern "system" {
    fn SetWindowSubclass(h: Handle, proc: Option<Subclass>, id: usize, data: usize) -> Bool;
    fn RemoveWindowSubclass(h: Handle, proc: Option<Subclass>, id: usize) -> Bool;
    fn DefSubclassProc(h: Handle, msg: u32, wp: Wparam, lp: Lparam) -> Lresult;
}
#[link(name = "kernel32")]
extern "system" {
    fn GetModuleHandleW(name: *const u16) -> Handle;
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Shape {
    w: i32,
    h: i32,
    r: i32,
    dpi: u32,
}
impl Shape {
    fn new(w: i32, h: i32, dpi: u32, radius_dp: u32) -> Option<Self> {
        if w < 64 || h < 64 || dpi < 48 || dpi > 768 {
            return None;
        }
        let r = (f64::from(radius_dp.clamp(MIN_RADIUS_DP, MAX_RADIUS_DP)) * f64::from(dpi)
            / 96.)
            .round() as i32;
        Some(Self {
            w,
            h,
            r: r.min(w / 2).min(h / 2),
            dpi,
        })
    }
    // n=3 superellipse segments ease into the straight edge. The native region
    // is pixel-addressed (no promise of subpixel AA). Sample at pixel centers.
    fn cut(self, y: i32) -> i32 {
        let nearest = y.min(self.h - 1 - y);
        if nearest >= self.r {
            return 0;
        }
        let v = ((f64::from(self.r) - (f64::from(nearest) + 0.5))
            / f64::from(self.r))
        .clamp(0., 1.);
        (f64::from(self.r) * (1. - (1. - v.powi(3)).max(0.).cbrt()) - 0.5)
            .ceil()
            .max(0.) as i32
    }
    fn contains(self, x: i32, y: i32) -> bool {
        if x < 0 || y < 0 || x >= self.w || y >= self.h {
            return false;
        }
        let cut = self.cut(y);
        x >= cut && x < self.w - cut
    }
    fn spans(self) -> Vec<Rect> {
        let mut spans: Vec<Rect> = Vec::new();
        for y in 0..self.h {
            let cut = self.cut(y);
            if let Some(last) = spans.last_mut() {
                if last.left == cut {
                    last.bottom = y + 1;
                    continue;
                }
            }
            spans.push(Rect {
                left: cut,
                top: y,
                right: self.w - cut,
                bottom: y + 1,
            });
        }
        spans
    }
    fn region(self) -> Option<Handle> {
        let spans = self.spans();
        let data_size = spans.len().checked_mul(size_of::<Rect>())?;
        let bytes = size_of::<RegionHeader>().checked_add(data_size)?;
        let mut data = vec![0u32; (bytes + 3) / 4];
        // DWORD aligned RGNDATAHEADER followed by sorted, nonoverlapping RECTs.
        unsafe {
            ptr::write(
                data.as_mut_ptr().cast(),
                RegionHeader {
                    size: size_of::<RegionHeader>() as u32,
                    kind: 1,
                    count: spans.len() as u32,
                    data_size: data_size as u32,
                    bounds: Rect {
                        left: 0,
                        top: 0,
                        right: self.w,
                        bottom: self.h,
                    },
                },
            );
            ptr::copy_nonoverlapping(
                spans.as_ptr(),
                data.as_mut_ptr()
                    .cast::<u8>()
                    .add(size_of::<RegionHeader>())
                    .cast(),
                spans.len(),
            );
            let region = ExtCreateRegion(ptr::null(), bytes as u32, data.as_ptr().cast());
            (region != 0).then_some(region)
        }
    }
    fn distance(self, x: f64, y: f64) -> f64 {
        let r = f64::from(self.r);
        let dx = (x - f64::from(self.w) * 0.5).abs() - (f64::from(self.w) * 0.5 - r);
        let dy = (y - f64::from(self.h) * 0.5).abs() - (f64::from(self.h) * 0.5 - r);
        if dx <= 0. && dy <= 0. {
            return dx.max(dy) - r;
        }
        (dx.max(0.).powi(3) + dy.max(0.).powi(3)).cbrt() - r
    }
    // Continuous superellipse coverage of a native pixel. HRGN itself stays
    // binary and exactly center-sampled; exterior partial pixels are painted
    // ONLY on the existing input-transparent, per-pixel-alpha contour layer.
    // No color extends outside the mathematical curve, and straight edges
    // (whose mathematical boundary aligns with integral pixels) remain exact.
    fn curve_coverage(self, x:i32, y:i32) -> f64 {
        if x<0 || y<0 || x>=self.w || y>=self.h {return 0.;}
        let r=f64::from(self.r);
        let half_w=f64::from(self.w)*0.5;
        let half_h=f64::from(self.h)*0.5;
        let inside=|px:f64,py:f64| {
            let dx=((px-half_w).abs()-(half_w-r)).max(0.);
            let dy=((py-half_h).abs()-(half_h-r)).max(0.);
            dx*dx*dx+dy*dy*dy<=r*r*r
        };
        // Most outside pixels are nowhere near the curve. If even the pixel
        // corner nearest the center misses it, all 64 samples miss as well.
        let nx=(half_w-f64::from(x)).clamp(0.,1.)+f64::from(x);
        let ny=(half_h-f64::from(y)).clamp(0.,1.)+f64::from(y);
        if !inside(nx,ny) {return 0.;}
        const SAMPLES: i32=8;
        let mut covered=0;
        for sy in 0..SAMPLES {
            for sx in 0..SAMPLES {
                let px=f64::from(x)+(f64::from(sx)+0.5)/f64::from(SAMPLES);
                let py=f64::from(y)+(f64::from(sy)+0.5)/f64::from(SAMPLES);
                if inside(px,py) {covered+=1;}
            }
        }
        f64::from(covered)/f64::from(SAMPLES*SAMPLES)
    }
    fn pad(self) -> i32 {
        (SHADOW_PAD_DP * f64::from(self.dpi) / 96.).ceil().max(1.) as i32
    }
}
fn window_rect(h: Handle) -> Option<Rect> {
    let mut r = Rect::default();
    (unsafe { GetWindowRect(h, &mut r) } != 0 && r.width() > 0 && r.height() > 0).then_some(r)
}
fn client_rect(h: Handle) -> Option<Rect> {
    let mut r = Rect::default();
    let mut a = Point::default();
    if unsafe { GetClientRect(h, &mut r) == 0 || ClientToScreen(h, &mut a) == 0 } {
        return None;
    }
    Some(Rect {
        left: a.x,
        top: a.y,
        right: a.x + r.width(),
        bottom: a.y + r.height(),
    })
}
fn hwnd(w: &WebviewWindow) -> Option<Handle> {
    w.hwnd().ok().map(|h| h.0 as Handle)
}
fn normal(h: Handle, r: Rect, dpi: u32) -> bool {
    unsafe {
        if IsZoomed(h) != 0 || IsIconic(h) != 0 {
            return false;
        }
        let mut m = MonitorInfo {
            size: size_of::<MonitorInfo>() as u32,
            monitor: Rect::default(),
            work: Rect::default(),
            flags: 0,
        };
        if GetMonitorInfoW(MonitorFromWindow(h, 2), &mut m) == 0 {
            return false;
        }
        let tolerance = (4. * f64::from(dpi) / 96.).ceil() as i32;
        let near = |a: i32, b: i32| (a - b).abs() <= tolerance;
        // The common OS snapped placements touch an entire work-area axis.
        // Leave those rectangular, including manually snapped-like placements.
        let tall = near(r.top, m.work.top)
            && near(r.bottom, m.work.bottom)
            && (near(r.left, m.work.left) || near(r.right, m.work.right));
        let wide = near(r.left, m.work.left)
            && near(r.right, m.work.right)
            && (near(r.top, m.work.top) || near(r.bottom, m.work.bottom));
        let fullscreen = near(r.left, m.monitor.left)
            && near(r.top, m.monitor.top)
            && near(r.right, m.monitor.right)
            && near(r.bottom, m.monitor.bottom);
        let half_or_third = |size: i32, full: i32| {
            [0.333333, 0.5, 0.666667]
                .iter()
                .any(|f| near(size, (f64::from(full) * f).round() as i32))
        };
        let quadrant = (near(r.left, m.work.left) || near(r.right, m.work.right))
            && (near(r.top, m.work.top) || near(r.bottom, m.work.bottom))
            && half_or_third(r.width(), m.work.width())
            && half_or_third(r.height(), m.work.height());
        !(tall || wide || fullscreen || quadrant)
    }
}
fn toggle_shadow(w: &WebviewWindow, value: bool, desired: Option<Rect>) -> bool {
    let Some(h) = hwnd(w) else {
        return false;
    };
    if w.set_shadow(value).is_err() {
        return false;
    }
    unsafe {
        SetWindowPos(
            h,
            0,
            0,
            0,
            0,
            0,
            QUIET_POS | SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE,
        );
    }
    if let Some(target) = desired {
        let (Some(outer), Some(client)) = (window_rect(h), client_rect(h)) else {
            return false;
        };
        let x = target.left - (client.left - outer.left);
        let y = target.top - (client.top - outer.top);
        // The owner GUI thread makes one atomic position+size write, not
        // two interleaved layout events when swapping the frame.
        let width = target.width() + outer.width() - client.width();
        let height = target.height() + outer.height() - client.height();
        if unsafe { SetWindowPos(h, 0, x, y, width, height, QUIET_POS) } == 0 {
            return false;
        }

        return client_rect(h).is_some_and(|actual| {
            (actual.left - target.left).abs() <= 1
                && (actual.top - target.top).abs() <= 1
                && (actual.width() - target.width()).abs() <= 1
                && (actual.height() - target.height()).abs() <= 1
        });
    }
    true
}
unsafe extern "system" fn shadow_proc(h: Handle, msg: u32, wp: Wparam, lp: Lparam) -> Lresult {
    match msg {
        WM_NCHITTEST => HTTRANSPARENT,
        WM_MOUSEACTIVATE => MA_NOACTIVATE,
        _ => DefWindowProcW(h, msg, wp, lp),
    }
}
fn shadow_class() -> Option<&'static [u16]> {
    static CLASS: OnceLock<Option<Vec<u16>>> = OnceLock::new();
    CLASS
        .get_or_init(|| {
            let name: Vec<u16> = "PlanetCraft.ExperimentalShadow.v1"
                .encode_utf16()
                .chain(Some(0))
                .collect();
            let class = WindowClass {
                style: 0,
                proc: Some(shadow_proc),
                class_extra: 0,
                window_extra: 0,
                instance: unsafe { GetModuleHandleW(ptr::null()) },
                icon: 0,
                cursor: 0,
                background: 0,
                menu: ptr::null(),
                class: name.as_ptr(),
            };
            (unsafe { RegisterClassW(&class) } != 0).then_some(name)
        })
        .as_deref()
}
fn create_shadow(owner: Handle) -> Option<Handle> {
    let class = shadow_class()?;
    let shadow = unsafe {
        CreateWindowExW(
            WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
            class.as_ptr(),
            [0u16].as_ptr(),
            WS_POPUP,
            0,
            0,
            1,
            1,
            owner,
            0,
            GetModuleHandleW(ptr::null()),
            ptr::null_mut(),
        )
    };
    (shadow != 0).then_some(shadow)
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct EdgeColors {
    pub focused: i32,
    pub inactive: i32,
}
impl EdgeColors {
    fn for_focus(self, focused: bool) -> i32 {
        if focused {
            self.focused
        } else {
            self.inactive
        }
    }
    const DEFAULT: Self = Self {
        focused: -1,
        inactive: -1,
    };
}
fn premultiplied_edge(color: i32) -> u32 {
    // COLORREF is 0x00BBGGRR; a layered DIB needs premultiplied BGRA.
    // 72% of the existing subtle theme hairline, not a second outer rim.
    let alpha = 184u32;
    let channel = |shift: u32| (((color as u32 >> shift) & 255) * alpha + 127) / 255;
    (alpha << 24) | (channel(0) << 16) | (channel(8) << 8) | channel(16)
}
// Premultiplied COLORREF over the existing premultiplied black shadow.
// The only new RGB belongs to actual partially covered pixels at the same
// continuous outline; never an expanded stroke, duplicate DWM arc or desktop
// capture. The main opaque HWND and its hit region remain unchanged.
fn contour_over_shadow(edge:i32,coverage:f64,shadow_alpha:u32)->u32 {
    if edge<0 || coverage<=0. {return shadow_alpha<<24;}
    let alpha=(coverage*255.).round().clamp(0.,255.) as u32;
    let under=(shadow_alpha*(255-alpha)+127)/255;
    let channel=|shift:u32| (((edge as u32>>shift)&255)*alpha+127)/255;
    ((alpha+under)<<24)|(channel(0)<<16)|(channel(8)<<8)|channel(16)
}
// Preserve the original scalar shadow/AA calculation, but evaluate it only
// where geometry actually varies. The straight top/bottom strips have one
// alpha per row; the long vertical strip is invariant in y; the curved sides
// are exact horizontal mirrors. The transparent body still gets cleared on
// every DIB, and UpdateLayeredWindow receives the same full premultiplied BGRA.
fn fill_perimeter(pixels: &mut [u32], shape: Shape, focused: bool, edge: i32) {
    let pad = shape.pad();
    let (w, h) = (shape.w + 2 * pad, shape.h + 2 * pad);
    pixels.fill(0);
    let scale = f64::from(shape.dpi) / 96.;
    let sigma = 8.5 * f64::from(shape.dpi) / 96.;
    let offset = 3. * f64::from(shape.dpi) / 96.;
    let strength = if focused { 0.30 } else { 0.19 };
    let stroke = scale.round().max(1.) as i32;
    let inside = Shape {
        w: shape.w - 2 * stroke,
        h: shape.h - 2 * stroke,
        r: (shape.r - stroke).max(1),
        dpi: shape.dpi,
    };
    let ring = premultiplied_edge(edge);
    let shade = |x: i32, y: i32| {
        let d = shape
            .distance(f64::from(x) + 0.5, f64::from(y) + 0.5 - offset)
            .max(0.);
        let alpha = (255. * strength * (-d * d / (2. * sigma * sigma)).exp())
            .round()
            .clamp(0., 255.) as u32;
        // Only partial pixels near a corner can have any visible RGB.
        let coverage = if edge >= 0
            && x >= 0 && x < shape.w && y >= 0 && y < shape.h
            && (x < shape.r || x >= shape.w - shape.r)
            && (y < shape.r || y >= shape.h - shape.r)
        {
            shape.curve_coverage(x, y)
        } else {
            0.
        };
        contour_over_shadow(edge, coverage, alpha)
    };

    // The part whose original (clip) and offset (shadow) coordinates are
    // both inside the vertical tangent interval. In this range the exterior
    // distance is entirely independent of y. Very short shapes simply skip it.
    let middle_start = shape.r + offset.ceil() as i32;
    let middle_end = shape.h - shape.r;
    let sides = (middle_start < middle_end).then(|| {
        let left: Vec<_> = (0..pad).map(|px| shade(px - pad, middle_start)).collect();
        let right: Vec<_> = left.iter().rev().copied().collect();
        (left, right)
    });
    let row_width = w as usize;
    for py in 0..h {
        let y = py - pad;
        let row = &mut pixels[py as usize * row_width..(py as usize + 1) * row_width];
        let in_body = (0..shape.h).contains(&y);
        let side = if in_body { pad + shape.cut(y) } else { pad + shape.r };
        if let Some((left, right)) = sides.as_ref().filter(|_| (middle_start..middle_end).contains(&y)) {
            row[..pad as usize].copy_from_slice(left);
            row[row_width - pad as usize..].copy_from_slice(right);
        } else {
            for px in 0..side {
                let v = shade(px - pad, y);
                row[px as usize] = v;
                row[(w - 1 - px) as usize] = v;
            }
            if !in_body && side * 2 < w {
                // In the horizontal tangent interval distance/coverage is
                // constant for this y. This replaces hundreds of exp/cbrt calls.
                row[side as usize..(w - side) as usize].fill(shade(side - pad, y));
            }
        }
        // Exactly the same one inset logical-pixel hairline as before.
        if edge >= 0 && in_body {
            let (left, right) = (side, w - side);
            let (inner_left, inner_right) = if y >= stroke && y < shape.h - stroke {
                let cut = inside.cut(y - stroke);
                (
                    (pad + stroke + cut).clamp(left, right),
                    (pad + stroke + inside.w - cut).clamp(left, right),
                )
            } else {
                (right, right)
            };
            row[left as usize..inner_left as usize].fill(ring);
            row[inner_right as usize..right as usize].fill(ring);
        }
    }
}

#[cfg(test)]
fn fill_perimeter_reference(pixels: &mut [u32], shape: Shape, focused: bool, edge: i32) {
    let pad = shape.pad();
    let (w, h) = (shape.w + 2 * pad, shape.h + 2 * pad);
    pixels.fill(0);
    let sigma = 8.5 * f64::from(shape.dpi) / 96.;
    let offset = 3. * f64::from(shape.dpi) / 96.;
    let strength = if focused { 0.30 } else { 0.19 };
    let stroke = (f64::from(shape.dpi) / 96.).round().max(1.) as i32;
    let inside = Shape {
        w: shape.w - 2 * stroke,
        h: shape.h - 2 * stroke,
        r: (shape.r - stroke).max(1),
        dpi: shape.dpi,
    };
    let ring = premultiplied_edge(edge);
    for py in 0..h {
        let y = py - pad;
        let (left, right) = if y >= 0 && y < shape.h {
            let cut = shape.cut(y);
            (pad + cut, pad + shape.w - cut)
        } else {
            (w, w)
        };
        // Outside the binary GDI clip, only the true subpixel silhouette
        // may carry a hint of theme contour RGB; every other pixel is still
        // premultiplied black shadow. Hit-testing is unmodified.
        for px in (0..left).chain(right..w) {
            let x = px - pad;
            let d = shape
                .distance(f64::from(x) + 0.5, f64::from(y) + 0.5 - offset)
                .max(0.);
            let alpha = (255. * strength * (-d * d / (2. * sigma * sigma)).exp())
                .round()
                .clamp(0., 255.) as u32;
            // Test the nearest mathematical corner before supersampling.
            // Straight edges and shadow padding bypass the work entirely.
            let coverage=if edge>=0 && x>=0 && x<shape.w && y>=0 && y<shape.h
                && (x<shape.r || x>=shape.w-shape.r)
                && (y<shape.r || y>=shape.h-shape.r)
            {shape.curve_coverage(x,y)}else{0.};
            pixels[(py * w + px) as usize] = contour_over_shadow(edge,coverage,alpha);
        }
        // One inset logical-pixel contour hugging the actual integer HRGN
        // spans, using the same continuous curve for the inner edge. The
        // entire content body remains fully transparent on this owned layer.
        if edge >= 0 && y >= 0 && y < shape.h {
            let (inner_left, inner_right) = if y >= stroke && y < shape.h - stroke {
                let cut = inside.cut(y - stroke);
                (
                    (pad + stroke + cut).clamp(left, right),
                    (pad + stroke + inside.w - cut).clamp(left, right),
                )
            } else {
                (right, right)
            };
            for px in (left..inner_left).chain(inner_right..right) {
                pixels[(py * w + px) as usize] = ring;
            }
        }
    }
}
// Render-only perimeter shadow and one shape-aligned native inset hairline.
// No desktop capture, UI or input surface; the interior beyond the contour
// is exactly alpha zero. Existing no-activation / pass-through rules apply.
fn paint_shadow(shadow: Handle, outer: Rect, shape: Shape, focused: bool, edge: i32) -> bool {
    let pad = shape.pad();
    let (w, h) = (shape.w + 2 * pad, shape.h + 2 * pad);
    if i64::from(w) * i64::from(h) > 6_000_000 || w <= 0 || h <= 0 {
        return false;
    }
    unsafe {
        let dc = CreateCompatibleDC(0);
        if dc == 0 {
            return false;
        }
        let mut bits = ptr::null_mut();
        let info = BitmapInfo {
            header: BitmapHeader {
                size: size_of::<BitmapHeader>() as u32,
                width: w,
                height: -h,
                planes: 1,
                bit_count: 32,
                compression: 0,
                image_size: 0,
                x_ppm: 0,
                y_ppm: 0,
                colors_used: 0,
                colors_important: 0,
            },
            color: [0; 4],
        };
        let bitmap = CreateDIBSection(dc, &info, 0, &mut bits, 0, 0);
        if bitmap == 0 || bits.is_null() {
            if bitmap != 0 {
                DeleteObject(bitmap);
            }
            DeleteDC(dc);
            return false;
        }
        let pixels = std::slice::from_raw_parts_mut(bits.cast::<u32>(), (w * h) as usize);
        fill_perimeter(pixels, shape, focused, edge);
        let saved = SelectObject(dc, bitmap);
        let ok = saved != 0
            && saved != -1
            && UpdateLayeredWindow(
                shadow,
                0,
                &Point {
                    x: outer.left - pad,
                    y: outer.top - pad,
                },
                &Size { cx: w, cy: h },
                dc,
                &Point { x: 0, y: 0 },
                0,
                &Blend {
                    op: 0,
                    flags: 0,
                    alpha: 255,
                    format: 1,
                },
                2,
            ) != 0;
        if saved != 0 && saved != -1 {
            SelectObject(dc, saved);
        }
        DeleteObject(bitmap);
        DeleteDC(dc);
        ok
    }
}
struct Active {
    owner: WebviewWindow,
    hwnd: Handle,
    shadow: Handle,
    radius_dp: u32,
    edges: EdgeColors,
    // Preserve the established geometry file's native outer-origin coordinate
    // convention even when custom frame insets are zero. Stored logical insets
    // scale to the monitor used by a destination.
    baseline_insets: (f64, f64),
    region: Option<Shape>,
    painted: Option<(Shape, bool, i32)>,
    shown: bool,
    position: Option<(i32, i32)>,
}
impl Active {
    fn hide_shadow(&mut self) {
        if self.shown {
            unsafe {
                ShowWindow(self.shadow, SW_HIDE);
            }
            self.shown = false;
        }
    }
    fn clear_shape(&mut self) -> bool {
        self.hide_shadow();
        if self.region.is_some() {
            if unsafe { SetWindowRgn(self.hwnd, 0, 1) } == 0 {
                eprintln!("Experimental shape: unable to clear region.");
                return false;
            }
            self.region = None;
            REGION_HWND.with(|r| {
                if r.get() == self.hwnd {
                    r.set(0)
                }
            });
            let edge = self
                .edges
                .for_focus(unsafe { GetForegroundWindow() } == self.hwnd);
            crate::window_material::apply_frame_outline(self.hwnd, false, edge);
        }
        true
    }
    fn update(&mut self) -> bool {
        let (Some(outer), Some(client)) = (window_rect(self.hwnd), client_rect(self.hwnd)) else {
            return self.clear_shape();
        };
        let dpi = unsafe { GetDpiForWindow(self.hwnd) };
        if !normal(self.hwnd, outer, dpi) {
            return self.clear_shape();
        }
        // Keep the real HRGN prepared before the first visible frame. A hidden
        // owner can retain clipping but must never expose its auxiliary shadow.
        let visible = unsafe { IsWindowVisible(self.hwnd) } != 0;
        // The documented Tauri shadow-off mode should make its entire actual
        // client the visible HWND and enable existing inward resize grips.
        if outer != client {
            eprintln!("Experimental shape: native client/frame mismatch.");
            return false;
        }
        let Some(shape) = Shape::new(outer.width(), outer.height(), dpi, self.radius_dp) else {
            return false;
        };
        if self.region != Some(shape) {
            let Some(region) = shape.region() else {
                return false;
            };
            // DWM's independent smaller rounded rim can remain even when
            // the custom HRGN clips content. Suppress it before applying this
            // window's first region. No user/OS preference is changed.
            if self.region.is_none() {
                REGION_HWND.with(|r| r.set(self.hwnd));
                if !crate::window_material::apply_frame_outline(self.hwnd, true, self.edges.focused)
                {
                    REGION_HWND.with(|r| r.set(0));
                    crate::window_material::apply_frame_outline(
                        self.hwnd,
                        false,
                        self.edges
                            .for_focus(unsafe { GetForegroundWindow() } == self.hwnd),
                    );
                    unsafe {
                        DeleteObject(region);
                    }
                    eprintln!(
                        "Experimental shape: could not suppress DWM border; using native fallback."
                    );
                    return false;
                }
            }
            // Save state before SetWindowRgn sends nested position messages.
            let previous = self.region.replace(shape);
            if unsafe { SetWindowRgn(self.hwnd, region, 1) } == 0 {
                unsafe {
                    DeleteObject(region);
                }
                self.region = previous;
                if previous.is_none() {
                    REGION_HWND.with(|r| r.set(0));
                    crate::window_material::apply_frame_outline(
                        self.hwnd,
                        false,
                        self.edges
                            .for_focus(unsafe { GetForegroundWindow() } == self.hwnd),
                    );
                }
                return false;
            }
            let check = unsafe { CreateRectRgn(0, 0, 0, 0) };
            if check == 0 {
                return false;
            }
            let verified = unsafe {
                GetWindowRgn(self.hwnd, check) > 0
                    && (PtInRegion(check, 0, 0) != 0) == shape.contains(0, 0)
                    && (PtInRegion(check, shape.w / 2, shape.h / 2) != 0)
                        == shape.contains(shape.w / 2, shape.h / 2)
            };
            unsafe {
                DeleteObject(check);
            }
            if !verified {
                return false;
            }
        }
        let focused = unsafe { GetForegroundWindow() } == self.hwnd;
        // Never allow an auxiliary shadow to obscure another foreground
        // window. Ownership groups z-order, but hide whenever inactive too.
        if !visible || !focused {
            self.hide_shadow();
            return true;
        }
        let pos = (outer.left, outer.top);
        let edge = self.edges.for_focus(focused);
        if self.painted != Some((shape, focused, edge)) {
            if !paint_shadow(self.shadow, outer, shape, focused, edge) {
                return false;
            }
            self.painted = Some((shape, focused, edge));
            self.position = Some(pos);
        } else if self.position != Some(pos) {
            let pad = shape.pad();
            if unsafe {
                SetWindowPos(
                    self.shadow,
                    0,
                    outer.left - pad,
                    outer.top - pad,
                    0,
                    0,
                    QUIET_POS | SWP_NOSIZE,
                )
            } == 0
            {
                return false;
            }
            self.position = Some(pos);
        }
        if !self.shown {
            unsafe {
                ShowWindow(self.shadow, SW_SHOWNOACTIVATE);
            }
            self.shown = true;
        }
        true
    }
    fn cleanup(mut self, restore: bool) {
        let geometry = if unsafe {
            IsWindow(self.hwnd) != 0 && IsZoomed(self.hwnd) == 0 && IsIconic(self.hwnd) == 0
        } {
            client_rect(self.hwnd)
        } else {
            None
        };
        let cleared = if restore {
            self.clear_shape()
        } else {
            self.hide_shadow();
            REGION_HWND.with(|r| {
                if r.get() == self.hwnd {
                    r.set(0)
                }
            });
            true
        };
        unsafe {
            RemoveWindowSubclass(self.hwnd, Some(subclass), SUBCLASS_ID);
            if IsWindow(self.shadow) != 0 {
                DestroyWindow(self.shadow);
            }
        }
        if restore && cleared && unsafe { IsWindow(self.hwnd) } != 0 {
            let _ = toggle_shadow(&self.owner, true, geometry);
            crate::window_material::apply_frame_outline(
                self.hwnd,
                false,
                self.edges
                    .for_focus(unsafe { GetForegroundWindow() } == self.hwnd),
            );
        }
    }
}
#[derive(Clone, Copy)]
struct DeferredShape {
    hwnd: Handle,
    radius_dp: u32,
    edges: EdgeColors,
}
thread_local! {
    // When the opaque shell is requested while maximized/snapped, no native
    // subclass exists yet. Remember only the requested material parameters,
    // never geometry. The first normal native placement can activate it.
    static DEFERRED: Cell<Option<DeferredShape>> = const { Cell::new(None) };
    static DEFERRED_RECHECK: Cell<bool> = const { Cell::new(false) };
    static ACTIVE:RefCell<Option<Active>>=const{RefCell::new(None)};
    static UPDATING:Cell<bool>=const{Cell::new(false)};
    static FAILED:Cell<bool>=const{Cell::new(false)};
    // Access from material callbacks even during reentrant SetWindowRgn or
    // mutable shape updates. Zero means no actual custom clipping region.
    static REGION_HWND:Cell<Handle>=const{Cell::new(0)};
}
pub(crate) fn has_region(h: Handle) -> bool {
    h != 0 && REGION_HWND.with(|r| r.get() == h)
}
struct Guard;
impl Drop for Guard {
    fn drop(&mut self) {
        UPDATING.with(|g| g.set(false));
    }
}
fn guarded<T>(f: impl FnOnce() -> T) -> Option<T> {
    if UPDATING.with(|g| g.replace(true)) {
        return None;
    }
    let _guard = Guard;
    Some(f())
}
fn remove(restore: bool) {
    let state = ACTIVE.with(|a| a.borrow_mut().take());
    if let Some(active) = state {
        active.cleanup(restore);
    }
}
fn fail() {
    DEFERRED.with(|d| d.set(None));
    FAILED.with(|f| f.set(true));
    remove(true);
    eprintln!("Experimental window shape unavailable; restored native DWM chrome.");
}
unsafe extern "system" fn subclass(
    h: Handle,
    msg: u32,
    wp: Wparam,
    lp: Lparam,
    _id: usize,
    _data: usize,
) -> Lresult {
    // All operations on the original GUI owner thread; no hook into any other process.
    if msg == WM_NCDESTROY {
        let _ = std::panic::catch_unwind(|| guarded(|| remove(false)));
        return DefSubclassProc(h, msg, wp, lp);
    }
    let result = DefSubclassProc(h, msg, wp, lp);
    if matches!(
        msg,
        WM_WINDOWPOSCHANGED | WM_SIZE | WM_DPICHANGED | WM_SHOWWINDOW | WM_ACTIVATE
    ) {
        let outcome = std::panic::catch_unwind(|| {
            guarded(|| {
                let ok = ACTIVE.with(|a| {
                    a.borrow_mut().as_mut().is_none_or(|active| {
                        if active.hwnd != h {
                            return true;
                        }
                        if msg == WM_ACTIVATE && wp & 0xffff == 0 {
                            active.hide_shadow();
                            return true;
                        }
                        active.update()
                    })
                });
                if !ok {
                    fail();
                }
            })
        });
        if outcome.is_err() {
            let _ = std::panic::catch_unwind(|| guarded(fail));
        }
    }
    result
}
pub(crate) fn set(w: &WebviewWindow, wanted: bool, radius_dp: u32, edges: EdgeColors) {
    // Default only for compatible opaque Windows surfaces after the native
    // prototype gate; an explicit 0 retains the standard compatibility frame.
    if w.label() != "main"
        || std::env::var("PLANET_CRAFT_EXPERIMENTAL_CORNERS").as_deref() == Ok("0")
    {
        return;
    }
    let _ = guarded(|| {
        if !wanted {
            DEFERRED.with(|d| d.set(None));
            remove(true);
            return;
        }
        if FAILED.with(Cell::get) {
            DEFERRED.with(|d| d.set(None));
            return;
        }
        let current = ACTIVE.with(|a| {
            a.borrow_mut().as_mut().map(|active| {
                active.radius_dp = radius_dp;
                active.edges = edges;
                active.update()
            })
        });
        if let Some(ok) = current {
            DEFERRED.with(|d| d.set(None));
            if !ok {
                fail();
            }
            return;
        }
        let Some(h) = hwnd(w) else {
            return;
        };
        let (Some(outer), Some(before)) = (window_rect(h), client_rect(h)) else {
            return;
        };
        let dpi = unsafe { GetDpiForWindow(h) };
        if !normal(h, outer, dpi) || w.is_fullscreen().unwrap_or(true) {
            DEFERRED.with(|d| d.set(Some(DeferredShape { hwnd: h, radius_dp, edges })));
            return;
        }
        // A reentrant native size event must not retry an installation that
        // is already acquiring its resize grips/region.
        DEFERRED.with(|d| d.set(None));
        // Preserve the exact visible client position and size before switching to
        // Tauri's public inward-resize-grip mode. Keep it across compatible
        // families so physical morphs have identical frame margins.
        if !toggle_shadow(w, false, Some(before)) {
            eprintln!("Experimental shape: unable to retain client geometry when disabling native shadow.");
            let _ = toggle_shadow(w, true, Some(before));
            FAILED.with(|f| f.set(true));
            return;
        }
        let Some(shadow) = create_shadow(h) else {
            eprintln!("Experimental shape: unable to create owned shadow surface.");
            let _ = toggle_shadow(w, true, Some(before));
            FAILED.with(|f| f.set(true));
            return;
        };
        if unsafe { SetWindowSubclass(h, Some(subclass), SUBCLASS_ID, 0) } == 0 {
            unsafe {
                DestroyWindow(shadow);
            }
            let _ = toggle_shadow(w, true, Some(before));
            FAILED.with(|f| f.set(true));
            return;
        }
        let mut active = Active {
            owner: w.clone(),
            hwnd: h,
            shadow,
            radius_dp,
            edges,
            baseline_insets: (
                (before.left - outer.left).max(0) as f64 * 96. / f64::from(dpi),
                (before.top - outer.top).max(0) as f64 * 96. / f64::from(dpi),
            ),
            region: None,
            painted: None,
            shown: false,
            position: None,
        };
        if !active.update() {
            eprintln!("Experimental shape: native region/shadow validation failed.");
            active.cleanup(true);
            FAILED.with(|f| f.set(true));
            return;
        }
        ACTIVE.with(|a| *a.borrow_mut() = Some(active));
        eprintln!("Experimental shape: native {}dp region enabled.", radius_dp);
    });
}
/// A saved maximized startup must use the ordinary Windows frame up front,
/// but still remember a compatible opaque region for the eventual restore.
pub(crate) fn defer_until_restore(w: &WebviewWindow, radius_dp:u32, edges:EdgeColors) {
    deactivate(w);
    if w.label()=="main" && std::env::var("PLANET_CRAFT_EXPERIMENTAL_CORNERS").as_deref()!=Ok("0")
        && !FAILED.with(Cell::get)
    {
        if let Some(h) = hwnd(w) {
            DEFERRED.with(|d| d.set(Some(DeferredShape { hwnd:h, radius_dp, edges })));
        }
    }
}
/// Called only on the GUI owner after actual native move/resize/focus events.
/// Most events cost one Cell read. The usual active shape remains completely
/// owned by its existing subclass. True acrylic/forced-color opt-outs clear
/// the deferred request, so a restoration cannot install stale clipping.
pub(crate) fn retry_deferred(w:&WebviewWindow) {
    if UPDATING.with(Cell::get) { return; }
    let Some(request)=DEFERRED.with(Cell::get) else { return; };
    let Some(h)=hwnd(w) else { return; };
    if request.hwnd!=h || crate::window_lifecycle::startup_pending(w)
        || unsafe { IsWindowVisible(h) }==0
    { return; }
    let Some(outer)=window_rect(h) else { return; };
    if !normal(h,outer,unsafe { GetDpiForWindow(h) }) || w.is_fullscreen().unwrap_or(true) { return; }
    // A window dragged out of Snap can become geometrically normal before
    // the OS has completed its interactive move loop. Do not switch native
    // resize grips while the pointer is still captured. One bounded
    // coalesced recheck also covers the case of no final Moved notification.
    use windows::Win32::{Foundation::HWND,UI::WindowsAndMessaging::{
        GetGUIThreadInfo,GetWindowThreadProcessId,GUITHREADINFO,GUI_INMOVESIZE,
    }};
    let thread=unsafe { GetWindowThreadProcessId(HWND(h as *mut std::ffi::c_void),None) };
    let mut info=GUITHREADINFO {cbSize:std::mem::size_of::<GUITHREADINFO>() as u32,..Default::default()};
    if thread==0 || unsafe { GetGUIThreadInfo(thread,&mut info) }.is_err() { return; }
    if info.flags.contains(GUI_INMOVESIZE) {
        if !DEFERRED_RECHECK.with(|v| v.replace(true)) {
            let owner=w.clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_millis(100)).await;
                let next=owner.clone();
                let _=owner.run_on_main_thread(move || {
                    DEFERRED_RECHECK.with(|v| v.set(false));
                    retry_deferred(&next);
                });
            });
        }
        return;
    }
    set(w,true,request.radius_dp,request.edges);
}

pub(crate) fn deactivate(w: &WebviewWindow) {
    set(w, false, COMPACT_RADIUS_DP, EdgeColors::DEFAULT);
}
pub(crate) fn active(w: &WebviewWindow) -> bool {
    let Some(h) = hwnd(w) else {
        return false;
    };
    ACTIVE.with(|a| {
        a.try_borrow()
            .ok()
            .is_some_and(|v| v.as_ref().is_some_and(|active| active.hwnd == h))
    })
}
fn scaled_inset(insets: (f64, f64), scale: f64) -> (i32, i32) {
    let scale = if scale.is_finite() && scale > 0. {
        scale
    } else {
        1.
    };
    (
        (insets.0 * scale).round() as i32,
        (insets.1 * scale).round() as i32,
    )
}
pub(crate) fn offset(w: &WebviewWindow, scale: f64) -> (i32, i32) {
    let Some(h) = hwnd(w) else {
        return (0, 0);
    };
    ACTIVE.with(|a| {
        a.try_borrow()
            .ok()
            .and_then(|v| {
                v.as_ref()
                    .filter(|active| active.hwnd == h)
                    .map(|active| scaled_inset(active.baseline_insets, scale))
            })
            .unwrap_or((0, 0))
    })
}
pub(crate) fn focus_changed(w: &WebviewWindow, focused: bool) {
    if focused { retry_deferred(w); }
    if !active(w) {
        return;
    }
    let _ = guarded(|| {
        let ok = ACTIVE.with(|a| {
            a.borrow_mut().as_mut().is_none_or(|active| {
                if !focused {
                    active.hide_shadow();
                    return true;
                }
                active.update()
            })
        });
        if !ok {
            fail();
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn optimized_perimeter_is_byte_identical_at_odd_sizes_and_scaled_dpi() {
        for (w, h, dpi, radius) in [
            (840, 530, 96, 30), (881, 563, 96, 32),
            (1051, 663, 120, 26), (1260, 795, 144, 40),
            (1681, 1061, 192, 8), (963, 607, 110, 31), (64, 65, 192, 40),
        ] {
            let shape = Shape::new(w, h, dpi, radius).unwrap();
            let count = ((w + 2 * shape.pad()) * (h + 2 * shape.pad())) as usize;
            let mut reference = vec![0u32; count];
            let mut optimized = vec![u32::MAX; count];
            for (focused, edge) in [(true, 0x003a3434), (false, 0x00ede3dc), (true, -1)] {
                fill_perimeter_reference(&mut reference, shape, focused, edge);
                fill_perimeter(&mut optimized, shape, focused, edge);
                assert!(reference == optimized,
                    "perimeter differs at {w}x{h}, dpi {dpi}, radius {radius}, focused {focused}, edge {edge}; first difference {:?}",
                    reference.iter().zip(&optimized).position(|(a,b)|a!=b));
            }
        }
    }

    // Diagnostic only; wall timings depend on CPU/load and never gate correctness.
    #[test]
    #[ignore]
    fn perimeter_resize_cost_probe() {
        use std::{hint::black_box, time::Instant};
        let run = |render: fn(&mut [u32], Shape, bool, i32)| {
            let started = Instant::now();
            let mut samples = 0usize;
            for i in 0..36 {
                let shape = Shape::new(840 + (i % 12 + 1) * 4, 530 + (i % 12 + 1) * 3, 96, 30).unwrap();
                let mut pixels = vec![0u32; ((shape.w+2*shape.pad())*(shape.h+2*shape.pad())) as usize];
                render(&mut pixels, shape, true, 0x003a3434);
                samples += black_box(pixels.len());
                black_box(&pixels);
            }
            (started.elapsed(), samples)
        };
        let old = run(fill_perimeter_reference);
        let new = run(fill_perimeter);
        assert_eq!(old.1, new.1);
        println!("36 resizes / {} pixels: scalar {:?}, strip+mirror {:?}", old.1, old.0, new.0);
    }

    #[test]
    fn single_themed_contour_never_draws_the_ghost_arc_outside_actual_region() {
        for dpi in [96, 120, 144, 192] {
            for radius in [COMPACT_RADIUS_DP, LARGE_RADIUS_DP] {
                let shape =
                    Shape::new(160 * dpi as i32 / 96, 100 * dpi as i32 / 96, dpi, radius).unwrap();
                let pad = shape.pad();
                let w = shape.w + pad * 2;
                let h = shape.h + pad * 2;
                let reg = shape.region().unwrap();
                for edge in [0x003a3434, 0x00ede3dc] {
                    let mut pixels = vec![0u32; (w * h) as usize];
                    fill_perimeter(&mut pixels, shape, true, edge);
                    let ring = premultiplied_edge(edge);
                    let mut aa_pixels=0;
                    for py in 0..h {
                        for px in 0..w {
                            let x = px - pad;
                            let y = py - pad;
                            let actual = unsafe { PtInRegion(reg, x, y) } != 0;
                            let pixel = pixels[(py * w + px) as usize];
                            assert_eq!(actual, shape.contains(x, y), "GDI geometry");
                            if !actual {
                                let coverage=shape.curve_coverage(x,y);
                                if coverage>0. {
                                    // A center-excluded pixel can be partly
                                    // covered by the convex analytical curve,
                                    // never wholly included by that curve.
                                    assert!(coverage<1.);
                                    assert_ne!(pixel & 0x00ffffff,0,"partial silhouette AA");
                                    let a=pixel>>24;
                                    assert!(a>0&&a<255);
                                    for shift in [0,8,16] {assert!(((pixel>>shift)&255)<=a);}
                                    aa_pixels+=1;
                                }else{
                                    assert_eq!(pixel & 0x00ffffff,0,"colored ghost beyond true silhouette");
                                }
                            } else if pixel != 0 {
                                assert_eq!(pixel, ring, "only inset contour inside body");
                            }
                        }
                    }
                    let corner = shape.cut(0);
                    assert!(corner > 0);
                    assert_eq!(pixels[(pad * w + pad + corner) as usize], ring);
                    assert!(aa_pixels>0,"visible antialiased steps on one contour");
                    let neighbor=(pixels[(pad*w+pad+corner-1)as usize]&0x00ffffff)!=0;
                    assert_eq!(neighbor,shape.curve_coverage(corner-1,0)>0.);
                    assert_eq!(
                        pixels[((pad + shape.h / 2) * w + pad + shape.w / 2) as usize],
                        0
                    );
                }
                unsafe {
                    DeleteObject(reg);
                }
            }
        }
    }

    #[test]
    fn chosen_radius_uses_native_dpi_and_preserves_a_soft_clip() {
        for dpi in [96,120,144,192] {
            let a=Shape::new(840*dpi as i32/96,530*dpi as i32/96,dpi,20).unwrap();
            let b=Shape::new(a.w,a.h,dpi,32).unwrap();
            assert_eq!(a.r,(20.*f64::from(dpi)/96.).round() as i32);
            assert_eq!(b.r,(32.*f64::from(dpi)/96.).round() as i32);
            assert!(b.cut(0)>a.cut(0));
            assert!(!a.contains(0,0)&&!b.contains(0,0));
            assert!(a.contains(a.w/2,a.h/2)&&b.contains(b.w/2,b.h/2));
        }
    }

    #[test]
    fn compatible_modes_keep_dpi_scaled_radius_and_canonical_native_origin() {
        for dpi in [96, 120, 144, 192] {
            let shape = Shape::new(
                840 * dpi as i32 / 96,
                620 * dpi as i32 / 96,
                dpi,
                LARGE_RADIUS_DP,
            )
            .unwrap();
            assert_eq!(shape.r, (26. * f64::from(dpi) / 96.).round() as i32);
            let reg = shape.region().unwrap();
            assert!(!shape.contains(0, 0));
            assert_eq!(unsafe { PtInRegion(reg, 0, 0) }, 0);
            assert!(unsafe { PtInRegion(reg, shape.w / 2, shape.h / 2) } != 0);
            unsafe {
                DeleteObject(reg);
            }
            let offset = scaled_inset((8., 1.), f64::from(dpi) / 96.);
            let original = (520, 252);
            let custom = (original.0 + offset.0, original.1 + offset.1);
            assert_eq!((custom.0 - offset.0, custom.1 - offset.1), original);
        }
    }

    #[test]
    fn actual_gdi_region_has_dpi_scaled_continuous_shape_and_no_corner_hits() {
        for dpi in [96, 120, 144, 192] {
            let s = Shape::new(
                840 * dpi as i32 / 96,
                438 * dpi as i32 / 96,
                dpi,
                COMPACT_RADIUS_DP,
            )
            .unwrap();
            assert_eq!(s.r, (30. * f64::from(dpi) / 96.).round() as i32);
            assert!(s.cut(0) > 0);
            assert_eq!(s.cut(s.r), 0);
            let reg = s.region().unwrap();
            for (x, y) in [
                (0, 0),
                (s.w - 1, 0),
                (0, s.h - 1),
                (s.w - 1, s.h - 1),
                (s.w / 2, 0),
                (0, s.h / 2),
                (s.w / 2, s.h / 2),
            ] {
                assert_eq!(unsafe { PtInRegion(reg, x, y) } != 0, s.contains(x, y));
            }
            assert!(s.spans().len() <= 2 * s.r as usize + 1);
            unsafe {
                DeleteObject(reg);
            }
        }
    }
}
