#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(windows)]
mod desktop;
mod window_material;
#[cfg(windows)]
mod window_shape;
mod window_lifecycle;
mod window_activity;
mod storage;
mod activity;
mod catalog;
mod discord;
mod hardware;
mod java;
mod performance;
mod live_packs;
mod mod_rollback;
mod local_input;
mod runner;
mod benchmark;
mod versions;
mod download_rate;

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
    root_unavailable: bool,
    running: Mutex<HashMap<String, (String, Option<oneshot::Sender<()>>)>>,
    mod_batch: tokio::sync::Mutex<()>,
    writes: tokio::sync::Mutex<()>,
    settings_revision: Arc<Mutex<Option<u64>>>,
}

#[derive(Serialize, Clone)]
struct ProgressPayload {
    operation: String,
    id: String,
    stage: String,
    done: usize,
    total: usize,
}

#[derive(Serialize, Clone)]
struct StatePayload {
    id: String,
    operation: String,
    phase: &'static str,
}

#[derive(Serialize)]
struct LaunchOutcome {
    phase: &'static str,
    started: Option<u64>,
    elapsed: u64,
    error: Option<String>,
    performance:Option<performance::EffectivePerformance>,
}

#[derive(Serialize, Clone)]
struct LogPayload {
    operation: String,
    id: String,
    line: String,
}

/// Допускаем только простые имена (id сборки), без путей.
fn safe_segment(input: &str) -> Result<String, String> {
    let ok = !input.is_empty()
        && storage::valid_name(input)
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
    if !storage::valid_name(name) || name.contains('/') || name.contains('\\') || name.contains("..") {
        Err("Недопустимое имя файла".to_string())
    } else {
        Ok(name)
    }
}

