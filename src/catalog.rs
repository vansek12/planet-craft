use tauri::Emitter;
use std::sync::{
    atomic::{AtomicU64, AtomicUsize, Ordering},
    Arc, Mutex,
};
use tokio::sync::Semaphore;
use tokio::task::JoinSet;
use crate::versions::{parse_version_spec, LoaderKind};
use crate::content_cache::catalog_file;
use anyhow::{bail, Context, Result};
use serde::{Deserialize, Serialize};
use sha1::{Digest, Sha1};
use std::{
    collections::{HashMap, HashSet, VecDeque},
    io::{Cursor, Read},
    path::Path,
};

const API: &str = "https://api.modrinth.com/v2";

#[derive(Deserialize, Serialize)]
pub struct SearchResponse {
    pub hits: Vec<ModHit>,
    #[serde(default)]
    pub total_hits: u64,
}

#[derive(Deserialize, Serialize, Clone)]
pub struct ModHit {
    pub slug: String,
    #[serde(default)]
    pub project_id: String,
    pub title: String,
    pub description: String,
    #[serde(default)]
    pub icon_url: Option<String>,
    // Optional media already present in the existing /search payload.
    // Older/cached responses may omit either field or explicitly send null.
    #[serde(default)]
    pub featured_gallery: Option<String>,
    #[serde(default)]
    pub gallery: Option<Vec<String>>,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub downloads: u64,
    #[serde(default)]
    pub follows: u64,
    #[serde(default)]
    pub categories: Vec<String>,
    #[serde(default)]
    pub display_categories: Vec<String>,
    #[serde(default)]
    pub client_side: String,
    #[serde(default)]
    pub server_side: String,
    #[serde(default)]
    pub date_modified: String,
    #[serde(default)]
    pub project_type: String,
}

#[derive(Deserialize)]
struct ModVersion {
    #[allow(dead_code)]
    version_number: String,
    #[serde(default)]
    version_type: String,
    #[allow(dead_code)]
    #[serde(default)]
    loaders: Vec<String>,
    #[serde(default)]
    game_versions: Vec<String>,
    files: Vec<ModFile>,
    #[serde(default)]
    dependencies: Vec<Dependency>,
}

#[derive(Deserialize, Serialize, Clone)]
pub struct Dependency {
    #[serde(default)]
    pub project_id: Option<String>,
    #[serde(default)]
    pub version_id: Option<String>,
    #[serde(default)]
    pub dependency_type: String,
}

#[derive(Deserialize, Serialize)]
pub struct ModFile {
    pub url: String,
    pub filename: String,
    pub primary: bool,
    pub hashes: ModHashes,
}

#[derive(Deserialize, Serialize)]
pub struct ModHashes {
    pub sha1: String,
    #[serde(default)] pub sha512: String,
}

#[derive(Deserialize, Serialize)]
pub struct License {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub url: Option<String>,
}

#[derive(Deserialize, Serialize)]
pub struct GalleryImage {
    pub url: String,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub featured: bool,
}

#[derive(Deserialize, Serialize)]
pub struct ProjectDetail {
    #[serde(default)]
    pub id: String,
    pub slug: String,
    pub title: String,
    pub description: String,
    #[serde(default)]
    pub body: String,
    pub icon_url: Option<String>,
    #[serde(default)]
    pub downloads: u64,
    #[serde(default)]
    pub followers: u64,
    #[serde(default)]
    pub categories: Vec<String>,
    #[serde(default)]
    pub game_versions: Vec<String>,
    #[serde(default)]
    pub loaders: Vec<String>,
    #[serde(default)]
    pub project_type: String,
    #[serde(default)]
    pub client_side: String,
    #[serde(default)]
    pub server_side: String,
    #[serde(default)]
    pub published: String,
    #[serde(default)]
    pub updated: String,
    #[serde(default)]
    pub license: Option<License>,
    #[serde(default)]
    pub gallery: Vec<GalleryImage>,
    #[serde(default)]
    pub source_url: Option<String>,
    #[serde(default)]
    pub issues_url: Option<String>,
    #[serde(default)]
    pub wiki_url: Option<String>,
    #[serde(default)]
    pub discord_url: Option<String>,
    #[serde(default)]
    pub team: String,
    #[serde(default)]
    pub author: String,
}

#[derive(Deserialize)]
struct TeamMember {
    #[serde(default)]
    role: String,
    user: TeamUser,
}

#[derive(Deserialize)]
struct TeamUser {
    username: String,
}

#[derive(Deserialize, Serialize)]
pub struct ProjectVersionDetail {
    pub id: String,
    pub name: String,
    pub version_number: String,
    #[serde(default)]
    pub version_type: String,
    #[serde(default)]
    pub game_versions: Vec<String>,
    #[serde(default)]
    pub loaders: Vec<String>,
    #[serde(default)]
    pub date_published: String,
    #[serde(default)]
    pub downloads: u64,
    #[serde(default)]
    pub dependencies: Vec<Dependency>,
    pub files: Vec<ModFile>,
}

#[derive(Serialize)]
pub struct InstallResult {
    pub message: String,
    pub file: String,
    pub titles: Vec<String>,
}

#[derive(Serialize)]
pub struct ContentEntry {
    pub file_name: String,
    pub size: u64,
    pub enabled: bool,
}

#[derive(Serialize)]
pub struct ScanResult {
    pub detected: HashMap<String, String>,
    pub existing_files: Vec<String>,
    pub disabled_files: Vec<String>,
}

#[derive(Deserialize)]
struct HashVersionHit {
    project_id: String,
}

#[derive(Deserialize)]
struct ProjectSlugHit {
    id: String,
    slug: String,
}

pub async fn search_projects(
    client: &reqwest::Client,
    query: &str,
    facets: &str,
    index: &str,
    limit: usize,
    offset: usize,
) -> Result<SearchResponse> {
    let limit_str = limit.to_string();
    let offset_str = offset.to_string();
    let resp: SearchResponse = client
        .get(format!("{API}/search"))
        .query(&[
            ("query", query),
            ("facets", facets),
            ("index", index),
            ("limit", limit_str.as_str()),
            ("offset", offset_str.as_str()),
        ])
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;

    Ok(resp)
}

fn loader_filter(loader: LoaderKind) -> Option<String> {
    match loader {
        LoaderKind::Fabric => Some("[\"fabric\"]".to_string()),
        // Quilt умеет загружать Fabric-моды, как и в официальном приложении Modrinth
        LoaderKind::Quilt => Some("[\"quilt\",\"fabric\"]".to_string()),
        LoaderKind::Forge | LoaderKind::ForgeOptiFine => Some("[\"forge\"]".to_string()),
        LoaderKind::NeoForge => Some("[\"neoforge\"]".to_string()),
        LoaderKind::Vanilla | LoaderKind::OptiFine => None,
    }
}

async fn project_title(client: &reqwest::Client, id: &str) -> String {
    let fetched = async {
        let v: serde_json::Value = client
            .get(format!("{API}/project/{id}"))
            .send()
            .await
            .ok()?
            .error_for_status()
            .ok()?
            .json()
            .await
            .ok()?;
        v.get("title").and_then(|t| t.as_str()).map(|t| t.to_string())
    }
    .await;
    fetched.unwrap_or_else(|| id.to_string())
}

fn mc_series_prefix(game_version: &str) -> &str {
    let parts: Vec<&str> = game_version.split('.').collect();
    if parts.len() >= 3 && parts[0] == "1" {
        let end = parts[0].len() + 1 + parts[1].len();
        &game_version[..end]
    } else if parts.len() >= 2 && parts[0] != "1" {
        parts[0]
    } else {
        game_version
    }
}

fn version_matches_series(v: &ModVersion, series: &str) -> bool {
    let prefix = format!("{series}.");
    v.game_versions.iter().any(|gv| gv == series || gv.starts_with(&prefix))
}

fn pick_best_version(versions: Vec<ModVersion>) -> Option<ModVersion> {
    if versions.is_empty() {
        return None;
    }
    let idx = versions
        .iter()
        .position(|v| v.version_type == "release")
        .unwrap_or(0);
    versions.into_iter().nth(idx)
}

async fn resolve_best_version(
    client: &reqwest::Client,
    project: &str,
    game_version: &str,
    loader: LoaderKind,
    use_loader_filter: bool,
    ignore_version: bool,
    allow_series_fallback: bool,
) -> Result<ModVersion> {
    let url = format!("{API}/project/{project}/version");
    let loader_q = if use_loader_filter { loader_filter(loader) } else { None };

    // 1. Точное совпадение game_version (+ loader)
    if !ignore_version {
        let mut params: Vec<(&str, String)> = vec![("game_versions", format!("[\"{game_version}\"]"))];
        if let Some(ref f) = loader_q {
            params.push(("loaders", f.clone()));
        }
        let versions: Vec<ModVersion> = client
            .get(&url)
            .query(&params)
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;
        if let Some(v) = pick_best_version(versions) {
            return Ok(v);
        }
    }

    // 2. Фоллбэк: та же ветка Minecraft (например 26.1/26.2 для 26.3 или 1.21.x для 1.21.4) + тот же загрузчик
    if ignore_version || allow_series_fallback {
        let mut params: Vec<(&str, String)> = Vec::new();
        if let Some(ref f) = loader_q {
            params.push(("loaders", f.clone()));
        }
        let versions: Vec<ModVersion> = client
            .get(&url)
            .query(&params)
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;

        if !ignore_version {
            let series = mc_series_prefix(game_version);
            let same_series: Vec<ModVersion> = versions
                .into_iter()
                .filter(|v| version_matches_series(v, series))
                .collect();
            if let Some(v) = pick_best_version(same_series) {
                return Ok(v);
            }
        } else if let Some(v) = pick_best_version(versions) {
            return Ok(v);
        }
    }

    // 3. Последняя доступная версия под этот загрузчик (если allow_series_fallback)
    if allow_series_fallback {
        let mut params: Vec<(&str, String)> = Vec::new();
        if let Some(ref f) = loader_q {
            params.push(("loaders", f.clone()));
        }
        let versions: Vec<ModVersion> = client
            .get(&url)
            .query(&params)
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;
        if let Some(v) = pick_best_version(versions) {
            return Ok(v);
        }
    }

    bail!("Не найдена версия '{project}' под {game_version}")
}

fn normalize_project_for_loader(project: &str, loader: LoaderKind) -> &str {
    if matches!(loader, LoaderKind::Fabric | LoaderKind::Quilt) {
        match project {
            "kotlin-lang-forge" | "1vrSzlao" | "kotlin-for-forge" | "ordsPCFz" => {
                return "Ha28R6CL"; // Fabric Language Kotlin
            }
            _ => {}
        }
    }
    project
}

async fn resolve_dep_project_id(client: &reqwest::Client, dep: &Dependency) -> Option<String> {
    if let Some(ref pid) = dep.project_id {
        if !pid.is_empty() {
            return Some(pid.clone());
        }
    }
    if let Some(ref vid) = dep.version_id {
        #[derive(Deserialize)]
        struct VerPid {
            project_id: String,
        }
        if let Ok(resp) = client.get(format!("{API}/version/{vid}")).send().await {
            if let Ok(ok) = resp.error_for_status() {
                if let Ok(v) = ok.json::<VerPid>().await {
                    return Some(v.project_id);
                }
            }
        }
    }
    None
}

