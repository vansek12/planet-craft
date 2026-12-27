//! Local file input: bound WebView IPC and JSON fallback to one small slice.
//! The anonymous staging file is deleted when closed, including process exit.
use crate::{catalog, safe_file_name, safe_segment, storage, AppState};
use serde::Deserialize;
use std::{
    fs::File,
    io::{Read, Seek, Write},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, State, WebviewWindow};

const LIMIT: u64 = 256 * 1024 * 1024;
const CHUNK: usize = 512 * 1024;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Meta {
    instance_id: String,
    folder: Option<String>,
    task_id: Option<String>,
    concurrency: Option<usize>,
    name: String,
    size: u64,
}
struct Upload {
    id: String,
    meta: Meta,
    file: File,
    filled: u64,
    touched: Instant,
}
pub struct LocalInputs {
    slot: Arc<Mutex<Option<Upload>>>,
    finish: Arc<tokio::sync::Semaphore>,
}
impl Default for LocalInputs {
    fn default() -> Self {
        Self {
            slot: Default::default(),
            finish: Arc::new(tokio::sync::Semaphore::new(1)),
        }
    }
}

fn main_only(window: &WebviewWindow) -> Result<(), String> {
    if window.label() != "main" {
        return Err("File imports require the main window".into());
    }
    Ok(())
}
fn worker_error(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[tauri::command]
pub async fn begin_local_input(
    window: WebviewWindow,
    inputs: State<'_, LocalInputs>,
    id: String,
    meta: Meta,
) -> Result<(), String> {
    main_only(&window)?;
    safe_segment(&id)?;
    safe_segment(&meta.instance_id)?;
    safe_file_name(&meta.name)?;
    if meta.size == 0 || meta.size > LIMIT {
        return Err("Invalid local file size (maximum 256 MiB)".into());
    }
    let lower = meta.name.to_ascii_lowercase();
    let allowed = match meta.folder.as_deref() {
        None => lower.ends_with(".mrpack"),
        Some("mods") => lower.ends_with(".jar"),
        Some("shaderpacks" | "resourcepacks") => lower.ends_with(".zip"),
        _ => false,
    };
    if !allowed || meta.task_id.as_ref().is_some_and(|id| id.len() > 128) {
        return Err("Unsupported local import".into());
    }
    let state = inputs.slot.clone();
    let finishing = inputs.finish.clone();
    tokio::task::spawn_blocking(move || {
        let mut slot = state.lock().map_err(worker_error)?;
        if finishing.available_permits() == 0
            || slot
                .as_ref()
                .is_some_and(|s| s.touched.elapsed() < Duration::from_secs(120))
        {
            return Err("LOCAL_INPUT_BUSY".into());
        }
        *slot = Some(Upload {
            id,
            meta,
            file: tempfile::tempfile().map_err(worker_error)?,
            filled: 0,
            touched: Instant::now(),
        });
        Ok(())
    })
    .await
    .map_err(worker_error)?
}

#[tauri::command]
pub async fn append_local_input(
    window: WebviewWindow,
    inputs: State<'_, LocalInputs>,
    request: Request<'_>,
) -> Result<(), String> {
    main_only(&window)?;
    let header = |key| {
        request
            .headers()
            .get(key)
            .and_then(|v| v.to_str().ok())
            .ok_or("Missing local input header")
    };
    let id = header("x-pc-input")?.to_owned();
    let offset = header("x-pc-offset")?
        .parse::<u64>()
        .map_err(worker_error)?;
    let bytes = match request.body() {
        InvokeBody::Raw(data) if !data.is_empty() && data.len() <= CHUNK => data.clone(),
        InvokeBody::Json(serde_json::Value::Array(data))
            if !data.is_empty() && data.len() <= CHUNK =>
        {
            data.iter()
                .map(|n| {
                    n.as_u64()
                        .and_then(|v| u8::try_from(v).ok())
                        .ok_or("Invalid byte")
                })
                .collect::<Result<Vec<_>, _>>()?
        }
        _ => return Err("Invalid local input chunk".into()),
    };
    let state = inputs.slot.clone();
    tokio::task::spawn_blocking(move || {
        let mut slot = state.lock().map_err(worker_error)?;
        let current = slot
            .as_mut()
            .filter(|s| s.id == id)
            .ok_or("Unknown local input")?;
        if current.filled != offset || offset + bytes.len() as u64 > current.meta.size {
            return Err("Invalid local input offset".into());
        }
        current.file.write_all(&bytes).map_err(worker_error)?;
        current.filled += bytes.len() as u64;
        current.touched = Instant::now();
        Ok(())
    })
    .await
    .map_err(worker_error)?
}

#[tauri::command]
pub async fn cancel_local_input(
    window: WebviewWindow,
    inputs: State<'_, LocalInputs>,
    id: String,
) -> Result<(), String> {
    main_only(&window)?;
    let state = inputs.slot.clone();
    tokio::task::spawn_blocking(move || {
        let mut slot = state.lock().map_err(worker_error)?;
        if slot.as_ref().is_some_and(|s| s.id == id) {
            slot.take();
        }
        Ok(())
    })
    .await
    .map_err(worker_error)?
}

#[tauri::command]
pub async fn preview_local_pack(
    window: WebviewWindow,
    state: State<'_, AppState>,
    inputs: State<'_, LocalInputs>,
    id: String,
) -> Result<catalog::PackPreview, String> {
    main_only(&window)?;
    let slot = inputs.slot.clone();
    let base = state.base_dir.clone();
    tokio::task::spawn_blocking(move || {
        let mut guard = slot.lock().map_err(worker_error)?;
        let upload = guard.as_mut().filter(|s| s.id == id && s.meta.folder.is_none()
            && s.filled == s.meta.size).ok_or("Incomplete pack")?;
        upload.file.rewind().map_err(worker_error)?;
        upload.touched = Instant::now();
        catalog::preview_pack(&mut upload.file, &base, &upload.meta.instance_id).map_err(worker_error)
    }).await.map_err(worker_error)?
}

#[tauri::command]
pub async fn finish_local_input(
    app: AppHandle,
    window: WebviewWindow,
    state: State<'_, AppState>,
    inputs: State<'_, LocalInputs>,
    id: String,
) -> Result<Option<catalog::ModpackInstallResult>, String> {
    main_only(&window)?;
    let _finishing = inputs
        .finish
        .clone()
        .try_acquire_owned()
        .map_err(|_| "LOCAL_INPUT_BUSY")?;
    let input_slot = inputs.slot.clone();
    // A previous chunk may still be writing to a slow drive. Don't wait for
    // this synchronous mutex or rewind on a Tokio/UI servicing thread.
    let mut upload = tokio::task::spawn_blocking(move || {
        let mut slot = input_slot.lock().map_err(worker_error)?;
        if !slot
            .as_ref()
            .is_some_and(|s| s.id == id && s.filled == s.meta.size)
        {
            return Err("Incomplete local input".to_string());
        }
        let mut upload = slot.take().ok_or("Unknown local input")?;
        drop(slot);
        upload.file.rewind().map_err(worker_error)?;
        Ok(upload)
    })
    .await
    .map_err(worker_error)??;
    if let Some(folder) = &upload.meta.folder {
        let name = safe_file_name(&upload.meta.name)?.to_owned();
        let (guard, dir) =
            state.content(&format!("instances/{}/{}", upload.meta.instance_id, folder))?;
        let base = state.base_dir.clone();
        tokio::task::spawn_blocking(move || -> Result<(), String> {
            let _guard = guard;
            std::fs::create_dir_all(&dir).map_err(worker_error)?;
            let target = dir.join(name);
            storage::local(&base, &target)?;
            if target.try_exists().map_err(worker_error)? {
                return Err("File already exists".into());
            }
            let mut out = tempfile::NamedTempFile::new_in(&dir).map_err(worker_error)?;
            std::io::copy(&mut upload.file, out.as_file_mut()).map_err(worker_error)?;
            out.as_file().sync_all().map_err(worker_error)?;
            out.persist_noclobber(&target).map_err(worker_error)?;
            Ok(())
        })
        .await
        .map_err(worker_error)??;
        return Ok(None);
    }
    // The existing archive installer needs owned bytes, but only on the Rust side.
    let bytes = tokio::task::spawn_blocking(move || -> Result<Vec<u8>, String> {
        let mut bytes = Vec::with_capacity(upload.filled as usize);
        upload.file.read_to_end(&mut bytes).map_err(worker_error)?;
        Ok(bytes)
    })
    .await
    .map_err(worker_error)??;
    crate::install_modpack_bytes(
        app,
        state,
        bytes,
        upload.meta.instance_id,
        upload.meta.concurrency,
        upload.meta.task_id,
    )
    .await
    .map(Some)
}
