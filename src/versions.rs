use anyhow::{bail, Context, Result};
use serde::Deserialize;
use sha1::{Digest, Sha1};
use std::{
    collections::{HashMap, HashSet},
    path::{Path, PathBuf},
    sync::Arc,
    time::Duration,
};
use tokio::task::JoinSet;

pub type LogFn = Arc<dyn Fn(String) + Send + Sync>;
/// (stage, done, total)
pub type ProgressFn = Arc<dyn Fn(&str, usize, usize) + Send + Sync>;

const MANIFEST_URL: &str = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum LoaderKind {
    Vanilla,
    Fabric,
    Quilt,
    Forge,
    NeoForge,
    OptiFine,
    ForgeOptiFine,
}

pub struct PreparedVersion {
    pub minecraft_version: String,
    pub id: String,
    pub main_class: String,
    pub asset_index_id: String,
    pub classpath: Vec<PathBuf>,
    pub natives_dir: PathBuf,
    pub assets_dir: PathBuf,
    pub libraries_dir: PathBuf,
    pub game_dir: PathBuf,
    pub jvm_templates: Vec<String>,
    pub game_templates: Vec<String>,
    pub java_component: String,
    pub game_assets_dir: PathBuf,
}

#[derive(Deserialize)]
struct VersionManifest {
    latest: LatestVersions,
    versions: Vec<VersionEntry>,
}

#[derive(Deserialize)]
struct LatestVersions {
    release: String,
}