/// Скачивает последнюю подходящую версию проекта и все её обязательные зависимости.
pub async fn install_mod(
    app: &tauri::AppHandle,
    client: &reqwest::Client,
    slug: &str,
    version_spec: &str,
    target_dir: &Path,
    use_loader_filter: bool,
    task_key: Option<&str>,
    ignore_version: bool,
) -> Result<InstallResult> {
    let (game_version, loader) = parse_version_spec(version_spec)?;

    let mut queue: VecDeque<String> = VecDeque::new();
    queue.push_back(slug.to_string());
    let mut seen: HashSet<String> = HashSet::new();
    let mut installed: Vec<String> = Vec::new();
    let mut root_file = String::new();
    let mut titles: Vec<String> = Vec::new();

    while let Some(raw_current) = queue.pop_front() {
        let current = normalize_project_for_loader(&raw_current, loader).to_string();
        if !seen.insert(current.clone()) {
            continue;
        }
        let is_root = installed.is_empty();

        let result = resolve_best_version(
            client,
            &current,
            game_version,
            loader,
            use_loader_filter,
            ignore_version,
            true,
        )
        .await;

        let version = match result {
            Ok(v) => v,
            Err(e) if is_root => return Err(e),
            Err(_) => continue,
        };

        let file = version
            .files
            .iter()
            .find(|f| f.primary)
            .or_else(|| version.files.first())
            .context("У этой версии нет доступных файлов")?;

        tokio::fs::create_dir_all(target_dir).await?;
        if !crate::storage::valid_name(&file.filename) { bail!("Invalid filename"); }
        let dest = target_dir.join(&file.filename);
        if is_root || !dest.exists() {
            let emit_key = task_key.unwrap_or(slug).to_string();
            let emit_name = file.filename.clone();
            catalog_file(app, client, &file.url, &dest, &file.hashes.sha1, u64::MAX, |done, total| {
                let _ = app.emit(
                    "mc-mod-progress",
                    serde_json::json!({ "key": emit_key, "filename": emit_name, "done": done, "total": total }),
                );
            })
            .await?;
        }

        if is_root {
            root_file = file.filename.clone();
        }
        installed.push(file.filename.clone());
        titles.push(project_title(client, &current).await);

        for dep in &version.dependencies {
            if dep.dependency_type == "required" {
                if let Some(pid) = resolve_dep_project_id(client, dep).await {
                    queue.push_back(pid);
                }
            }
        }
    }

    let message = format!("Установлено: {}", titles.join(" + "));
    Ok(InstallResult { message, file: root_file, titles })
}

pub async fn get_project(client: &reqwest::Client, slug: &str) -> Result<ProjectDetail> {
    let url = format!("{API}/project/{slug}");
    let mut detail: ProjectDetail = client.get(&url).send().await?.error_for_status()?.json().await?;

    if !detail.team.is_empty() {
        let members_url = format!("{API}/team/{}/members", detail.team);
        if let Ok(resp) = client.get(&members_url).send().await {
            if let Ok(members) = resp.json::<Vec<TeamMember>>().await {
                let owner = members
                    .iter()
                    .find(|m| m.role == "Owner")
                    .or_else(|| members.first());
                if let Some(m) = owner {
                    detail.author = m.user.username.clone();
                }
            }
        }
    }
    Ok(detail)
}

pub async fn get_project_versions(
    client: &reqwest::Client,
    slug: &str,
) -> Result<Vec<ProjectVersionDetail>> {
    let url = format!("{API}/project/{slug}/version");
    Ok(client.get(&url).send().await?.error_for_status()?.json().await?)
}

pub async fn install_mod_file(
    app: &tauri::AppHandle,
    client: &reqwest::Client,
    url: &str,
    filename: &str,
    sha1: &str,
    target_dir: &Path,
    task_key: Option<&str>,
) -> Result<String> {
    if !crate::storage::valid_name(filename) || filename.contains('/') || filename.contains('\\') || filename.contains("..") {
        bail!("Недопустимое имя файла");
    }
    tokio::fs::create_dir_all(target_dir).await?;
    let dest = target_dir.join(filename);
    let emit_key = task_key.unwrap_or(filename).to_string();
    let emit_name = filename.to_string();
    catalog_file(app, client, url, &dest, sha1, u64::MAX, |done, total| {
        let _ = app.emit(
            "mc-mod-progress",
            serde_json::json!({ "key": emit_key, "filename": emit_name, "done": done, "total": total }),
        );
    })
    .await?;
    Ok(format!("Установлен {filename}"))
}

pub async fn get_tags(client: &reqwest::Client, kind: &str) -> Result<serde_json::Value> {
    if !matches!(kind, "game_version" | "category" | "loader") {
        bail!("Неизвестный тип тегов");
    }
    Ok(client
        .get(format!("{API}/tag/{kind}"))
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?)
}

pub fn list_content(dir: &Path) -> Result<Vec<ContentEntry>> {
    let mut out = Vec::new();
    if !dir.exists() {
        return Ok(out);
    }
    for entry in std::fs::read_dir(dir)? {
        let entry = entry?;
        let meta = entry.metadata()?;
        if !meta.is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        let lower = name.to_lowercase();
        let enabled = !lower.ends_with(".disabled");
        let base = lower.trim_end_matches(".disabled");
        if !(base.ends_with(".jar") || base.ends_with(".zip") || base.ends_with(".mrpack")) {
            continue;
        }
        out.push(ContentEntry {
            file_name: name,
            size: meta.len(),
            enabled,
        });
    }
    out.sort_by_cached_key(|entry| entry.file_name.to_lowercase());
    Ok(out)
}

fn sha1_bytes(data: &[u8]) -> String {
    let mut hasher = Sha1::new();
    hasher.update(data);
    hex::encode(hasher.finalize())
}

fn sha1_file(path: &Path) -> Result<String> {
    if crate::is_reparse_or_symlink(path) { bail!("Linked content file"); }
    let mut file = std::fs::File::open(path)?;
    let mut hasher = Sha1::new();
    let mut buf = [0u8; 65536];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex::encode(hasher.finalize()))
}

// Keep the SHA and filename semantics identical for the scan command.
// Running this filesystem pass off the async executor lets UI IPC and
// unrelated downloads continue while large mod files are hashed.
fn scan_installed_hashes(instance_dir: &Path) -> Result<(HashMap<String, String>, Vec<String>, Vec<String>)> {
    let mut hash_to_file: HashMap<String, String> = HashMap::new();
    let mut existing_files: Vec<String> = Vec::new();
    let mut disabled_files = Vec::new();

    for sub in ["mods", "resourcepacks", "shaderpacks"] {
        let dir = instance_dir.join(sub);
        if !dir.exists() {
            continue;
        }
        for entry in std::fs::read_dir(&dir)? {
            let entry = entry?;
            let meta = entry.metadata()?;
            if !meta.is_file() {
                continue;
            }
            let name = entry.file_name().to_string_lossy().into_owned();
            let base = name.strip_suffix(".disabled").unwrap_or(&name).to_string();
            let lower = base.to_lowercase();
            if !(lower.ends_with(".jar") || lower.ends_with(".zip")) {
                continue;
            }
            if name.ends_with(".disabled") { disabled_files.push(base.clone()); }
            existing_files.push(base.clone());
            if let Ok(h) = sha1_file(&entry.path()) {
                hash_to_file.insert(h, base);
            }
        }
    }
    Ok((hash_to_file, existing_files, disabled_files))
}

/// Сканирует папки mods / resourcepacks / shaderpacks сборки,
/// считает SHA-1 файлов и определяет проекты через Modrinth API.
pub async fn scan_installed_content(
    client: &reqwest::Client,
    instance_dir: &Path,
) -> Result<ScanResult> {
    scan_installed_content_at(client, instance_dir, API).await
}

async fn scan_installed_content_at(
    client: &reqwest::Client,
    instance_dir: &Path,
    api: &str,
) -> Result<ScanResult> {
    let owned = instance_dir.to_owned();
    let (hash_to_file, existing_files, disabled_files) =
        tokio::task::spawn_blocking(move || scan_installed_hashes(&owned)).await??;

    let mut detected: HashMap<String, String> = HashMap::new();
    if hash_to_file.is_empty() {
        return Ok(ScanResult { detected, existing_files, disabled_files });
    }

    let hashes: Vec<String> = hash_to_file.keys().cloned().collect();
    let mut hash_to_pid: HashMap<String, String> = HashMap::new();

    for chunk in hashes.chunks(100) {
        let body = serde_json::json!({
            "hashes": chunk,
            "algorithm": "sha1"
        });
        if let Ok(resp) = client
            .post(format!("{api}/version_files"))
            .json(&body)
            .send()
            .await
        {
            if let Ok(ok_resp) = resp.error_for_status() {
                if let Ok(map) = ok_resp.json::<HashMap<String, HashVersionHit>>().await {
                    for (h, hit) in map {
                        hash_to_pid.insert(h, hit.project_id);
                    }
                }
            }
        }
    }

    let pids: Vec<String> = hash_to_pid
        .values()
        .cloned()
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();

    let mut pid_to_slug: HashMap<String, String> = HashMap::new();
    for chunk in pids.chunks(100) {
        let ids_json = serde_json::to_string(chunk)?;
        if let Ok(resp) = client
            .get(format!("{api}/projects"))
            .query(&[("ids", ids_json.as_str())])
            .send()
            .await
        {
            if let Ok(ok_resp) = resp.error_for_status() {
                if let Ok(list) = ok_resp.json::<Vec<ProjectSlugHit>>().await {
                    for p in list {
                        pid_to_slug.insert(p.id, p.slug);
                    }
                }
            }
        }
    }

    for (h, pid) in hash_to_pid {
        if let (Some(slug), Some(file)) = (pid_to_slug.get(&pid), hash_to_file.get(&h)) {
            detected.insert(slug.clone(), file.clone());
        }
    }

    Ok(ScanResult { detected, existing_files, disabled_files })
}

#[derive(Serialize, Deserialize, Clone)]
pub struct ContentUpdate {
    pub old_hash: String,
    pub folder: String,
    pub old_file: String,
    pub old_version_number: String,
    pub slug: String,
    pub title: String,
    pub new_version_id: String,
    pub new_version_number: String,
    pub version_name: String,
    pub changelog: String,
    pub date_published: String,
    pub new_file: String,
    pub url: String,
    pub sha1: String,
    pub enabled: bool,
}

#[derive(Deserialize)]
struct UpdateVersionHit {
    id: String,
    project_id: String,
    version_number: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    changelog: Option<String>,
    #[serde(default)]
    date_published: Option<String>,
    files: Vec<ModFile>,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct IncompatibleContent {
    pub folder: String,
    pub file_name: String,
    pub slug: String,
    pub title: String,
    pub current_version: String,
    pub enabled: bool,
}

#[derive(Serialize, Deserialize, Clone)]
pub struct UpdateCheckResult {
    pub updates: Vec<ContentUpdate>,
    pub incompatible: Vec<IncompatibleContent>,
}

#[derive(Deserialize)]
struct CurrentVersionMeta {
    project_id: String,
    version_number: String,
    #[serde(default)]
    game_versions: Vec<String>,
}

#[derive(Deserialize)]
struct ProjectMetaHit {
    id: String,
    slug: String,
    title: String,
}

fn update_loaders_for(folder: &str, loader: LoaderKind) -> Vec<&'static str> {
    match folder {
        "mods" => match loader {
            LoaderKind::Fabric => vec!["fabric"],
            LoaderKind::Quilt => vec!["quilt", "fabric"],
            LoaderKind::Forge | LoaderKind::ForgeOptiFine => vec!["forge"],
            LoaderKind::NeoForge => vec!["neoforge"],
            LoaderKind::Vanilla | LoaderKind::OptiFine => vec!["minecraft"],
        },
        "resourcepacks" => vec!["minecraft"],
        "shaderpacks" => vec!["iris", "optifine", "canvas", "minecraft"],
        _ => vec![],
    }
}

