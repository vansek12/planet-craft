use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};
use std::time::Duration;
use tauri::{Emitter, Manager};
use webview2_com::{Microsoft::Web::WebView2::Win32::*, ProcessFailedEventHandler};
use windows::{
    core::{Result, HSTRING},
    Data::Xml::Dom::XmlDocument,
    UI::Notifications::{ToastNotification, ToastNotificationManager},
};

static STATUS: Mutex<(bool, String)> = Mutex::new((false, String::new()));
static FATAL_RENDERER: AtomicBool = AtomicBool::new(false);
pub fn fatal_renderer_failed() -> bool {
    FATAL_RENDERER.load(Ordering::Acquire)
}

// No application restart or renderer Reload. The fatal failure can make the
// WebView unusable, so offer a single owned OS warning independently of it.
// Never spawn a dialog for a recovering GPU/utility/unresponsive event.
fn report_fatal_renderer(owner: usize) {
    let english = STATUS.lock().unwrap_or_else(|e| e.into_inner()).0;
    let _=std::thread::Builder::new().name("renderer-failure-notice".into()).spawn(move||{
        use windows::{core::{PCWSTR,w},Win32::{Foundation::HWND,UI::WindowsAndMessaging::{GetWindowThreadProcessId,MessageBoxW,MB_OK,MB_ICONWARNING}}};
        let hwnd=HWND(owner as *mut std::ffi::c_void);let mut pid=0;
        if unsafe{GetWindowThreadProcessId(hwnd,Some(&mut pid))}==0||pid!=std::process::id(){return;}
        let text=HSTRING::from(if english{
            "Planet Craft's interface stopped responding. No automatic reload was attempted. If Minecraft is running, exit the game normally first. Then close Planet Craft using Alt+F4 or the taskbar, and reopen it manually."
        }else{
            "Интерфейс Planet Craft аварийно завершился. Автоматическая перезагрузка не выполнялась. Если Minecraft запущен, сначала завершите игру обычным способом. Затем закройте Planet Craft через Alt+F4 или панель задач и откройте его вручную."
        });
        // The notice is modal only to the existing launcher HWND; it does not
        // run on the Tauri/WebView event thread or terminate any process.
        unsafe{MessageBoxW(Some(hwnd),PCWSTR::from_raw(text.as_ptr()),w!("Planet Craft"),MB_OK|MB_ICONWARNING)};
    });
}

pub fn initial(english: bool, info: Option<&super::AppUpdateInfo>) {
    let mut status = STATUS.lock().unwrap_or_else(|e| e.into_inner());
    status.0 = english;
    if let Some(update) = info {
        status.1.clone_from(&update.version);
    } else {
        status.1.clear();
    }
}

fn toast(id: &str, version: &str, english: bool) -> Result<()> {
    let title = if english {
        "Update available"
    } else {
        "Доступно обновление"
    };
    let xml = XmlDocument::new()?;
    xml.LoadXml(&HSTRING::from(
        r#"<toast><visual><binding template="ToastGeneric"><text>Planet Craft</text><text/></binding></visual></toast>"#,
    ))?;
    xml.GetElementsByTagName(&HSTRING::from("text"))?
        .Item(1)?
        .SetInnerText(&HSTRING::from(format!("{title} · {version}")))?;
    let note = ToastNotification::CreateToastNotification(&xml)?;
    note.SetTag(&HSTRING::from("update"))?;
    ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(id))?.Show(&note)
}

pub fn start(app: &tauri::App) {
    if let Some(window) = app.get_webview_window("main") {
        // Record only the vetted numerical failure kind, not URLs, logs or credentials.
        let handle = app.handle().clone();
        let owner = window.hwnd().map(|h| h.0 as usize).unwrap_or(0);
        if let Err(e) = window.with_webview(move |view| unsafe {
            let Ok(core) = view.controller().CoreWebView2() else {
                return;
            };
            let handler = ProcessFailedEventHandler::create(Box::new(move |_sender, args| {
                if let Some(args) = args {
                    let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
                    args.ProcessFailedKind(&mut kind)?;
                    eprintln!("WebView2 process failure kind={}", kind.0);
                    let fatal = matches!(
                        kind,
                        COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED
                            | COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED
                    );
                    if fatal && !FATAL_RENDERER.swap(true, Ordering::AcqRel) {
                        let _ = handle.emit("launcher-renderer-failure", kind.0);
                        report_fatal_renderer(owner);
                    }
                }
                Ok(())
            }));
            let mut token = 0;
            if let Err(e) = core.add_ProcessFailed(&handler, &mut token) {
                eprintln!("WebView2 failure reporter unavailable: {e}");
            }
        }) {
            eprintln!("WebView2 hook unavailable: {e}");
        }
    }

    // WebView timers may be suspended while the launcher is minimized.
    let handle = app.handle().clone();
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(15 * 60)).await;
            if let Ok(observation) = super::available_update(&handle).await {
                let _ = handle.emit("launcher-update", &observation);
                let mut status = STATUS.lock().unwrap_or_else(|e| e.into_inner());
                let Some(info) = observation.update else { status.1.clear(); continue; };
                if status.1 != info.version {
                    match toast(&handle.config().identifier, &info.version, status.0) {
                        Ok(()) => status.1 = info.version,
                        Err(e) => eprintln!("Update notification unavailable: {e}"),
                    }
                }
            }
        }
    });
}
