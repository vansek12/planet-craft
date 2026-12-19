use std::{
    sync::Mutex,
    time::{Duration, Instant},
};
use tauri::{Emitter, Manager};
use webview2_com::{Microsoft::Web::WebView2::Win32::*, ProcessFailedEventHandler};
use windows::{
    core::{Result, HSTRING},
    Data::Xml::Dom::XmlDocument,
    UI::Notifications::{ToastNotification, ToastNotificationManager},
};

static STATUS: Mutex<(bool, String)> = Mutex::new((false, String::new()));

pub fn initial(english: bool, info: Option<&super::AppUpdateInfo>) {
    let mut status = STATUS.lock().unwrap();
    status.0 = english;
    if let Some(update) = info {
        status.1.clone_from(&update.version);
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
        // Register on the WebView STA. Only reload a dead renderer, never a busy one.
        if let Err(e) = window.with_webview(|view| unsafe {
            let Ok(core) = view.controller().CoreWebView2() else {
                return;
            };
            let mut last = None::<Instant>;
            let handler = ProcessFailedEventHandler::create(Box::new(move |sender, args| {
                if let (Some(sender), Some(args)) = (sender, args) {
                    let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
                    args.ProcessFailedKind(&mut kind)?;
                    eprintln!("WebView2 process failure: {}", kind.0);
                    if kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED
                        && last.is_none_or(|t| t.elapsed() >= Duration::from_secs(30))
                    {
                        last = Some(Instant::now());
                        sender.Reload()?;
                    }
                }
                Ok(())
            }));
            let mut token = 0;
            if let Err(e) = core.add_ProcessFailed(&handler, &mut token) {
                eprintln!("WebView2 recovery unavailable: {e}");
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
            if let Ok(Some(info)) = super::available_update(&handle).await {
                let _ = handle.emit("launcher-update", &info);
                let mut status = STATUS.lock().unwrap();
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