/// Проверяет обновления и совместимость для всех файлов в mods / resourcepacks / shaderpacks под указанную версию и загрузчик.
struct LocalContentFile {
    folder: String,
    file_name: String,
    enabled: bool,
    sha1: String,
}

fn index_folder_hashes<'a>(
    all: &'a [LocalContentFile],
    folder: &str,
) -> (Vec<&'a str>, HashMap<&'a str, Vec<&'a LocalContentFile>>) {
    let mut hashes = Vec::new();
    let mut rows = HashMap::<&str, Vec<&LocalContentFile>>::new();
    for file in all.iter().filter(|file| file.folder == folder) {
        let hash = file.sha1.as_str();
        match rows.entry(hash) {
            std::collections::hash_map::Entry::Vacant(slot) => {
                hashes.push(hash);
                slot.insert(vec![file]);
            }
            std::collections::hash_map::Entry::Occupied(mut slot) => slot.get_mut().push(file),
        }
    }
    (hashes, rows)
}

pub async fn check_content_updates(
    client: &reqwest::Client,
    instance_dir: &Path,
    version_spec: &str,
) -> Result<UpdateCheckResult> {
    check_content_updates_at(client, instance_dir, version_spec, API).await
}

async fn check_content_updates_at(
    client: &reqwest::Client,
    instance_dir: &Path,
    version_spec: &str,
    api: &str,
) -> Result<UpdateCheckResult> {
    let (game_version, loader) = parse_version_spec(version_spec)?;

    let inst_owned = instance_dir.to_path_buf();
    let all_files: Vec<LocalContentFile> = tokio::task::spawn_blocking(move || -> Result<Vec<LocalContentFile>> {
        let mut out = Vec::new();
        for sub in ["mods", "resourcepacks", "shaderpacks"] {
            let dir = inst_owned.join(sub);
            if !dir.exists() {
                continue;
            }
            for entry in std::fs::read_dir(&dir)? {
                let entry = entry?;
                let meta = entry.metadata()?;
                if !meta.is_file() {
                    continue;
                }
                let name = entry.file_name().to_string_lossy().into_owned();
                let lower = name.to_lowercase();
                let enabled = !lower.ends_with(".disabled");
                let base = lower.trim_end_matches(".disabled");
                if !(base.ends_with(".jar") || base.ends_with(".zip")) {
                    continue;
                }
                if let Ok(h) = sha1_file(&entry.path()) {
                    out.push(LocalContentFile {
                        folder: sub.to_string(),
                        file_name: name,
                        enabled,
                        sha1: h,
                    });
                }
            }
        }
        Ok(out)
    })
    .await??;

    if all_files.is_empty() {
        return Ok(UpdateCheckResult {
            updates: Vec::new(),
            incompatible: Vec::new(),
        });
    }

    let all_hashes: Vec<String> = all_files
        .iter()
        .map(|f| f.sha1.clone())
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();
    let mut current_by_hash: HashMap<String, CurrentVersionMeta> = HashMap::new();
    for chunk in all_hashes.chunks(100) {
        let body = serde_json::json!({ "hashes": chunk, "algorithm": "sha1" });
        if let Ok(resp) = client.post(format!("{api}/version_files")).json(&body).send().await {
            if let Ok(ok_resp) = resp.error_for_status() {
                if let Ok(map) = ok_resp.json::<HashMap<String, CurrentVersionMeta>>().await {
                    for (h, v) in map {
                        current_by_hash.insert(h, v);
                    }
                }
            }
        }
    }

    struct PendingUpdate {
        folder: String,
        old_file: String,
        old_hash: String,
        enabled: bool,
        project_id: String,
        new_version_id: String,
        new_version_number: String,
        version_name: String,
        changelog: String,
        date_published: String,
        new_file: String,
        url: String,
        sha1: String,
    }

    let mut pending: Vec<PendingUpdate> = Vec::new();
    let mut supported_hashes: HashSet<String> = HashSet::new();

    for sub in ["mods", "resourcepacks", "shaderpacks"] {
        let (hashes, files_by_hash) = index_folder_hashes(&all_files, sub);
        if hashes.is_empty() {
            continue;
        }
        let loaders = update_loaders_for(sub, loader);

        for chunk in hashes.chunks(100) {
            let body = serde_json::json!({
                "hashes": chunk,
                "algorithm": "sha1",
                "loaders": loaders,
                "game_versions": [game_version],
            });
            let Ok(resp) = client
                .post(format!("{api}/version_files/update"))
                .json(&body)
                .send()
                .await
            else {
                continue;
            };
            let Ok(ok_resp) = resp.error_for_status() else {
                continue;
            };
            let Ok(map) = ok_resp.json::<HashMap<String, UpdateVersionHit>>().await else {
                continue;
            };

            for (old_hash, ver) in map {
                supported_hashes.insert(old_hash.clone());
                let Some(file) = ver.files.iter().find(|f| f.primary).or_else(|| ver.files.first()) else {
                    continue;
                };
                if file.hashes.sha1 == old_hash {
                    continue;
                }
                for lf in files_by_hash.get(old_hash.as_str()).into_iter().flatten() {
                    pending.push(PendingUpdate {
                        folder: lf.folder.clone(),
                        old_file: lf.file_name.clone(),
                        old_hash: lf.sha1.clone(),
                        enabled: lf.enabled,
                        project_id: ver.project_id.clone(),
                        new_version_id: ver.id.clone(),
                        new_version_number: ver.version_number.clone(),
                        version_name: ver.name.clone(),
                        changelog: ver.changelog.clone().unwrap_or_default(),
                        date_published: ver.date_published.clone().unwrap_or_default(),
                        new_file: file.filename.clone(),
                        url: file.url.clone(),
                        sha1: file.hashes.sha1.clone(),
                    });
                }
            }
        }
    }

    struct PendingIncompat<'a> {
        file: &'a LocalContentFile,
        project_id: String,
        current_version: String,
    }
    let mut pending_incompat: Vec<PendingIncompat> = Vec::new();
    for lf in &all_files {
        if lf.folder != "mods" {
            continue;
        }
        if !supported_hashes.contains(&lf.sha1) {
            if let Some(cur) = current_by_hash.get(&lf.sha1) {
                if !cur.game_versions.iter().any(|v| v == &game_version) {
                    pending_incompat.push(PendingIncompat {
                        file: lf,
                        project_id: cur.project_id.clone(),
                        current_version: cur.version_number.clone(),
                    });
                }
            }
        }
    }

    if pending.is_empty() && pending_incompat.is_empty() {
        return Ok(UpdateCheckResult {
            updates: Vec::new(),
            incompatible: Vec::new(),
        });
    }

    let pids: Vec<String> = pending
        .iter()
        .map(|p| p.project_id.clone())
        .chain(pending_incompat.iter().map(|i| i.project_id.clone()))
        .collect::<HashSet<_>>()
        .into_iter()
        .collect();

    let mut pid_meta: HashMap<String, (String, String)> = HashMap::new();
    for chunk in pids.chunks(100) {
        let ids_json = serde_json::to_string(chunk)?;
        if let Ok(resp) = client
            .get(format!("{api}/projects"))
            .query(&[("ids", ids_json.as_str())])
            .send()
            .await
        {
            if let Ok(ok_resp) = resp.error_for_status() {
                if let Ok(list) = ok_resp.json::<Vec<ProjectMetaHit>>().await {
                    for item in list {
                        pid_meta.insert(item.id, (item.slug, item.title));
                    }
                }
            }
        }
    }

    let updates = pending
        .into_iter()
        .map(|p| {
            let (slug, title) = pid_meta
                .get(&p.project_id)
                .cloned()
                .unwrap_or_else(|| (p.project_id.clone(), p.old_file.clone()));
            let old_version_number = current_by_hash
                .get(&p.old_hash)
                .map(|m| m.version_number.clone())
                .unwrap_or_default();
            ContentUpdate {
                old_hash: p.old_hash,
                folder: p.folder,
                old_file: p.old_file,
                old_version_number,
                slug,
                title,
                new_version_id: p.new_version_id,
                new_version_number: p.new_version_number,
                version_name: p.version_name,
                changelog: p.changelog,
                date_published: p.date_published,
                new_file: p.new_file,
                url: p.url,
                sha1: p.sha1,
                enabled: p.enabled,
            }
        })
        .collect();

    let incompatible = pending_incompat
        .into_iter()
        .map(|i| {
            let (slug, title) = pid_meta
                .get(&i.project_id)
                .cloned()
                .unwrap_or_else(|| (i.project_id.clone(), i.file.file_name.clone()));
            IncompatibleContent {
                folder: i.file.folder.clone(),
                file_name: i.file.file_name.clone(),
                slug,
                title,
                current_version: i.current_version,
                enabled: i.file.enabled,
            }
        })
        .collect();

    Ok(UpdateCheckResult { updates, incompatible })
}

// Revalidate the source at commit time, after the download. Scans may be cached.
fn commit_update(dir: &Path, old: &str, new: &str, previous_hash: &str, staged: &Path) -> Result<()> {
    use std::fs;
    let previous = dir.join(old);
    let next = dir.join(new);
    for path in [&previous, &next] {
        crate::storage::local(dir, path).map_err(anyhow::Error::msg)?;
    }
    if !previous.is_file() || !sha1_file(&previous)?.eq_ignore_ascii_case(previous_hash) {
        bail!("UPDATE_CHANGED");
    }
    if old != new && next.try_exists()? {
        bail!("UPDATE_CONFLICT");
    }
    fs::rename(staged, &next)?;
    if old != new {
        if let Err(error) = fs::remove_file(&previous) {
            // Keep the original and withdraw the new file if the old one is locked.
            fs::rename(&next, staged)?;
            return Err(error.into());
        }
    }
    Ok(())
}

/// Скачивает новую версию файла и удаляет старую.
pub async fn apply_content_update(
    app: &tauri::AppHandle,
    client: &reqwest::Client,
    instance_dir: &Path,
    update: &ContentUpdate,
) -> Result<String> {
    if !matches!(update.folder.as_str(), "mods" | "resourcepacks" | "shaderpacks") {
        bail!("Недопустимая папка контента");
    }
    for name in [&update.old_file, &update.new_file] {
        if !crate::storage::valid_name(name) || name.contains('/') || name.contains('\\') || name.contains("..") {
            bail!("Недопустимое имя файла");
        }
    }

    let dir = instance_dir.join(&update.folder);
    crate::storage::local(instance_dir, &dir).map_err(anyhow::Error::msg)?;
    tokio::fs::create_dir_all(&dir).await?;

    let target_name = if update.enabled {
        update.new_file.clone()
    } else {
        format!("{}.disabled", update.new_file)
    };
    let temp = tempfile::Builder::new().prefix(".content-update-").tempdir_in(&dir)?;
    let dest = temp.path().join("download");
    let emit_key = update.old_file.clone();
    let emit_name = target_name.clone();
    catalog_file(app, client, &update.url, &dest, &update.sha1, u64::MAX, |done, total| {
        let _ = app.emit(
            "mc-mod-progress",
            serde_json::json!({ "key": emit_key, "filename": emit_name, "done": done, "total": total }),
        );
    })
    .await?;

    let old_name = update.old_file.clone();
    let hash = update.old_hash.clone();
    let name = target_name.clone();
    tokio::task::spawn_blocking(move || {
        let _keep_alive = temp;
        commit_update(&dir, &old_name, &name, &hash, &dest)
    }).await??;

    Ok(target_name)
}