#[derive(Deserialize)]
struct VersionEntry {
    id: String,
    url: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct VersionDetails {
    id: String,
    main_class: String,
    asset_index: AssetIndexInfo,
    downloads: VersionDownloads,
    libraries: Vec<Library>,
    arguments: Option<Arguments>,
    minecraft_arguments: Option<String>,
    java_version: Option<JavaVersionInfo>,
}

#[derive(Deserialize)]
struct JavaVersionInfo {
    component: String,
}

#[derive(Deserialize)]
struct AssetIndexInfo {
    id: String,
    sha1: String,
    url: String,
}

#[derive(Deserialize)]
struct VersionDownloads {
    client: DownloadArtifact,
}

#[derive(Deserialize)]
struct DownloadArtifact {
    path: Option<String>,
    sha1: String,
    url: String,
}

#[derive(Deserialize)]
struct Library {
    name: String,
    downloads: Option<LibraryDownloads>,
    natives: Option<HashMap<String, String>>,
    rules: Option<Vec<Rule>>,
}

#[derive(Deserialize)]
struct LibraryDownloads {
    artifact: Option<DownloadArtifact>,
    classifiers: Option<HashMap<String, DownloadArtifact>>,
}

#[derive(Deserialize)]
struct Rule {
    action: String,
    os: Option<OsRule>,
    features: Option<HashMap<String, bool>>,
}

#[derive(Deserialize)]
struct OsRule {
    name: Option<String>,
    arch: Option<String>,
}

#[derive(Deserialize)]
struct Arguments {
    game: Option<Vec<ArgumentValue>>,
    jvm: Option<Vec<ArgumentValue>>,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum ArgumentValue {
    Simple(String),
    Complex {
        rules: Vec<Rule>,
        value: StringOrVec,
    },
}

#[derive(Deserialize)]
#[serde(untagged)]
enum StringOrVec {
    Single(String),
    Many(Vec<String>),
}

#[derive(Deserialize)]
struct AssetIndex {
    objects: HashMap<String, AssetObject>,
    #[serde(default)]
    r#virtual: bool,
    #[serde(default)]
    map_to_resources: bool,
}

#[derive(Deserialize)]
struct FullEntry {
    id: String,
    #[serde(rename = "type")]
    kind: String,
}

#[derive(Deserialize)]
struct FullManifest {
    versions: Vec<FullEntry>,
}

#[derive(serde::Serialize)]
pub struct McVersion {
    pub id: String,
    pub kind: String,
}

#[derive(Deserialize)]
struct MetaGame {
    version: String,
}

/// Все версии Minecraft из манифеста Mojang (новые первыми).
/// Для Fabric/Quilt оставляет только те, для которых загрузчик существует.
pub async fn list_versions(client: &reqwest::Client, loader: &str) -> Result<Vec<McVersion>> {
    let manifest: FullManifest = client
        .get(MANIFEST_URL)
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;

    let allowed: Option<HashSet<String>> = match loader {
        "fabric" | "quilt" => {
            let url = if loader == "fabric" {
                "https://meta.fabricmc.net/v2/versions/game"
            } else {
                "https://meta.quiltmc.org/v3/versions/game"
            };
            let games: Vec<MetaGame> = client
                .get(url)
                .send()
                .await?
                .error_for_status()?
                .json()
                .await?;
            Some(games.into_iter().map(|g| g.version).collect())
        }
        "forge" => {
            #[derive(Deserialize)]
            struct ForgePromos {
                promos: HashMap<String, String>,
            }
            if let Ok(resp) = client
                .get("https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json")
                .send()
                .await
            {
                if let Ok(fp) = resp.json::<ForgePromos>().await {
                    let set: HashSet<String> = fp
                        .promos
                        .keys()
                        .filter_map(|k| {
                            k.strip_suffix("-recommended")
                                .or_else(|| k.strip_suffix("-latest"))
                                .map(String::from)
                        })
                        .collect();
                    Some(set)
                } else {
                    None
                }
            } else {
                None
            }
        }
        "neoforge" => {
            #[derive(Deserialize)]
            struct NfVersions {
                versions: Vec<String>,
            }
            if let Ok(resp) = client
                .get("https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge")
                .send()
                .await
            {
                if let Ok(nf) = resp.json::<NfVersions>().await {
                    let prefixes: HashSet<String> = nf
                        .versions
                        .iter()
                        .filter_map(|v| {
                            let mut parts = v.split('.');
                            let a = parts.next()?;
                            let b = parts.next()?;
                            Some(format!("{a}.{b}"))
                        })
                        .collect();
                    let set: HashSet<String> = manifest
                        .versions
                        .iter()
                        .filter(|v| {
                            if let Some(p) = neoforge_prefix_for_mc(&v.id) {
                                prefixes.contains(&p)
                            } else {
                                false
                            }
                        })
                        .map(|v| v.id.clone())
                        .collect();
                    Some(set)
                } else {
                    None
                }
            } else {
                None
            }
        }
        "optifine" => {
            if let Ok(list) = fetch_optifine_list(client).await {
                Some(list.into_iter().map(|x| x.mcversion).collect())
            } else {
                None
            }
        }
        "forgeoptifine" => {
            #[derive(Deserialize)]
            struct ForgePromos {
                promos: HashMap<String, String>,
            }
            let of_set: Option<HashSet<String>> = fetch_optifine_list(client)
                .await
                .ok()
                .map(|l| l.into_iter().map(|x| x.mcversion).collect());
            let fg_set: Option<HashSet<String>> = match client
                .get("https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json")
                .send()
                .await
            {
                Ok(resp) => resp.json::<ForgePromos>().await.ok().map(|fp| {
                    fp.promos
                        .keys()
                        .filter_map(|k| {
                            k.strip_suffix("-recommended")
                                .or_else(|| k.strip_suffix("-latest"))
                                .map(String::from)
                        })
                        .collect()
                }),
                Err(_) => None,
            };
            match (of_set, fg_set) {
                (Some(a), Some(b)) => Some(a.intersection(&b).cloned().collect()),
                (Some(a), None) => Some(a),
                _ => None,
            }
        }
        _ => None,
    };

    Ok(manifest
        .versions
        .into_iter()
        .filter(|v| allowed.as_ref().map_or(true, |a| a.contains(&v.id)))
        .map(|v| McVersion { id: v.id, kind: v.kind })
        .collect())
}

#[derive(Deserialize)]
struct AssetObject {
    hash: String,
}

#[derive(Deserialize)]
struct MetaLoaderEntry {
    loader: MetaLoaderVersion,
}

#[derive(Deserialize)]
struct MetaLoaderVersion {
    version: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LoaderProfile {
    id: String,
    main_class: String,
    arguments: Option<Arguments>,
    libraries: Vec<LoaderLibrary>,
}

#[derive(Deserialize)]
struct LoaderLibrary {
    name: String,
    url: Option<String>,
    sha1: Option<String>,
}

pub struct DownloadTask {
    pub url: String,
    pub path: PathBuf,
    pub sha1: Option<String>,
    /// Если файл уже существует — не пересчитывать хэш (для содержимого, адресуемого по хэшу).
    pub trust_existing: bool,
}

pub fn parse_version_spec(input: &str) -> Result<(&str, LoaderKind)> {
    if let Some(ver) = input.strip_suffix("-fabric") {
        Ok((ver, LoaderKind::Fabric))
    } else if let Some(ver) = input.strip_suffix("-quilt") {
        Ok((ver, LoaderKind::Quilt))
    } else if let Some(ver) = input.strip_suffix("-vanilla") {
        Ok((ver, LoaderKind::Vanilla))
    } else if let Some(ver) = input.strip_suffix("-forgeoptifine") {
        Ok((ver, LoaderKind::ForgeOptiFine))
    } else if let Some(ver) = input.strip_suffix("-optifine") {
        Ok((ver, LoaderKind::OptiFine))
    } else if let Some(ver) = input.strip_suffix("-neoforge") {
        Ok((ver, LoaderKind::NeoForge))
    } else if let Some(ver) = input.strip_suffix("-forge") {
        Ok((ver, LoaderKind::Forge))
    } else {
        Ok((input, LoaderKind::Vanilla))
    }
}

// Only reuse an exact local document on transport errors or temporary outages.
async fn launch_json<T: serde::de::DeserializeOwned>(
    client: &reqwest::Client, url: &str, base: &Path, path: &Path, log: &LogFn,
) -> Result<T> {
    crate::storage::local(base, path).map_err(anyhow::Error::msg)?;
    let result = async {
        client.get(url).send().await?.error_for_status()?.bytes().await
    }.await;
    match result {
        Ok(bytes) => {
            let value = serde_json::from_slice(&bytes)?;
            if crate::storage::atomic(path, &bytes).is_err() {
                log("Не удалось сохранить данные версии для автономного запуска.".into());
            }
            Ok(value)
        }
        Err(e) if e.is_connect() || e.is_timeout() || e.is_body()
            || e.status().is_some_and(|s| s.is_server_error()) => {
            let local = tokio::fs::read(path).await.ok()
                .and_then(|bytes| serde_json::from_slice(&bytes).ok());
            if let Some(value) = local {
                log(format!("Сеть недоступна. Использую сохранённый файл {}.",
                    path.file_name().unwrap_or_default().to_string_lossy()));
                return Ok(value);
            }
            Err(e).context("Нет соединения и подходящего кэша. Проверьте интернет и системный прокси, затем повторите запуск")
        }
        Err(e) => Err(e.into()),
    }
}

pub async fn prepare_version(
    client: &reqwest::Client,
    base_dir: &Path,
    game_dir: &Path,
    requested_version: &str,
    on_log: &LogFn,
    on_progress: &ProgressFn,
    concurrency: usize,
) -> Result<PreparedVersion> {
    let (raw_mc_ver, loader) = parse_version_spec(requested_version)?;

    on_log("Загрузка манифеста версий...".to_string());
    let versions = base_dir.join("versions");
    let manifest = launch_json::<VersionManifest>(
        client, MANIFEST_URL, base_dir, &versions.join("version_manifest_v2.json"), on_log,
    ).await;
    let (target_id, url) = match manifest {
        Ok(manifest) => {
            let id = if raw_mc_ver == "latest" { manifest.latest.release } else { raw_mc_ver.to_owned() };
            let entry = manifest.versions.into_iter().find(|v| v.id == id)
                .with_context(|| format!("Версия {id} не найдена в манифесте"))?;
            (id, Some(entry.url))
        }
        // Older releases already saved the version JSON but had no manifest cache.
        Err(err) if raw_mc_ver != "latest" && crate::storage::valid_name(raw_mc_ver)
            && err.downcast_ref::<reqwest::Error>().is_some_and(|e| e.is_connect() || e.is_timeout())
            && versions.join(raw_mc_ver).join(format!("{raw_mc_ver}.json")).is_file() => {
            (raw_mc_ver.to_owned(), None)
        }
        Err(err) => return Err(err),
    };
    let version_dir = versions.join(&target_id);
    let version_json_path = version_dir.join(format!("{target_id}.json"));
    crate::storage::local(base_dir, &version_json_path).map_err(anyhow::Error::msg)?;
    let version: VersionDetails = if let Some(url) = url {
        launch_json(client, &url, base_dir, &version_json_path, on_log).await?
    } else {
        on_log(format!("Манифест недоступен. Использую локальную версию {target_id}."));
        serde_json::from_slice(&tokio::fs::read(&version_json_path).await?)?
    };
    anyhow::ensure!(version.id == target_id, "Несовпадение версии Minecraft");

    let libraries_dir = base_dir.join("libraries");
    let assets_dir = base_dir.join("assets");
    let natives_dir = version_dir.join("natives");
    let game_dir = game_dir.to_path_buf();
    crate::storage::local(base_dir, &natives_dir).map_err(anyhow::Error::msg)?;
    tokio::fs::create_dir_all(&natives_dir).await?;
    tokio::fs::create_dir_all(&game_dir).await?;

    let mut downloads = Vec::new();
    let mut loader_classpath = Vec::new();
    let mut loader_lib_keys = HashSet::new();
    let mut main_class = version.main_class.clone();
    let mut launch_id = version.id.clone();

    let mut extra_jvm_templates = Vec::new();
    let mut extra_game_templates = Vec::new();

    let java_component = version
        .java_version
        .as_ref()
        .map(|j| j.component.clone())
        .unwrap_or_else(|| "jre-legacy".to_string());
    let mut override_legacy_game_args: Option<Vec<String>> = None;

    match loader {
        LoaderKind::Fabric | LoaderKind::Quilt => {
            let profile = fetch_loader_profile(client, base_dir, &version.id, loader, on_log).await?;
            launch_id = profile.id.clone();
            main_class = profile.main_class;

            let loader_dir = base_dir.join("versions").join(&profile.id);
            crate::storage::local(base_dir, &loader_dir).map_err(anyhow::Error::msg)?;
            tokio::fs::create_dir_all(&loader_dir).await?;

            for lib in &profile.libraries {
                let rel_path = maven_name_to_path(&lib.name);
                let dest = libraries_dir.join(&rel_path);
                let base_url = lib
                    .url
                    .as_deref()
                    .unwrap_or("https://libraries.minecraft.net/");
                let url = format!("{}/{}", base_url.trim_end_matches('/'), rel_path);

                downloads.push(DownloadTask {
                    url,
                    path: dest.clone(),
                    sha1: lib.sha1.clone(),
                    trust_existing: false,
                });
                loader_classpath.push(dest);
                loader_lib_keys.insert(maven_group_artifact(&lib.name));
            }

            if let Some(args_cfg) = &profile.arguments {
                if let Some(jvm_list) = &args_cfg.jvm {
                    collect_templates(jvm_list, &mut extra_jvm_templates);
                }
                if let Some(game_list) = &args_cfg.game {
                    collect_templates(game_list, &mut extra_game_templates);
                }
            }
        }
        LoaderKind::OptiFine => {
            let of = pick_optifine_for_mc(client, &version.id).await?;
            on_log(format!("Подготовка OptiFine ({})...", of.filename));
            let client_dl = &version.downloads.client;
            let vanilla_jar = version_dir.join(format!("{}.jar", version.id));
            download_checked(client, &client_dl.url, &vanilla_jar, Some(&client_dl.sha1)).await?;

            let cache_dir = base_dir.join("cache").join("optifine");
            tokio::fs::create_dir_all(&cache_dir).await?;
            let installer_jar = cache_dir.join(&of.filename);
            if !installer_jar.exists() {
                let url1 = format!("https://bmclapi2.bangbang93.com/maven/com/optifine/{}/{}", of.mcversion, of.filename);
                let url2 = format!("https://bmclapi2.bangbang93.com/optifine/{}/{}/{}", of.mcversion, of.of_type, of.patch);
                if download_checked(client, &url1, &installer_jar, None).await.is_err() {
                    download_checked(client, &url2, &installer_jar, None).await?;
                }
            }

            let ver_tag = format!("{}_{}_{}", of.mcversion, of.of_type, of.patch);
            let patched_jar = libraries_dir
                .join("optifine")
                .join("OptiFine")
                .join(&ver_tag)
                .join(format!("OptiFine-{ver_tag}.jar"));
            if !patched_jar.exists() {
                if let Some(p) = patched_jar.parent() {
                    tokio::fs::create_dir_all(p).await?;
                }
                let java_exe = match crate::java::ensure_runtime(client, base_dir, &java_component, on_log, on_progress, concurrency).await {
                    Ok(p) => p,
                    Err(_) => PathBuf::from("java"),
                };
                on_log("Патчинг клиента OptiFine...".to_string());
                let mut cmd = tokio::process::Command::new(&java_exe);
                cmd.arg("-cp")
                    .arg(&installer_jar)
                    .arg("optifine.Patcher")
                    .arg(&vanilla_jar)
                    .arg(&installer_jar)
                    .arg(&patched_jar);
                #[cfg(windows)]
                cmd.creation_flags(0x0800_0000);
                let out = cmd.kill_on_drop(true).output().await.context("Не удалось запустить Java для OptiFine Patcher")?;
                if !out.status.success() || !patched_jar.exists() {
                    let err = String::from_utf8_lossy(&out.stderr);
                    bail!("Ошибка патчинга OptiFine: {err}");
                }
            }

            let lw_jar = extract_optifine_launchwrapper(client, &installer_jar, &libraries_dir).await?;
            loader_classpath.push(patched_jar);
            loader_classpath.push(lw_jar);
            main_class = "net.minecraft.launchwrapper.Launch".to_string();
            launch_id = format!("{}-OptiFine_{}_{}", version.id, of.of_type, of.patch);
            extra_game_templates.push("--tweakClass".to_string());
            extra_game_templates.push("optifine.OptiFineTweaker".to_string());
        }
        LoaderKind::Forge | LoaderKind::NeoForge | LoaderKind::ForgeOptiFine => {
            let eff_loader = if loader == LoaderKind::ForgeOptiFine { LoaderKind::Forge } else { loader };
            let profile = install_forge_or_neoforge(
                client,
                base_dir,
                &version.id,
                eff_loader,
                &java_component,
                on_log,
                on_progress,
                concurrency,
            )
            .await?;
            if loader == LoaderKind::ForgeOptiFine {
                let of = pick_optifine_for_mc(client, &version.id).await?;
                let mods_dir = game_dir.join("mods");
                tokio::fs::create_dir_all(&mods_dir).await?;
                let dest = mods_dir.join(&of.filename);
                if !dest.exists() {
                    on_log(format!("Скачивание {} в папку mods...", of.filename));
                    let url1 = format!("https://bmclapi2.bangbang93.com/maven/com/optifine/{}/{}", of.mcversion, of.filename);
                    let url2 = format!("https://bmclapi2.bangbang93.com/optifine/{}/{}/{}", of.mcversion, of.of_type, of.patch);
                    if download_checked(client, &url1, &dest, None).await.is_err() {
                        download_checked(client, &url2, &dest, None).await?;
                    }
                }
            }
            launch_id = profile.id.clone();
            if let Some(mc) = profile.main_class {
                main_class = mc;
            }
            for lib in &profile.libraries {
                let (rel_path, url, sha1) = if let Some(art) = lib.downloads.as_ref().and_then(|d| d.artifact.as_ref()) {
                    let rp = art.path.clone().unwrap_or_else(|| maven_name_to_path(&lib.name));
                    let u = if art.url.is_empty() { None } else { Some(art.url.clone()) };
                    let s = if art.sha1.is_empty() { None } else { Some(art.sha1.clone()) };
                    (rp, u, s)
                } else {
                    let rp = maven_name_to_path(&lib.name);
                    let u = lib.url.as_ref().filter(|s| !s.is_empty()).map(|base| {
                        format!("{}/{}", base.trim_end_matches('/'), rp)
                    });
                    (rp, u, None)
                };
                let dest = libraries_dir.join(&rel_path);
                if !dest.exists() {
                    if let Some(u) = url {
                        downloads.push(DownloadTask {
                            url: u,
                            path: dest.clone(),
                            sha1,
                            trust_existing: false,
                        });
                    }
                }
                loader_classpath.push(dest);
                loader_lib_keys.insert(maven_group_artifact(&lib.name));
            }
            if let Some(args_cfg) = &profile.arguments {
                if let Some(jvm_list) = &args_cfg.jvm {
                    collect_templates(jvm_list, &mut extra_jvm_templates);
                }
                if let Some(game_list) = &args_cfg.game {
                    collect_templates(game_list, &mut extra_game_templates);
                }
            }
            if let Some(legacy) = &profile.minecraft_arguments {
                override_legacy_game_args = Some(legacy.split_whitespace().map(String::from).collect());
            }
        }
        LoaderKind::Vanilla => {}
    }

    let mut vanilla_classpath = Vec::new();
    let mut native_jars = Vec::new();

    let client_jar = version_dir.join(format!("{}.jar", version.id));
    downloads.push(DownloadTask {
        url: version.downloads.client.url.clone(),
        path: client_jar.clone(),
        sha1: Some(version.downloads.client.sha1.clone()),
        trust_existing: false,
    });
    vanilla_classpath.push(client_jar);

    let current_os = current_os_name();
    for lib in &version.libraries {
        if !check_rules(lib.rules.as_deref()) {
            continue;
        }
        // Если загрузчик уже принес более новую версию этой библиотеки — пропускаем ванильную
        if loader_lib_keys.contains(&maven_group_artifact(&lib.name)) {
            continue;
        }
        let Some(lib_dl) = &lib.downloads else { continue };

        if let Some(artifact) = &lib_dl.artifact {
            let rel_path = artifact
                .path
                .clone()
                .unwrap_or_else(|| maven_name_to_path(&lib.name));
            let dest = libraries_dir.join(&rel_path);
            downloads.push(DownloadTask {
                url: artifact.url.clone(),
                path: dest.clone(),
                sha1: Some(artifact.sha1.clone()),
                trust_existing: false,
            });
            vanilla_classpath.push(dest);
        }

        if let (Some(natives_map), Some(classifiers)) = (&lib.natives, &lib_dl.classifiers) {
            if let Some(classifier_key) = natives_map.get(current_os) {
                let arch_bits = if cfg!(target_pointer_width = "64") { "64" } else { "32" };
                let resolved_key = classifier_key.replace("${arch}", arch_bits);
                if let Some(native_art) = classifiers.get(&resolved_key) {
                    let rel_path = native_art
                        .path
                        .clone()
                        .unwrap_or_else(|| format!("natives/{resolved_key}.jar"));
                    let dest = libraries_dir.join(&rel_path);
                    downloads.push(DownloadTask {
                        url: native_art.url.clone(),
                        path: dest.clone(),
                        sha1: Some(native_art.sha1.clone()),
                        trust_existing: false,
                    });
                    native_jars.push(dest);
                }
            }
        }
    }

    let index_path = assets_dir
        .join("indexes")
        .join(format!("{}.json", version.asset_index.id));
    download_with_sha1(
        client,
        &version.asset_index.url,
        &index_path,
        &version.asset_index.sha1,
    )
    .await?;

    let asset_index: AssetIndex =
        serde_json::from_str(&tokio::fs::read_to_string(&index_path).await?)?;
    for obj in asset_index.objects.values() {
        if obj.hash.len() != 40 || !obj.hash.bytes().all(|c| c.is_ascii_hexdigit()) {
            bail!("Invalid asset hash");
        }
        let prefix = &obj.hash[..2];
        let dest = assets_dir.join("objects").join(prefix).join(&obj.hash);
        let url = format!("https://resources.download.minecraft.net/{prefix}/{}", obj.hash);
        downloads.push(DownloadTask {
            url,
            path: dest,
            sha1: Some(obj.hash.clone()),
            trust_existing: true,
        });
    }

    on_log(format!("Проверка и загрузка файлов ({} шт.)...", downloads.len()));
    let mut checked = HashSet::new();
    for task in &downloads {
        if let Some(parent) = task.path.parent() {
            if checked.insert(parent) {
                crate::storage::local(base_dir, parent).map_err(anyhow::Error::msg)?;
            }
        }
    }
    run_downloads(client, downloads, concurrency, "files", on_progress.clone()).await?;

    // Старые версии (до 1.7) читают ресурсы из виртуальной папки / папки resources
    let mut game_assets_dir = assets_dir.clone();
    if asset_index.r#virtual || asset_index.map_to_resources {
        let mut copies: Vec<(PathBuf, PathBuf)> = Vec::new();
        for (name, obj) in &asset_index.objects {
            let src = assets_dir.join("objects").join(&obj.hash[..2]).join(&obj.hash);
            if asset_index.r#virtual {
                copies.push((src.clone(), assets_dir.join("virtual").join("legacy").join(name)));
            }
            if asset_index.map_to_resources {
                copies.push((src, game_dir.join("resources").join(name)));
            }
        }
        for (_, target) in &copies {
            crate::storage::local(base_dir, target).map_err(anyhow::Error::msg)?;
        }
        if asset_index.r#virtual {
            game_assets_dir = assets_dir.join("virtual").join("legacy");
        }
        tokio::task::spawn_blocking(move || -> Result<()> {
            for (src, dst) in copies {
                if dst.exists() {
                    continue;
                }
                if let Some(parent) = dst.parent() {
                    std::fs::create_dir_all(parent)?;
                }
                std::fs::copy(&src, &dst)?;
            }
            Ok(())
        })
        .await??;
    }

