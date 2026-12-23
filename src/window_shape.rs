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
pub(crate) const LARGE_RADIUS_DP: u32 = 26;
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
        let r = (f64::from(radius_dp.clamp(LARGE_RADIUS_DP, COMPACT_RADIUS_DP)) * f64::from(dpi)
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
        let v = ((f64::from(self.r) - (f64::from(y.min(self.h - 1 - y)) + 0.5))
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
fn fill_perimeter(pixels: &mut [u32], shape: Shape, focused: bool, edge: i32) {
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
        // All pixels OUTSIDE the HRGN have only premultiplied black shadow.
        // This explicitly cannot paint a separate, smaller colored arc.
        for px in (0..left).chain(right..w) {
            let x = px - pad;
            let d = shape
                .distance(f64::from(x) + 0.5, f64::from(y) + 0.5 - offset)
                .max(0.);
            let alpha = (255. * strength * (-d * d / (2. * sigma * sigma)).exp())
                .round()
                .clamp(0., 255.) as u32;
            pixels[(py * w + px) as usize] = alpha << 24;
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
        if !normal(self.hwnd, outer, dpi) || unsafe { IsWindowVisible(self.hwnd) } == 0 {
            return self.clear_shape();
        }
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
        if !focused {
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
thread_local! {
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
            remove(true);
            return;
        }
        if FAILED.with(Cell::get) {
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
            return;
        }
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
                    for py in 0..h {
                        for px in 0..w {
                            let x = px - pad;
                            let y = py - pad;
                            let actual = unsafe { PtInRegion(reg, x, y) } != 0;
                            let pixel = pixels[(py * w + px) as usize];
                            assert_eq!(actual, shape.contains(x, y), "GDI geometry");
                            if !actual {
                                assert_eq!(pixel & 0x00ffffff, 0, "colored ghost outside HWND");
                            } else if pixel != 0 {
                                assert_eq!(pixel, ring, "only inset contour inside body");
                            }
                        }
                    }
                    let corner = shape.cut(0);
                    assert!(corner > 0);
                    assert_eq!(pixels[(pad * w + pad + corner) as usize], ring);
                    assert_eq!(
                        pixels[(pad * w + pad + corner - 1) as usize] & 0x00ffffff,
                        0
                    );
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
