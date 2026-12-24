//! The single launcher window's activity, independent of the decorative HWND
//! region and the browser's Page Visibility heuristic. Never suspend the only
//! WebView: game receipts, log handling, friends and pending saves run in JS.
use serde::Serialize;
use tauri::WebviewWindow;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Activity {
    visible: bool,
    minimized: bool,
    maximized: bool,
    focused: bool,
    presented: bool,
    event_driven: bool,
}

impl Activity {
    fn rendered(self) -> bool { self.visible && !self.minimized }
}

#[tauri::command]
pub fn get_main_window_activity(window: WebviewWindow) -> Result<Activity, String> {
    if window.label() != "main" { return Err("Only the main launcher owns window activity".into()); }
    #[cfg(windows)]
    { win::activity(&window) }
    #[cfg(not(windows))]
    {
        Ok(Activity {
            visible: window.is_visible().map_err(|e| e.to_string())?,
            minimized: window.is_minimized().map_err(|e| e.to_string())?,
            maximized: window.is_maximized().map_err(|e| e.to_string())?,
            focused: window.is_focused().map_err(|e| e.to_string())?,
            presented: !crate::window_lifecycle::startup_pending(&window),
            event_driven: false,
        })
    }
}

pub(crate) fn setup(window: &WebviewWindow) {
    #[cfg(windows)]
    win::install(window);
    #[cfg(not(windows))]
    let _ = window;
}