    for jar in native_jars {
        extract_natives(&jar, &natives_dir)?;
    }

    let mut jvm_templates = Vec::new();
    let mut game_templates = Vec::new();
    if let Some(args_cfg) = &version.arguments {
        if let Some(jvm_list) = &args_cfg.jvm {
            collect_templates(jvm_list, &mut jvm_templates);
        }
        if let Some(game_list) = &args_cfg.game {
            collect_templates(game_list, &mut game_templates);
        }
    } else if let Some(legacy_args) = &version.minecraft_arguments {
        game_templates = legacy_args.split_whitespace().map(String::from).collect();
    }

    if jvm_templates.is_empty() {
        jvm_templates = vec![
            "-Djava.library.path=${natives_directory}".to_string(),
            "-cp".to_string(),
            "${classpath}".to_string(),
        ];
    }

    if let Some(legacy_game) = override_legacy_game_args {
        game_templates = legacy_game;
    } else {
        game_templates.extend(extra_game_templates);
    }
    jvm_templates.extend(extra_jvm_templates);

    let mut classpath = loader_classpath;
    classpath.extend(vanilla_classpath);

    Ok(PreparedVersion {
        minecraft_version: target_id,
        id: launch_id,
        main_class,
        asset_index_id: version.asset_index.id,
        classpath,
        natives_dir,
        assets_dir,
        libraries_dir,
        game_dir,
        jvm_templates,
        game_templates,
        java_component,
        game_assets_dir,
    })
}