#[derive(Deserialize)]
struct MrpackEnv {
    #[serde(default)]
    client: Option<String>,
}

#[derive(Deserialize)]
struct MrpackFile {
    path: String,
    hashes: ModHashes,
    #[serde(default)]
    env: Option<MrpackEnv>,
    downloads: Vec<String>,
    #[serde(rename = "fileSize", default)]
    file_size: u64,
}

#[derive(Deserialize)]
struct MrpackIndex {
    name: String,
    dependencies: HashMap<String, String>,
    files: Vec<MrpackFile>,
}

fn pack_profile(index: &MrpackIndex) -> Result<(String, String)> {
    let mc_version = index
        .dependencies
        .get("minecraft")
        .cloned()
        .context("В модпаке не указана версия Minecraft")?;

    let loader = if index.dependencies.contains_key("fabric-loader") {
        "fabric".to_string()
    } else if index.dependencies.contains_key("quilt-loader") {
        "quilt".to_string()
    } else if index.dependencies.contains_key("neoforge") {
        "neoforge".to_string()
    } else if index.dependencies.contains_key("forge") {
        "forge".to_string()
    } else {
        "vanilla".to_string()
    };

    Ok((mc_version, loader))
}

#[derive(Serialize)]
pub struct PackPreview {
    name: String,
    version: String,
    loader: String,
    files: usize,
    existing: Vec<String>,
}

pub fn preview_pack(file: &mut std::fs::File, base: &Path, id: &str) -> Result<PackPreview> {
    let dir = base.join("instances").join(id);
    crate::storage::local(base, &dir).map_err(anyhow::Error::msg)?;
    let mut archive = zip::ZipArchive::new(file)?;
    anyhow::ensure!(archive.len() <= 20000, "Too many entries");
    let index: MrpackIndex = {
        let entry = archive.by_name("modrinth.index.json")?;
        let mut bytes = vec![];
        entry.take(8_388_609).read_to_end(&mut bytes)?;
        anyhow::ensure!(bytes.len() <= 8_388_608, "Oversized pack index");
        serde_json::from_slice(&bytes)?
    };
    let (version, loader) = pack_profile(&index)?;
    anyhow::ensure!(index.files.len() <= 10000, "Too many pack downloads");
    let mut names = HashSet::new();
    let mut existing = Vec::new();
    let mut inspect = |name: &str| -> Result<()> {
        let relative = safe_rel_path(name)?;
        anyhow::ensure!(names.insert(relative.to_string_lossy().to_lowercase()), "Duplicate file");
        let target = dir.join(&relative);
        crate::storage::local(base, &target).map_err(anyhow::Error::msg)?;
        if target.try_exists()? {
            existing.push(relative.to_string_lossy().into_owned());
        }
        Ok(())
    };
    for item in &index.files {
        if item.env.as_ref().and_then(|e|e.client.as_deref()) != Some("unsupported") {
            inspect(&item.path)?;
        }
    }
    for i in 0..archive.len() {
        let entry = archive.by_index(i)?;
        if entry.is_dir() { continue; }
        let name = entry.name()?.replace('\\', "/");
        if let Some(rel) = name.strip_prefix("overrides/").or_else(|| name.strip_prefix("client-overrides/")) {
            anyhow::ensure!(entry.is_file(), "Invalid override");
            inspect(rel)?;
        }
    }
    Ok(PackPreview { name:index.name, version, loader, files:names.len(), existing })
}

#[derive(Serialize)]
pub struct ModpackInstallResult {
    pub name: String,
    pub version: String,
    pub loader: String,
    pub files_count: usize,
    pub overrides_count: usize,
    pub skipped_count: usize,
}

fn valid_sha512(value:&str)->bool{value.len()==128 && value.bytes().all(|c|c.is_ascii_hexdigit())}
fn verify_pack_sha512(path:&Path,expected:&str)->Result<()> {
    use sha2::{Digest,Sha512};
    anyhow::ensure!(valid_sha512(expected),"Missing pack file SHA-512");
    let mut hash=Sha512::new(); let mut source=std::fs::File::open(path)?;
    let mut buf=[0u8;65536]; loop{let n=source.read(&mut buf)?; if n==0{break} hash.update(&buf[..n]);}
    anyhow::ensure!(hex::encode(hash.finalize()).eq_ignore_ascii_case(expected),"Pack file SHA-512 mismatch"); Ok(())
}
fn personal_pack_config(rel:&Path)->bool{
    rel.components().next().is_some_and(|c|c.as_os_str().eq_ignore_ascii_case("config"))
        || rel.as_os_str().eq_ignore_ascii_case("options.txt")
}
fn safe_rel_path(raw: &str) -> Result<std::path::PathBuf> {
    let norm = raw.replace('\\', "/");
    if norm.len() > 512 || norm.split('/').count() > 32 || !norm.split('/').all(crate::storage::valid_name) {
        bail!("Invalid pack path: {raw}");
    }
    let top = norm.split('/').next().unwrap().to_ascii_lowercase();
    if top.starts_with('.') || matches!(top.as_str(), "saves" | "screenshots" | "backups") {
        bail!("Protected directory: {top}");
    }
    let p = Path::new(&norm);
    if p.is_absolute() {
        bail!("Недопустимый абсолютный путь в модпаке: {raw}");
    }
    let mut clean = std::path::PathBuf::new();
    for comp in p.components() {
        match comp {
            std::path::Component::Normal(c) => clean.push(c),
            std::path::Component::CurDir => {}
            _ => bail!("Небезопасный путь в модпаке: {raw}"),
        }
    }
    if clean.as_os_str().is_empty() {
        bail!("Пустой путь в модпаке");
    }
    Ok(clean)
}

// Existing settings belong to the player. Binary content must match the pack.
fn already_present(
    root: &Path, rel: &Path, expected: impl FnOnce() -> Result<(String, u64)>,
) -> Result<bool> {
    let path = root.join(rel);
    crate::storage::local(root, &path).map_err(anyhow::Error::msg)?;
    if !path.try_exists()? { return Ok(false); }
    if path.is_file() {
        if personal_pack_config(rel) { return Ok(true); }
        let (hash, size) = expected()?;
        if (size == 0 || path.metadata()?.len() == size) && sha1_file(&path)?.eq_ignore_ascii_case(&hash) {
            return Ok(true);
        }
    }
    bail!("PACK_CONFLICT: {}", rel.display());
}

// Keep the final collision guard for files created during the download.
fn merge_existing(source: &Path, target: &Path) -> Result<()> {
    use std::fs;
    if crate::is_reparse_or_symlink(source) || crate::is_reparse_or_symlink(target) {
        bail!("Linked pack path: {}", source.display());
    }
    if !source.try_exists()? { return Ok(()); }
    if source.is_dir() {
        if !target.try_exists()? {
            crate::mod_rollback::copy_mods(source, target)?;
        } else {
            for e in fs::read_dir(source)? {
                let e = e?;
                merge_existing(&e.path(), &target.join(e.file_name()))?;
            }
        }
    } else if target.try_exists()? {
        bail!("PACK_CONFLICT: {}", source.display());
    } else {
        fs::copy(source, target)?;
    }
    Ok(())
}

fn publish_pack(instance: &Path, temp: tempfile::TempDir) -> Result<()> {
    use std::fs;
    let staged = temp.path().join("new");
    if crate::is_reparse_or_symlink(instance) { bail!("Linked instance"); }
    if !instance.try_exists()? {
        fs::rename(staged, instance)?;
        return Ok(());
    }
    let backup = temp.path().join("previous");
    fs::create_dir(&backup)?;
    let mut names = Vec::new();
    for e in fs::read_dir(&staged)? {
        let e = e?;
        let name = e.file_name().into_string().map_err(|_| anyhow::anyhow!("Invalid name"))?;
        merge_existing(&instance.join(&name), &e.path())?;
        names.push(name);
    }
    let entries: Vec<_> = names.iter().map(String::as_str).collect();
    if let Err(e) = crate::live_packs::replace(instance, &staged, &backup, &entries) {
        if !fs::read_dir(&backup).is_ok_and(|mut items| items.next().is_none()) {
            let path = temp.keep();
            bail!("{e}. Recovery: {}", path.display());
        }
        return Err(e);
    }
    Ok(())
}

const PACK_MAX: usize = 256 * 1024 * 1024;
const EXPANDED_MAX: u64 = 2 * 1024 * 1024 * 1024;

pub async fn install_modpack(
    app: &tauri::AppHandle,
    client: &reqwest::Client,
    slug: &str,
    instance_dir: &Path,
    version_id: Option<&str>,
    concurrency: usize,
    task_id: Option<String>,
) -> Result<ModpackInstallResult> {
    let _ = app.emit("mc-status", "Загрузка метаданных модпака...");

    let version: ModVersion = if let Some(vid) = version_id {
        let url = format!("{API}/version/{vid}");
        client.get(&url).send().await?.error_for_status()?.json().await?
    } else {
        let url = format!("{API}/project/{slug}/version");
        let versions: Vec<ModVersion> = client
            .get(&url)
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;
        let is_supported_loader = |v: &ModVersion| {
            v.loaders.iter().any(|l| matches!(l.as_str(), "fabric" | "quilt" | "minecraft"))
        };
        let chosen = versions
            .iter()
            .position(|v| v.version_type == "release" && is_supported_loader(v))
            .or_else(|| versions.iter().position(is_supported_loader))
            .or_else(|| versions.iter().position(|v| v.version_type == "release"))
            .unwrap_or(0);
        versions
            .into_iter()
            .nth(chosen)
            .with_context(|| format!("Не найдена версия модпака '{slug}'"))?
    };

    let mrpack_file = version
        .files
        .iter()
        .find(|f| f.filename.to_lowercase().ends_with(".mrpack") && f.primary)
        .or_else(|| version.files.iter().find(|f| f.filename.to_lowercase().ends_with(".mrpack")))
        .or_else(|| version.files.iter().find(|f| f.primary))
        .or_else(|| version.files.first())
        .context("В версии модпака отсутствует .mrpack файл")?;

    let _ = app.emit("mc-status", format!("Скачивание {}...", mrpack_file.filename));
    let origin=crate::artifact_trust::Origin::Catalog;
    let pack_url=crate::artifact_trust::checked_url(&mrpack_file.url,origin)?;
    if mrpack_file.hashes.sha1.len()!=40 || !mrpack_file.hashes.sha1.bytes().all(|c|c.is_ascii_hexdigit()) {
        bail!("Missing pack digest");
    }
    let mut response = crate::artifact_trust::client(origin)?.get(pack_url).send().await?.error_for_status()?;
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await? {
        if bytes.len() + chunk.len() > PACK_MAX { bail!("Pack exceeds 256 MiB"); }
        bytes.extend_from_slice(&chunk);
    }

    {
        use sha2::{Digest,Sha512};
        anyhow::ensure!(valid_sha512(&mrpack_file.hashes.sha512)
            && hex::encode(Sha512::digest(&bytes)).eq_ignore_ascii_case(&mrpack_file.hashes.sha512),
            "Pack archive SHA-512 mismatch");
        let actual = sha1_bytes(&bytes);
        if !actual.eq_ignore_ascii_case(&mrpack_file.hashes.sha1) {
            bail!("Повреждённый .mrpack архив (не совпал SHA-1)");
        }
    }

    install_modpack_from_bytes(app, client, bytes, instance_dir, concurrency, task_id).await
}

