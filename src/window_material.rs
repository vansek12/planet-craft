//! OS-controlled material for the local launcher and preferences. Never manipulate user preferences.
use tauri::WebviewWindow;
type Rgb = (u8, u8, u8);
// The frontend keeps the saved "system" choice. This enum is the effective
// presentation only; old callers without the theme argument still work.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ResolvedTheme {
    Dark,
    Light,
    Oled,
    LiquidGlass,
    Seasonal,
}
impl ResolvedTheme {
    fn resolve(name: Option<&str>, dark: bool) -> Self {
        match name {
            Some("dark") => Self::Dark,
            Some("light") => Self::Light,
            Some("oled") => Self::Oled,
            Some("liquid-glass") => Self::LiquidGlass,
            Some("seasonal") => Self::Seasonal,
            _ => {
                if dark {
                    Self::Dark
                } else {
                    Self::Light
                }
            }
        }
    }
    fn dark(self) -> bool {
        self != Self::Light
    }
    fn supports_material(self) -> bool {
        !matches!(self, Self::Oled | Self::Seasonal)
    }
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ChromeSurface {
    Home,
    Compact,
    Settings,
    Workspace,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct ChromeProfile {
    pub theme: ResolvedTheme,
    pub surface: ChromeSurface,
}
impl ChromeProfile {
    fn backing(self) -> Rgb {
        use ChromeSurface::*;
        use ResolvedTheme::*;
        // Solid equivalents established with the shared CSS palettes. Keep
        // OLED truly black and seasonal content distinct from neutral graphite.
        match (self.theme, self.surface) {
            (Dark, Home | Compact) => (16, 16, 18),
            (Dark, Settings | Workspace) => (24, 24, 27),
            (Light, _) => (250, 251, 252),
            (Oled, Workspace) => (5, 5, 5),
            (Oled, _) => (0, 0, 0),
            (LiquidGlass, _) => (32, 34, 37),
            (Seasonal, _) => (12, 25, 48),
        }
    }
    fn edge(self, focused: bool) -> i32 {
        // Match the root semantic edge palette across all real window modes.
        // DWM COLORREF is opaque: a near-neutral color is the stable equivalent
        // of a translucent hairline, not a second CSS window frame.
        match self.theme {
            ResolvedTheme::Dark => {
                return colorref(if focused { (52, 52, 58) } else { (37, 37, 41) })
            }
            ResolvedTheme::Light => {
                return colorref(if focused {
                    (220, 227, 237)
                } else {
                    (229, 235, 243)
                })
            }
            _ => {}
        }
        let base = self.backing();
        let percent = if focused { 13 } else { 8 };
        let toward = if self.theme.dark() { 255 } else { 0 };
        let mix = |v: u8| ((v as i32 * (100 - percent) + toward * percent + 50) / 100) as u8;
        colorref((mix(base.0), mix(base.1), mix(base.2)))
    }
}
fn colorref(rgb: Rgb) -> i32 {
    i32::from(rgb.0) | (i32::from(rgb.1) << 8) | (i32::from(rgb.2) << 16)
}
#[cfg(test)]
mod palette_tests {
    use super::*;
    #[test]
    fn native_theme_palette_resolves_system_and_preserves_distinct_opaque_surfaces() {
        use ChromeSurface::*;
        use ResolvedTheme::*;
        assert_eq!(ResolvedTheme::resolve(None, true), Dark);
        assert_eq!(ResolvedTheme::resolve(Some("system"), false), Light);
        assert_eq!(ResolvedTheme::resolve(Some("light"), true), Light);
        assert_eq!(ResolvedTheme::resolve(Some("unknown"), false), Light);
        for (theme, home, compact, settings, workspace, material) in [
            (
                Dark,
                (16, 16, 18),
                (16, 16, 18),
                (24, 24, 27),
                (24, 24, 27),
                true,
            ),
            (
                Light,
                (250, 251, 252),
                (250, 251, 252),
                (250, 251, 252),
                (250, 251, 252),
                true,
            ),
            (Oled, (0, 0, 0), (0, 0, 0), (0, 0, 0), (5, 5, 5), false),
            (
                LiquidGlass,
                (32, 34, 37),
                (32, 34, 37),
                (32, 34, 37),
                (32, 34, 37),
                true,
            ),
            (
                Seasonal,
                (12, 25, 48),
                (12, 25, 48),
                (12, 25, 48),
                (12, 25, 48),
                false,
            ),
        ] {
            assert_eq!(theme.supports_material(), material);
            for (surface, expected) in [
                (Home, home),
                (Compact, compact),
                (Settings, settings),
                (Workspace, workspace),
            ] {
                let p = ChromeProfile { theme, surface };
                assert_eq!(p.backing(), expected);
                assert_ne!(p.edge(true), p.edge(false));
                assert_ne!(p.edge(true), -1);
            }
        }
        for surface in [Home, Compact, Settings, Workspace] {
            let dark = ChromeProfile {
                theme: Dark,
                surface,
            };
            let light = ChromeProfile {
                theme: Light,
                surface,
            };
            assert_eq!(dark.edge(true), 0x003a3434);
            assert_eq!(dark.edge(false), 0x00292525);
            assert_eq!(light.edge(true), 0x00ede3dc);
            assert_eq!(light.edge(false), 0x00f3ebe5);
        }
        assert_eq!(colorref((12, 25, 48)), 0x0030190c);
    }
}

#[tauri::command]
pub async fn set_window_material(
    window: WebviewWindow,
    enabled: bool,
    dark: bool,
    theme: Option<String>,
) -> Result<String, String> {
    if !matches!(window.label(), "main" | "control") {
        return Err("Window material is unavailable for this window".into());
    }
    let profile = ResolvedTheme::resolve(theme.as_deref(), dark);
    #[cfg(windows)]
    {
        windows_material::set(window, enabled, profile).await
    }
    #[cfg(not(windows))]
    {
        let _ = (enabled, profile);
        Ok("opaque".into())
    }
}

// Request the standard Windows 11 corner treatment before the first visible frame.
// DWM accepts an enum, not a radius. A custom HWND region/layered shape would
// forfeit native corners, shadow or hit-testing; older Windows may stay square.
#[cfg(windows)]
pub(crate) fn prepare_chrome(w: &WebviewWindow) {
    windows_material::prepare_chrome(w);
}
#[cfg(windows)]
pub(crate) use windows_material::{apply_frame_outline,focus_chrome, refresh_main_chrome};
#[cfg(windows)]
mod windows_material {
    use super::{ChromeProfile, ChromeSurface, ResolvedTheme, Rgb};
    use tauri::WebviewWindow;
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Controller2, COREWEBVIEW2_COLOR,
    };
    use windows::{
        core::Interface,
        Win32::{Foundation::HWND, Graphics::Dwm::*},
        UI::ViewManagement::{AccessibilitySettings, UIColorType, UISettings},
    };

    // DWM's typed attributes below are all 32-bit values. Use system readback
    // instead of treating a scheduled Tauri set_effects call as visual proof.
    fn set_attr(hwnd: HWND, attribute: DWMWINDOWATTRIBUTE, value: i32) -> bool {
        unsafe { DwmSetWindowAttribute(hwnd, attribute, (&value as *const i32).cast(), 4).is_ok() }
    }

    // The DWM frame and a real custom HRGN are mutually exclusive outline
    // owners. A colored DWM radius would paint a ghost arc outside the shape.
    fn outline_values(custom:bool,edge:i32)->(i32,i32){
        if custom {(DWMWCP_DONOTROUND.0, -2)} // documented DWMWA_COLOR_NONE
        else {(DWMWCP_ROUND.0,edge)}
    }
    fn read_attr(hwnd: HWND, attribute: DWMWINDOWATTRIBUTE) -> Result<i32, i32> {
        let mut value = -1_i32;
        unsafe { DwmGetWindowAttribute(hwnd, attribute, (&mut value as *mut i32).cast(), 4) }
            .map(|_| value)
            .map_err(|err| err.code().0)
    }

    const E_INVALIDARG: i32 = 0x80070057_u32 as i32;

    fn custom_outline_confirmed(hint_set: bool, border_set: bool, hint: Result<i32, i32>, border: Result<i32, i32>) -> bool {
        // Microsoft documents DWMWA_BORDER_COLOR as a setter. Some Windows 11
        // builds accept COLOR_NONE but do not expose it through the getter.
        // Only this known unsupported read is optional; setter failures, a
        // conflicting readable color, and other read errors still fail closed.
        hint_set && border_set && hint == Ok(DWMWCP_DONOTROUND.0)
            && matches!(border, Ok(-2) | Err(E_INVALIDARG))
    }

    pub(crate) fn apply_frame_outline(raw: isize, custom: bool, edge: i32) -> bool {
        let hwnd = HWND(raw as *mut std::ffi::c_void);
        let (corner, border) = outline_values(custom, edge);
        let hint = set_attr(hwnd, DWMWA_WINDOW_CORNER_PREFERENCE, corner);
        let painted = set_attr(hwnd, DWMWA_BORDER_COLOR, border);
        if !custom || !hint || !painted {
            return hint && painted;
        }
        custom_outline_confirmed(hint, painted,
            read_attr(hwnd, DWMWA_WINDOW_CORNER_PREFERENCE),
            read_attr(hwnd, DWMWA_BORDER_COLOR))
    }
    fn edges(profile:ChromeProfile)->crate::window_shape::EdgeColors{
        crate::window_shape::EdgeColors{focused:profile.edge(true),inactive:profile.edge(false)}
    }
    pub(super) fn prepare_chrome(w: &WebviewWindow) {
        if let Ok(hwnd) = w.hwnd() {
            set_attr(HWND(hwnd.0), DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND.0);
        }
    }
    // Always update or explicitly reset DWM theme/border, regardless of whether
    // Acrylic is enabled. Previously a disabled-material theme switch skipped
    // DWMWA_USE_IMMERSIVE_DARK_MODE and retained the previous appearance.
    fn forced_colors() -> Option<bool> {
        AccessibilitySettings::new()
            .and_then(|a| a.HighContrast())
            .ok()
    }
    fn opaque_backing(profile: ChromeProfile, forced: Option<bool>) -> Rgb {
        if forced == Some(true) {
            if let Ok(color) =
                UISettings::new().and_then(|s| s.GetColorValue(UIColorType::Background))
            {
                return (color.R, color.G, color.B);
            }
        }
        profile.backing()
    }
    fn apply_chrome(
        hwnd: HWND,
        profile: ChromeProfile,
        focused: bool,
        forced: Option<bool>,
    ) -> bool {
        let dark = if forced == Some(true) {
            let (r, g, b) = opaque_backing(profile, Some(true));
            (299 * u32::from(r) + 587 * u32::from(g) + 114 * u32::from(b)) < 128000
        } else {
            profile.theme.dark()
        };
        apply_frame_outline(hwnd.0 as isize,crate::window_shape::has_region(hwnd.0 as isize),
            if forced==Some(false){profile.edge(focused)}else{-1});
        set_attr(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, i32::from(dark))
    }
    pub(crate) fn focus_chrome(w: &WebviewWindow, focused: bool) {
        crate::window_shape::focus_changed(w,focused);
        let Some(profile) = crate::window_lifecycle::main_chrome_state(w, None) else {
            return;
        };
        if let Ok(hwnd) = w.hwnd() {
            apply_chrome(HWND(hwnd.0), profile, focused, forced_colors());
        }
    }
    pub(crate) fn refresh_main_chrome(w: &WebviewWindow) {
        let owner = w.clone();
        let _ = w.with_webview(move |webview| {
            let Some(profile) = crate::window_lifecycle::main_chrome_state(&owner, None) else {
                return;
            };
            let Ok(raw) = owner.hwnd() else {
                return;
            };
            let hwnd = HWND(raw.0);
            let forced = forced_colors();
            apply_chrome(hwnd, profile, owner.is_focused().unwrap_or(false), forced);
            let must_be_opaque = forced != Some(false) || !profile.theme.supports_material();
            if let Ok(controller) = webview.controller().cast::<ICoreWebView2Controller2>() {
                let mut actual = COREWEBVIEW2_COLOR::default();
                if must_be_opaque
                    || unsafe { controller.DefaultBackgroundColor(&mut actual) }.is_ok()
                        && actual.A == 255
                {
                    display_color(&controller, opaque_backing(profile, forced), false);
                }
            }
            if must_be_opaque {
                set_attr(hwnd, DWMWA_SYSTEMBACKDROP_TYPE, DWMSBT_NONE.0);
            }
            // Only confirmed opaque content can use the experimental native
            // region. A real DWM backdrop keeps the proven system frame.
            let opaque = webview.controller().cast::<ICoreWebView2Controller2>().ok()
                .is_some_and(|controller|{
                    let mut color=COREWEBVIEW2_COLOR::default();
                    unsafe {controller.DefaultBackgroundColor(&mut color)}.is_ok() && color.A==255
                });
            let radius=if matches!(profile.surface,ChromeSurface::Home|ChromeSurface::Compact) {
                crate::window_shape::COMPACT_RADIUS_DP
            } else {crate::window_shape::LARGE_RADIUS_DP};
            crate::window_shape::set(&owner, opaque && forced==Some(false)
                && crate::window_lifecycle::experimental_surface_eligible(&owner),radius,edges(profile));
            apply_chrome(hwnd,profile,owner.is_focused().unwrap_or(false),forced);
        });
    }
    fn backdrop(hwnd: HWND, value: DWM_SYSTEMBACKDROP_TYPE) -> bool {
        if !set_attr(hwnd, DWMWA_SYSTEMBACKDROP_TYPE, value.0) {
            return false;
        }
        let mut actual = -1_i32;
        let read = unsafe {
            DwmGetWindowAttribute(
                hwnd,
                DWMWA_SYSTEMBACKDROP_TYPE,
                (&mut actual as *mut i32).cast(),
                4,
            )
        };
        read.is_ok() && actual == value.0
    }

    fn effects_allowed(forced: Option<bool>) -> bool {
        // Fail closed on older WebViews/OS versions and respect OS accessibility.
        forced == Some(false)
            && unsafe { DwmIsCompositionEnabled() }.is_ok_and(|v| v.as_bool())
            && UISettings::new()
                .and_then(|v| v.AdvancedEffectsEnabled())
                .unwrap_or(false)
    }
    fn display_color(
        controller: &ICoreWebView2Controller2,
        backing: Rgb,
        transparent: bool,
    ) -> bool {
        let (r, g, b) = if transparent { (0, 0, 0) } else { backing };
        let c = COREWEBVIEW2_COLOR {
            R: r,
            G: g,
            B: b,
            A: if transparent { 0 } else { 255 },
        };
        let mut actual = COREWEBVIEW2_COLOR::default();
        unsafe {
            controller.SetDefaultBackgroundColor(c).is_ok()
                && controller.DefaultBackgroundColor(&mut actual).is_ok()
                && actual.A == c.A
                && (c.A == 0 || (actual.R, actual.G, actual.B) == (c.R, c.G, c.B))
        }
    }

    fn choose_material(
        allowed: bool,
        mut try_mode: impl FnMut(DWM_SYSTEMBACKDROP_TYPE) -> bool,
    ) -> Option<&'static str> {
        if allowed {
            for (mode, name) in [
                (DWMSBT_TRANSIENTWINDOW, "acrylic"),
                (DWMSBT_MAINWINDOW, "mica"),
            ] {
                if try_mode(mode) {
                    return Some(name);
                }
            }
        }
        None
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn custom_region_suppresses_only_conflicting_native_outline_and_restores_theme() {
            for edge in [0x003a3434,0x00ede3dc,-1] {
                assert_eq!(outline_values(true,edge),(DWMWCP_DONOTROUND.0,-2));
                assert_eq!(outline_values(false,edge),(DWMWCP_ROUND.0,edge));
            }
        }
        #[test]
        fn custom_outline_accepts_set_only_border_but_not_real_failures() {
            let good = Ok(DWMWCP_DONOTROUND.0);
            assert!(custom_outline_confirmed(true, true, good, Ok(-2)));
            assert!(custom_outline_confirmed(true, true, good, Err(E_INVALIDARG)));
            assert!(!custom_outline_confirmed(false, true, good, Err(E_INVALIDARG)));
            assert!(!custom_outline_confirmed(true, false, good, Err(E_INVALIDARG)));
            assert!(!custom_outline_confirmed(true, true, Ok(DWMWCP_ROUND.0), Err(E_INVALIDARG)));
            assert!(!custom_outline_confirmed(true, true, Err(E_INVALIDARG), Err(E_INVALIDARG)));
            assert!(!custom_outline_confirmed(true, true, good, Ok(-1)));
            assert!(!custom_outline_confirmed(true, true, good, Err(0x80004005_u32 as i32)));
        }
        #[test]
        fn system_or_app_optout_never_calls_native_effects() {
            assert_eq!(
                choose_material(false, |_| panic!("unexpected material attempt")),
                None
            );
        }

        #[test]
        fn actual_native_results_select_material_or_opaque() {
            let mut tried = Vec::new();
            assert_eq!(
                choose_material(true, |v| {
                    tried.push(v);
                    v == DWMSBT_MAINWINDOW
                }),
                Some("mica")
            );
            assert_eq!(tried, [DWMSBT_TRANSIENTWINDOW, DWMSBT_MAINWINDOW]);
            assert_eq!(
                choose_material(true, |v| v == DWMSBT_TRANSIENTWINDOW),
                Some("acrylic")
            );
            assert_eq!(choose_material(true, |_| false), None);
        }
    }