async fn fetch_loader_profile(
    client: &reqwest::Client,
    base_dir: &Path,
    mc_version: &str,
    loader: LoaderKind,
    on_log: &LogFn,
) -> Result<LoaderProfile> {
    let (api_base, name) = match loader {
        LoaderKind::Fabric => ("https://meta.fabricmc.net/v2", "Fabric"),
        LoaderKind::Quilt => ("https://meta.quiltmc.org/v3", "Quilt"),
        LoaderKind::Vanilla | LoaderKind::Forge | LoaderKind::NeoForge | LoaderKind::OptiFine | LoaderKind::ForgeOptiFine => unreachable!(),
    };

    on_log(format!("Поиск последней версии {name} для Minecraft {mc_version}..."));
    let list_url = format!("{api_base}/versions/loader/{mc_version}");
    let cache = base_dir.join("versions").join(mc_version);
    let entries: Vec<MetaLoaderEntry> = launch_json(
        client, &list_url, base_dir, &cache.join(format!("{name}-loaders.json")), on_log,
    ).await?;

    let loader_ver = entries
        .into_iter()
        .next()
        .with_context(|| format!("{name} ещё не вышел для версии {mc_version}"))?
        .loader
        .version;

    on_log(format!("Выбран {name} {loader_ver}, загрузка профиля..."));
    let profile_url = format!("{api_base}/versions/loader/{mc_version}/{loader_ver}/profile/json");
    launch_json(client, &profile_url, base_dir,
        &cache.join(format!("{name}-{loader_ver}-profile.json")), on_log).await
}