pub async fn install_modpack_from_bytes(
    app: &tauri::AppHandle,
    client: &reqwest::Client,
    bytes: Vec<u8>,
    instance_dir: &Path,
    concurrency: usize,
    task_id: Option<String>,
) -> Result<ModpackInstallResult> {
    if bytes.len() > PACK_MAX { bail!("Pack exceeds 256 MiB"); }
    let parent = instance_dir.parent().context("Missing parent")?;
    std::fs::create_dir_all(parent)?;
    let temp = tempfile::Builder::new().prefix(".pack-").tempdir_in(parent)?;
    let stage = temp.path().join("new");
    let inst_dir_owned = stage.clone();
    let existing = instance_dir.to_owned();
    let (index, overrides_count, mut skipped_count, mut names) = tokio::task::spawn_blocking(move || -> Result<_> {
        std::fs::create_dir(&inst_dir_owned)?;
        let mut archive = zip::ZipArchive::new(Cursor::new(bytes))?;
        if archive.len() > 20000 { bail!("Too many entries"); }
        let mut names = std::collections::HashSet::new();
        let mut size = 0u64;
        let index: MrpackIndex = {
            let mut idx_file = archive
                .by_name("modrinth.index.json")
                .context("В архиве отсутствует modrinth.index.json")?;
            let mut buf = String::new();
            (&mut idx_file).take(8_388_609).read_to_string(&mut buf)?;
            if buf.len() > 8_388_608 { bail!("Oversized pack index"); }
            serde_json::from_str(&buf).context("Не удалось прочитать modrinth.index.json")?
        };

        let mut ov_count = 0usize;
        let mut skipped = 0usize;
        for i in 0..archive.len() {
            let mut entry = archive.by_index(i)?;
            let name = entry.name()?.replace('\\', "/");
            let rel_str = if let Some(rest) = name.strip_prefix("overrides/") {
                rest
            } else if let Some(rest) = name.strip_prefix("client-overrides/") {
                rest
            } else {
                continue;
            };
            if rel_str.is_empty() || entry.is_dir() {
                continue;
            }
            let rel = safe_rel_path(rel_str)?;
            if !entry.is_file() || !names.insert(rel.to_string_lossy().to_lowercase()) {
                bail!("Linked or duplicate entry: {rel_str}");
            }
            let target = inst_dir_owned.join(&rel);
            if already_present(&existing, &rel, || {
                let mut hash = Sha1::new();
                let n = std::io::copy(&mut (&mut entry).take(EXPANDED_MAX - size + 1), &mut hash)?;
                size += n;
                if n != entry.size() || size > EXPANDED_MAX { bail!("Invalid pack entry size"); }
                Ok((hex::encode(hash.finalize()), n))
            })? {
                skipped += 1;
                continue;
            }
            if let Some(parent) = target.parent() {
                std::fs::create_dir_all(parent)?;
            }
            let mut out = std::fs::File::create_new(&target)?;
            let n = std::io::copy(&mut (&mut entry).take(EXPANDED_MAX - size + 1), &mut out)?;
            size += n;
            if n != entry.size() || size > EXPANDED_MAX { bail!("Invalid pack entry size"); }
            ov_count += 1;
        }

        Ok((index, ov_count, skipped, names))
    })
    .await??;

    let (mc_version, loader) = pack_profile(&index)?;

    let mut to_download: Vec<(std::path::PathBuf, Vec<String>, String, u64, String)> = Vec::new();
    if index.files.len() > 10000 { bail!("Too many pack downloads"); }
    let mut reserved = 0u64;
    for f in &index.files {
        if let Some(env) = &f.env {
            if env.client.as_deref() == Some("unsupported") {
                continue;
            }
        }
        let rel = safe_rel_path(&f.path)?;
        if !names.insert(rel.to_string_lossy().to_lowercase()) { bail!("Duplicate file: {}", f.path); }
        if f.downloads.is_empty() || f.downloads.len()>16 || f.hashes.sha1.len()!=40
            || !f.hashes.sha1.bytes().all(|c|c.is_ascii_hexdigit()) || !valid_sha512(&f.hashes.sha512)
            || f.downloads.iter().any(|url| crate::artifact_trust::checked_url(url,crate::artifact_trust::Origin::Catalog).is_err()) {
            bail!("Missing or invalid download for {}", f.path);
        }
        let limit = if f.file_size == 0 { 512 * 1024 * 1024 } else { f.file_size };
        reserved = reserved.checked_add(limit).context("Oversized pack")?;
        if reserved > 16 * 1024 * 1024 * 1024 { bail!("Oversized pack"); }
        to_download.push((stage.join(rel), f.downloads.clone(), f.hashes.sha1.clone(), f.file_size, f.hashes.sha512.clone()));
    }

    let planned = to_download.len();
    let existing = instance_dir.to_owned();
    let to_download = tokio::task::spawn_blocking(move || -> Result<Vec<_>> {
        let mut missing = Vec::new();
        for item in to_download {
            let rel = item.0.strip_prefix(&stage)?;
            if !already_present(&existing, rel, || Ok((item.2.clone(), item.3)))? {
                missing.push(item);
            } else if !personal_pack_config(rel) {
                verify_pack_sha512(&existing.join(rel),&item.4)?;
            }
        }
        Ok(missing)
    }).await??;
    let transfer = crate::activity::PackTransfer::register(task_id.clone())?;
    let total = to_download.len();
    skipped_count += planned - total;
    let bytes_total: u64 = if to_download.iter().any(|x| x.3 == 0) { 0 } else { to_download.iter().map(|x| x.3).sum() };
    let bytes_done = Arc::new(AtomicU64::new(0));
    let done_files = Arc::new(AtomicUsize::new(0));
    let last_emit = Arc::new(Mutex::new(std::time::Instant::now()));

    let _ = app.emit(
        "mc-progress",
        serde_json::json!({ "task_id": task_id, "stage": "modpack", "done": 0, "total": total, "bytes_done": 0, "bytes_total": bytes_total }),
    );

    let sem = Arc::new(Semaphore::new(concurrency.clamp(1, 10)));
    let mut set = JoinSet::new();
    for (dest, urls, sha1, size, sha512) in to_download {
        let task_id = task_id.clone();
        let control = transfer.rx.clone();
        let client = client.clone();
        let permit = sem.clone();
        let app_h = app.clone();
        let bytes_done = bytes_done.clone();
        let done_files = done_files.clone();
        let last_emit = last_emit.clone();
        set.spawn(crate::activity::controlled(control, async move {
            let _guard = permit.acquire_owned().await.map_err(|e| anyhow::anyhow!("{e}"))?;
            if let Some(parent) = dest.parent() {
                tokio::fs::create_dir_all(parent).await?;
            }
            let mut last_err = anyhow::anyhow!("Нет ссылок для скачивания");
            for url in &urls {
                let mut prev = 0u64;
                let limit = if size == 0 { 512 * 1024 * 1024 } else { size };
                let res = catalog_file(&app_h, &client, url, &dest, &sha1, limit, |cur, _| {
                    if cur > prev {
                        let delta = cur - prev;
                        prev = cur;
                        let bd = bytes_done.fetch_add(delta, Ordering::Relaxed) + delta;
                        if let Ok(mut ts) = last_emit.try_lock() {
                            if ts.elapsed().as_millis() >= 80 {
                                *ts = std::time::Instant::now();
                                let df = done_files.load(Ordering::Relaxed);
                                let _ = app_h.emit(
                                    "mc-progress",
                                    serde_json::json!({
                                        "task_id": task_id, "stage": "modpack",
                                        "done": df,
                                        "total": total,
                                        "bytes_done": bd,
                                        "bytes_total": bytes_total,
                                    }),
                                );
                            }
                        }
                    }
                })
                .await;
                match res {
                    Ok(n) if size == 0 || size == n => {
                        let p=dest.clone(); let hash=sha512.clone();
                        return tokio::task::spawn_blocking(move||verify_pack_sha512(&p,&hash)).await?
                    },
                    Ok(_) => bail!("Pack file size mismatch"),
                    Err(e) => {
                        if prev > 0 {
                            bytes_done.fetch_sub(prev, Ordering::Relaxed);
                        }
                        last_err = e;
                    }
                }
            }
            Err(last_err)
        }));
    }

    let mut done = 0usize;
    while let Some(res) = set.join_next().await {
        if let Err(error) = res.map_err(anyhow::Error::from).and_then(|r| r) {
            set.shutdown().await;
            return Err(error);
        }
        done += 1;
        done_files.store(done, Ordering::Relaxed);
        let bd = bytes_done.load(Ordering::Relaxed);
        let _ = app.emit(
            "mc-progress",
            serde_json::json!({ "task_id": task_id, "stage": "modpack", "done": done, "total": total, "bytes_done": bd, "bytes_total": bytes_total }),
        );
        let _ = app.emit("mc-status", format!("Установка модпака: {done} / {total}"));
    }

    transfer.seal().await?;
    let _ = app.emit("mc-progress", serde_json::json!({ "task_id": task_id, "stage": "publishing", "done": 0, "total": 0 }));
    let destination = instance_dir.to_owned();
    tokio::task::spawn_blocking(move || publish_pack(&destination, temp)).await??;
    let _ = app.emit(
        "mc-progress",
        serde_json::json!({ "task_id": task_id, "stage": "done", "done": total, "total": total, "bytes_done": bytes_total, "bytes_total": bytes_total }),
    );
    let _ = app.emit("mc-status", "");

    Ok(ModpackInstallResult {
        name: index.name,
        version: mc_version,
        loader,
        files_count: total,
        overrides_count,
        skipped_count,
    })
}

#[derive(Clone)]
struct ExportEntry {relative:String,path:std::path::PathBuf,size:u64}
struct ExportScan {entry:ExportEntry,sha1:String}
const EXPORT_REFERENCE_MAX:u64=16*1024*1024*1024;
const EXPORT_INDEX_MAX:usize=8_388_608;
const EXPORT_ENTRY_MAX:usize=20_000;