    pub(super) async fn set(
        window: WebviewWindow,
        enabled: bool,
        theme: ResolvedTheme,
    ) -> Result<String, String> {
        let owner = window.clone();
        let (send, receive) = tokio::sync::oneshot::channel();
        // WebView2 controller belongs to the event-loop STA. Don't hold a
        // lifecycle lock or await an unresponsive renderer indefinitely.
        window
            .with_webview(move |webview| {
                if send.is_closed() {
                    return;
                }
                let outcome = (|| -> Result<&'static str, String> {
                    let hwnd = HWND(owner.hwnd().map_err(|e| e.to_string())?.0);
                    let profile = crate::window_lifecycle::main_chrome_state(&owner, Some(theme))
                        .unwrap_or(ChromeProfile {
                            theme,
                            surface: ChromeSurface::Settings,
                        });
                    let forced = forced_colors();
                    let color = opaque_backing(profile, forced);
                    let theme_applied =
                        apply_chrome(hwnd, profile, owner.is_focused().unwrap_or(false), forced);
                    let controller = match webview.controller().cast::<ICoreWebView2Controller2>() {
                        Ok(controller) => controller,
                        Err(_) => {
                            set_attr(hwnd, DWMWA_SYSTEMBACKDROP_TYPE, DWMSBT_NONE.0);
                            crate::window_shape::deactivate(&owner);
                            apply_chrome(hwnd,profile,owner.is_focused().unwrap_or(false),forced);
                            return Err("WebView background unavailable; use opaque CSS".into());
                        }
                    };
                    let allowed = enabled
                        && theme.supports_material()
                        && effects_allowed(forced)
                        && theme_applied;
                    // Preserve true Acrylic/Mica when available; the custom
                    // shape is an explicitly opaque-only experiment until the
                    // OS compositor's material can be verified with it.
                    if allowed || forced!=Some(false) {
                        crate::window_shape::deactivate(&owner);
                        apply_chrome(hwnd,profile,owner.is_focused().unwrap_or(false),forced);
                    }
                    // Public DWM Acrylic/Mica only. OLED and Seasonal are always
                    // opaque to keep black/seasonal surfaces truthful.
                    if let Some(name) = choose_material(allowed, |mode| {
                        backdrop(hwnd, mode) && display_color(&controller, color, true)
                    }) {
                        return Ok(name);
                    }
                    let painted = display_color(&controller, color, false);
                    set_attr(hwnd, DWMWA_SYSTEMBACKDROP_TYPE, DWMSBT_NONE.0);
                    if !painted {
                        crate::window_shape::deactivate(&owner);
                        apply_chrome(hwnd,profile,owner.is_focused().unwrap_or(false),forced);
                        return Err("WebView background unavailable; use opaque CSS".into());
                    }
                    let radius=if matches!(profile.surface,ChromeSurface::Home|ChromeSurface::Compact){
                        crate::window_shape::COMPACT_RADIUS_DP
                    }else{crate::window_shape::LARGE_RADIUS_DP};
                    crate::window_shape::set(&owner, forced==Some(false)
                        && crate::window_lifecycle::experimental_surface_eligible(&owner),radius,edges(profile));
                    apply_chrome(hwnd,profile,owner.is_focused().unwrap_or(false),forced);
                    Ok("opaque")
                })();
                let _ = send.send(outcome);
            })
            .map_err(|e| e.to_string())?;
        match tokio::time::timeout(std::time::Duration::from_secs(2), receive).await {
            Ok(Ok(result)) => result.map(str::to_owned),
            _ => Err("Window closed or unavailable during material update".into()),
        }
    }
}