fn neoforge_prefix_for_mc(mc: &str) -> Option<String> {
    if let Some(rest) = mc.strip_prefix("1.") {
        let mut parts = rest.split('.');
        let major = parts.next()?;
        let minor = parts.next().unwrap_or("0");
        if major.chars().all(|c| c.is_ascii_digit()) && minor.chars().all(|c| c.is_ascii_digit()) {
            return Some(format!("{major}.{minor}"));
        }
        return None;
    }
    let mut parts = mc.split('.');
    let major = parts.next()?;
    let minor = parts.next()?;
    if major.chars().all(|c| c.is_ascii_digit()) && minor.chars().all(|c| c.is_ascii_digit()) {
        return Some(format!("{major}.{minor}"));
    }
    None
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ForgeVersionJson {
    id: String,
    main_class: Option<String>,
    arguments: Option<Arguments>,
    minecraft_arguments: Option<String>,
    #[serde(default)]
    libraries: Vec<ForgeLibrary>,
}

#[derive(Deserialize)]
struct ForgeLibrary {
    name: String,
    url: Option<String>,
    downloads: Option<LibraryDownloads>,
}

async fn install_forge_or_neoforge(
    client: &reqwest::Client,
    base_dir: &Path,
    mc_version: &str,
    loader: LoaderKind,
    java_component: &str,
    on_log: &LogFn,
    on_progress: &ProgressFn,
    concurrency: usize,
) -> Result<ForgeVersionJson> {
    let (expected_id, installer_url, display_name) = match loader {
        LoaderKind::Forge => {
            #[derive(Deserialize)]
            struct ForgePromos {
                promos: HashMap<String, String>,
            }
            on_log(format!("Поиск версии Forge для Minecraft {mc_version}..."));
            let fp: ForgePromos = client
                .get("https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json")
                .send()
                .await?
                .error_for_status()?
                .json()
                .await?;
            let forge_ver = fp
                .promos
                .get(&format!("{mc_version}-recommended"))
                .or_else(|| fp.promos.get(&format!("{mc_version}-latest")))
                .cloned()
                .with_context(|| format!("Forge не найден для Minecraft {mc_version}"))?;
            let full = format!("{mc_version}-{forge_ver}");
            let id = format!("{mc_version}-forge-{forge_ver}");
            let url = format!("https://maven.minecraftforge.net/net/minecraftforge/forge/{full}/forge-{full}-installer.jar");
            (id, url, format!("Forge {forge_ver}"))
        }
        LoaderKind::NeoForge => {
            #[derive(Deserialize)]
            struct NfVersions {
                versions: Vec<String>,
            }
            on_log(format!("Поиск версии NeoForge для Minecraft {mc_version}..."));
            let prefix = neoforge_prefix_for_mc(mc_version)
                .with_context(|| format!("NeoForge не поддерживает формат версии {mc_version}"))?;
            let nf: NfVersions = client
                .get("https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge")
                .send()
                .await?
                .error_for_status()?
                .json()
                .await?;
            let dot_prefix = format!("{prefix}.");
            let matching: Vec<&String> = nf
                .versions
                .iter()
                .filter(|v| v.starts_with(&dot_prefix))
                .collect();
            let nf_ver = matching
                .iter()
                .rev()
                .find(|v| !v.contains("-beta"))
                .or_else(|| matching.last())
                .map(|s| (*s).clone())
                .with_context(|| format!("NeoForge не найден для Minecraft {mc_version}"))?;
            let id = format!("neoforge-{nf_ver}");
            let url = format!("https://maven.neoforged.net/releases/net/neoforged/neoforge/{nf_ver}/neoforge-{nf_ver}-installer.jar");
            (id, url, format!("NeoForge {nf_ver}"))
        }
        _ => unreachable!(),
    };

    let json_path = base_dir.join("versions").join(&expected_id).join(format!("{expected_id}.json"));
    crate::storage::local(base_dir, &json_path).map_err(anyhow::Error::msg)?;
    if json_path.exists() {
        let text = tokio::fs::read_to_string(&json_path).await?;
        if let Ok(parsed) = serde_json::from_str::<ForgeVersionJson>(&text) {
            return Ok(parsed);
        }
    }

    // Инсталлятор Forge/NeoForge требует файл launcher_profiles.json в корне .minecraft
    let profiles_path = base_dir.join("launcher_profiles.json");
    if !profiles_path.exists() {
        tokio::fs::write(&profiles_path, r#"{"profiles":{}}"#).await?;
    }

    on_log(format!("Скачивание установщика {display_name}..."));
    let work_dir = base_dir.join("versions").join(&expected_id);
    tokio::fs::create_dir_all(&work_dir).await?;
    let installer_jar = work_dir.join("installer.jar");
    download_checked(client, &installer_url, &installer_jar, None).await?;

    let java_exe = match crate::java::ensure_runtime(client, base_dir, java_component, on_log, on_progress, concurrency).await {
        Ok(p) => p,
        Err(_) => PathBuf::from("java"),
    };

    on_log(format!("Запуск установщика {display_name} (это может занять ~20-40 сек)..."));
    let mut cmd = tokio::process::Command::new(&java_exe);
    cmd.arg("-jar")
        .arg(&installer_jar)
        .arg("--installClient")
        .arg(base_dir)
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000);

    let output = cmd.kill_on_drop(true).output().await.with_context(|| format!("Не удалось запустить установщик {display_name}"))?;
    let _ = tokio::fs::remove_file(&installer_jar).await;

    if !output.status.success() {
        let err_txt = String::from_utf8_lossy(&output.stderr);
        let out_txt = String::from_utf8_lossy(&output.stdout);
        bail!("Установщик {display_name} завершился с ошибкой:
{out_txt}
{err_txt}");
    }

    if json_path.exists() {
        let text = tokio::fs::read_to_string(&json_path).await?;
        return Ok(serde_json::from_str(&text)?);
    }

    // Для старых версий Forge (1.12.2 и т.д.) имя папки может отличаться
    let token = expected_id.split('-').last().unwrap_or("");
    let versions_root = base_dir.join("versions");
    if let Ok(mut rd) = tokio::fs::read_dir(&versions_root).await {
        while let Ok(Some(entry)) = rd.next_entry().await {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with(mc_version) && !token.is_empty() && name.contains(token) {
                let candidate = entry.path().join(format!("{name}.json"));
                if candidate.exists() {
                    let text = tokio::fs::read_to_string(&candidate).await?;
                    return Ok(serde_json::from_str(&text)?);
                }
            }
        }
    }

    bail!("После установки {display_name} не найден профиль {expected_id}.json")
}

pub async fn download_with_sha1(
    client: &reqwest::Client,
    url: &str,
    path: &Path,
    expected_sha1: &str,
) -> Result<()> {
    download_checked(client, url, path, Some(expected_sha1)).await
}

pub async fn download_with_sha1_progress<F>(
    client: &reqwest::Client, url: &str, path: &Path, expected: &str, on_bytes: F,
) -> Result<u64> where F: FnMut(u64,u64) {
    stream_file(client, url, path, Some(expected), u64::MAX, on_bytes).await
}

pub async fn download_checked(
    client: &reqwest::Client, url: &str, path: &Path, expected: Option<&str>,
) -> Result<()> {
    stream_file(client, url, path, expected, u64::MAX, |_, _| {}).await?;
    Ok(())
}

pub async fn stream_file(
    client: &reqwest::Client, url: &str, path: &Path, expected: Option<&str>,
    limit: u64, mut on_bytes: impl FnMut(u64, u64),
) -> Result<u64> {
    use tokio::io::AsyncWriteExt;
    if crate::is_reparse_or_symlink(path) { bail!("Linked destination"); }
    if path.try_exists()? {
        // A single blocking job per cached file avoids a Tokio handoff per chunk.
        let cached = path.to_owned();
        let verify = expected.is_some();
        let (size, digest) = tokio::task::spawn_blocking(move || -> std::io::Result<_> {
            use std::io::Read;
            let mut file = std::fs::File::open(cached)?;
            let size = file.metadata()?.len();
            let mut hash = Sha1::new();
            if verify && size <= limit {
                let mut buffer = vec![0; 128 * 1024];
                loop {
                    let n = file.read(&mut buffer)?;
                    if n == 0 { break; }
                    hash.update(&buffer[..n]);
                }
            }
            Ok((size, hash))
        }).await??;
        if size <= limit && expected.is_none_or(|sha| hex::encode(digest.finalize()).eq_ignore_ascii_case(sha)) {
            on_bytes(size, size);
            return Ok(size);
        }
    }
    let parent = path.parent().context("Missing download directory")?;
    tokio::fs::create_dir_all(parent).await?;
    let mut response = client.get(url).send().await?.error_for_status()?;
    let total = response.content_length().unwrap_or(0);
    if total > limit { bail!("Download exceeds declared size"); }
    let staged = tempfile::NamedTempFile::new_in(parent)?;
    let mut out = tokio::fs::File::from_std(staged.reopen()?);
    let mut hash = Sha1::new();
    let mut last = std::time::Instant::now();
    let mut done = 0u64;
    on_bytes(0, total);
    while let Some(chunk) = response.chunk().await? {
        done = done.checked_add(chunk.len() as u64).context("Oversized download")?;
        if done > limit { bail!("Download exceeds declared size"); }
        out.write_all(&chunk).await?;
        hash.update(&chunk);
        if last.elapsed().as_millis() >= 80 && (total == 0 || done < total) {
            on_bytes(done, total);
            last = std::time::Instant::now();
        }
    }
    out.flush().await?;
    drop(out);
    let actual = hex::encode(hash.finalize());
    if let Some(sha) = expected {
        if !actual.eq_ignore_ascii_case(sha) { bail!("SHA-1: expected {sha}, got {actual}"); }
    }
    staged.persist(path)?;
    on_bytes(done, done);
    Ok(done)
}

pub async fn run_downloads(
    client: &reqwest::Client,
    tasks: Vec<DownloadTask>,
    max_concurrent: usize,
    stage: &'static str,
    on_progress: ProgressFn,
) -> Result<()> {
    let total = tasks.len();
    let mut set = JoinSet::new();
    let mut done = 0;
    on_progress(stage, 0, total);
    let mut pending = tasks.into_iter();
    loop {
        while set.len() < max_concurrent.clamp(1, 10) {
            let Some(task) = pending.next() else { break };
            let client = client.clone();
            set.spawn(async move {
                if task.trust_existing && task.path.is_file() && !crate::is_reparse_or_symlink(&task.path) {
                    return Ok(());
                }
                for attempt in 1..=3 {
                    match download_checked(&client, &task.url, &task.path, task.sha1.as_deref()).await {
                        Ok(()) => return Ok(()),
                        Err(error) if attempt == 3 => return Err(error),
                        Err(_) => tokio::time::sleep(Duration::from_millis(500 * attempt)).await,
                    }
                }
                unreachable!()
            });
        }
        let Some(result) = set.join_next().await else { break };
        result??;
        done += 1;
        if done % 20 == 0 || done == total { on_progress(stage, done, total); }
    }
    Ok(())
}

fn current_os_name() -> &'static str {
    if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "osx"
    } else {
        "linux"
    }
}