#[cfg(windows)]
mod win {
    use super::{Activity, WebviewWindow};
    use std::{cell::RefCell, sync::atomic::{AtomicBool, Ordering}};
    use tauri::Emitter;
    use windows::{core::BOOL, Win32::{Foundation::HWND, UI::WindowsAndMessaging::{
        GetForegroundWindow, IsIconic, IsWindow, IsWindowVisible, IsZoomed,
    }}};
    // An independent notification-only subclass works with both our custom
    // HRGN and the native acrylic/mica fallback. No new window, hook into
    // another process, timer, or hit-testing behavior.
    type Handle = isize;
    type Subclass = unsafe extern "system" fn(Handle, u32, usize, isize, usize, usize) -> isize;
    const ID: usize = 0x504341;
    const WM_SIZE: u32 = 0x0005;
    const WM_ACTIVATE: u32 = 0x0006;
    const WM_SHOWWINDOW: u32 = 0x0018;
    const WM_WINDOWPOSCHANGED: u32 = 0x0047;
    const WM_NCDESTROY: u32 = 0x0082;
    #[link(name="comctl32")]
    extern "system" {
        fn SetWindowSubclass(h: Handle, proc: Option<Subclass>, id: usize, data: usize) -> i32;
        fn RemoveWindowSubclass(h: Handle, proc: Option<Subclass>, id: usize) -> i32;
        fn DefSubclassProc(h: Handle, msg: u32, wp: usize, lp: isize) -> isize;
    }
    struct Hook { owner: WebviewWindow, last: Activity, pending: bool }
    thread_local! { static HOOK: RefCell<Option<Hook>> = const { RefCell::new(None) }; }
    static INSTALLED: AtomicBool = AtomicBool::new(false);
    fn read(h: HWND, presented: bool) -> Result<Activity, String> {
        unsafe {
            if !IsWindow(Some(h)).as_bool() { return Err("Launcher window unavailable".into()); }
            Ok(Activity {
                visible: IsWindowVisible(h).as_bool(), minimized: IsIconic(h).as_bool(),
                maximized: IsZoomed(h).as_bool(), focused: GetForegroundWindow() == h,
                presented, event_driven: INSTALLED.load(Ordering::Acquire),
            })
        }
    }
    pub(super) fn activity(w: &WebviewWindow) -> Result<Activity, String> {
        read(w.hwnd().map_err(|e|e.to_string())?, !crate::window_lifecycle::startup_pending(w))
    }
    // WebView2 IsVisible only informs the controller compositor, unlike
    // TrySuspend which pauses the scripts that own essential receipts and WS.
    // Always re-read the actual HWND in the queued STA closure; a fast
    // minimize/restore can otherwise publish stale visibility or hide startup.
    fn sync_controller(owner: &WebviewWindow, handle: Handle) {
        let w = owner.clone();
        let _ = owner.with_webview(move |view| {
            if crate::window_lifecycle::startup_pending(&w) { return; }
            let Ok(a) = read(HWND(handle as _), true) else { return; };
            let controller = view.controller();
            let mut shown = BOOL::default();
            if unsafe { controller.IsVisible(&mut shown) }.is_ok() && shown.as_bool() != a.rendered() {
                // No Suspend/Resume, renderer reload, or new WebView. Even a
                // hidden game exit/log/update response must still reach JS.
                let _ = unsafe { controller.SetIsVisible(a.rendered()) };
            }
        });
    }
    fn deliver(h: Handle) {
        let update = HOOK.with(|slot| {
            let mut slot = slot.borrow_mut();
            let hook = slot.as_mut()?;
            hook.pending = false;
            let next = read(HWND(h as _), !crate::window_lifecycle::startup_pending(&hook.owner)).ok()?;
            if hook.last == next { return None; }
            let paint = next.presented && (!hook.last.presented || hook.last.rendered() != next.rendered());
            hook.last = next;
            Some((hook.owner.clone(), next, paint))
        });
        if let Some((owner, next, paint)) = update {
            // Release RefCell before any API that can synchronously re-enter.
            if paint { sync_controller(&owner, h); }
            let _ = owner.emit("pc-window-activity", next);
        }
    }
    fn observe(h: Handle) {
        let owner = HOOK.with(|slot| {
            let mut slot = slot.borrow_mut();
            let hook = slot.as_mut()?;
            if hook.pending { return None; }
            let next = read(HWND(h as _), hook.last.presented).ok()?;
            // Pure HWND observation only; repeated move/resize messages cost
            // no Tauri dispatch, IPC, or compositor updates.
            if hook.last == next { return None; }
            hook.pending = true;
            Some(hook.owner.clone())
        });
        if let Some(owner) = owner {
            // Tauri dispatches main-thread calls synchronously. A native
            // resize/show message can be nested inside a Tauri runtime
            // RefCell borrow (or a controller callback). Post through the
            // async runtime instead; only the single coalesced task runs on
            // the next available event-loop iteration, reading final state.
            tauri::async_runtime::spawn(async move {
                let _ = owner.run_on_main_thread(move || {
                    let _ = std::panic::catch_unwind(|| deliver(h));
                });
            });
        }
    }
    unsafe extern "system" fn subclass(h: Handle, msg: u32, wp: usize, lp: isize, _: usize, _: usize) -> isize {
        if msg == WM_NCDESTROY {
            let _ = std::panic::catch_unwind(|| {
                INSTALLED.store(false, Ordering::Release);
                HOOK.with(|slot| { slot.borrow_mut().take(); });
                unsafe { RemoveWindowSubclass(h, Some(subclass), ID); }
            });
            return DefSubclassProc(h, msg, wp, lp);
        }
        let result = DefSubclassProc(h, msg, wp, lp);
        if matches!(msg, WM_SIZE | WM_ACTIVATE | WM_SHOWWINDOW | WM_WINDOWPOSCHANGED) {
            let _ = std::panic::catch_unwind(|| observe(h));
        }
        result
    }
    pub(super) fn install(w: &WebviewWindow) {
        let Ok(hwnd) = w.hwnd() else { return; };
        let h = hwnd.0 as Handle;
        let Ok(mut initial) = read(hwnd, false) else { return; };
        if unsafe { SetWindowSubclass(h, Some(subclass), ID, 0) } == 0 { return; }
        INSTALLED.store(true, Ordering::Release);
        initial.event_driven = true;
        HOOK.with(|slot| { *slot.borrow_mut() = Some(Hook { owner: w.clone(), last: initial, pending: false }); });
    }
}