#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod catalog;
mod discord;
mod java;
mod live_packs;
mod mod_rollback;
mod runner;
mod versions;

use anyhow::Context;
use directories::BaseDirs;
use serde::Serialize;
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};
use tauri::{AppHandle, Emitter, State};
use tokio::sync::oneshot;
use versions::{LogFn, ProgressFn};

struct AppState {
    client: reqwest::Client,
    base_dir: PathBuf,
    running: Mutex<HashMap<String, oneshot::Sender<()>>>,
    mod_batch: tokio::sync::Mutex<()>,
}

#[derive(Serialize, Clone)]
struct ProgressPayload {
    stage: String,
    done: usize,
    total: usize,
}

#[derive(Serialize, Clone)]
struct StatePayload {
    id: String,
    running: bool,
}

#[derive(Serialize, Clone)]
struct LogPayload {
    id: String,
    line: String,
}

/// Допускаем только простые имена (id сборки), без путей.
fn safe_segment(input: &str) -> Result<String, String> {
    let ok = !input.is_empty()
        && input.len() <= 64
        && input
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if ok {
        Ok(input.to_string())
    } else {
        Err("Недопустимый идентификатор сборки".to_string())
    }
}

fn safe_version_id(input: &str) -> Result<String, String> {
    let ok = !input.is_empty()
        && input.len() <= 128
        && !input.contains("..")
        && !input.contains('/')
        && !input.contains('\\')
        && input
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '+'));
    if ok {
        Ok(input.to_string())
    } else {
        Err("Недопустимый идентификатор версии".to_string())
    }
}

/// Безопасно присоединяет относительный путь к базовой папке (без `..` и абсолютных путей).
fn safe_join(base: &Path, rel: &str) -> Result<PathBuf, String> {
    let rel_path = Path::new(rel);
    for comp in rel_path.components() {
        match comp {
            std::path::Component::Normal(_) => {}
            _ => return Err("Недопустимый путь".to_string()),
        }
    }
    Ok(base.join(rel_path))
}

fn safe_file_name(name: &str) -> Result<&str, String> {
    if name.is_empty() || name.contains('/') || name.contains('\\') || name.contains("..") {
        Err("Недопустимое имя файла".to_string())
    } else {
        Ok(name)
    }
}