fn current_arch_name() -> &'static str {
    if cfg!(target_arch = "x86_64") {
        "x86_64"
    } else if cfg!(target_arch = "aarch64") {
        "arm64"
    } else {
        "x86"
    }
}

fn check_rules(rules: Option<&[Rule]>) -> bool {
    let Some(rules) = rules else { return true };
    if rules.is_empty() {
        return true;
    }

    let os_name = current_os_name();
    let arch_name = current_arch_name();
    let mut allowed = false;

    for rule in rules {
        if rule.features.as_ref().is_some_and(|f| !f.is_empty()) {
            continue;
        }
        if let Some(os) = &rule.os {
            if os.name.as_deref().is_some_and(|n| n != os_name) {
                continue;
            }
            if os.arch.as_deref().is_some_and(|a| a != arch_name) {
                continue;
            }
        }
        allowed = rule.action == "allow";
    }
    allowed
}

fn collect_templates(list: &[ArgumentValue], out: &mut Vec<String>) {
    for item in list {
        match item {
            ArgumentValue::Simple(s) => out.push(s.clone()),
            ArgumentValue::Complex { rules, value } => {
                if check_rules(Some(rules)) {
                    match value {
                        StringOrVec::Single(s) => out.push(s.clone()),
                        StringOrVec::Many(vec) => out.extend(vec.iter().cloned()),
                    }
                }
            }
        }
    }
}