fn export_entry(root:&Path,path:&Path,rel:String)->Result<ExportEntry>{
    if rel.contains('\\'){bail!("EXPORT_INVALID_SOURCE");}
    safe_rel_path(&rel).map_err(|_|anyhow::anyhow!("EXPORT_INVALID_SOURCE"))?;
    crate::storage::local(root,path).map_err(|_|anyhow::anyhow!("EXPORT_INVALID_SOURCE"))?;
    let meta=std::fs::metadata(path)?;
    if !meta.is_file(){bail!("EXPORT_INVALID_SOURCE");}
    Ok(ExportEntry{relative:rel,path:path.to_owned(),size:meta.len()})
}
fn export_config(root:&Path,dir:&Path,prefix:&str,out:&mut Vec<ExportEntry>,count:&mut usize)->Result<()> {
    crate::storage::local(root,dir).map_err(|_|anyhow::anyhow!("EXPORT_INVALID_SOURCE"))?;
    if !dir.try_exists()?{return Ok(());}
    if !dir.is_dir(){bail!("EXPORT_INVALID_SOURCE");}
    if prefix.contains('\\'){bail!("EXPORT_INVALID_SOURCE");}
    safe_rel_path(prefix).map_err(|_|anyhow::anyhow!("EXPORT_INVALID_SOURCE"))?;
    for item in std::fs::read_dir(dir)?{
        let item=item?;let path=item.path();
        if crate::is_reparse_or_symlink(&path){bail!("EXPORT_INVALID_SOURCE");}
        let name=item.file_name().into_string().map_err(|_|anyhow::anyhow!("EXPORT_INVALID_SOURCE"))?;
        let rel=format!("{prefix}/{name}");
        *count+=1;if *count>EXPORT_ENTRY_MAX{bail!("EXPORT_TOO_LARGE");}
        if path.is_dir(){export_config(root,&path,&rel,out,count)?;}
        else if path.is_file(){out.push(export_entry(root,&path,rel)?);}
    }
    Ok(())
}
fn scan_export(root:&Path)->Result<(Vec<ExportScan>,Vec<ExportEntry>)>{
    let mut scans=Vec::new();let mut overrides=Vec::new();let mut names=HashSet::new();
    let mut reference_size=0u64;let mut total_count=0usize;
    for folder in ["mods","resourcepacks","shaderpacks"]{
        let dir=root.join(folder);
        crate::storage::local(root,&dir).map_err(|_|anyhow::anyhow!("EXPORT_INVALID_SOURCE"))?;
        if !dir.try_exists()?{continue;}
        if !dir.is_dir(){bail!("EXPORT_INVALID_SOURCE");}
        for item in std::fs::read_dir(&dir)?{
            let item=item?;let path=item.path();
            if crate::is_reparse_or_symlink(&path){bail!("EXPORT_INVALID_SOURCE");}
            if !item.file_type()?.is_file(){continue;}
            let name=item.file_name().into_string().map_err(|_|anyhow::anyhow!("EXPORT_INVALID_SOURCE"))?;
            if name.to_ascii_lowercase().ends_with(".disabled"){continue;}
            if scans.len()>=10000{bail!("EXPORT_TOO_LARGE");}
            let entry=export_entry(root,&path,format!("{folder}/{name}"))?;
            if !names.insert(entry.relative.to_lowercase()){bail!("EXPORT_INVALID_SOURCE");}
            reference_size=reference_size.checked_add(entry.size).context("EXPORT_TOO_LARGE")?;
            if reference_size>EXPORT_REFERENCE_MAX{bail!("EXPORT_TOO_LARGE");}
            let mut reader=std::fs::File::open(&path)?.take(entry.size.saturating_add(1));
            let mut hash=Sha1::new();
            if std::io::copy(&mut reader,&mut hash)?!=entry.size{bail!("EXPORT_INVALID_SOURCE");}
            scans.push(ExportScan{entry,sha1:hex::encode(hash.finalize())});
            total_count+=1;
        }
    }
    export_config(root,&root.join("config"),"config",&mut overrides,&mut total_count)?;
    let opts=root.join("options.txt");
    if crate::is_reparse_or_symlink(&opts){bail!("EXPORT_INVALID_SOURCE");}
    if opts.try_exists()?{overrides.push(export_entry(root,&opts,"options.txt".into())?);}
    for entry in &overrides{if !names.insert(entry.relative.to_lowercase()){bail!("EXPORT_INVALID_SOURCE");}}
    if scans.len()+overrides.len()+1>EXPORT_ENTRY_MAX{bail!("EXPORT_TOO_LARGE");}
    scans.sort_by(|a,b|a.entry.relative.cmp(&b.entry.relative));
    overrides.sort_by(|a,b|a.relative.cmp(&b.relative));
    Ok((scans,overrides))
}