#[tauri::command]
async fn load_launcher_data(state: State<'_, AppState>) -> Result<String, String> {
    if state.root_unavailable { return Err("ROOT_UNAVAILABLE".into()); }
    let base = state.base_dir.clone();
    let revision = state.settings_revision.clone();
    tokio::task::spawn_blocking(move || {
        let mut current = revision.lock().map_err(|e| e.to_string())?;
        let raw = storage::read(&base).map_err(|e| e.to_string())?;
        *current = Some(storage::revision(&raw));
        Ok(raw)
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn save_launcher_data(state: State<'_, AppState>, json: String) -> Result<(), String> {
    let base = state.base_dir.clone();
    let revision = state.settings_revision.clone();
    tokio::task::spawn_blocking(move || {
        let mut current = revision.lock().map_err(|e| e.to_string())?;
        let _writer = activity::lock(&base, "settings", false)?;
        let expected = current.ok_or("Launcher data has not been loaded")?;
        storage::save_checked(&base, &json, Some(expected)).map_err(|e| e.to_string())?;
        *current = Some(storage::revision(&json));
        Ok(())
    }).await.map_err(|e| e.to_string())?
}

fn is_reparse_metadata(m: &std::fs::Metadata) -> bool {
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

fn is_reparse_or_symlink(path: &Path) -> bool {
    std::fs::symlink_metadata(path).is_ok_and(|m| is_reparse_metadata(&m))
}

// The immutable asset fast path can decide from a single non-following stat.
// It must neither accept reparse points nor count an empty regular file.
fn existing_unlinked_nonempty_file(path: &Path) -> bool {
    std::fs::symlink_metadata(path)
        .is_ok_and(|m| !is_reparse_metadata(&m) && m.is_file() && m.len() > 0)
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
    operation: String,
    confirm_version: Option<String>,
    concurrency: Option<usize>,
) -> Result<LaunchOutcome, String> {
    let launch_clock=std::time::Instant::now();
    let id = safe_segment(&instance_id)?;
    let client = state.client.clone();
    let base_dir = state.base_dir.clone();
    let game_dir = base_dir.join("instances").join(&id);
    let opts=launch_opts.unwrap_or_default();let perf=performance::options(&opts,&java_path).map_err(|e|e.to_string())?;
    // Reject malformed manually supplied arguments before any preparation.
    performance::tokenize(&opts.jvm_args).map_err(|e|e.to_string())?;
    let guard = state.operation(&id)?;
    for directory in ["assets", "libraries", "versions", "runtime", "cache"] {
        storage::local(&base_dir, &base_dir.join(directory))?;
    }
    storage::local(&base_dir, &game_dir.join("mods"))?;
    let preparation = activity::lock(&base_dir, "preparation", false)?;
    let shared = shared_data.unwrap_or(true);
    let worlds = if shared { Some(activity::lock(&base_dir, "worlds", false)?) } else { None };
    let concurrency = concurrency.unwrap_or(10).clamp(1, 10);
    let (kill_tx, mut kill_rx) = oneshot::channel::<()>();
    {
        let mut running = state.running.lock().map_err(|e| e.to_string())?;
        if running.contains_key(&id) { return Err("BUSY: instance".into()); }
        running.insert(id.clone(), (operation.clone(), Some(kill_tx)));
    }
    let emit = |phase| {
        let _ = app.emit("mc-state", StatePayload { id: id.clone(), operation: operation.clone(), phase });
    };
    emit("preparing");
    let log_fn: LogFn = {
        let (app, id, operation) = (app.clone(), id.clone(), operation.clone());
        let token = auth.as_ref().map(|a| a.access_token.clone()).unwrap_or_default();
        Arc::new(move |line| {
            let line = if token.is_empty() { line } else { line.replace(&token, "[redacted]") };
            let _ = app.emit("mc-log", LogPayload { id: id.clone(), operation: operation.clone(), line });
        })
    };
    let progress_fn: ProgressFn = {
        let (app, id, operation) = (app.clone(), id.clone(), operation.clone());
        Arc::new(move |stage, done, total| {
            let _ = app.emit("mc-progress", ProgressPayload {
                id: id.clone(), operation: operation.clone(), stage: stage.to_string(), done, total,
            });
        })
    };

    let prep_result: anyhow::Result<Option<(versions::PreparedVersion, java::RuntimeInfo, performance::JvmPlan, runner::AuthPayload)>> = tokio::select! {
        biased;
        _ = &mut kill_rx => Ok(None),
        res = async {
            tokio::fs::create_dir_all(&game_dir).await?;
            log_fn(format!("Подготовка сборки ({spec})..."));
            let prepared = versions::prepare_version(&client, &base_dir, &game_dir, &spec, &log_fn, &progress_fn, concurrency).await?;
            let runtime=performance::choose_runtime(&client,&base_dir,&prepared.java_requirement,&perf,&java_path,&log_fn,&progress_fn,concurrency).await?;
            let plan=performance::launch_plan(&prepared.java_requirement,&runtime,&perf,&opts,memory_mb,&prepared.jvm_templates,hardware::memory_mb()).await?;
            if plan.gc_logging{
                let file=game_dir.join("logs").join("pc-gc.log");storage::local(&base_dir,&file).map_err(anyhow::Error::msg)?;
                tokio::fs::create_dir_all(file.parent().unwrap()).await?;
            }
            for reason in &plan.warnings{log_fn(format!("[Performance] {reason}"));}
            let mut auth_cfg = auth.unwrap_or_default();
            if auth_cfg.kind == "elyby" && !auth_cfg.access_token.is_empty() {
                auth_cfg.authlib_path = ensure_authlib_injector(&client, &base_dir).await?.to_string_lossy().into_owned();
            }
            storage::setup(&base_dir, &game_dir, shared, &prepared.minecraft_version, confirm_version.as_deref())?;
            Ok(Some((prepared,runtime,plan,auth_cfg)))
        } => res,
    };
    drop(preparation);
    progress_fn("done", 0, 0);
    let mut session = None;let mut effective=None;
    let mut result = match prep_result {
        Ok(Some((prepared,runtime,plan,auth_cfg))) => {
            emit("starting");effective=Some(performance::effective(&runtime,&plan,&prepared.jvm_templates));
            let exe=PathBuf::from(&runtime.path);
            let result=runner::launch_game(&prepared, username.trim(), &exe,&plan,
                &opts, &auth_cfg, log_fn.clone(), kill_rx, |pid| {
                    let ts = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default();
                    session = Some((ts.as_millis() as u64, std::time::Instant::now()));
                    crate::benchmark::register_instance(&id,&operation,pid,&game_dir,launch_clock.elapsed().as_millis() as u64,crate::benchmark::BenchmarkConfig{
                      version:prepared.minecraft_version.clone(),loader:prepared.java_requirement.loader.clone(),java_major:Some(runtime.major),java_version:Some(runtime.version.clone()),java_distribution:Some(runtime.distribution.clone()),gc:plan.selected_gc.clone(),xms_mb:Some(plan.memory.xms_mb),xmx_mb:Some(plan.memory.xmx_mb),gc_logging:plan.gc_logging,
                    });
                    emit("running");
                }).await;
            crate::benchmark::unregister_instance(&id,&operation);result
        }
        Ok(None) => Ok(true),
        Err(e) => Err(e),
    };
    let elapsed = session.map(|(_,clock)| clock.elapsed().as_millis() as u64).unwrap_or(0);
    if session.is_some() {
        if shared {
            if let Err(e) = storage::finish_shared(&base_dir, &game_dir) {
                log_fn(format!("Shared data: {e:#}"));
                if result.is_ok() { result = Err(e); }
            }
        }
    }
    let phase = match &result { Ok(true) => "cancelled", Ok(false) => "exited", Err(_) => "failed" };
    state.running.lock().map_err(|e| e.to_string())?.remove(&id);
    drop((worlds,guard));
    emit(phase);
    // Clean sustained exit is evidence of a usable JVM configuration; mere
    // process spawn is not game-ready and must not overwrite recovery state.
    if let Some(ref mut p)=effective{p.working=matches!(result,Ok(false))&&elapsed>=30_000;}
    Ok(LaunchOutcome { phase, started: session.map(|(ts,_)|ts), elapsed, error: result.err().map(|e| format!("{e:#}")),performance:effective })
}

#[tauri::command]
fn stop_instance(app: AppHandle, state: State<'_, AppState>, instance_id: String, operation: String) -> Result<bool, String> {
    let id = safe_segment(&instance_id)?;
    let mut running = state.running.lock().map_err(|e| e.to_string())?;
    let Some((current, sender)) = running.get_mut(&id) else { return Ok(false); };
    if *current != operation { return Ok(false); }
    if let Some(tx) = sender.take() {
        let _ = tx.send(());
        let _ = app.emit("mc-state", StatePayload { id, operation, phase: "stopping" });
    }
    Ok(true)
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
    let _active = activity::lock(&state.base_dir, "storage", true)?;
    let _write = state.writes.lock().await;
    let (_guard, target_dir) = state.content(&folder)?;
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
    concurrency: Option<usize>,
    task_id: Option<String>,
) -> Result<catalog::ModpackInstallResult, String> {
    let _guard = state.operation(&instance_id)?;
    let id = safe_segment(&instance_id)?;
    let instance_dir = state.base_dir.join("instances").join(id);
    catalog::install_modpack(&app, &state.client, &slug, &instance_dir, version_id.as_deref(), concurrency.unwrap_or(10).clamp(1, 10), task_id)
        .await
        .map_err(|e| format!("{e:#}"))
}


#[tauri::command]
async fn install_modpack_bytes(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    bytes: Vec<u8>,
    instance_id: String,
    concurrency: Option<usize>,
    task_id: Option<String>,
) -> Result<catalog::ModpackInstallResult, String> {
    let _guard = state.operation(&instance_id)?;
    let id = safe_segment(&instance_id)?;
    let instance_dir = state.base_dir.join("instances").join(id);
    catalog::install_modpack_from_bytes(&app, &state.client, bytes, &instance_dir, concurrency.unwrap_or(10).clamp(1, 10), task_id)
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
    let _active = activity::lock(&state.base_dir, "storage", true)?;
    let _write = state.writes.lock().await;
    let (_guard, target_dir) = state.content(&folder)?;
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
    let (_guard, target_dir) = state.content(&folder)?;
    let name = safe_file_name(&file_name)?;
    std::fs::create_dir_all(&target_dir).map_err(|e| e.to_string())?;
    let path = target_dir.join(name);
    storage::local(&state.base_dir, &path)?;
    if path.exists() { return Err("File already exists".into()); }
    storage::atomic(&path, &bytes).map_err(|e| e.to_string())?;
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
    for folder in ["mods", "resourcepacks", "shaderpacks"] {
        storage::local(&state.base_dir, &instance_dir.join(folder))?;
    }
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
    for folder in ["mods", "resourcepacks", "shaderpacks"] {
        storage::local(&state.base_dir, &instance_dir.join(folder))?;
    }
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
    let _active = activity::lock(&state.base_dir, "storage", true)?;
    let _write = state.writes.lock().await;
    let _guard = state.operation(&instance_id)?;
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
    let _guard = state.operation(&instance_id)?;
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
    let _guard = state.operation(&instance_id)?;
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
async fn list_content(
    state: State<'_, AppState>,
    folder: String,
) -> Result<Vec<catalog::ContentEntry>, String> {
    let dir = safe_join(&state.base_dir, &folder)?;
    storage::local(&state.base_dir, &dir)?;
    // Listing a large installed-content directory must not block the window
    // command dispatcher. Keep the existing confined path and result shape.
    tokio::task::spawn_blocking(move || catalog::list_content(&dir))
        .await.map_err(|e| e.to_string())?
        .map_err(|e| format!("{e:#}"))
}

#[tauri::command]
fn toggle_content(
    state: State<'_, AppState>,
    folder: String,
    file_name: String,
) -> Result<(), String> {
    let name = safe_file_name(&file_name)?;
    let (_guard, dir) = state.content(&folder)?;
    let from = dir.join(name);
    let to = if let Some(stripped) = name.strip_suffix(".disabled") {
        dir.join(stripped)
    } else {
        dir.join(format!("{name}.disabled"))
    };
    storage::local(&state.base_dir, &from)?;
    storage::local(&state.base_dir, &to)?;
    if to.exists() { return Err("File already exists".into()); }
    std::fs::rename(from, to).map_err(|e| e.to_string())
}

#[tauri::command]
fn remove_content(
    state: State<'_, AppState>,
    folder: String,
    file_name: String,
) -> Result<(), String> {
    let name = safe_file_name(&file_name)?;
    let (_guard, dir) = state.content(&folder)?;
    let target = dir.join(name);
    let path = if !name.ends_with(".disabled") && !target.try_exists().map_err(|e| e.to_string())? {
        dir.join(format!("{name}.disabled"))
    } else { target };
    storage::recover_content(&state.base_dir, &path).map_err(|e| e.to_string())
}

fn require_current_library(state: &AppState) -> Result<(), String> {
    let saved = storage::read(&state.base_dir).map_err(|e| e.to_string())?;
    if *state.settings_revision.lock().map_err(|e| e.to_string())? != Some(storage::revision(&saved)) {
        return Err("STALE_SETTINGS".into());
    }
    Ok(())
}

#[tauri::command]
fn delete_instance_dir(state: State<'_, AppState>, instance_id: String) -> Result<(), String> {
    let _guard = state.maintenance()?;
    let _writer = activity::lock(&state.base_dir, "settings", false)?;
    require_current_library(&state)?;
    storage::recover_instances(&state.base_dir, &[instance_id], false).map_err(|e| e.to_string())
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
    if is_reparse_or_symlink(src) || is_reparse_or_symlink(dst) { return Err(std::io::Error::other("Linked folder")); }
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
        if is_reparse_or_symlink(&s_path) || is_reparse_or_symlink(&d_path) {
            if matches!(name_str.as_ref(), "saves" | "screenshots") { continue; }
            return Err(std::io::Error::other("Linked instance content"));
        }
        if s_path.is_dir() {
            count += copy_dir_filtered(&s_path, &d_path, &[])?;
        } else if s_path.is_file() {
            std::fs::copy(&s_path, &d_path)?;
            count += 1;
        }
    }
    Ok(count)
}

// Directory copy failures used to leave a partially installed target that looked
// like a real instance. Build only in an owned same-volume staging directory;
// publish the destination after every file has copied successfully.
fn stage_instance_copy<T>(dst:&Path,copy:impl FnOnce(&Path)->std::io::Result<T>)->std::io::Result<T>{
    if is_reparse_or_symlink(dst)||dst.try_exists()?{return Err(std::io::Error::other("Instance already exists"));}
    let parent=dst.parent().ok_or_else(||std::io::Error::other("Missing instance directory"))?;
    std::fs::create_dir_all(parent)?;
    let owner=tempfile::Builder::new().prefix(".instance-copy-").tempdir_in(parent)?;
    let stage=owner.path().join("instance");
    std::fs::create_dir(&stage)?;
    let result=copy(&stage)?;
    if is_reparse_or_symlink(dst)||dst.try_exists()?{return Err(std::io::Error::other("Instance already exists"));}
    std::fs::rename(stage,dst)?;
    Ok(result)
}
#[cfg(test)]
mod instance_copy_tests {
    use super::*;
    #[test]
    fn failed_instance_copy_never_publishes_partial_target(){
        let root=tempfile::tempdir().unwrap();
        let dst=root.path().join("target");
        let failed=stage_instance_copy(&dst,|stage|{
            std::fs::write(stage.join("partial.jar"),b"data")?;
            Err::<(),_>(std::io::Error::other("synthetic read failure"))
        });
        assert!(failed.is_err());assert!(!dst.exists());assert_eq!(std::fs::read_dir(root.path()).unwrap().count(),0);
        stage_instance_copy(&dst,|stage|std::fs::write(stage.join("complete.jar"),b"complete")).unwrap();
        assert_eq!(std::fs::read(dst.join("complete.jar")).unwrap(),b"complete");
        assert!(stage_instance_copy(&dst,|_|Ok(())).is_err());
    }
}

#[tauri::command]
async fn duplicate_instance(
    state: State<'_, AppState>,
    source_id: String,
    new_id: String,
) -> Result<(), String> {
    let _source = state.operation(&source_id)?;
    let _target = state.operation(&new_id)?;
    let src_seg = safe_segment(&source_id)?;
    let dst_seg = safe_segment(&new_id)?;
    let src_dir = state.base_dir.join("instances").join(src_seg);
    let dst_dir = state.base_dir.join("instances").join(dst_seg);
    if dst_dir.exists() { return Err("Instance already exists".into()); }
    tokio::task::spawn_blocking(move || {
        let _guards=(_source,_target);
        stage_instance_copy(&dst_dir, |stage| {
            copy_dir_filtered(&src_dir, stage, &["logs", "crash-reports"])?;
            Ok(())
        })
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
    let _guard = state.operation(&instance_id)?;
    let dst_seg = safe_segment(&instance_id)?;
    let src_dir = PathBuf::from(source_path.trim());
    if is_reparse_or_symlink(&src_dir) || !src_dir.is_dir() {
        return Err("Указанная папка не найдена".to_string());
    }
    let dst_dir = state.base_dir.join("instances").join(dst_seg);
    if dst_dir.exists() { return Err("Instance already exists".into()); }
    tokio::task::spawn_blocking(move || {
        let _operation=_guard;
        stage_instance_copy(&dst_dir, |stage| {
        let stage_abs=stage.canonicalize()?;
        let mut total=0usize;
        for sub in ["mods","resourcepacks","shaderpacks","config","saves"] {
            let from=src_dir.join(sub);
            if from.is_dir(){
                // Protect against importing a folder containing the selected
                // launcher data root (and therefore the staging copy itself).
                if stage_abs.starts_with(from.canonicalize()?){return Err(std::io::Error::other("Import source contains destination"));}
                total+=copy_dir_filtered(&from,&stage.join(sub),&[])?;
            }
        }
        for name in ["options.txt","servers.dat"]{
            let from=src_dir.join(name);
            if !is_reparse_or_symlink(&from)&&from.is_file(){std::fs::copy(&from,stage.join(name))?;total+=1;}
        }
        Ok(total)
        })
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())
}

#[derive(Serialize)]
#[serde(rename_all="camelCase")]
struct ExportReceipt {path:String,file_name:String,size:u64}
static EXPORT_GATE:std::sync::LazyLock<Arc<tokio::sync::Semaphore>>=
    std::sync::LazyLock::new(||Arc::new(tokio::sync::Semaphore::new(1)));

fn export_default_path(dir:&Path,name:&str)->Result<PathBuf,String>{
    let clean=name.trim().chars().take(100).map(|c|if c.is_control()||matches!(c,'\\'|'/'|':'|'*'|'?'|'"'|'<'|'>'|'|'){'_'}else{c}).collect::<String>();
    let safe=clean.trim().trim_matches('.').trim();
    let stem=if safe.is_empty()||!storage::valid_name(&format!("{safe}.mrpack")){"modpack"}else{safe};
    for n in 0..10000 {
        let file=if n==0{format!("{stem}.mrpack")}else{format!("{stem} ({n}).mrpack")};
        let candidate=dir.join(file);
        if !is_reparse_or_symlink(&candidate)&&!candidate.try_exists().map_err(|_|"EXPORT_FAILED")?{return Ok(candidate);}
    }
    Err("EXPORT_TARGET_EXISTS".into())
}
fn pick_export_path(base:&Path,name:&str)->Result<Option<PathBuf>,String>{
    let dir=base.join("exports");
    storage::local(base,&dir).map_err(|_|"EXPORT_UNSAFE_TARGET")?;
    std::fs::create_dir_all(&dir).map_err(|_|"EXPORT_FAILED")?;
    let suggested=export_default_path(&dir,name)?;
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // Same Windows Forms picker mechanism as the existing directory and Java
        // controls. Paths are passed as environment values, not interpolated code.
        let script=r#"
            $ErrorActionPreference='Stop'
            [Console]::OutputEncoding=[Text.Encoding]::UTF8
            Add-Type -AssemblyName System.Windows.Forms
            $d=New-Object System.Windows.Forms.SaveFileDialog
            $d.Title='Planet Craft - Export modpack'
            $d.InitialDirectory=$env:PC_EXPORT_DIR
            $d.FileName=$env:PC_EXPORT_NAME
            $d.Filter='Modrinth modpack (*.mrpack)|*.mrpack'
            $d.DefaultExt='mrpack'
            $d.AddExtension=$true
            $d.OverwritePrompt=$false
            $d.CheckPathExists=$true
            if ($d.ShowDialog() -eq 'OK') { Write-Output $d.FileName }
        "#;
        let output=std::process::Command::new("powershell")
            .args(["-NoProfile","-STA","-Command",script])
            .env("PC_EXPORT_DIR",&dir)
            .env("PC_EXPORT_NAME",suggested.file_name().ok_or("EXPORT_UNSAFE_TARGET")?)
            .creation_flags(0x0800_0000)
            .output().map_err(|_|"EXPORT_FAILED")?;
        if !output.status.success(){return Err("EXPORT_FAILED".into());}
        let selected=String::from_utf8(output.stdout).map_err(|_|"EXPORT_UNSAFE_TARGET")?;
        let path=selected.trim_end_matches(['\r','\n']);
        if path.is_empty(){return Ok(None);}
        return Ok(Some(PathBuf::from(path)));
    }
    #[cfg(not(windows))]
    Ok(Some(suggested))
}
fn safe_export_error(error:anyhow::Error)->String{
    // Do not surface file paths/transport strings in the diagnostic channel.
    // The successful receipt contains the user-selected path for display only.
    let chain=format!("{error:#}");
    for code in ["EXPORT_TARGET_EXISTS","EXPORT_UNSAFE_TARGET","EXPORT_INVALID_SOURCE","EXPORT_TOO_LARGE","EXPORT_LOADER_VERSION_UNAVAILABLE","EXPORT_UNSUPPORTED_LOADER"]{
        if chain.contains(code){return code.into();}
    }
    "EXPORT_FAILED".into()
}
#[tauri::command]
async fn export_mrpack(
    state:State<'_,AppState>,instance_id:String,name:String,version:String,loader:String
)->Result<Option<ExportReceipt>,String>{
    let id=safe_segment(&instance_id)?;
    safe_version_id(&version)?;
    if name.len()>1024{return Err("EXPORT_TOO_LARGE".into());}
    if !matches!(loader.as_str(),"vanilla"|""|"fabric"|"quilt"|"forge"|"neoforge"){return Err("EXPORT_UNSUPPORTED_LOADER".into());}
    let permit=EXPORT_GATE.clone().try_acquire_owned().map_err(|_|"EXPORT_BUSY")?;
    let base=state.base_dir.clone();let display_name=name.clone();
    // Cancel returns null without scanning content or contacting any API. The
    // dialog keeps its own permit even if the initiating renderer disappears.
    let picked=tokio::task::spawn_blocking(move||->Result<Option<(PathBuf,tokio::sync::OwnedSemaphorePermit)>,String>{
        let selected=pick_export_path(&base,&display_name)?;
        if let Some(path)=selected{catalog::checked_export_target(&path).map_err(safe_export_error)?;Ok(Some((path,permit)))}
        else{Ok(None)}
    }).await.map_err(|_|"EXPORT_FAILED")??;
    let Some((destination,permit))=picked else{return Ok(None);};
    let guard=state.operation(&id)?;
    let instance=state.base_dir.join("instances").join(id);
    let size=catalog::export_mrpack(&state.client,&state.base_dir,&instance,&name,&version,&loader,destination.clone(),guard,permit)
        .await.map_err(safe_export_error)?;
    let file_name=destination.file_name().and_then(|v|v.to_str()).ok_or("EXPORT_UNSAFE_TARGET")?.to_owned();
    Ok(Some(ExportReceipt{path:destination.to_string_lossy().into_owned(),file_name,size}))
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
    if is_reparse_or_symlink(p) { return 0; }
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
    storage::local(&state.base_dir, &saves_dir)?;
    tokio::task::spawn_blocking(move || -> Result<Vec<WorldEntry>, String> {
        let mut out = Vec::new();
        if !saves_dir.is_dir() {
            return Ok(out);
        }
        let rd = std::fs::read_dir(&saves_dir).map_err(|e| e.to_string())?;
        for entry in rd.flatten() {
            let path = entry.path();
            if is_reparse_or_symlink(&path) || !path.is_dir() {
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
            if is_reparse_or_symlink(&icon_path) { continue; }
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
async fn backup_instance_worlds(
    state: State<'_, AppState>,
    instance_id: String,
    shared_data: bool,
) -> Result<usize, String> {
    let gate = state.maintenance()?;
    let base = state.base_dir.clone();
    tokio::task::spawn_blocking(move || {
        let _guard = gate;
        storage::backup_worlds(&base, &instance_id, shared_data).map_err(|e| e.to_string())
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
    let gate = state.maintenance()?;
    let base = state.base_dir.clone();
    let id = safe_segment(&instance_id)?;
    let name = if storage::valid_name(&world_folder) { &world_folder } else { return Err("Invalid world name".into()); };
    let root = if shared_data.unwrap_or(true) { base.clone() } else { base.join("instances").join(id) };
    let world = root.join("saves").join(name);
    tokio::task::spawn_blocking(move || {
        let _guard = gate;
        storage::backup(&base, &world).map_err(|e| e.to_string())
    }).await.map_err(|e| e.to_string())?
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
    storage::local(&state.base_dir, &shots_dir)?;
    tokio::task::spawn_blocking(move || -> Result<Vec<ScreenshotEntry>, String> {
        let mut items: Vec<(u64, String, PathBuf)> = Vec::new();
        if !shots_dir.is_dir() {
            return Ok(Vec::new());
        }
        let rd = std::fs::read_dir(&shots_dir).map_err(|e| e.to_string())?;
        for entry in rd.flatten() {
            let path = entry.path();
            if is_reparse_or_symlink(&path) || !path.is_file() {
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
    storage::local(&state.base_dir, &inst_dir.join("mods"))?;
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
    chart_instances_bytes: u64,
    volume_available_bytes: Option<u64>,
    volume_total_bytes: Option<u64>,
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

// This is an informational disk query only; never infer free space from the
// launcher folder contents or expose unrelated volumes.
#[cfg(windows)]
fn volume_storage_bytes(path: &Path) -> (Option<u64>, Option<u64>) {
    use std::os::windows::ffi::OsStrExt;
    #[link(name = "kernel32")]
    extern "system" {
        fn GetDiskFreeSpaceExW(directory: *const u16, available: *mut u64, total: *mut u64, free: *mut u64) -> i32;
    }
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
    let (mut available, mut total, mut free) = (0u64, 0u64, 0u64);
    // SAFETY: the UTF-16 path is terminated and all output pointers reference
    // valid writable u64 values for the duration of this synchronous call.
    let ok = unsafe { GetDiskFreeSpaceExW(wide.as_ptr(), &mut available, &mut total, &mut free) };
    if ok != 0 && total > 0 { (Some(available.min(total)), Some(total)) } else { (None, None) }
}
#[cfg(not(windows))]
fn volume_storage_bytes(_path: &Path) -> (Option<u64>, Option<u64>) { (None, None) }

fn dir_or_zero(p: &Path) -> u64 {
    if p.is_dir() { dir_size_bytes(p) } else { 0 }
}

fn collect_logs_bytes(base: &Path) -> u64 {
    let mut sum = dir_or_zero(&base.join("logs")) + dir_or_zero(&base.join("crash-reports"));
    let insts = base.join("instances");
    if is_reparse_or_symlink(&insts) { return sum; }
    if let Ok(entries) = std::fs::read_dir(&insts) {
        for entry in entries.flatten() {
            let p = entry.path();
            if !is_reparse_or_symlink(&p) && p.is_dir() {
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
        if let Ok(entries) = storage::local(&base, &versions_dir).and_then(|_| std::fs::read_dir(&versions_dir).map_err(|e| e.to_string())) {
            for entry in entries.flatten() {
                let path = entry.path();
                if is_reparse_or_symlink(&path) || !path.is_dir() {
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
        let saved = storage::read(&base).and_then(|s| storage::validate(&s));
        if let Ok(v) = &saved {
            for item in v["instances"].as_array().unwrap() {
                let id = item["id"].as_str().unwrap();
                active_names.insert(id.to_ascii_lowercase(), item["name"].as_str().unwrap_or(id).to_owned());
            }
        }

        let mut instance_folders = Vec::new();
        if let Ok(entries) = storage::local(&base, &inst_dir).and_then(|_| std::fs::read_dir(&inst_dir).map_err(|e| e.to_string())) {
            for entry in entries.flatten() {
                let path = entry.path();
                if is_reparse_or_symlink(&path) || !path.is_dir() {
                    continue;
                }
                let id = entry.file_name().to_string_lossy().to_string();
                let size_bytes = dir_size_bytes(&path);
                if safe_segment(&id).is_err() { continue; }
                let orphaned = saved.is_ok() && !active_names.contains_key(&id.to_ascii_lowercase());
                let name = active_names.get(&id.to_ascii_lowercase()).cloned().unwrap_or_else(|| id.clone());
                instance_folders.push(InstanceFolderEntry {
                    id,
                    name,
                    size_bytes,
                    orphaned,
                });
            }
        }
        instance_folders.sort_by(|a, b| b.orphaned.cmp(&a.orphaned).then_with(|| b.size_bytes.cmp(&a.size_bytes)));

        let (volume_available_bytes, volume_total_bytes) = volume_storage_bytes(&base);
        StorageStats {
            base_dir: base.to_string_lossy().to_string(),
            instances_bytes,
            chart_instances_bytes: instances_bytes.saturating_sub(logs_bytes.saturating_sub(base_logs)),
            volume_available_bytes,
            volume_total_bytes,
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

#[tauri::command]
async fn delete_orphaned_instances(state: State<'_, AppState>, ids: Vec<String>) -> Result<(), String> {
    let _gate = state.maintenance()?;
    let _writer = activity::lock(&state.base_dir, "settings", false)?;
    require_current_library(&state)?;
    storage::recover_instances(&state.base_dir, &ids, true).map_err(|e| e.to_string())
}

#[tauri::command]
async fn delete_downloaded_version(state: State<'_, AppState>, version_id: String) -> Result<storage::Removal, String> {
    let gate = state.maintenance()?;
    let writer = activity::lock(&state.base_dir, "settings", false)?;
    require_current_library(&state)?;
    let base = state.base_dir.clone();
    tokio::task::spawn_blocking(move || {
        let _guards = (gate, writer);
        storage::remove_version(&base, &version_id).map_err(|e| e.to_string())
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn cleanup_storage(state: State<'_, AppState>, targets: Vec<String>) -> Result<storage::Removal, String> {
    let gate = state.maintenance()?;
    let base = state.base_dir.clone();
    tokio::task::spawn_blocking(move || {
        let _guard = gate;
        storage::cleanup(&base, targets).map_err(|e| e.to_string())
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn clear_cache(state: State<'_, AppState>) -> Result<storage::Removal, String> {
    cleanup_storage(state, vec!["cache".to_string()]).await
}

#[tauri::command]
async fn pick_app_dir() -> Result<Option<String>, String> {
    #[cfg(target_os = "windows")]
    {
        return tokio::task::spawn_blocking(|| -> Result<Option<String>, String> {
            use std::os::windows::process::CommandExt;
            let script = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; $f = New-Object System.Windows.Forms.FolderBrowserDialog; $f.Description = 'Select Planet Craft data directory'; if ($f.ShowDialog() -eq 'OK') { Write-Output $f.SelectedPath }";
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
async fn set_app_dir(state: State<'_, AppState>, path: String) -> Result<String, String> {
    let _guard = state.maintenance()?;
    let trimmed = path.trim().to_string();
    if trimmed.is_empty() {
        return Err("Путь не может быть пустым".into());
    }
    let p = std::path::PathBuf::from(&trimmed);
    if !p.is_absolute() || p.components().any(|c| matches!(c, std::path::Component::ParentDir)) || !p.is_dir() || p.parent().is_none() || is_reparse_or_symlink(&p) {
        return Err("Invalid data directory".into());
    }
    let existing = storage::read(&p).map_err(|e| e.to_string())?;
    if existing.is_empty() && std::fs::read_dir(&p).map_err(|e| e.to_string())?.next().is_some() {
        return Err("Choose an empty folder or a Planet Craft folder".into());
    }
    tempfile::NamedTempFile::new_in(&p).map_err(|e| e.to_string())?;
    if existing.is_empty() {
        storage::save(&p, r#"{"settings":{},"instances":[],"servers":[],"selectedId":null}"#).map_err(|e| e.to_string())?;
    }
    let base_dirs = BaseDirs::new().ok_or("Не удалось определить AppData")?;
    let default_dir = base_dirs.data_dir().join(".minecraft");
    std::fs::create_dir_all(&default_dir).map_err(|e| e.to_string())?;
    let marker = default_dir.join(".planet_craft_dir");
    storage::local(&default_dir,&marker)?;
    storage::atomic(&marker, trimmed.as_bytes()).map_err(|e| e.to_string())?;
    Ok(trimmed)
}

#[derive(Clone, Serialize)]
struct AppUpdateInfo {
    version: String,
    body: Option<String>,
    ready: bool,
}

#[derive(Clone, Serialize)]
struct AppUpdateStatus {
    revision: u64,
    update: Option<AppUpdateInfo>,
}

struct PreparedAppUpdate {
    update: tauri_plugin_updater::Update,
    bytes: Vec<u8>,
}

#[derive(Default)]
struct AppUpdateCache {
    revision: u64,
    prepared: Option<PreparedAppUpdate>,
}

// One verified package, scoped to this process. No installer is written to the
// user's library; retaining the package does not schedule an installation.
#[derive(Default)]
struct AppUpdateState(tokio::sync::Mutex<AppUpdateCache>);

fn update_info(update: &tauri_plugin_updater::Update, ready: bool) -> AppUpdateInfo {
    AppUpdateInfo { version: update.version.clone(), body: update.body.clone(), ready }
}

fn updater(app: &tauri::AppHandle) -> Result<tauri_plugin_updater::Updater, String> {
    use tauri_plugin_updater::UpdaterExt;
    app.updater_builder().timeout(std::time::Duration::from_secs(30)).build().map_err(|e| e.to_string())
}

#[tauri::command]
async fn check_app_update(app: tauri::AppHandle, english: Option<bool>) -> Result<AppUpdateStatus, String> {
    let status = available_update(&app).await?;
    #[cfg(windows)]
    desktop::initial(english.unwrap_or(false), status.update.as_ref());
    Ok(status)
}

async fn available_update(app: &tauri::AppHandle) -> Result<AppUpdateStatus, String> {
    use tauri::Manager;
    let state = app.state::<AppUpdateState>();
    // Never hold the cache lock through a periodic metadata request. A later
    // check or download supersedes this observation, including a stale None.
    let revision = {
        let mut cache = state.0.try_lock().map_err(|_| "UPDATE_BUSY")?;
        cache.revision += 1;
        cache.revision
    };
    let observed = updater(app)?.check().await;
    let mut cache = state.0.try_lock().map_err(|_| "UPDATE_BUSY")?;
    if cache.revision != revision { return Err("UPDATE_SUPERSEDED".into()); }
    let found = match observed {
        Ok(found) => found,
        // A renderer reload while offline must still recover the one already
        // verified package, not pretend the user needs to download it again.
        Err(error) => return cache.prepared.as_ref().map(|p| AppUpdateStatus {
            revision, update: Some(update_info(&p.update, true)),
        }).ok_or_else(|| error.to_string()),
    };
    let ready = cache.prepared.as_ref().zip(found.as_ref()).is_some_and(|(prepared, latest)| {
        prepared.update.version == latest.version && prepared.update.signature == latest.signature
    });
    if !ready { cache.prepared = None; }
    Ok(AppUpdateStatus { revision, update: found.as_ref().map(|u| update_info(u, ready)) })
}

#[derive(Clone, Serialize)]
struct AppUpdateProgress {
    attempt: u64,
    version: String,
    stage: &'static str,
    received: Option<u64>,
    total: Option<u64>,
}

#[tauri::command]
async fn download_app_update(app: tauri::AppHandle, state: State<'_, AppUpdateState>, expected: String, attempt: u64) -> Result<AppUpdateStatus, String> {
    use std::time::{Duration, Instant};
    // Serialize only updater actions, not game/storage operations. The existing
    // signed updater verifies the artifact before a ready state can be returned.
    let mut cache = state.0.try_lock().map_err(|_| "UPDATE_BUSY")?;
    cache.revision += 1;
    let revision = cache.revision;
    if let Some(prepared) = &cache.prepared {
        if prepared.update.version == expected {
            return Ok(AppUpdateStatus { revision, update: Some(update_info(&prepared.update, true)) });
        }
    }
    // A request for a different version discards any earlier prepared artifact.
    cache.prepared = None;
    let mut update = updater(&app)?.check().await.map_err(|e| e.to_string())?.ok_or("UPDATE_CHANGED")?;
    if update.version != expected { return Err("UPDATE_CHANGED".into()); }
    update.timeout = Some(Duration::from_secs(600));
    let mut received = 0u64;
    let mut last_emit = None::<Instant>;
    let version = update.version.clone();
    let bytes = update.download(|size, total| {
        received = received.saturating_add(size as u64);
        let total = total.filter(|len| *len > 0 && *len >= received);
        if last_emit.is_none_or(|last| last.elapsed() >= Duration::from_millis(100)) || total == Some(received) {
            last_emit = Some(Instant::now());
            let _ = app.emit("launcher-update-progress", AppUpdateProgress { attempt, version: version.clone(), stage: "download", received: Some(received), total });
        }
    }, || {
        let _ = app.emit("launcher-update-progress", AppUpdateProgress { attempt, version: version.clone(), stage: "verify", received: None, total: None });
    }).await.map_err(|e| e.to_string())?;
    let info = update_info(&update, true);
    cache.prepared = Some(PreparedAppUpdate { update, bytes });
    Ok(AppUpdateStatus { revision, update: Some(info) })
}

#[tauri::command]
async fn install_app_update(app: tauri::AppHandle, state: State<'_, AppState>, updates: State<'_, AppUpdateState>, expected: String) -> Result<(), String> {
    // The launcher only calls this after explicit restart confirmation and a
    // successful durable save. Preserve the existing exclusive native guard.
    let _guard = state.maintenance()?;
    let mut cache = updates.0.try_lock().map_err(|_| "UPDATE_BUSY")?;
    let prepared = cache.prepared.as_ref().filter(|p| p.update.version == expected).ok_or("UPDATE_NOT_READY")?;
    prepared.update.install(&prepared.bytes).map_err(|e| e.to_string())?;
    cache.prepared = None;
    cache.revision += 1;
    // Windows' plugin launches the signed installer and exits the process itself.
    // Other desktop platforms need an explicit relaunch after successful install.
    #[cfg(not(windows))]
    app.restart();
    #[cfg(windows)]
    let _ = app;
    Ok(())
}

#[tauri::command]
fn physical_memory_mb() -> Option<u64> {
    hardware::memory_mb().0
}

#[tauri::command]
async fn pick_java() -> Result<Option<String>, String> {
    #[cfg(windows)]
    {
        tokio::task::spawn_blocking(|| {
            use std::os::windows::process::CommandExt;
            let script = r#"
                $ErrorActionPreference = 'Stop'
                [Console]::OutputEncoding = [Text.Encoding]::UTF8
                Add-Type -AssemblyName System.Windows.Forms
                $dialog = New-Object System.Windows.Forms.OpenFileDialog
                $dialog.Filter = 'Java (java.exe, javaw.exe)|java.exe;javaw.exe'
                if ($dialog.ShowDialog() -eq 'OK') { Write-Output $dialog.FileName }
            "#;
            let result = std::process::Command::new("powershell")
                .args(["-NoProfile", "-STA", "-Command", script])
                .creation_flags(0x0800_0000)
                .output()
                .map_err(|e| e.to_string())?;
            if !result.status.success() {
                return Err("Java file dialog unavailable".into());
            }
            let value = String::from_utf8(result.stdout).map_err(|e| e.to_string())?;
            let path = Path::new(value.trim());
            if path.as_os_str().is_empty() {
                return Ok(None);
            }
            let name = path.file_name().unwrap_or_default().to_string_lossy();
            if !path.is_file() || !matches!(name.to_ascii_lowercase().as_str(), "java.exe" | "javaw.exe") {
                return Err("Select java.exe or javaw.exe".into());
            }
            Ok(Some(value.trim().to_owned()))
        })
        .await
        .map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    Err("Java file dialog requires Windows".into())
}

// A successful exit from an arbitrary executable is not proof of Java. Match
// Oracle/OpenJDK and compatible distribution version lines, not generic "version".
fn java_version_line(text:&str)->Option<&str>{
    text.lines().map(str::trim).find(|line|{
        let lower=line.to_ascii_lowercase();
        let value=lower.strip_prefix("openjdk version ").or_else(||lower.strip_prefix("java version "))
            .or_else(||lower.strip_prefix("openjdk ")).or_else(||lower.strip_prefix("java "));
        value.is_some_and(|v|v.trim_start_matches('"').as_bytes().first().is_some_and(|b|b.is_ascii_digit()))
    })
}
#[tauri::command]
async fn check_java(path:String)->Result<String,String>{
    use tokio::io::AsyncReadExt;
    use std::process::Stdio;
    let chosen=if path.trim().is_empty(){"java".to_owned()}else{path.trim().to_owned()};
    let probe=PathBuf::from(&chosen);
    // javaw is a valid user choice on Windows, but the adjacent console
    // launcher is the reliable way of obtaining that runtime's version string.
    #[cfg(windows)]
    let probe=if probe.file_name().and_then(|n|n.to_str()).is_some_and(|n|n.eq_ignore_ascii_case("javaw.exe"))&&probe.with_file_name("java.exe").is_file(){
        probe.with_file_name("java.exe")
    }else{probe};
    let mut cmd=tokio::process::Command::new(&probe);
    cmd.arg("-version").stdout(Stdio::piped()).stderr(Stdio::piped()).kill_on_drop(true);
    #[cfg(windows)] cmd.creation_flags(0x0800_0000);
    let mut child=cmd.spawn().map_err(|e|format!("Java не найдена: {e}"))?;
    const CAP:u64=64*1024;
    let mut stdout=child.stdout.take().ok_or("Java stdout unavailable")?.take(CAP+1);
    let mut stderr=child.stderr.take().ok_or("Java stderr unavailable")?.take(CAP+1);
    let mut out=Vec::new();let mut err=Vec::new();
    let result=tokio::time::timeout(std::time::Duration::from_secs(10),async{
        let (status,_,_)=tokio::try_join!(child.wait(),stdout.read_to_end(&mut out),stderr.read_to_end(&mut err))?;
        Ok::<_,std::io::Error>(status)
    }).await.map_err(|_|"Java timeout")?.map_err(|e|e.to_string())?;
    if !result.success(){return Err(format!("Java: {result}"));}
    if out.len() as u64>CAP||err.len() as u64>CAP{return Err("Java version output too large".into());}
    let stderr=String::from_utf8_lossy(&err);let stdout=String::from_utf8_lossy(&out);
    java_version_line(&stderr).or_else(||java_version_line(&stdout)).map(str::to_owned)
        .ok_or_else(||"Java version unavailable".into())
}

#[tauri::command]
async fn discover_java_runtimes(state:State<'_,AppState>,refresh:Option<bool>)->Result<Vec<java::RuntimeInfo>,String>{Ok(java::discover_refresh(&state.base_dir,refresh.unwrap_or(false)).await)}
#[tauri::command]
async fn probe_java_runtime(path:String)->Result<serde_json::Value,String>{
    let runtime=java::probe_runtime(Path::new(path.trim()),"manual").await.map_err(|e|e.to_string())?;
    let supported_gc=performance::supported_gc(&runtime).await;Ok(serde_json::json!({"runtime":runtime,"supported_gc":supported_gc}))
}
#[tauri::command]
async fn performance_preview(state:State<'_,AppState>,spec:String,java_path:String,memory_mb:u32,launch_opts:Option<runner::LaunchOptions>)->Result<performance::PerformancePreview,String>{
    performance::preview(&state.client,&state.base_dir,&spec,&java_path,memory_mb,launch_opts.unwrap_or_default()).await.map_err(|e|e.to_string())
}
#[tauri::command]
async fn refresh_official_java(state:State<'_,AppState>,spec:String)->Result<java::RuntimeInfo,String>{
    // Explicit user action only; the working runtime is never removed.
    let _guard=state.maintenance()?;let (req,_)=versions::inspect_java_requirement(&state.client,&state.base_dir,&spec).await.map_err(|e|e.to_string())?;
    let log:LogFn=Arc::new(|_|{});let progress:ProgressFn=Arc::new(|_,_,_|{});
    let path=java::ensure_runtime(&state.client,&state.base_dir,&req.component,req.major,true,&log,&progress,4).await.map_err(|e|e.to_string())?;java::probe_runtime(&path,"mojang").await.map_err(|e|e.to_string())
}

#[cfg(windows)]
fn startup_command_matches(value:&str,exe:&Path)->bool{
    let value=value.trim();
    let path=if let Some(inner)=value.strip_prefix('"').and_then(|v|v.strip_suffix('"')){inner}
        else if !value.chars().any(char::is_whitespace){value}
        else{return false;};
    path.eq_ignore_ascii_case(&exe.to_string_lossy())
}
#[cfg(test)]
mod settings_native_tests{
    use super::*;
    #[test]
    fn native_java_version_detection_rejects_non_java_output(){
        assert_eq!(java_version_line("openjdk version \"21.0.5\" 2024-10-15\nOpenJDK Runtime Environment"),Some("openjdk version \"21.0.5\" 2024-10-15"));
        assert_eq!(java_version_line("java version \"1.8.0_421\""),Some("java version \"1.8.0_421\""));
        assert!(java_version_line("openjdk 25 2025-09-16").is_some());
        assert!(java_version_line("Widget version 1.0").is_none());
        assert!(java_version_line("java version unavailable").is_none());
    }
    #[cfg(windows)]
    #[test]
    fn native_startup_verification_matches_current_executable_not_stale_registration(){
        let exe=Path::new(r"C:\Program Files\Planet Craft\launcher.exe");
        assert!(startup_command_matches(r#""C:\Program Files\Planet Craft\launcher.exe""#,exe));
        assert!(startup_command_matches(r#""c:\program files\PLANET CRAFT\launcher.exe""#,exe));
        assert!(!startup_command_matches(r#""C:\old\launcher.exe""#,exe));
        assert!(!startup_command_matches(r#""C:\Program Files\Planet Craft\launcher.exe" --other"#,exe));
        assert!(!startup_command_matches(r"C:\Program Files\Planet Craft\launcher.exe",exe));
    }
}

#[cfg(windows)]
fn startup_setting(change: Option<bool>) -> std::io::Result<bool> {
    use winreg::{enums::{HKEY_CURRENT_USER, KEY_QUERY_VALUE, KEY_SET_VALUE}, RegKey};
    let root = RegKey::predef(HKEY_CURRENT_USER);
    let path = r"Software\Microsoft\Windows\CurrentVersion\Run";
    let name = "PlanetCraft";
    let key = if change == Some(true) {
        root.create_subkey_with_flags(path, KEY_QUERY_VALUE | KEY_SET_VALUE)?.0
    } else {
        let flags = KEY_QUERY_VALUE | if change.is_some() { KEY_SET_VALUE } else { 0 };
        match root.open_subkey_with_flags(path, flags) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(false),
            result => result?,
        }
    };
    match change {
        Some(true) => {
            let value = format!("\"{}\"", std::env::current_exe()?.display());
            key.set_value(name, &value)?;
        }
        Some(false) => match key.delete_value(name) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
            result => result?,
        },
        None => (),
    }
    if change==Some(false){
        return match key.get_raw_value(name){
            Ok(_)=>Ok(true), // an existing value means disable was not verified
            Err(e) if e.kind()==std::io::ErrorKind::NotFound=>Ok(false),
            Err(e)=>Err(e),
        };
    }
    let exe=std::env::current_exe()?;
    match key.get_raw_value(name){
        Ok(raw)=>{
            use winreg::{enums::REG_SZ,types::FromRegValue};
            // Our own command is a REG_SZ quoted path; a malformed value or
            // unrelated registry type is not an enabled launcher registration.
            Ok(raw.vtype==REG_SZ&&String::from_reg_value(&raw).is_ok_and(|v|startup_command_matches(&v,&exe)))
        }
        Err(e) if e.kind()==std::io::ErrorKind::NotFound=>Ok(false),
        Err(e)=>Err(e),
    }
}

#[cfg(windows)]
async fn startup_worker(change: Option<bool>) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || startup_setting(change))
        .await.map_err(|e| e.to_string())?.map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_launch_on_boot() -> Result<bool, String> {
    #[cfg(windows)]
    return startup_worker(None).await;
    #[cfg(not(windows))]
    Ok(false)
}

#[tauri::command]
async fn set_launch_on_boot(enabled: bool) -> Result<(), String> {
    #[cfg(windows)]
    {
        if startup_worker(Some(enabled)).await? != enabled {
            return Err("Could not verify Planet Craft startup setting".into());
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = enabled;
        Err("Поддерживается только на Windows".into())
    }
}

#[tauri::command]
fn set_window_icon(window: tauri::Window, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected RGBA icon".into());
    };
    if bytes.len() != 64 * 64 * 4 {
        return Err("Invalid icon size".into());
    }
    let icon = tauri::image::Image::new_owned(bytes.clone(), 64, 64);
    window.set_icon(icon).map_err(|e| e.to_string())?;
    #[cfg(windows)]
    {
        let target = window.clone();
        window.run_on_main_thread(move || {
            use windows::Win32::{
                Foundation::{LPARAM, WPARAM},
                UI::WindowsAndMessaging::{SendMessageW, ICON_BIG, ICON_SMALL, WM_GETICON, WM_SETICON},
            };
            let Ok(hwnd) = target.hwnd() else { return };
            // Both slots borrow the same icon owned by the window backend.
            unsafe {
                let icon = SendMessageW(hwnd, WM_GETICON, Some(WPARAM(ICON_SMALL as usize)), None);
                if icon.0 != 0 {
                    SendMessageW(hwnd, WM_SETICON, Some(WPARAM(ICON_BIG as usize)), Some(LPARAM(icon.0)));
                }
            }
        }).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn main() -> anyhow::Result<()> {
    #[cfg(target_os = "windows")]
    if std::env::var_os("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").is_none() {
        std::env::set_var(
            "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
            "--disable-features=CalculateNativeWinOcclusion,DirectCompositionVideoOverlays",
        );
    }
    let base_dirs = BaseDirs::new().context("Не удалось определить папку AppData")?;
    let default_dir = base_dirs.data_dir().join(".minecraft");
    // A missing drive or invalid marker must not silently open a different library.
    let chosen = storage::data_root(&default_dir);
    let root_unavailable = chosen.is_err();
    let base_dir = chosen.unwrap_or(default_dir);

    let client = reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(15))
        .read_timeout(std::time::Duration::from_secs(60))
        .user_agent(concat!("planet-craft-launcher/", env!("CARGO_PKG_VERSION")))
        .build()?;

    let context = tauri::generate_context!();
    // Only Windows uses a DWM-backed client area. Keep other platforms and
    // their store/signing settings unchanged. The splash and fallback stay opaque.
    #[cfg(windows)]
    let context = {
        let mut context = context;
        if let Some(main) = context.config_mut().app.windows.iter_mut().find(|w| w.label == "main") {
            main.transparent = true;
            // Do not install an opaque GDI background brush under WebView2.
            main.background_color = None;
        }
        context
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            window_lifecycle::setup(app);
            #[cfg(windows)]
            desktop::start(app);
            discord::start(app);
            Ok(())
        })
        .manage(local_input::LocalInputs::default())
        .manage(AppUpdateState::default())
        .manage(AppState {
            client,
            base_dir,
            root_unavailable,
            running: Mutex::new(HashMap::new()),
            mod_batch: tokio::sync::Mutex::new(()),
            writes: tokio::sync::Mutex::new(()),
            settings_revision: Arc::new(Mutex::new(None)),
        })
        .invoke_handler(window_lifecycle::guard(tauri::generate_handler![
            window_material::set_window_material,
            window_lifecycle::startup_frame,
            window_lifecycle::schedule_startup_frame,
            window_activity::get_main_window_activity,
            window_lifecycle::set_main_window_mode,
            window_lifecycle::set_command_content_height,
            window_lifecycle::open_control_window,
            window_lifecycle::control_window_ready,
            load_launcher_data,
            save_launcher_data,
            launch_instance,
            stop_instance,
            search_mods,
            install_mod,
            get_project_detail,
            get_project_versions,
            install_modpack,
            activity::control_pack,
            install_modpack_bytes,
            local_input::begin_local_input,
            local_input::append_local_input,
            local_input::finish_local_input,
            local_input::cancel_local_input,
            install_mod_file,
            get_tags,
            get_mc_versions,
            scan_installed_content,
            check_content_updates,
            apply_content_update,
            apply_mod_batch,
            has_mod_snapshot,
            live_packs::inspect_live_pack_source,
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
            backup_instance_worlds,
            backup_world,
            list_screenshots,
            check_missing_deps,
            get_storage_stats,
            delete_downloaded_version,
            delete_orphaned_instances,
            cleanup_storage,
            clear_cache,
            pick_app_dir,
            set_app_dir,
            check_app_update,
            download_app_update,
            install_app_update,
            save_dropped_file,
            physical_memory_mb,
            benchmark::benchmark_status,
            benchmark::benchmark_tool_check,
            benchmark::benchmark_tool_install,
            benchmark::benchmark_tool_install_status,
            benchmark::benchmark_tool_install_cancel,
            benchmark::benchmark_start,
            benchmark::benchmark_cancel,
            benchmark::benchmark_diagnostics,
            download_rate::set_download_bandwidth,
            hardware::get_hardware_info,
            hardware::open_gpu_preferences,
            pick_java,
            check_java,
            discover_java_runtimes, probe_java_runtime, performance_preview, refresh_official_java,
            set_window_icon,
            get_launch_on_boot,
            set_launch_on_boot,
            set_discord_presence,
            clear_discord_presence
        ]))
        .run(context)
        .context("Ошибка запуска Tauri")?;
    benchmark::cancel_all();

    Ok(())
}

#[tauri::command]
fn set_discord_presence(state: State<'_, discord::ManagerState>, presence: discord::Presence) {
    state.set(Some(presence));
}

#[tauri::command]
fn clear_discord_presence(state: State<'_, discord::ManagerState>) {
    state.set(None);
}