#[tauri::command]
fn load_launcher_data(state: State<'_, AppState>) -> Result<String, String> {
    let path = state.base_dir.join("launcher_data.json");
    if !path.exists() {
        return Ok(String::new());
    }
    std::fs::read_to_string(path).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_launcher_data(state: State<'_, AppState>, json: String) -> Result<(), String> {
    std::fs::create_dir_all(&state.base_dir).map_err(|e| e.to_string())?;
    let path = state.base_dir.join("launcher_data.json");
    let tmp = state.base_dir.join("launcher_data.json.tmp");
    std::fs::write(&tmp, json.as_bytes()).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
    Ok(())
}

fn is_reparse_or_symlink(path: &Path) -> bool {
    match std::fs::symlink_metadata(path) {
        Ok(m) => {
            if m.file_type().is_symlink() {
                return true;
            }
            #[cfg(windows)]
            {
                use std::os::windows::fs::MetadataExt;
                // FILE_ATTRIBUTE_REPARSE_POINT = 0x0400 (covers Windows Junctions)
                if m.file_attributes() & 0x0400 != 0 {
                    return true;
                }
            }
            false
        }
        Err(_) => false,
    }
}

fn setup_shared_game_data(base_dir: &Path, game_dir: &Path, shared: bool) -> anyhow::Result<()> {
    for dir_name in ["saves", "screenshots"] {
        let inst_sub = game_dir.join(dir_name);
        let shared_sub = base_dir.join(dir_name);

        if shared {
            std::fs::create_dir_all(&shared_sub)?;

            if inst_sub.exists() && !is_reparse_or_symlink(&inst_sub) {
                if let Ok(entries) = std::fs::read_dir(&inst_sub) {
                    for entry in entries.flatten() {
                        let src = entry.path();
                        let dst = shared_sub.join(entry.file_name());
                        if !dst.exists() {
                            let _ = std::fs::rename(&src, &dst);
                        }
                    }
                }
                let _ = std::fs::remove_dir_all(&inst_sub);
            }

            if !inst_sub.exists() && !is_reparse_or_symlink(&inst_sub) {
                #[cfg(windows)]
                {
                    use std::os::windows::process::CommandExt;
                    let link_target: PathBuf = inst_sub.components().collect();
                    let real_target: PathBuf = shared_sub.components().collect();
                    let status = std::process::Command::new("cmd")
                        .args(["/C", "mklink", "/J"])
                        .arg(&link_target)
                        .arg(&real_target)
                        .creation_flags(0x0800_0000)
                        .status()?;
                    if !status.success() {
                        anyhow::bail!("Не удалось создать junction для {}", dir_name);
                    }
                }
                #[cfg(unix)]
                {
                    std::os::unix::fs::symlink(&shared_sub, &inst_sub)?;
                }
            }
        } else if is_reparse_or_symlink(&inst_sub) {
            let _ = std::fs::remove_dir(&inst_sub);
            let _ = std::fs::create_dir_all(&inst_sub);
        }
    }

    if shared {
        for name in ["options.txt", "servers.dat"] {
            let shared_file = base_dir.join(name);
            let inst_file = game_dir.join(name);

            // Убираем битые 0-байтовые servers.dat от старых версий
            if name == "servers.dat" {
                if shared_file.metadata().map(|m| m.len() == 0).unwrap_or(false) {
                    let _ = std::fs::remove_file(&shared_file);
                }
                if inst_file.metadata().map(|m| m.len() == 0).unwrap_or(false) {
                    let _ = std::fs::remove_file(&inst_file);
                }
            }

            // Minecraft при сохранении servers.dat/options.txt пишет во временный файл и переименовывает его,
            // разрывая hard_link. Поэтому более новый inst_file переносим в shared_file ДО перелинковки.
            if inst_file.exists() {
                let inst_meta = std::fs::metadata(&inst_file).ok();
                let shared_meta = std::fs::metadata(&shared_file).ok();
                let inst_newer = match (inst_meta, shared_meta) {
                    (Some(im), Some(sm)) => {
                        let im_time = im.modified().ok();
                        let sm_time = sm.modified().ok();
                        (sm.len() == 0 && im.len() > 0)
                            || (im_time.is_some() && sm_time.is_some() && im_time > sm_time)
                    }
                    (Some(_), None) => true,
                    _ => false,
                };
                if inst_newer {
                    let _ = std::fs::copy(&inst_file, &shared_file);
                }
            }

            if !shared_file.exists() && name != "servers.dat" {
                let _ = std::fs::File::create(&shared_file);
            }
            if shared_file.exists() {
                if inst_file.exists() {
                    let _ = std::fs::remove_file(&inst_file);
                }
                if std::fs::hard_link(&shared_file, &inst_file).is_err() {
                    let _ = std::fs::copy(&shared_file, &inst_file);
                }
            }
        }
    }

    Ok(())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn launch_instance(
    app: AppHandle,
    state: State<'_, AppState>,
    spec: String,
    username: String,
    instance_id: String,
    memory_mb: u32,
    java_path: String,
    shared_data: Option<bool>,
    launch_opts: Option<runner::LaunchOptions>,
    auth: Option<runner::AuthPayload>,
    discord_rpc: Option<bool>,
    discord_label: Option<String>,
    discord_client_id: Option<String>,
) -> Result<(), String> {
    let id = safe_segment(&instance_id)?;
    let client = state.client.clone();
    let base_dir = state.base_dir.clone();
    let game_dir = base_dir.join("instances").join(&id);

    let (kill_tx, mut kill_rx) = oneshot::channel::<()>();
    {
        let mut running = state.running.lock().map_err(|e| e.to_string())?;
        if running.contains_key(&id) {
            return Err("Эта сборка уже запущена".to_string());
        }
        running.insert(id.clone(), kill_tx);
    }
    let _ = app.emit("mc-state", StatePayload { id: id.clone(), running: true });

    let log_fn: LogFn = {
        let app = app.clone();
        let lid = id.clone();
        Arc::new(move |line| {
            let _ = app.emit("mc-log", LogPayload { id: lid.clone(), line });
        })
    };
    let progress_fn: ProgressFn = {
        let app = app.clone();
        Arc::new(move |stage, done, total| {
            let _ = app.emit(
                "mc-progress",
                ProgressPayload { stage: stage.to_string(), done, total },
            );
        })
    };

    let prep_result: anyhow::Result<Option<(versions::PreparedVersion, PathBuf, runner::AuthPayload)>> = tokio::select! {
        _ = &mut kill_rx => {
            log_fn("Запуск отменён пользователем.".to_string());
            Ok(None)
        }
        res = async {
            tokio::fs::create_dir_all(&game_dir).await?;
            if let Err(e) = setup_shared_game_data(&base_dir, &game_dir, shared_data.unwrap_or(true)) {
                log_fn(format!("Предупреждение (общие миры/настройки): {e:#}"));
            }
            log_fn(format!("Подготовка сборки ({spec})..."));
            let prepared =
                versions::prepare_version(&client, &base_dir, &game_dir, &spec, &log_fn, &progress_fn)
                    .await?;

            let java_exe: PathBuf = if !java_path.trim().is_empty() {
                PathBuf::from(java_path.trim())
            } else {
                match java::ensure_runtime(&client, &base_dir, &prepared.java_component, &log_fn, &progress_fn)
                    .await
                {
                    Ok(p) => p,
                    Err(e) => {
                        log_fn(format!("Не удалось получить Java от Mojang ({e:#}), пробую системную..."));
                        PathBuf::from("java")
                    }
                }
            };

            let mut auth_cfg = auth.unwrap_or_default();
            if auth_cfg.kind == "elyby" && !auth_cfg.access_token.is_empty() {
                log_fn("Проверка authlib-injector для Ely.by...".to_string());
                let al_path = ensure_authlib_injector(&client, &base_dir).await?;
                auth_cfg.authlib_path = al_path.to_string_lossy().into_owned();
            }
            Ok(Some((prepared, java_exe, auth_cfg)))
        } => res,
    };

    let result: anyhow::Result<()> = match prep_result {
        Ok(Some((prepared, java_exe, auth_cfg))) => {
            let _ = app.emit(
                "mc-progress",
                ProgressPayload { stage: "done".to_string(), done: 0, total: 0 },
            );
            let _ = app.emit("mc-status", format!("Запущено: {spec}"));
            if discord_rpc.unwrap_or(true) {
                let d_details = format!("Minecraft {spec}");
                let d_state = discord_label.as_deref().unwrap_or("").trim().to_string();
                let d_cid = discord_client_id.clone();
                tokio::task::spawn_blocking(move || {
                    discord::set_presence(d_cid.as_deref(), &d_details, &d_state, None);
                });
            }
            let opts = launch_opts.unwrap_or_default();
            let game_res = runner::launch_game(&prepared, username.trim(), &java_exe, memory_mb, &opts, &auth_cfg, log_fn.clone(), kill_rx)
                .await;
            if discord_rpc.unwrap_or(true) {
                tokio::task::spawn_blocking(|| {
                    discord::clear_presence();
                });
            }
            game_res
        }
        Ok(None) => Ok(()),
        Err(e) => Err(e),
    };

    if shared_data.unwrap_or(true) {
        let _ = setup_shared_game_data(&base_dir, &game_dir, true);
    }
    if let Ok(mut running) = state.running.lock() {
        running.remove(&id);
    }
    let _ = app.emit("mc-state", StatePayload { id: id.clone(), running: false });
    let _ = app.emit(
        "mc-progress",
        ProgressPayload { stage: "done".to_string(), done: 0, total: 0 },
    );
    let _ = app.emit("mc-status", "");

    result.map_err(|e| format!("{e:#}"))
}

#[tauri::command]
fn stop_instance(state: State<'_, AppState>, instance_id: String) -> Result<(), String> {
    let id = safe_segment(&instance_id)?;
    let sender = state
        .running
        .lock()
        .map_err(|e| e.to_string())?
        .remove(&id);
    if let Some(tx) = sender {
        let _ = tx.send(());
    }
    Ok(())
}

#[tauri::command]
async fn search_mods(
    state: State<'_, AppState>,
    query: String,
    facets: String,
    index: String,
    limit: usize,
    offset: usize,
) -> Result<catalog::SearchResponse, String> {
    catalog::search_projects(&state.client, query.trim(), &facets, &index, limit, offset)
        .await
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
async fn install_mod(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    slug: String,
    spec: String,
    folder: String,
    use_loader: bool,
    task_key: Option<String>,
    ignore_version: Option<bool>,
) -> Result<catalog::InstallResult, String> {
    versions::reset_download_controls();
    let target_dir = safe_join(&state.base_dir, &folder)?;
    catalog::install_mod(&app, &state.client, &slug, &spec, &target_dir, use_loader, task_key.as_deref(), ignore_version.unwrap_or(false))
        .await
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
async fn get_project_detail(
    state: State<'_, AppState>,
    slug: String,
) -> Result<catalog::ProjectDetail, String> {
    catalog::get_project(&state.client, &slug)
        .await
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
async fn get_project_versions(
    state: State<'_, AppState>,
    slug: String,
) -> Result<Vec<catalog::ProjectVersionDetail>, String> {
    catalog::get_project_versions(&state.client, &slug)
        .await
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
async fn install_modpack(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    slug: String,
    instance_id: String,
    version_id: Option<String>,
) -> Result<catalog::ModpackInstallResult, String> {
    let id = safe_segment(&instance_id)?;
    let instance_dir = state.base_dir.join("instances").join(id);
    catalog::install_modpack(&app, &state.client, &slug, &instance_dir, version_id.as_deref())
        .await
        .map_err(|e| format!("{e:#}"))
}


#[tauri::command]
async fn install_modpack_bytes(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    bytes: Vec<u8>,
    instance_id: String,
) -> Result<catalog::ModpackInstallResult, String> {
    let id = safe_segment(&instance_id)?;
    let instance_dir = state.base_dir.join("instances").join(id);
    catalog::install_modpack_from_bytes(&app, &state.client, bytes, &instance_dir)
        .await
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn install_mod_file(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    url: String,
    filename: String,
    sha1: String,
    folder: String,
    dependencies: Vec<String>,
    spec: String,
    use_loader: bool,
    title: String,
    task_key: Option<String>,
) -> Result<catalog::InstallResult, String> {
    let target_dir = safe_join(&state.base_dir, &folder)?;
    catalog::install_mod_file(&app, &state.client, &url, &filename, &sha1, &target_dir, task_key.as_deref())
        .await
        .map_err(|e| format!("{e:#}"))?;

    let mut titles = vec![title];
    for dep in dependencies {
        if let Ok(r) =
            catalog::install_mod(&app, &state.client, &dep, &spec, &target_dir, use_loader, task_key.as_deref(), false).await
        {
            for t in r.titles {
                if !titles.contains(&t) {
                    titles.push(t);
                }
            }
        }
    }
    Ok(catalog::InstallResult {
        message: format!("Установлено: {}", titles.join(" + ")),
        file: filename,
        titles,
    })
}

#[tauri::command]
fn save_dropped_file(
    state: State<'_, AppState>,
    folder: String,
    file_name: String,
    bytes: Vec<u8>,
) -> Result<(), String> {
    let target_dir = safe_join(&state.base_dir, &folder)?;
    let name = safe_file_name(&file_name)?;
    std::fs::create_dir_all(&target_dir).map_err(|e| e.to_string())?;
    std::fs::write(target_dir.join(name), &bytes).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn get_tags(
    state: State<'_, AppState>,
    kind: String,
) -> Result<serde_json::Value, String> {
    catalog::get_tags(&state.client, &kind)
        .await
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
async fn get_mc_versions(
    state: State<'_, AppState>,
    loader: String,
) -> Result<Vec<versions::McVersion>, String> {
    versions::list_versions(&state.client, &loader)
        .await
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
async fn scan_installed_content(
    state: State<'_, AppState>,
    instance_id: String,
) -> Result<catalog::ScanResult, String> {
    let id = safe_segment(&instance_id)?;
    let instance_dir = state.base_dir.join("instances").join(id);
    catalog::scan_installed_content(&state.client, &instance_dir)
        .await
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
async fn check_content_updates(
    state: State<'_, AppState>,
    instance_id: String,
    spec: String,
) -> Result<catalog::UpdateCheckResult, String> {
    let id = safe_segment(&instance_id)?;
    let instance_dir = state.base_dir.join("instances").join(id);
    catalog::check_content_updates(&state.client, &instance_dir, &spec)
        .await
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
async fn apply_content_update(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    instance_id: String,
    update: catalog::ContentUpdate,
) -> Result<String, String> {
    let id = safe_segment(&instance_id)?;
    let instance_dir = state.base_dir.join("instances").join(id);
    catalog::apply_content_update(&app, &state.client, &instance_dir, &update)
        .await
        .map_err(|e| format!("{e:#}"))
}

fn safe_content_filename(name: &str) -> Result<String, String> {
    if name.is_empty()
        || name == "."
        || name.ends_with('.')
        || name.ends_with(' ')
        || name.contains('/')
        || name.contains('\\')
        || name.contains(':')
        || name.contains("..")
    {
        return Err("Invalid mod filename".into());
    }
    Ok(name.to_owned())
}

#[tauri::command]
async fn apply_mod_batch(
    app: AppHandle,
    state: State<'_, AppState>,
    instance_id: String,
    updates: Vec<catalog::ContentUpdate>,
) -> Result<Vec<String>, String> {
    let id = safe_segment(&instance_id)?;
    let _batch = state.mod_batch.try_lock().map_err(|e| e.to_string())?;
    if updates.is_empty() || updates.iter().any(|update| update.folder != "mods") {
        return Err("Invalid mod batch".into());
    }
    let instance = state.base_dir.join("instances").join(&id);
    let revision = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_nanos();
    let stage = instance.join(format!(".mods-update-{revision}"));
    tokio::fs::create_dir(&stage).await.map_err(|e| e.to_string())?;
    let result = async {
        let source = instance.join("mods");
        let target = stage.join("mods");
        if is_reparse_or_symlink(&source) {
            return Err("The mods directory must be local to the instance".into());
        }
        tokio::task::spawn_blocking(move || mod_rollback::copy_mods(&source, &target))
            .await
            .map_err(|e| e.to_string())?
            .map_err(|e| e.to_string())?;

        let mut files = Vec::with_capacity(updates.len());
        for update in &updates {
            let old = safe_content_filename(&update.old_file)?;
            let new = safe_content_filename(&update.new_file)?;
            let folder = stage.join("mods");
            let previous = folder.join(old);
            let name = if update.enabled {
                new
            } else {
                format!("{new}.disabled")
            };
            if !previous.is_file() || (name != update.old_file && folder.join(&name).exists()) {
                return Err(format!("Conflicting mod update: {}", update.old_file));
            }
            let file = catalog::apply_content_update(&app, &state.client, &stage, update)
                .await
                .map_err(|e| format!("{e:#}"))?;
            if file != update.old_file && previous.exists() {
                return Err(format!("Could not replace {}", update.old_file));
            }
            files.push(file);
        }
        let running = state.running.lock().map_err(|e| e.to_string())?;
        if running.contains_key(&id) {
            return Err("Close Minecraft before updating mods".into());
        }
        mod_rollback::publish(&instance, &stage).map_err(|e| e.to_string())?;
        Ok(files)
    }
    .await;

    // An interrupted rename may leave the previous snapshot in staging.
    if result.is_ok() || !stage.join("previous").exists() {
        let _ = tokio::fs::remove_dir_all(&stage).await;
    }
    result
}

#[tauri::command]
fn has_mod_snapshot(state: State<'_, AppState>, instance_id: String) -> Result<bool, String> {
    let id = safe_segment(&instance_id)?;
    Ok(state.base_dir.join("instances").join(id).join(mod_rollback::SNAPSHOT).is_dir())
}

#[tauri::command]
async fn restore_mod_snapshot(state: State<'_, AppState>, instance_id: String) -> Result<(), String> {
    let id = safe_segment(&instance_id)?;
    let _batch = state.mod_batch.try_lock().map_err(|e| e.to_string())?;
    let running = state.running.lock().map_err(|e| e.to_string())?;
    if running.contains_key(&id) {
        return Err("Close Minecraft before restoring mods".into());
    }
    let instance = state.base_dir.join("instances").join(id);
    mod_rollback::restore(&instance).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_content(
    state: State<'_, AppState>,
    folder: String,
) -> Result<Vec<catalog::ContentEntry>, String> {
    let dir = safe_join(&state.base_dir, &folder)?;
    catalog::list_content(&dir).map_err(|e| format!("{e:#}"))
}

#[tauri::command]
fn toggle_content(
    state: State<'_, AppState>,
    folder: String,
    file_name: String,
) -> Result<(), String> {
    let name = safe_file_name(&file_name)?;
    let dir = safe_join(&state.base_dir, &folder)?;
    let from = dir.join(name);
    let to = if let Some(stripped) = name.strip_suffix(".disabled") {
        dir.join(stripped)
    } else {
        dir.join(format!("{name}.disabled"))
    };
    std::fs::rename(from, to).map_err(|e| e.to_string())
}

#[tauri::command]
fn remove_content(
    state: State<'_, AppState>,
    folder: String,
    file_name: String,
) -> Result<(), String> {
    let name = safe_file_name(&file_name)?;
    let dir = safe_join(&state.base_dir, &folder)?;
    std::fs::remove_file(dir.join(name)).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_instance_dir(state: State<'_, AppState>, instance_id: String) -> Result<(), String> {
    let id = safe_segment(&instance_id)?;
    let dir = state.base_dir.join("instances").join(id);
    if dir.exists() {
        std::fs::remove_dir_all(dir).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn open_folder(state: State<'_, AppState>, folder: String) -> Result<(), String> {
    let dir = if folder.is_empty() {
        state.base_dir.clone()
    } else {
        safe_join(&state.base_dir, &folder)?
    };
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;

    #[cfg(target_os = "windows")]
    let opener = "explorer";
    #[cfg(target_os = "macos")]
    let opener = "open";
    #[cfg(all(unix, not(target_os = "macos")))]
    let opener = "xdg-open";

    #[cfg(target_os = "windows")]
    let target: PathBuf = dir.components().collect();
    #[cfg(not(target_os = "windows"))]
    let target = dir;

    std::process::Command::new(opener)
        .arg(&target)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    let ok = (url.starts_with("https://") || url.starts_with("http://"))
        && url.len() < 2048
        && !url.chars().any(|c| c.is_whitespace() || c.is_control() || c == '"' || c == '<' || c == '>');
    if !ok {
        return Err("Недопустимая ссылка".to_string());
    }

    #[cfg(target_os = "windows")]
    let opener = "explorer";
    #[cfg(target_os = "macos")]
    let opener = "open";
    #[cfg(all(unix, not(target_os = "macos")))]
    let opener = "xdg-open";

    std::process::Command::new(opener)
        .arg(&url)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}


fn copy_dir_filtered(src: &Path, dst: &Path, skip_names: &[&str]) -> std::io::Result<usize> {
    if !src.is_dir() {
        return Ok(0);
    }
    std::fs::create_dir_all(dst)?;
    let mut count = 0usize;
    for entry in std::fs::read_dir(src)? {
        let entry = entry?;
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if skip_names.iter().any(|s| *s == name_str.as_ref()) {
            continue;
        }
        let s_path = entry.path();
        let d_path = dst.join(&name);
        if s_path.is_dir() {
            count += copy_dir_filtered(&s_path, &d_path, &[])?;
        } else if s_path.is_file() {
            std::fs::copy(&s_path, &d_path)?;
            count += 1;
        }
    }
    Ok(count)
}

#[tauri::command]
async fn duplicate_instance(
    state: State<'_, AppState>,
    source_id: String,
    new_id: String,
) -> Result<(), String> {
    let src_seg = safe_segment(&source_id)?;
    let dst_seg = safe_segment(&new_id)?;
    let src_dir = state.base_dir.join("instances").join(src_seg);
    let dst_dir = state.base_dir.join("instances").join(dst_seg);
    tokio::task::spawn_blocking(move || -> std::io::Result<()> {
        copy_dir_filtered(&src_dir, &dst_dir, &["logs", "crash-reports"])?;
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn import_instance_from_dir(
    state: State<'_, AppState>,
    source_path: String,
    instance_id: String,
) -> Result<usize, String> {
    let dst_seg = safe_segment(&instance_id)?;
    let src_dir = PathBuf::from(source_path.trim());
    if !src_dir.is_dir() {
        return Err("Указанная папка не найдена".to_string());
    }
    let dst_dir = state.base_dir.join("instances").join(dst_seg);
    tokio::task::spawn_blocking(move || -> std::io::Result<usize> {
        std::fs::create_dir_all(&dst_dir)?;
        let mut total = 0usize;
        for sub in ["mods", "resourcepacks", "shaderpacks", "config", "saves"] {
            let s = src_dir.join(sub);
            if s.is_dir() {
                total += copy_dir_filtered(&s, &dst_dir.join(sub), &[])?;
            }
        }
        for fname in ["options.txt", "servers.dat"] {
            let f = src_dir.join(fname);
            if f.is_file() {
                std::fs::copy(&f, dst_dir.join(fname))?;
                total += 1;
            }
        }
        Ok(total)
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn export_mrpack(
    state: State<'_, AppState>,
    instance_id: String,
    name: String,
    version: String,
    loader: String,
) -> Result<Vec<u8>, String> {
    let id = safe_segment(&instance_id)?;
    let inst_dir = state.base_dir.join("instances").join(id);
    let bytes = catalog::export_mrpack(&state.client, &inst_dir, &name, &version, &loader)
        .await
        .map_err(|e| format!("{e:#}"))?;
    let exports_dir = state.base_dir.join("exports");
    let _ = tokio::fs::create_dir_all(&exports_dir).await;
    let safe_name: String = name
        .trim()
        .chars()
        .map(|c| if matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || c.is_control() { '_' } else { c })
        .collect::<String>()
        .trim_matches('.')
        .to_string();
    let out_name = if safe_name.is_empty() { "modpack".to_string() } else { safe_name };
    let _ = tokio::fs::write(exports_dir.join(format!("{out_name}.mrpack")), &bytes).await;
    Ok(bytes)
}

#[tauri::command]
fn get_default_mc_dir(state: State<'_, AppState>) -> String {
    state.base_dir.to_string_lossy().into_owned()
}


#[derive(Serialize)]
struct ElybyAuthResult {
    username: String,
    uuid: String,
    access_token: String,
    client_token: String,
}

async fn ensure_authlib_injector(client: &reqwest::Client, base_dir: &Path) -> anyhow::Result<PathBuf> {
    let dest = base_dir.join("cache").join("authlib-injector.jar");
    if dest.exists() {
        return Ok(dest);
    }
    #[derive(serde::Deserialize)]
    struct LatestArtifact {
        download_url: String,
    }
    let meta: LatestArtifact = client
        .get("https://authlib-injector.yushi.moe/artifact/latest.json")
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    versions::download_checked(client, &meta.download_url, &dest, None).await?;
    Ok(dest)
}

#[tauri::command]
async fn elyby_login(
    state: State<'_, AppState>,
    login: String,
    password: String,
    totp: Option<String>,
) -> Result<ElybyAuthResult, String> {
    let login = login.trim();
    if login.is_empty() || password.is_empty() {
        return Err("Введите логин/email и пароль Ely.by".to_string());
    }
    let eff_pass = match totp.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(code) => format!("{password}:{code}"),
        None => password,
    };
    let client_token = uuid::Uuid::new_v3(&uuid::Uuid::NAMESPACE_DNS, login.as_bytes())
        .simple()
        .to_string();
    let body = serde_json::json!({
        "username": login,
        "password": eff_pass,
        "clientToken": client_token,
        "requestUser": true,
    });
    let resp = state
        .client
        .post("https://authserver.ely.by/auth/authenticate")
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Ошибка сети Ely.by: {e}"))?;

    let status = resp.status();
    let val: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Некорректный ответ Ely.by: {e}"))?;

    if !status.is_success() {
        let msg = val["errorMessage"].as_str().unwrap_or("Ошибка авторизации Ely.by");
        if msg.to_lowercase().contains("two factor") {
            return Err("Требуется код 2FA (введите код из приложения в поле 2FA)".to_string());
        }
        return Err(msg.to_string());
    }

    let access_token = val["accessToken"]
        .as_str()
        .ok_or_else(|| "В ответе Ely.by нет accessToken".to_string())?
        .to_string();
    let profile = &val["selectedProfile"];
    let username = profile["name"]
        .as_str()
        .ok_or_else(|| "В ответе Ely.by нет имени профиля".to_string())?
        .to_string();
    let uuid = profile["id"]
        .as_str()
        .ok_or_else(|| "В ответе Ely.by нет UUID профиля".to_string())?
        .to_string();

    Ok(ElybyAuthResult {
        username,
        uuid,
        access_token,
        client_token: val["clientToken"].as_str().unwrap_or(&client_token).to_string(),
    })
}


fn encode_base64(data: &[u8]) -> String {
    const TBL: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity((data.len() + 2) / 3 * 4);
    for chunk in data.chunks(3) {
        let b0 = chunk[0] as usize;
        let b1 = if chunk.len() > 1 { chunk[1] as usize } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as usize } else { 0 };
        out.push(TBL[b0 >> 2] as char);
        out.push(TBL[((b0 & 3) << 4) | (b1 >> 4)] as char);
        out.push(if chunk.len() > 1 { TBL[((b1 & 15) << 2) | (b2 >> 6)] as char } else { '=' });
        out.push(if chunk.len() > 2 { TBL[b2 & 63] as char } else { '=' });
    }
    out
}

fn dir_size_bytes(p: &Path) -> u64 {
    let mut total = 0u64;
    if let Ok(rd) = std::fs::read_dir(p) {
        for e in rd.flatten() {
            let path = e.path();
            if is_reparse_or_symlink(&path) {
                continue;
            }
            let Ok(m) = std::fs::symlink_metadata(&path) else {
                continue;
            };
            if m.is_dir() {
                total += dir_size_bytes(&path);
            } else {
                total += m.len();
            }
        }
    }
    total
}

#[derive(Serialize)]
struct WorldEntry {
    folder: String,
    size_bytes: u64,
    modified_ms: u64,
    icon_url: Option<String>,
}

#[derive(Serialize)]
struct ScreenshotEntry {
    name: String,
    modified_ms: u64,
    data_url: String,
}

#[tauri::command]
async fn list_worlds(
    state: State<'_, AppState>,
    instance_id: String,
    shared_data: Option<bool>,
) -> Result<Vec<WorldEntry>, String> {
    let id = safe_segment(&instance_id)?;
    let saves_dir = if shared_data.unwrap_or(true) {
        state.base_dir.join("saves")
    } else {
        state.base_dir.join("instances").join(id).join("saves")
    };
    tokio::task::spawn_blocking(move || -> Result<Vec<WorldEntry>, String> {
        let mut out = Vec::new();
        if !saves_dir.is_dir() {
            return Ok(out);
        }
        let rd = std::fs::read_dir(&saves_dir).map_err(|e| e.to_string())?;
        for entry in rd.flatten() {
            let path = entry.path();
            if !path.is_dir() {
                continue;
            }
            let folder = entry.file_name().to_string_lossy().into_owned();
            let modified_ms = entry
                .metadata()
                .ok()
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);
            let icon_path = path.join("icon.png");
            let icon_url = std::fs::read(&icon_path)
                .ok()
                .map(|b| format!("data:image/png;base64,{}", encode_base64(&b)));
            out.push(WorldEntry {
                folder,
                size_bytes: dir_size_bytes(&path),
                modified_ms,
                icon_url,
            });
        }
        out.sort_by(|a, b| b.modified_ms.cmp(&a.modified_ms));
        Ok(out)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn backup_world(
    state: State<'_, AppState>,
    instance_id: String,
    world_folder: String,
    shared_data: Option<bool>,
) -> Result<String, String> {
    let id = safe_segment(&instance_id)?;
    if world_folder.is_empty() || world_folder.contains('/') || world_folder.contains('\\') || world_folder.contains("..") {
        return Err("Недопустимое имя мира".to_string());
    }
    let saves_dir = if shared_data.unwrap_or(true) {
        state.base_dir.join("saves")
    } else {
        state.base_dir.join("instances").join(id).join("saves")
    };
    let world_dir = saves_dir.join(&world_folder);
    if !world_dir.is_dir() {
        return Err("Папка мира не найдена".to_string());
    }
    let backups_dir = state.base_dir.join("backups");
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let safe_w: String = world_folder
        .trim()
        .chars()
        .map(|c| if matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || c.is_control() { '_' } else { c })
        .collect::<String>()
        .trim_matches('.')
        .to_string();
    let zip_name = format!("{safe_w}-{ts}.zip");
    let out_zip = backups_dir.join(&zip_name);

    tokio::task::spawn_blocking(move || -> Result<(), String> {
        use std::io::Write;
        use zip::write::SimpleFileOptions;
        std::fs::create_dir_all(&backups_dir).map_err(|e| e.to_string())?;
        let file = std::fs::File::create(&out_zip).map_err(|e| e.to_string())?;
        let mut zip = zip::ZipWriter::new(file);
        let options = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);

        fn add_dir(
            zip: &mut zip::ZipWriter<std::fs::File>,
            base: &Path,
            prefix: &str,
            options: SimpleFileOptions,
        ) -> std::io::Result<()> {
            for entry in std::fs::read_dir(base)? {
                let entry = entry?;
                let path = entry.path();
                let name = entry.file_name().to_string_lossy().into_owned();
                let rel = if prefix.is_empty() { name } else { format!("{prefix}/{name}") };
                if path.is_dir() {
                    add_dir(zip, &path, &rel, options)?;
                } else if path.is_file() {
                    zip.start_file(&rel, options).map_err(std::io::Error::other)?;
                    let data = std::fs::read(&path)?;
                    zip.write_all(&data)?;
                }
            }
            Ok(())
        }
        add_dir(&mut zip, &world_dir, &world_folder, options).map_err(|e| e.to_string())?;
        zip.finish().map_err(|e| e.to_string())?;
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())??;

    Ok(zip_name)
}

#[tauri::command]
async fn list_screenshots(
    state: State<'_, AppState>,
    instance_id: String,
    shared_data: Option<bool>,
) -> Result<Vec<ScreenshotEntry>, String> {
    let id = safe_segment(&instance_id)?;
    let shots_dir = if shared_data.unwrap_or(true) {
        state.base_dir.join("screenshots")
    } else {
        state.base_dir.join("instances").join(id).join("screenshots")
    };
    tokio::task::spawn_blocking(move || -> Result<Vec<ScreenshotEntry>, String> {
        let mut items: Vec<(u64, String, PathBuf)> = Vec::new();
        if !shots_dir.is_dir() {
            return Ok(Vec::new());
        }
        let rd = std::fs::read_dir(&shots_dir).map_err(|e| e.to_string())?;
        for entry in rd.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let name = entry.file_name().to_string_lossy().into_owned();
            if !name.to_lowercase().ends_with(".png") {
                continue;
            }
            let modified_ms = entry
                .metadata()
                .ok()
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);
            items.push((modified_ms, name, path));
        }
        items.sort_by(|a, b| b.0.cmp(&a.0));
        items.truncate(24);
        let mut out = Vec::with_capacity(items.len());
        for (modified_ms, name, path) in items {
            if let Ok(bytes) = std::fs::read(&path) {
                out.push(ScreenshotEntry {
                    name,
                    modified_ms,
                    data_url: format!("data:image/png;base64,{}", encode_base64(&bytes)),
                });
            }
        }
        Ok(out)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn check_missing_deps(
    state: State<'_, AppState>,
    instance_id: String,
    spec: Option<String>,
) -> Result<Vec<catalog::MissingDep>, String> {
    let id = safe_segment(&instance_id)?;
    let inst_dir = state.base_dir.join("instances").join(id);
    catalog::check_missing_deps(&state.client, &inst_dir, spec.as_deref())
        .await
        .map_err(|e| format!("{e:#}"))
}

#[derive(Serialize)]
struct DownloadedVersionEntry {
    id: String,
    size_bytes: u64,
    modified_ms: u64,
}

#[derive(Serialize)]
struct InstanceFolderEntry {
    id: String,
    name: String,
    size_bytes: u64,
    orphaned: bool,
}

#[derive(Serialize)]
struct StorageStats {
    base_dir: String,
    instances_bytes: u64,
    saves_bytes: u64,
    versions_bytes: u64,
    assets_bytes: u64,
    libraries_bytes: u64,
    runtime_bytes: u64,
    cache_bytes: u64,
    logs_bytes: u64,
    other_bytes: u64,
    total_bytes: u64,
    downloaded_versions: Vec<DownloadedVersionEntry>,
    instance_folders: Vec<InstanceFolderEntry>,
}

fn dir_or_zero(p: &Path) -> u64 {
    if p.is_dir() { dir_size_bytes(p) } else { 0 }
}

fn collect_logs_bytes(base: &Path) -> u64 {
    let mut sum = dir_or_zero(&base.join("logs")) + dir_or_zero(&base.join("crash-reports"));
    let insts = base.join("instances");
    if let Ok(entries) = std::fs::read_dir(&insts) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                sum += dir_or_zero(&p.join("logs")) + dir_or_zero(&p.join("crash-reports"));
            }
        }
    }
    sum
}

#[tauri::command]
async fn get_storage_stats(state: State<'_, AppState>) -> Result<StorageStats, String> {
    let base = state.base_dir.clone();
    tokio::task::spawn_blocking(move || {
        let inst_dir = base.join("instances");
        let instances_bytes = dir_or_zero(&inst_dir);
        let saves_bytes = dir_or_zero(&base.join("saves"));
        let versions_dir = base.join("versions");
        let versions_bytes = dir_or_zero(&versions_dir);
        let assets_bytes = dir_or_zero(&base.join("assets"));
        let libraries_bytes = dir_or_zero(&base.join("libraries"));
        let runtime_bytes = dir_or_zero(&base.join("runtime"));
        let cache_bytes = dir_or_zero(&base.join("cache"));
        let logs_bytes = collect_logs_bytes(&base);
        let total_bytes = dir_or_zero(&base);
        let base_logs = dir_or_zero(&base.join("logs")) + dir_or_zero(&base.join("crash-reports"));
        let accounted = instances_bytes + saves_bytes + versions_bytes + assets_bytes + libraries_bytes + runtime_bytes + cache_bytes + base_logs;
        let other_bytes = total_bytes.saturating_sub(accounted);

        let mut downloaded_versions = Vec::new();
        if let Ok(entries) = std::fs::read_dir(&versions_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if !path.is_dir() {
                    continue;
                }
                let id = entry.file_name().to_string_lossy().to_string();
                let size_bytes = dir_size_bytes(&path);
                let modified_ms = entry
                    .metadata()
                    .ok()
                    .and_then(|m| m.modified().ok())
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    .map(|d| d.as_millis() as u64)
                    .unwrap_or(0);
                downloaded_versions.push(DownloadedVersionEntry {
                    id,
                    size_bytes,
                    modified_ms,
                });
            }
        }
        downloaded_versions.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes).then_with(|| a.id.cmp(&b.id)));

        let mut active_names: HashMap<String, String> = HashMap::new();
        if let Ok(raw) = std::fs::read_to_string(base.join("launcher_data.json")) {
            if let Ok(v) = serde_json::from_str::<serde_json::Value>(&raw) {
                if let Some(arr) = v.get("instances").and_then(|x| x.as_array()) {
                    for item in arr {
                        if let Some(id) = item.get("id").and_then(|x| x.as_str()) {
                            let name = item.get("name").and_then(|x| x.as_str()).unwrap_or(id);
                            active_names.insert(id.to_string(), name.to_string());
                        }
                    }
                }
            }
        }

        let mut instance_folders = Vec::new();
        if let Ok(entries) = std::fs::read_dir(&inst_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if !path.is_dir() {
                    continue;
                }
                let id = entry.file_name().to_string_lossy().to_string();
                let size_bytes = dir_size_bytes(&path);
                let orphaned = !active_names.contains_key(&id);
                let name = active_names.get(&id).cloned().unwrap_or_else(|| id.clone());
                instance_folders.push(InstanceFolderEntry {
                    id,
                    name,
                    size_bytes,
                    orphaned,
                });
            }
        }
        instance_folders.sort_by(|a, b| b.orphaned.cmp(&a.orphaned).then_with(|| b.size_bytes.cmp(&a.size_bytes)));

        StorageStats {
            base_dir: base.to_string_lossy().to_string(),
            instances_bytes,
            saves_bytes,
            versions_bytes,
            assets_bytes,
            libraries_bytes,
            runtime_bytes,
            cache_bytes,
            logs_bytes,
            other_bytes,
            total_bytes,
            downloaded_versions,
            instance_folders,
        }
    })
    .await
    .map_err(|e| e.to_string())
}

fn safe_remove_instance_folder(target: &Path) -> Result<u64, String> {
    if !target.is_dir() {
        return Ok(0);
    }
    let size = dir_size_bytes(target);
    // Сначала отвязываем junction/symlink saves и screenshots, чтобы не задеть общие данные
    for sub in ["saves", "screenshots"] {
        let link = target.join(sub);
        if is_reparse_or_symlink(&link) {
            let _ = std::fs::remove_dir(&link);
        }
    }
    std::fs::remove_dir_all(target).map_err(|e| e.to_string())?;
    Ok(size)
}

#[tauri::command]
async fn delete_orphaned_instances(state: State<'_, AppState>, ids: Vec<String>) -> Result<u64, String> {
    let base = state.base_dir.clone();
    tokio::task::spawn_blocking(move || -> Result<u64, String> {
        let mut freed = 0u64;
        for id in ids {
            let seg = safe_segment(&id)?;
            let target = base.join("instances").join(seg);
            freed += safe_remove_instance_folder(&target)?;
        }
        Ok(freed)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn delete_downloaded_version(state: State<'_, AppState>, version_id: String) -> Result<u64, String> {
    let seg = safe_version_id(&version_id)?;
    let target = state.base_dir.join("versions").join(seg);
    tokio::task::spawn_blocking(move || -> Result<u64, String> {
        if !target.is_dir() {
            return Ok(0);
        }
        let size = dir_size_bytes(&target);
        std::fs::remove_dir_all(&target).map_err(|e| e.to_string())?;
        Ok(size)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn cleanup_storage(state: State<'_, AppState>, targets: Vec<String>) -> Result<u64, String> {
    let base = state.base_dir.clone();
    tokio::task::spawn_blocking(move || -> u64 {
        let mut freed: u64 = 0;
        for t in targets {
            match t.as_str() {
                "cache" => {
                    let p = base.join("cache");
                    if p.is_dir() {
                        freed += dir_size_bytes(&p);
                        let _ = std::fs::remove_dir_all(&p);
                    }
                }
                "logs" => {
                    for sub in ["logs", "crash-reports"] {
                        let p = base.join(sub);
                        if p.is_dir() {
                            freed += dir_size_bytes(&p);
                            let _ = std::fs::remove_dir_all(&p);
                        }
                    }
                    let insts = base.join("instances");
                    if let Ok(entries) = std::fs::read_dir(&insts) {
                        for entry in entries.flatten() {
                            let ip = entry.path();
                            if ip.is_dir() {
                                for sub in ["logs", "crash-reports"] {
                                    let lp = ip.join(sub);
                                    if lp.is_dir() {
                                        freed += dir_size_bytes(&lp);
                                        let _ = std::fs::remove_dir_all(&lp);
                                    }
                                }
                            }
                        }
                    }
                }
                "assets" => {
                    let p = base.join("assets");
                    if p.is_dir() {
                        freed += dir_size_bytes(&p);
                        let _ = std::fs::remove_dir_all(&p);
                    }
                }
                "libraries" => {
                    let p = base.join("libraries");
                    if p.is_dir() {
                        freed += dir_size_bytes(&p);
                        let _ = std::fs::remove_dir_all(&p);
                    }
                }
                "runtime" => {
                    let p = base.join("runtime");
                    if p.is_dir() {
                        freed += dir_size_bytes(&p);
                        let _ = std::fs::remove_dir_all(&p);
                    }
                }
                _ => {}
            }
        }
        freed
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn clear_cache(state: State<'_, AppState>) -> Result<u64, String> {
    cleanup_storage(state, vec!["cache".to_string()]).await
}

#[tauri::command]
async fn pick_app_dir() -> Result<Option<String>, String> {
    #[cfg(target_os = "windows")]
    {
        return tokio::task::spawn_blocking(|| -> Result<Option<String>, String> {
            use std::os::windows::process::CommandExt;
            let script = "Add-Type -AssemblyName System.Windows.Forms; $f = New-Object System.Windows.Forms.FolderBrowserDialog; $f.Description = 'Select Planet Craft data directory'; if ($f.ShowDialog() -eq 'OK') { Write-Output $f.SelectedPath }";
            let out = std::process::Command::new("powershell")
                .args(["-NoProfile", "-STA", "-Command", script])
                .creation_flags(0x0800_0000)
                .output()
                .map_err(|e| e.to_string())?;
            let path = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if path.is_empty() { Ok(None) } else { Ok(Some(path)) }
        })
        .await
        .map_err(|e| e.to_string())?;
    }
    #[cfg(not(target_os = "windows"))]
    {
        Err("Выбор папки через диалог поддерживается только на Windows".into())
    }
}

#[tauri::command]
async fn set_app_dir(path: String) -> Result<String, String> {
    let trimmed = path.trim().to_string();
    if trimmed.is_empty() {
        return Err("Путь не может быть пустым".into());
    }
    let p = std::path::PathBuf::from(&trimmed);
    std::fs::create_dir_all(&p).map_err(|e| e.to_string())?;
    let base_dirs = BaseDirs::new().ok_or("Не удалось определить AppData")?;
    let default_dir = base_dirs.data_dir().join(".minecraft");
    std::fs::create_dir_all(&default_dir).map_err(|e| e.to_string())?;
    let marker = default_dir.join(".planet_craft_dir");
    std::fs::write(&marker, &trimmed).map_err(|e| e.to_string())?;
    Ok(trimmed)
}

#[derive(Serialize)]
struct AppUpdateInfo {
    version: String,
    body: Option<String>,
}

#[tauri::command]
async fn check_app_update(app: tauri::AppHandle) -> Result<Option<AppUpdateInfo>, String> {
    use tauri_plugin_updater::UpdaterExt;
    let updater = app.updater().map_err(|e| e.to_string())?;
    match updater.check().await.map_err(|e| e.to_string())? {
        Some(u) => Ok(Some(AppUpdateInfo {
            version: u.version.clone(),
            body: u.body.clone(),
        })),
        None => Ok(None),
    }
}

#[tauri::command]
async fn install_app_update(app: tauri::AppHandle) -> Result<(), String> {
    use tauri_plugin_updater::UpdaterExt;
    let updater = app.updater().map_err(|e| e.to_string())?;
    if let Some(u) = updater.check().await.map_err(|e| e.to_string())? {
        u.download_and_install(|_, _| {}, || {})
            .await
            .map_err(|e| e.to_string())?;
        app.restart();
    }
    Ok(())
}

#[tauri::command]
async fn check_java(path: String) -> Result<String, String> {
    let exe = if path.trim().is_empty() { "java".to_string() } else { path.trim().to_string() };
    let mut cmd = tokio::process::Command::new(&exe);
    cmd.arg("-version");
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000);
    let out = cmd
        .output()
        .await
        .map_err(|e| format!("Java не найдена ({exe}): {e}"))?;
    let text = String::from_utf8_lossy(&out.stderr).to_string()
        + &String::from_utf8_lossy(&out.stdout);
    Ok(text.lines().next().unwrap_or("").trim().to_string())
}

#[tauri::command]
fn get_launch_on_boot() -> Result<bool, String> {
    #[cfg(target_os = "windows")]
    {
        let out = std::process::Command::new("reg")
            .args(["query", r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run", "/v", "PlanetCraft"])
            .output()
            .map_err(|e| e.to_string())?;
        return Ok(out.status.success());
    }
    #[cfg(not(target_os = "windows"))]
    Ok(false)
}

#[tauri::command]
fn set_launch_on_boot(enabled: bool) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        if enabled {
            let exe = std::env::current_exe().map_err(|e| e.to_string())?;
            let val = format!("\"{}\"", exe.display());
            let out = std::process::Command::new("reg")
                .args(["add", r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run", "/v", "PlanetCraft", "/t", "REG_SZ", "/d", &val, "/f"])
                .output()
                .map_err(|e| e.to_string())?;
            if !out.status.success() {
                return Err(String::from_utf8_lossy(&out.stderr).to_string());
            }
        } else {
            let _ = std::process::Command::new("reg")
                .args(["delete", r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run", "/v", "PlanetCraft", "/f"])
                .output();
        }
        return Ok(());
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = enabled;
        Err("Поддерживается только на Windows".into())
    }
}

#[tauri::command]
fn set_window_icon(window: tauri::Window, rgba: Vec<u8>, width: u32, height: u32) -> Result<(), String> {
    let icon = tauri::image::Image::new_owned(rgba, width, height);
    window.set_icon(icon).map_err(|e| e.to_string())
}

fn main() -> anyhow::Result<()> {
    #[cfg(target_os = "windows")]
    if std::env::var_os("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").is_none() {
        std::env::set_var(
            "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
            "--disable-features=CalculateNativeWinOcclusion",
        );
    }
    let base_dirs = BaseDirs::new().context("Не удалось определить папку AppData")?;
    let default_dir = base_dirs.data_dir().join(".minecraft");
    let base_dir = std::fs::read_to_string(default_dir.join(".planet_craft_dir"))
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .unwrap_or(default_dir);

    let client = reqwest::Client::builder()
        .user_agent(concat!("planet-craft-launcher/", env!("CARGO_PKG_VERSION")))
        .build()?;

    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(AppState {
            client,
            base_dir,
            running: Mutex::new(HashMap::new()),
            mod_batch: tokio::sync::Mutex::new(()),
        })
        .invoke_handler(tauri::generate_handler![
            load_launcher_data,
            save_launcher_data,
            launch_instance,
            stop_instance,
            search_mods,
            install_mod,
            get_project_detail,
            get_project_versions,
            install_modpack,
            install_modpack_bytes,
            install_mod_file,
            get_tags,
            get_mc_versions,
            scan_installed_content,
            check_content_updates,
            apply_content_update,
            apply_mod_batch,
            has_mod_snapshot,
            live_packs::publish_live_pack,
            live_packs::apply_live_pack,
            restore_mod_snapshot,
            list_content,
            toggle_content,
            remove_content,
            delete_instance_dir,
            open_folder,
            open_url,
            duplicate_instance,
            import_instance_from_dir,
            export_mrpack,
            get_default_mc_dir,
            elyby_login,
            list_worlds,
            backup_world,
            list_screenshots,
            set_downloads_paused,
            cancel_downloads,
            check_missing_deps,
            get_storage_stats,
            delete_downloaded_version,
            delete_orphaned_instances,
            cleanup_storage,
            clear_cache,
            pick_app_dir,
            set_app_dir,
            check_app_update,
            install_app_update,
            save_dropped_file,
            check_java,
            set_window_icon,
            get_launch_on_boot,
            set_launch_on_boot,
            set_discord_presence,
            clear_discord_presence
        ])
        .run(tauri::generate_context!())
        .context("Ошибка запуска Tauri")?;

    Ok(())
}

#[tauri::command]
fn set_downloads_paused(paused: bool) {
    versions::DOWNLOAD_PAUSED.store(paused, std::sync::atomic::Ordering::Relaxed);
}

#[tauri::command]
fn cancel_downloads() {
    versions::DOWNLOAD_CANCELLED.store(true, std::sync::atomic::Ordering::Relaxed);
    versions::DOWNLOAD_PAUSED.store(false, std::sync::atomic::Ordering::Relaxed);
}

#[tauri::command]
async fn set_discord_presence(
    enabled: bool,
    details: String,
    state_text: String,
    start_ts: Option<u64>,
    client_id: Option<String>,
) {
    tokio::task::spawn_blocking(move || {
        if enabled {
            discord::set_presence(client_id.as_deref(), &details, &state_text, start_ts);
        } else {
            discord::clear_presence();
        }
    })
    .await
    .ok();
}

#[tauri::command]
async fn clear_discord_presence() {
    tokio::task::spawn_blocking(|| {
        discord::clear_presence();
    })
    .await
    .ok();
}