#[derive(Deserialize)]
struct ExportRemoteVersion{files:Vec<ExportRemoteFile>}
#[derive(Deserialize)]
struct ExportRemoteFile{url:String,hashes:ExportRemoteHashes}
#[derive(Deserialize)]
struct ExportRemoteHashes{sha1:String,#[serde(default)]sha512:Option<String>}
async fn export_remote_batch(client:&reqwest::Client,hashes:&[String])->Result<HashMap<String,ExportRemoteVersion>>{
    let mut response=client.post(format!("{API}/version_files"))
        .json(&serde_json::json!({"hashes":hashes,"algorithm":"sha1"}))
        .timeout(std::time::Duration::from_secs(8)).send().await?.error_for_status()?;
    let mut bytes=Vec::new();
    const LIMIT:usize=8*1024*1024;
    if response.content_length().is_some_and(|n|n>LIMIT as u64){bail!("Oversized metadata");}
    while let Some(chunk)=response.chunk().await?{
        if bytes.len().saturating_add(chunk.len())>LIMIT{bail!("Oversized metadata");}
        bytes.extend_from_slice(&chunk);
    }
    Ok(serde_json::from_slice(&bytes)?)
}
fn remote_file_valid(file:&ExportRemoteFile,sha:&str)->bool{
    file.hashes.sha1.eq_ignore_ascii_case(sha)
        && file.hashes.sha512.as_ref().is_some_and(|h|h.len()==128&&h.bytes().all(|b|b.is_ascii_hexdigit()))
        && file.url.len()<=2048&&reqwest::Url::parse(&file.url).is_ok_and(|url|url.scheme()=="https"&&url.username().is_empty()&&url.password().is_none())
}
async fn find_export_references(client:&reqwest::Client,scans:&[ExportScan])->HashMap<String,ExportRemoteFile>{
    let hashes:Vec<_>=scans.iter().map(|s|s.sha1.clone()).collect();
    let deadline=tokio::time::Instant::now()+std::time::Duration::from_secs(15);
    let mut known=HashMap::new();
    for batch in hashes.chunks(100){
        // Offline or failed lookups do not hold the user hostage for thousands
        // of requests: embed the already installed local files instead.
        let result=tokio::time::timeout_at(deadline,export_remote_batch(client,batch)).await;
        let Ok(Ok(response))=result else{break;};
        let wanted:HashSet<_>=batch.iter().map(String::as_str).collect();
        for (sha,version) in response{
            if !wanted.contains(sha.as_str()){continue;}
            if let Some(file)=version.files.into_iter().find(|f|remote_file_valid(f,&sha)){known.insert(sha,file);}
        }
    }
    known
}
pub(crate) fn checked_export_target(path:&Path)->Result<std::path::PathBuf>{
    if !path.is_absolute()||path.components().any(|c|matches!(c,std::path::Component::ParentDir))||
        path.extension().and_then(|v|v.to_str()).is_none_or(|v|!v.eq_ignore_ascii_case("mrpack"))||
        path.file_name().and_then(|v|v.to_str()).is_none_or(|v|!crate::storage::valid_name(v)){
        bail!("EXPORT_UNSAFE_TARGET");
    }
    let parent=path.parent().context("EXPORT_UNSAFE_TARGET")?;
    if !parent.is_dir()||parent.ancestors().any(crate::is_reparse_or_symlink)||crate::is_reparse_or_symlink(path){
        bail!("EXPORT_UNSAFE_TARGET");
    }
    let canonical=parent.canonicalize()?.join(path.file_name().context("EXPORT_UNSAFE_TARGET")?);
    if canonical.try_exists()?{bail!("EXPORT_TARGET_EXISTS");}
    Ok(canonical)
}

// Bounded seekable output: ZIP backpatches its headers, so a plain Take/Write
// cap isn't sufficient. No compressed output can exceed the importer limit.
struct ExportBoundedWriter<W>{inner:W,position:u64,limit:u64}
impl<W:std::io::Write+std::io::Seek> std::io::Write for ExportBoundedWriter<W>{
    fn write(&mut self,bytes:&[u8])->std::io::Result<usize>{
        if self.position.saturating_add(bytes.len() as u64)>self.limit{
            return Err(std::io::Error::other("EXPORT_TOO_LARGE"));
        }
        let n=self.inner.write(bytes)?;self.position+=n as u64;Ok(n)
    }
    fn flush(&mut self)->std::io::Result<()>{self.inner.flush()}
}
impl<W:std::io::Write+std::io::Seek> std::io::Seek for ExportBoundedWriter<W>{
    fn seek(&mut self,from:std::io::SeekFrom)->std::io::Result<u64>{
        let p=self.inner.seek(from)?;
        if p>self.limit{return Err(std::io::Error::other("EXPORT_TOO_LARGE"));}
        self.position=p;Ok(p)
    }
}
fn write_export_archive(root:&Path,destination:&Path,index:&[u8],overrides:&[ExportEntry],archive_limit:u64)->Result<u64>{
    use std::io::Write;
    use zip::write::SimpleFileOptions;
    if index.len()>EXPORT_INDEX_MAX||overrides.len()+1>EXPORT_ENTRY_MAX{bail!("EXPORT_TOO_LARGE");}
    let expanded=overrides.iter().try_fold(0u64,|sum,e|sum.checked_add(e.size)).context("EXPORT_TOO_LARGE")?;
    if expanded>EXPANDED_MAX{bail!("EXPORT_TOO_LARGE");}
    let target=checked_export_target(destination)?;
    let parent=target.parent().context("EXPORT_UNSAFE_TARGET")?;
    let staged=tempfile::NamedTempFile::new_in(parent)?;
    let output=ExportBoundedWriter{inner:staged.reopen()?,position:0,limit:archive_limit};
    let mut zip=zip::ZipWriter::new(output);
    let options=SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    zip.start_file("modrinth.index.json",options)?;
    zip.write_all(index)?;
    for item in overrides {
        crate::storage::local(root,&item.path).map_err(|_|anyhow::anyhow!("EXPORT_INVALID_SOURCE"))?;
        if std::fs::metadata(&item.path)?.len()!=item.size{bail!("EXPORT_INVALID_SOURCE");}
        zip.start_file(format!("overrides/{}",item.relative),options)?;
        let mut input=std::fs::File::open(&item.path)?.take(item.size.saturating_add(1));
        if std::io::copy(&mut input,&mut zip)?!=item.size{bail!("EXPORT_INVALID_SOURCE");}
    }
    let output=zip.finish()?;output.inner.sync_all()?;drop(output);
    let length=staged.as_file().metadata()?.len();
    if length>archive_limit{bail!("EXPORT_TOO_LARGE");}
    // Check an externally changed parent/target again and never replace a file.
    if checked_export_target(destination)?!=target{bail!("EXPORT_UNSAFE_TARGET");}
    staged.persist_noclobber(&target).map_err(|e|if e.error.kind()==std::io::ErrorKind::AlreadyExists{anyhow::anyhow!("EXPORT_TARGET_EXISTS")}else{e.error.into()})?;
    Ok(length)
}

pub async fn export_mrpack(
    client:&reqwest::Client,base:&Path,instance_dir:&Path,name:&str,mc_version:&str,loader:&str,
    destination:std::path::PathBuf,guard:(std::fs::File,std::fs::File),permit:tokio::sync::OwnedSemaphorePermit
)->Result<u64>{
    let (version,dependency)=crate::versions::resolve_export_version(client,base,mc_version,loader).await?;
    let root=instance_dir.to_owned();let source=root.clone();
    let (scans,mut overrides)=tokio::task::spawn_blocking(move||scan_export(&source)).await??;
    let known=find_export_references(client,&scans).await;
    let mut index_files=Vec::new();let mut reference_size=0u64;
    for scanned in scans {
        let item=scanned.entry;
        if let Some(file)=known.get(&scanned.sha1).filter(|_|item.size>0){
            reference_size=reference_size.checked_add(item.size).context("EXPORT_TOO_LARGE")?;
            if reference_size>EXPORT_REFERENCE_MAX{bail!("EXPORT_TOO_LARGE");}
            index_files.push(serde_json::json!({
                "path":item.relative,"hashes":{"sha1":scanned.sha1,"sha512":file.hashes.sha512},
                "env":{"client":"required","server":"required"},"downloads":[file.url],"fileSize":item.size
            }));
        }else{overrides.push(item);}
    }
    let mut deps=serde_json::Map::new();
    deps.insert("minecraft".into(),serde_json::Value::String(version));
    if let Some((key,value))=dependency{deps.insert(key.into(),serde_json::Value::String(value));}
    let index=serde_json::to_vec_pretty(&serde_json::json!({"formatVersion":1,"game":"minecraft","versionId":"1.0.0","name":name,"files":index_files,"dependencies":deps}))?;
    // Only the small JSON index is in memory. Compression and all file writes
    // are blocking-worker work, while locks/permit survive a dropped IPC future.
    tokio::task::spawn_blocking(move||{
        let _lease=(guard,permit);
        write_export_archive(&root,&destination,&index,&overrides,PACK_MAX as u64)
    }).await?
}

#[cfg(test)]
mod export_stream_tests{
    use super::*;
    #[test]
    fn native_export_streams_atomic_archive_and_never_clobbers(){
        let root=tempfile::tempdir().unwrap();
        let data=root.path().join("config.txt");std::fs::write(&data,b"local configuration").unwrap();
        assert!(export_entry(root.path(),&data,"config/../outside.txt".into()).is_err());
        assert!(export_entry(root.path(),&data,"config/odd\\name.txt".into()).is_err());
        let entry=export_entry(root.path(),&data,"config/local.txt".into()).unwrap();
        let target=root.path().join("test.mrpack");
        let index=br#"{"formatVersion":1,"game":"minecraft","files":[],"dependencies":{"minecraft":"1.21.1"}}"#;
        assert!(write_export_archive(root.path(),&target,index,std::slice::from_ref(&entry),32).is_err());
        assert!(!target.exists());
        let size=write_export_archive(root.path(),&target,index,std::slice::from_ref(&entry),1024*1024).unwrap();
        assert_eq!(size,std::fs::metadata(&target).unwrap().len());
        let mut zip=zip::ZipArchive::new(std::fs::File::open(&target).unwrap()).unwrap();
        let mut content=Vec::new();zip.by_name("overrides/config/local.txt").unwrap().read_to_end(&mut content).unwrap();
        assert_eq!(content,b"local configuration");
        drop(zip);
        let before=std::fs::read(&target).unwrap();
        assert!(write_export_archive(root.path(),&target,index,&[],1024*1024).is_err());
        assert_eq!(std::fs::read(&target).unwrap(),before);
        assert!(checked_export_target(&root.path().join("wrong.txt")).is_err());
    }
}

#[derive(Serialize)]
pub struct MissingDep {
    pub project_id: String,
    pub slug: String,
    pub title: String,
    pub icon_url: Option<String>,
    pub required_by: Vec<String>,
}

fn active_mod_hashes(mods_dir: &Path) -> Result<Vec<String>> {
    if !mods_dir.is_dir() {
        return Ok(Vec::new());
    }
    let mut hashes = Vec::new();
    let mut seen = HashSet::new();
    for entry in std::fs::read_dir(mods_dir)? {
        let entry = entry?;
        let meta = entry.metadata()?;
        if !meta.is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.ends_with(".disabled") || !name.to_lowercase().ends_with(".jar") {
            continue;
        }
        if let Ok(h) = sha1_file(&entry.path()) {
            if seen.insert(h.clone()) {
                hashes.push(h);
            }
        }
    }
    Ok(hashes)
}

pub async fn check_missing_deps(
    client: &reqwest::Client,
    instance_dir: &Path,
    version_spec: Option<&str>,
) -> Result<Vec<MissingDep>> {
    let mods_dir = instance_dir.join("mods");
    let hashes = tokio::task::spawn_blocking(move || active_mod_hashes(&mods_dir)).await??;
    if hashes.is_empty() {
        return Ok(Vec::new());
    }

    #[derive(Deserialize)]
    struct VerInfo {
        project_id: String,
        #[serde(default)]
        dependencies: Vec<Dependency>,
    }

    let mut installed_pids: HashSet<String> = HashSet::new();
    let mut initial_edges: Vec<(String, Dependency)> = Vec::new();

    for chunk in hashes.chunks(100) {
        let body = serde_json::json!({ "hashes": chunk, "algorithm": "sha1" });
        let Ok(resp) = client.post(format!("{API}/version_files")).json(&body).send().await else {
            continue;
        };
        let Ok(ok) = resp.error_for_status() else { continue; };
        let Ok(map) = ok.json::<HashMap<String, VerInfo>>().await else { continue; };
        for (_h, v) in map {
            installed_pids.insert(v.project_id.clone());
            for d in v.dependencies {
                if d.dependency_type == "required" {
                    initial_edges.push((v.project_id.clone(), d));
                }
            }
        }
    }

    let parsed_spec = version_spec.and_then(|s| parse_version_spec(s).ok());
    let mut req_by_pids: HashMap<String, Vec<String>> = HashMap::new();
    let mut expanded_pids: HashSet<String> = installed_pids.clone();
    let mut queue: VecDeque<String> = VecDeque::new();

    let target_loader = parsed_spec.map(|(_, l)| l).unwrap_or(LoaderKind::Vanilla);
    for (parent_pid, dep) in initial_edges {
        if let Some(raw_pid) = resolve_dep_project_id(client, &dep).await {
            let dep_pid = normalize_project_for_loader(&raw_pid, target_loader).to_string();
            if !installed_pids.contains(&dep_pid) {
                let list = req_by_pids.entry(dep_pid.clone()).or_default();
                if !list.contains(&parent_pid) {
                    list.push(parent_pid);
                }
                if expanded_pids.insert(dep_pid.clone()) {
                    queue.push_back(dep_pid);
                }
            }
        }
    }

    // Транзитивный обход (BFS) недостающих зависимостей, чтобы сразу показать ВСЕ зависимости
    let mut steps = 0usize;
    while let Some(pid) = queue.pop_front() {
        if steps >= 60 {
            break;
        }
        steps += 1;

        let ver_res = match parsed_spec {
            Some((gv, loader)) => {
                resolve_best_version(client, &pid, gv, loader, true, false, true).await
            }
            None => {
                resolve_best_version(client, &pid, "", LoaderKind::Vanilla, false, true, true).await
            }
        };

        if let Ok(ver) = ver_res {
            for d in &ver.dependencies {
                if d.dependency_type == "required" {
                    if let Some(raw_sub) = resolve_dep_project_id(client, d).await {
                        let sub_pid = normalize_project_for_loader(&raw_sub, target_loader).to_string();
                        if !installed_pids.contains(&sub_pid) {
                            let list = req_by_pids.entry(sub_pid.clone()).or_default();
                            if !list.contains(&pid) {
                                list.push(pid.clone());
                            }
                            if expanded_pids.insert(sub_pid.clone()) {
                                queue.push_back(sub_pid);
                            }
                        }
                    }
                }
            }
        }
    }

    let missing_ids: Vec<String> = req_by_pids.keys().cloned().collect();
    if missing_ids.is_empty() {
        return Ok(Vec::new());
    }

    let mut all_meta_ids: HashSet<String> = missing_ids.iter().cloned().collect();
    for parents in req_by_pids.values() {
        for p in parents {
            all_meta_ids.insert(p.clone());
        }
    }
    let all_meta_vec: Vec<String> = all_meta_ids.into_iter().collect();

    #[derive(Deserialize)]
    struct ProjBrief {
        id: String,
        slug: String,
        title: String,
        #[serde(default)]
        icon_url: Option<String>,
    }

    let mut proj_map: HashMap<String, ProjBrief> = HashMap::new();
    for chunk in all_meta_vec.chunks(100) {
        let ids_param = serde_json::to_string(&chunk)?;
        if let Ok(resp) = client
            .get(format!("{API}/projects"))
            .query(&[("ids", ids_param)])
            .send()
            .await
        {
            if let Ok(ok) = resp.error_for_status() {
                if let Ok(projs) = ok.json::<Vec<ProjBrief>>().await {
                    for p in projs {
                        proj_map.insert(p.id.clone(), p);
                    }
                }
            }
        }
    }

    let mut result = Vec::new();
    for mid in missing_ids {
        if let Some(p) = proj_map.get(&mid) {
            let required_by = req_by_pids
                .get(&mid)
                .map(|parents| {
                    parents
                        .iter()
                        .filter_map(|pid| proj_map.get(pid).map(|pp| pp.title.clone()))
                        .collect()
                })
                .unwrap_or_default();
            result.push(MissingDep {
                project_id: p.id.clone(),
                slug: p.slug.clone(),
                title: p.title.clone(),
                icon_url: p.icon_url.clone(),
                required_by,
            });
        }
    }
    result.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
    Ok(result)
}

#[cfg(test)]
mod pack_tests {
    use super::*;
    use std::fs;
    #[test]
    fn cached_update_rechecks_source_and_preserves_a_conflicting_destination() {
        let d = tempfile::tempdir().unwrap();
        let dir = d.path();
        let staged = dir.join("download");
        let previous = dir.join("one.jar");
        let target = dir.join("two.jar");
        fs::write(&previous, "old").unwrap();
        let hash = sha1_file(&previous).unwrap();
        fs::write(&target, "local").unwrap();
        fs::write(&staged, "new").unwrap();
        assert!(commit_update(dir, "one.jar", "two.jar", &hash, &staged).is_err());
        assert_eq!(fs::read_to_string(&target).unwrap(), "local");
        fs::write(&previous, "edited").unwrap();
        assert!(commit_update(dir, "one.jar", "one.jar", &hash, &staged).is_err());
        assert_eq!(fs::read_to_string(&previous).unwrap(), "edited");
        let updated = sha1_file(&previous).unwrap();
        commit_update(dir, "one.jar", "one.jar", &updated, &staged).unwrap();
        assert_eq!(fs::read_to_string(&previous).unwrap(), "new");
        fs::write(&staged, "next").unwrap();
        commit_update(dir, "one.jar", "three.jar", &sha1_file(&previous).unwrap(), &staged).unwrap();
        assert!(!previous.exists());
        assert_eq!(fs::read_to_string(dir.join("three.jar")).unwrap(), "next");
    }
    #[test]
    fn rejects_aliases_and_protected_paths() {
        for p in ["a/../x", "C:\\a", "sAvEs/level.dat", "mods/con.jar", "mods/a. ", "a:b", ".mods-rollback/x"] {
            assert!(safe_rel_path(p).is_err(), "{p}");
        }
        assert!(safe_rel_path("mods/test.jar").is_ok());
    }
    #[test]
    fn pack_skips_settings_and_matching_files_only() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        fs::create_dir_all(root.join("config/crash_assistant")).unwrap();
        let config = Path::new("config/crash_assistant/config.toml");
        fs::write(root.join(config), "custom").unwrap();
        assert!(already_present(root, config, || panic!("must not read the override")).unwrap());
        let jar = Path::new("a.jar");
        assert!(!already_present(root, jar, || panic!("missing file")).unwrap());
        fs::write(root.join(jar), "abc").unwrap();
        let sha = sha1_file(&root.join(jar)).unwrap();
        assert!(already_present(root, jar, || Ok((sha, 3))).unwrap());
        assert!(already_present(root, jar, || Ok(("different".into(), 3))).is_err());
        assert_eq!(fs::read_to_string(root.join(config)).unwrap(), "custom");
    }
    #[test]
    fn pack_conflict_is_non_destructive() {
        let d = tempfile::tempdir().unwrap();
        let base = d.path().join("instance");
        fs::create_dir_all(base.join("config")).unwrap();
        fs::write(base.join("config/game"), "old").unwrap();
        let stage = tempfile::tempdir_in(d.path()).unwrap();
        fs::create_dir_all(stage.path().join("new/config")).unwrap();
        fs::write(stage.path().join("new/config/game"), "new").unwrap();
        assert!(publish_pack(&base, stage).is_err());
        assert_eq!(fs::read_to_string(base.join("config/game")).unwrap(), "old");
    }
    #[test]
    fn interrupted_swap_restores_old_folders() {
        let d = tempfile::tempdir().unwrap();
        let root = d.path();
        for folder in ["old/mods", "new/mods", "backup"] { fs::create_dir_all(root.join(folder)).unwrap(); }
        fs::write(root.join("old/mods/user.jar"), "old").unwrap();
        assert!(crate::live_packs::replace(&root.join("old"), &root.join("new"), &root.join("backup"), &["mods", "missing"]).is_err());
        assert!(root.join("old/mods/user.jar").exists());
    }
}