fn maven_group_artifact(name: &str) -> String {
    name.split(':').take(2).collect::<Vec<_>>().join(":")
}

fn maven_name_to_path(name: &str) -> String {
    let parts: Vec<&str> = name.split(':').collect();
    if parts.len() < 3 {
        return name.to_string();
    }
    let group = parts[0].replace('.', "/");
    let artifact = parts[1];
    let version = parts[2];
    format!("{group}/{artifact}/{version}/{artifact}-{version}.jar")
}

fn extract_natives(zip_path: &Path, dest_dir: &Path) -> Result<()> {
    let file = std::fs::File::open(zip_path)?;
    let mut archive = zip::ZipArchive::new(file)?;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i)?;
        let Some(rel_path) = entry.enclosed_name() else { continue };
        if rel_path.starts_with("META-INF") {
            continue;
        }
        let out_path = dest_dir.join(rel_path);
        crate::storage::local(dest_dir, &out_path).map_err(anyhow::Error::msg)?;
        if entry.is_dir() {
            std::fs::create_dir_all(&out_path)?;
        } else {
            if let Some(parent) = out_path.parent() {
                std::fs::create_dir_all(parent)?;
            }
            let mut out_file = std::fs::File::create(&out_path)?;
            std::io::copy(&mut entry, &mut out_file)?;
        }
    }
    Ok(())
}
#[derive(Deserialize, Clone)]
struct OptiFineEntry {
    mcversion: String,
    patch: String,
    #[serde(rename = "type")]
    of_type: String,
    filename: String,
}

async fn fetch_optifine_list(client: &reqwest::Client) -> Result<Vec<OptiFineEntry>> {
    Ok(client
        .get("https://bmclapi2.bangbang93.com/optifine/versionList")
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?)
}

async fn pick_optifine_for_mc(client: &reqwest::Client, mc_version: &str) -> Result<OptiFineEntry> {
    let list = fetch_optifine_list(client).await?;
    let matches: Vec<OptiFineEntry> = list
        .into_iter()
        .filter(|x| x.mcversion == mc_version)
        .collect();
    if matches.is_empty() {
        bail!("OptiFine для Minecraft {mc_version} не найден");
    }
    Ok(matches
        .iter()
        .rfind(|x| !x.patch.to_lowercase().contains("pre"))
        .or_else(|| matches.last())
        .cloned()
        .unwrap())
}

async fn extract_optifine_launchwrapper(
    client: &reqwest::Client,
    installer_jar: &Path,
    libraries_dir: &Path,
) -> Result<PathBuf> {
    let installer_path = installer_jar.to_path_buf();
    let lib_dir = libraries_dir.to_path_buf();
    let extracted: Option<PathBuf> = tokio::task::spawn_blocking(move || -> Result<Option<PathBuf>> {
        use std::io::Read;
        let file = std::fs::File::open(&installer_path)?;
        let mut zip = zip::ZipArchive::new(file)?;
        let lw_ver = match zip.by_name("launchwrapper-of.txt") {
            Ok(mut f) => {
                let mut s = String::new();
                f.read_to_string(&mut s)?;
                s.trim().to_string()
            }
            Err(_) => return Ok(None),
        };
        if lw_ver.is_empty() {
            return Ok(None);
        }
        let entry_name = format!("launchwrapper-of-{lw_ver}.jar");
        let out_path = lib_dir
            .join("optifine")
            .join("launchwrapper-of")
            .join(&lw_ver)
            .join(&entry_name);
        if out_path.exists() {
            return Ok(Some(out_path));
        }
        if let Ok(mut entry) = zip.by_name(&entry_name) {
            if let Some(p) = out_path.parent() {
                std::fs::create_dir_all(p)?;
            }
            let mut buf = Vec::new();
            entry.read_to_end(&mut buf)?;
            std::fs::write(&out_path, buf)?;
            return Ok(Some(out_path));
        }
        Ok(None)
    })
    .await??;

    if let Some(p) = extracted {
        return Ok(p);
    }
    let fallback = libraries_dir.join("net/minecraft/launchwrapper/1.12/launchwrapper-1.12.jar");
    download_checked(
        client,
        "https://libraries.minecraft.net/net/minecraft/launchwrapper/1.12/launchwrapper-1.12.jar",
        &fallback,
        None,
    )
    .await?;
    Ok(fallback)
}

#[cfg(test)]
mod download_tests {
    use super::*;
    use tokio::{io::{AsyncReadExt, AsyncWriteExt}, net::TcpListener};

    #[tokio::test]
    async fn launch_cache_survives_refused_connection() {
        let temp = tempfile::tempdir().unwrap();
        let file = temp.path().join("versions/manifest.json");
        let log: LogFn = Arc::new(|_| {});
        let client = reqwest::Client::builder().no_proxy().build().unwrap();
        let url = local_url(br#"{"latest":{"release":"1.21.11"},"versions":[]}"#).await;
        let load = || launch_json::<VersionManifest>(&client, &url, temp.path(), &file, &log);
        assert_eq!(load().await.unwrap().latest.release, "1.21.11");
        assert_eq!(load().await.unwrap().latest.release, "1.21.11");
        std::fs::write(&file, "broken").unwrap();
        assert!(load().await.is_err());
    }

    async fn local_url(body: &'static [u8]) -> String {
        let server = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = server.local_addr().unwrap();
        tokio::spawn(async move {
            let (mut socket, _) = server.accept().await.unwrap();
            let mut request = [0; 1024];
            socket.read(&mut request).await.unwrap();
            socket.write_all(b"HTTP/1.1 200 OK\r\nConnection: close\r\n\r\n").await.unwrap();
            socket.write_all(body).await.unwrap();
        });
        format!("http://{addr}")
    }

    #[tokio::test]
    async fn hash_size_and_unknown_length_protect_existing_files() {
        let d = tempfile::tempdir().unwrap();
        let path = d.path().join("client.jar");
        let client = reqwest::Client::builder().no_proxy().build().unwrap();
        std::fs::write(&path, "original").unwrap();
        let valid = hex::encode(Sha1::digest(b"valid"));
        let url = local_url(b"invalid").await;
        assert!(download_checked(&client, &url, &path, Some(&valid)).await.is_err());
        let url = local_url(b"too long").await;
        assert!(stream_file(&client, &url, &path, Some(&valid), 2, |_, _| {}).await.is_err());
        assert_eq!(std::fs::read(&path).unwrap(), b"original");
        let url = local_url(b"valid").await;
        let mut events = Vec::new();
        stream_file(&client, &url, &path, Some(&valid), 5, |n, t| events.push((n, t))).await.unwrap();
        assert_eq!(events[0], (0, 0));
        assert_eq!(events.last(), Some(&(5, 5)));
        assert_eq!(std::fs::read(&path).unwrap(), b"valid");
        assert_eq!(std::fs::read_dir(d.path()).unwrap().count(), 1);
    }

    #[tokio::test]
    async fn parallel_same_destination_and_retry_failure() {
        let d = tempfile::tempdir().unwrap();
        let path = d.path().join("client.jar");
        let client = reqwest::Client::builder().no_proxy().build().unwrap();
        let url1 = local_url(b"same").await;
        let url2 = local_url(b"same").await;
        let sha = hex::encode(Sha1::digest(b"same"));
        let (a, b) = tokio::join!(download_checked(&client, &url1, &path, Some(&sha)),
            download_checked(&client, &url2, &path, Some(&sha)));
        a.unwrap();
        b.unwrap();
        let task = DownloadTask { url: url1, path: path.clone(), sha1: Some("invalid".into()), trust_existing: false };
        assert!(run_downloads(&client, vec![task], 1, "test", Arc::new(|_, n, _| assert_eq!(n, 0))).await.is_err());
        assert_eq!(std::fs::read(&path).unwrap(), b"same");
        assert_eq!(std::fs::read_dir(d.path()).unwrap().count(), 1);
    }
}