#[cfg(test)]
mod search_media_tests {
    use super::*;
    #[test]
    fn search_media_survives_without_requiring_new_fields() {
        let response = serde_json::json!({"hits":[
            {"slug":"with-media","title":"With","description":"","icon_url":"https://cdn.modrinth.com/icon.png",
             "featured_gallery":"https://cdn.modrinth.com/featured.png",
             "gallery":["https://cdn.modrinth.com/gallery.png"]},
            {"slug":"old-hit","title":"Old","description":"","icon_url":null},
            {"slug":"null-hit","title":"Null","description":"","featured_gallery":null,"gallery":null}
        ],"total_hits":3});
        let parsed: SearchResponse = serde_json::from_value(response).unwrap();
        let exported = serde_json::to_value(parsed).unwrap();
        assert_eq!(exported["hits"][0]["featured_gallery"], "https://cdn.modrinth.com/featured.png");
        assert_eq!(exported["hits"][0]["gallery"][0], "https://cdn.modrinth.com/gallery.png");
        assert!(exported["hits"][1]["featured_gallery"].is_null());
        assert!(exported["hits"][2]["gallery"].is_null());
    }
}

#[cfg(test)]
mod optimization_tests {
    use super::*;
    use std::{fs, time::Instant};
    use tokio::{io::{AsyncReadExt,AsyncWriteExt}, net::TcpListener};

    // The production scan and update functions accept their official API
    // endpoint through private helpers. Use a disposable loopback response
    // instead, counting actual unique hashes sent and the returned local rows.
    #[tokio::test]
    async fn optimization_catalog_batches_unique_hashes_without_losing_aliases() {
        let temp=tempfile::tempdir().unwrap();
        let mods=temp.path().join("mods");
        fs::create_dir(&mods).unwrap();
        let payload=b"fixture installed mod";
        let old_hash=sha1_bytes(payload);
        let new_hash=sha1_bytes(b"fixture update release");
        const FILES:usize=221;
        for i in 0..FILES {
            let suffix=if i%2==0{".jar"}else{".jar.disabled"};
            fs::write(mods.join(format!("fixture-{i:03}{suffix}")),payload).unwrap();
        }
        fs::write(mods.join("ignored.txt"),b"ignored").unwrap();
        let listener=TcpListener::bind("127.0.0.1:0").await.unwrap();
        let api=format!("http://{}",listener.local_addr().unwrap());
        let update_requests=Arc::new(AtomicUsize::new(0));
        let update_keys=Arc::new(AtomicUsize::new(0));
        let server_requests=update_requests.clone();
        let server_keys=update_keys.clone();
        let (old,new)=(old_hash.clone(),new_hash.clone());
        let server=tokio::spawn(async move {
            while let Ok((mut socket,_))=listener.accept().await {
                let (old,new,requests,keys)=(old.clone(),new.clone(),server_requests.clone(),server_keys.clone());
                tokio::spawn(async move {
                    let mut request=Vec::<u8>::new();
                    let mut buf=[0u8;4096];
                    let (header_end,content_len)=loop {
                        if let Some(at)=request.windows(4).position(|w|w==b"\r\n\r\n") {
                            let len=String::from_utf8_lossy(&request[..at]).lines().find_map(|line|{
                                let (key,value)=line.split_once(':')?;
                                if key.eq_ignore_ascii_case("content-length"){value.trim().parse::<usize>().ok()}else{None}
                            }).unwrap_or(0);
                            break (at+4,len);
                        }
                        let n=socket.read(&mut buf).await.unwrap_or(0);
                        if n==0||request.len()+n>1024*1024{return;}request.extend_from_slice(&buf[..n]);
                    };
                    while request.len()<header_end+content_len{
                        let n=socket.read(&mut buf).await.unwrap_or(0);
                        if n==0{return;}request.extend_from_slice(&buf[..n]);
                    }
                    let target=String::from_utf8_lossy(&request[..header_end]).split_whitespace().nth(1).unwrap_or("").to_owned();
                    let mut status="200 OK";
                    let response=if target=="/version_files/update" {
                        let body:serde_json::Value=serde_json::from_slice(&request[header_end..header_end+content_len]).unwrap();
                        let count=body["hashes"].as_array().unwrap().len();
                        requests.fetch_add(1,Ordering::Relaxed);keys.fetch_add(count,Ordering::Relaxed);
                        // Preserve original Modrinth loader/game-version request contract.
                        assert_eq!(body["algorithm"],"sha1");
                        assert!(body["loaders"].as_array().unwrap().iter().any(|v|v=="fabric"));
                        assert_eq!(body["game_versions"][0],"1.21.4");
                        serde_json::json!({(old):{"id":"fixture-version","project_id":"fixture-id","version_number":"2","name":"Update","files":[{"url":"https://example.invalid/update.jar","filename":"update.jar","primary":true,"hashes":{"sha1":new}}]}})
                    }else if target=="/version_files" {
                        serde_json::json!({(old):{"project_id":"fixture-id","version_number":"1","game_versions":["1.21.4"]}})
                    }else if target.starts_with("/projects?") {
                        serde_json::json!([{"id":"fixture-id","slug":"fixture-slug","title":"Fixture"}])
                    }else{
                        status="404 Not Found";serde_json::Value::Null
                    }.to_string();
                    let header=format!("HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",response.len());
                    let _=socket.write_all(header.as_bytes()).await;
                    let _=socket.write_all(response.as_bytes()).await;
                });
            }
        });
        let client=reqwest::Client::builder().no_proxy().build().unwrap();
        let scan=scan_installed_content_at(&client,temp.path(),&api).await.unwrap();
        assert_eq!(scan.existing_files.len(),FILES);
        assert!(scan.detected.contains_key("fixture-slug"));
        let start=Instant::now();
        let updated=check_content_updates_at(&client,temp.path(),"1.21.4-fabric",&api).await.unwrap();
        let elapsed=start.elapsed();
        assert!(updated.incompatible.is_empty());
        assert_eq!(updated.updates.len(),FILES,"every local enabled/disabled alias once");
        assert_eq!(updated.updates.iter().filter(|u|u.enabled).count(),(FILES+1)/2);
        assert!(updated.updates.iter().all(|u|u.old_hash==old_hash&&u.sha1==new_hash&&u.slug=="fixture-slug"&&u.old_version_number=="1"));
        assert_eq!(updated.updates.iter().map(|u|&u.old_file).collect::<HashSet<_>>().len(),FILES);
        let old_chunks=FILES.div_ceil(100);
        assert_eq!(update_requests.load(Ordering::Relaxed),1);
        assert_eq!(update_keys.load(Ordering::Relaxed),1);
        assert_eq!(active_mod_hashes(&mods).unwrap(),vec![old_hash]);
        let listed=list_content(&mods).unwrap();
        assert_eq!(listed.len(),FILES);
        assert!(listed.windows(2).all(|pair|pair[0].file_name.to_lowercase()<=pair[1].file_name.to_lowercase()));
        println!("catalog aliases: {old_chunks}→1 update requests, {FILES}→1 SHA keys, {FILES} distinct real local rows; optimized loopback update {:?}",elapsed);
        server.abort();
    }

    #[test]
    fn optimization_catalog_hash_matching_bench() {
        // Old implementation: one linear group scan per remote hash.
        // New index: once per local file, then direct lookups for the same
        // hashes. All aliases, including disabled, must still be represented.
        let files=(0..4000).map(|i|LocalContentFile {
            folder:"mods".to_owned(), file_name:format!("file-{i}.jar"),
            enabled:i%2==0,sha1:format!("{:040x}",i/2),
        }).collect::<Vec<_>>();
        let query=(0..2000).map(|i|format!("{i:040x}")).collect::<Vec<_>>();
        let start=Instant::now();
        let before:usize=query.iter().map(|hash|files.iter().filter(|f|f.sha1==*hash).count()).sum();
        let old=start.elapsed();
        let start=Instant::now();
        let (hashes,index)=index_folder_hashes(&files,"mods");
        let after:usize=query.iter().map(|hash|index.get(hash.as_str()).map_or(0,Vec::len)).sum();
        let new=start.elapsed();
        assert_eq!(before,after);assert_eq!(after,files.len());assert_eq!(hashes.len(),query.len());
        println!("catalog matching 8,000,000 string comparisons→4,000 inserts + 2,000 lookups: {:?}→{:?}",old,new);
    }

    #[tokio::test(flavor="current_thread")]
    async fn optimization_hash_scan_keeps_async_executor_responsive() {
        let root=tempfile::tempdir().unwrap();
        let mods=root.path().join("mods");fs::create_dir(&mods).unwrap();
        for i in 0..24u8 {
            fs::write(mods.join(format!("file-{i}.jar")),vec![i;1024*1024]).unwrap();
        }
        let ticks=Arc::new(AtomicUsize::new(0));let running=ticks.clone();
        let ticker=tokio::spawn(async move {loop{
            tokio::task::yield_now().await;
            running.fetch_add(1,Ordering::Relaxed);
        }});
        tokio::task::yield_now().await;
        let start=Instant::now();
        let before_tick=ticks.load(Ordering::Relaxed);
        let before=scan_installed_hashes(root.path()).unwrap();
        let old=start.elapsed();
        let blocked=ticks.load(Ordering::Relaxed)-before_tick;
        let start=Instant::now();
        let before_tick=ticks.load(Ordering::Relaxed);
        let owned=root.path().to_owned();
        let after=tokio::task::spawn_blocking(move||scan_installed_hashes(&owned)).await.unwrap().unwrap();
        let new=start.elapsed();
        let responsive=ticks.load(Ordering::Relaxed)-before_tick;
        ticker.abort();
        assert_eq!(before.0,after.0);
        let mut a=before.1;let mut b=after.1;a.sort();b.sort();assert_eq!(a,b);
        assert_eq!(blocked,0,"old synchronous scan starves its runtime worker");
        assert!(responsive>0,"new local scan lets other async IPC/network work run");
        println!("24MiB warm fixture SHA scanning: {:?}→{:?} elapsed, async executor scheduling ticks while hashing {blocked}→{responsive}",old,new);
    }
}

#[cfg(test)]
mod pack_digest_tests{
    use super::*;
    #[test] fn manifest_requires_and_verifies_second_digest_before_publishing(){
        use sha2::{Digest,Sha512};
        let d=tempfile::tempdir().unwrap();let f=d.path().join("sample.jar");
        std::fs::write(&f,b"fixture-only").unwrap();
        let wanted=hex::encode(Sha512::digest(b"fixture-only"));
        assert!(verify_pack_sha512(&f,&wanted).is_ok());
        assert!(verify_pack_sha512(&f,"").is_err());
        assert!(verify_pack_sha512(&f,&"a".repeat(128)).is_err());
        assert!(personal_pack_config(Path::new("config/custom.cfg")));
        assert!(!personal_pack_config(Path::new("mods/sample.jar")));
    }
}
