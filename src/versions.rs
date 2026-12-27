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
    pub java_requirement: JavaRequirement,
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
    #[serde(default)] sha1: Option<String>,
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

#[derive(Deserialize,Clone)]
#[serde(rename_all="camelCase")]
struct JavaVersionInfo {
    #[serde(default)] component: String,
    #[serde(default)] major_version:Option<u32>,
}
#[derive(Clone,Debug,serde::Serialize,serde::Deserialize)]
pub struct JavaRequirement {
    pub game_version:String,pub loader:String,pub major:u32,pub component:String,pub source:String,
}
fn loader_id(loader:LoaderKind)-> &'static str {match loader {LoaderKind::Vanilla=>"vanilla",LoaderKind::Fabric=>"fabric",LoaderKind::Quilt=>"quilt",LoaderKind::Forge=>"forge",LoaderKind::NeoForge=>"neoforge",LoaderKind::OptiFine=>"optifine",LoaderKind::ForgeOptiFine=>"forgeoptifine"}}
pub fn fallback_java_major(mc:&str)->Option<u32>{
    if mc.starts_with("rd-")||mc.starts_with("inf-")||mc.starts_with("c0.")||mc.starts_with("a1.")||mc.starts_with("b1."){return Some(8)}
    if mc.as_bytes().get(2)==Some(&b'w')&&mc.get(..2).and_then(|v|v.parse::<u32>().ok()).is_some_and(|year|year<=20){return Some(8)}
    let mut parts=mc.split('.');let a=parts.next()?.parse::<u32>().ok()?;let b=parts.next()?.parse::<u32>().ok()?;let c=parts.next().unwrap_or("0").split('-').next()?.parse::<u32>().ok()?;
    if a>=26{return if a==26{Some(25)}else{None}}
    if a!=1{return None}Some(match b {0..=16=>8,17=>16,18|19=>17,20 if c<=4=>17,20|21=>21,_=>return None})
}
fn component_major(c:&str)->Option<u32>{match c{"jre-legacy"=>Some(8),"java-runtime-alpha"=>Some(16),"java-runtime-beta"|"java-runtime-gamma"|"java-runtime-gamma-snapshot"=>Some(17),"java-runtime-delta"=>Some(21),"java-runtime-epsilon"=>Some(25),_=>None}}
fn component_for_major(major:u32)->Option<&'static str>{match major{8=>Some("jre-legacy"),16=>Some("java-runtime-alpha"),17=>Some("java-runtime-gamma"),21=>Some("java-runtime-delta"),25=>Some("java-runtime-epsilon"),_=>None}}
fn java_requirement(mc:&str,loader:LoaderKind,info:Option<&JavaVersionInfo>)->Result<JavaRequirement>{
    let (major,source)=if let Some(n)=info.and_then(|i|i.major_version){(n,"mojang-metadata")}else if let Some(n)=info.and_then(|i|component_major(&i.component)){(n,"mojang-component")}else{(fallback_java_major(mc).context("JAVA_REQUIREMENT_UNKNOWN")?,"version-fallback")};
    anyhow::ensure!((5..=100).contains(&major),"JAVA_REQUIREMENT_INVALID");
    let component=info.filter(|i|!i.component.is_empty()).map(|i|i.component.clone()).or_else(||component_for_major(major).map(str::to_owned)).unwrap_or_default();
    if !component.is_empty(){crate::safe_version_id(&component).map_err(anyhow::Error::msg)?;}
    Ok(JavaRequirement{game_version:mc.into(),loader:loader_id(loader).into(),major,component,source:source.into()})
}
fn merge_loader_java(req:&mut JavaRequirement,info:Option<&JavaVersionInfo>)->Result<()>{
    if let Some(info)=info {let n=info.major_version.or_else(||component_major(&info.component)).context("JAVA_LOADER_REQUIREMENT_UNKNOWN")?;anyhow::ensure!((5..=100).contains(&n),"JAVA_REQUIREMENT_INVALID");
        if n>=req.major {let changed=n!=req.major;req.major=n;if !info.component.is_empty(){req.component=info.component.clone()}else if changed{req.component=component_for_major(n).unwrap_or_default().into()};req.source="loader-metadata".into();if !req.component.is_empty(){crate::safe_version_id(&req.component).map_err(anyhow::Error::msg)?;}}
    }Ok(())
}
// Read-only metadata inspection; no game download/runtime install, no cache
// mutation. Exact official majorVersion wins; the table only fills omissions.
async fn official_json<T:serde::de::DeserializeOwned>(client:&reqwest::Client,url:&str,sha1:Option<&str>)->Result<T>{
    let u=reqwest::Url::parse(url)?;anyhow::ensure!(u.scheme()=="https"&&u.host_str().is_some_and(|h|h.ends_with(".mojang.com")),"JAVA_METADATA_SOURCE_INVALID");
    let mut response=client.get(u).send().await?.error_for_status()?;let mut data=Vec::new();while let Some(chunk)=response.chunk().await?{anyhow::ensure!(data.len()+chunk.len()<=16*1024*1024,"JAVA_METADATA_LIMIT");data.extend_from_slice(&chunk)}
    if let Some(hash)=sha1{anyhow::ensure!(hash.len()==40&&hex::encode(Sha1::digest(&data)).eq_ignore_ascii_case(hash),"JAVA_METADATA_HASH_INVALID");}
    Ok(serde_json::from_slice(&data)?)
}
pub async fn inspect_java_requirement(client:&reqwest::Client,base:&Path,spec:&str)->Result<(JavaRequirement,Vec<String>)>{
    let (raw,loader)=parse_version_spec(spec)?;crate::safe_version_id(raw).map_err(anyhow::Error::msg)?;
    let cached=if raw=="latest"{None}else{let path=base.join("versions").join(raw).join(format!("{raw}.json"));export_cached_json::<VersionDetails>(base,&path).await?};
    let version=if let Some(v)=cached.filter(|v|v.id==raw){v}else{
       let manifest:VersionManifest=official_json(client,MANIFEST_URL,None).await?;
       let id=if raw=="latest"{manifest.latest.release.as_str()}else{raw};let entry=manifest.versions.iter().find(|e|e.id==id).context("JAVA_METADATA_VERSION_MISSING")?;
       let v:VersionDetails=official_json(client,&entry.url,entry.sha1.as_deref()).await?;anyhow::ensure!(v.id==id,"JAVA_METADATA_VERSION_MISMATCH");v
    };
    let mut req=java_requirement(&version.id,loader,version.java_version.as_ref())?;
    let mut templates=Vec::new();if let Some(args)=&version.arguments{if let Some(jvm)=&args.jvm{collect_templates(jvm,&mut templates);}}
    let effective=if loader==LoaderKind::ForgeOptiFine{LoaderKind::Forge}else{loader};
    if matches!(effective,LoaderKind::Forge|LoaderKind::NeoForge){if let Some(profile)=offline_forge_profile(base,&version.id,effective).await?{merge_loader_java(&mut req,profile.java_version.as_ref())?;if let Some(args)=&profile.arguments{if let Some(jvm)=&args.jvm{collect_templates(jvm,&mut templates);}}}}
    Ok((req,templates))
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

#[derive(serde::Serialize)]
pub struct VersionList {
    versions: Vec<McVersion>,
    manifest_cached_at: Option<u64>,
    loader_cached_at: Option<u64>,
}

fn cached_at(path: &Path) -> Result<u64> {
    Ok(std::fs::metadata(path)?.modified()?.duration_since(std::time::UNIX_EPOCH)?.as_secs())
}

// Reuse the launcher's bounded manifest cache. A loader catalogue must never
// substitute for the Mojang manifest or another loader's compatibility data.
pub async fn list_versions(client: &reqwest::Client, base: &Path, loader: &str) -> Result<VersionList> {
    anyhow::ensure!(matches!(loader,"vanilla"|"fabric"|"quilt"|"forge"|"neoforge"|"optifine"|"forgeoptifine"),"UNKNOWN_LOADER");
    let path=base.join("versions/version_manifest_v2.json");
    let log:LogFn=Arc::new(|_|{});
    let (manifest,cached)=read_metadata::<FullManifest>(client,MANIFEST_URL,base,&path,&log,None).await?;
    let manifest_cached_at=if cached {Some(cached_at(&path)?)}else{None};
    let mut loader_cached_at=None;
    let allowed=if loader=="vanilla" {None} else {
        let file=base.join("versions").join(format!("supported-{loader}.json"));
        crate::storage::local(base,&file).map_err(anyhow::Error::msg)?;
        let valid=|ids:&HashSet<String>|!ids.is_empty() && manifest.versions.iter().any(|v|ids.contains(&v.id));
        match fetch_supported(client,loader,&manifest).await.ok().flatten().filter(valid) {
            Some(ids)=>{
                let _=crate::storage::atomic(&file,&serde_json::to_vec(&ids)?);
                Some(ids)
            }
            None=>{
                let ids=export_cached_json::<HashSet<String>>(base,&file).await?.filter(valid).context("LOADER_UNAVAILABLE")?;
                loader_cached_at=Some(cached_at(&file)?);
                Some(ids)
            }
        }
    };
    let versions:Vec<_>=manifest.versions.into_iter()
        .filter(|v|allowed.as_ref().is_none_or(|ids|ids.contains(&v.id)) && crate::storage::valid_name(&v.id))
        .map(|v|McVersion{id:v.id,kind:v.kind}).collect();
    anyhow::ensure!(!versions.is_empty(),"VERSION_LIST_EMPTY");
    Ok(VersionList{versions,manifest_cached_at,loader_cached_at})
}

async fn fetch_supported(client:&reqwest::Client,loader:&str,manifest:&FullManifest)->Result<Option<HashSet<String>>> {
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
                .await.and_then(reqwest::Response::error_for_status)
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
                .await.and_then(reqwest::Response::error_for_status)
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

                _ => None,
            }
        }
        _ => None,
    };

    Ok(allowed)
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
    #[serde(default)] java_version:Option<JavaVersionInfo>,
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
    launch_json_checked(client,url,base,path,log,None).await
}
fn checked_document<T:serde::de::DeserializeOwned>(data:&[u8],expected:Option<&str>)->Result<T>{
    anyhow::ensure!(data.len()<=16*1024*1024,"Metadata exceeds limit");
    if let Some(hash)=expected {
        anyhow::ensure!(hash.len()==40 && hash.bytes().all(|c|c.is_ascii_hexdigit()) &&
            hex::encode(Sha1::digest(data)).eq_ignore_ascii_case(hash),"Version metadata checksum mismatch");
    }
    Ok(serde_json::from_slice(data)?)
}
async fn launch_json_checked<T:serde::de::DeserializeOwned>(
    client:&reqwest::Client,url:&str,base:&Path,path:&Path,log:&LogFn,expected:Option<&str>,
)->Result<T>{
    Ok(read_metadata(client,url,base,path,log,expected).await?.0)
}
async fn read_metadata<T:serde::de::DeserializeOwned>(
    client:&reqwest::Client,url:&str,base:&Path,path:&Path,log:&LogFn,expected:Option<&str>,
)->Result<(T,bool)>{
    crate::storage::local(base, path).map_err(anyhow::Error::msg)?;
    let result:Result<Vec<u8>> = async {
        let mut res=client.get(url).send().await?.error_for_status()?;
        anyhow::ensure!(res.content_length().is_none_or(|n|n<=16*1024*1024),"Metadata exceeds limit");
        let mut bytes=Vec::new();
        while let Some(chunk)=res.chunk().await? {
            anyhow::ensure!(chunk.len()<=16*1024*1024-bytes.len(),"Metadata exceeds limit");
            bytes.extend_from_slice(&chunk);
        }
        Ok(bytes)
    }.await;
    match result {
        Ok(bytes) => {
            let value = checked_document(&bytes,expected)?;
            if crate::storage::atomic(path, &bytes).is_err() {
                log("Не удалось сохранить данные версии для автономного запуска.".into());
            }
            Ok((value,false))
        }
        Err(e) if e.downcast_ref::<reqwest::Error>().is_some_and(|r| r.is_connect() || r.is_timeout() || r.is_body()
            || r.status().is_some_and(|s|s.is_server_error())) => {
            anyhow::ensure!(tokio::fs::metadata(path).await.map(|m|m.len()<=16*1024*1024).unwrap_or(true),"Metadata exceeds limit");
            let local = tokio::fs::read(path).await.ok()
                .and_then(|bytes| checked_document(&bytes,expected).ok());
            if let Some(value) = local {
                log(format!("Сеть недоступна. Использую сохранённый файл {}.",
                    path.file_name().unwrap_or_default().to_string_lossy()));
                return Ok((value,true));
            }
            Err(e).context("Нет соединения и подходящего кэша. Проверьте интернет и системный прокси, затем повторите запуск")
        }
        Err(e) => Err(e.into()),
    }
}

fn asset_index_path(base: &Path, id: &str) -> Result<PathBuf> {
    crate::safe_version_id(id).map_err(anyhow::Error::msg)?;
    anyhow::ensure!(crate::storage::valid_name(id), "Invalid asset index id");
    let path = base.join("assets").join("indexes").join(format!("{id}.json"));
    crate::storage::local(base, &path).map_err(anyhow::Error::msg)?;
    Ok(path)
}

/// Asset index names can alias the same physical SHA-1 object. The asset
/// object store is content-addressed, so schedule each validated destination
/// only once. Keep the original index untouched for legacy per-name copies.
fn asset_download_tasks(index: &AssetIndex, assets_dir: &Path) -> Result<Vec<DownloadTask>> {
    let mut tasks = Vec::new();
    let mut seen: HashSet<&str> = HashSet::with_capacity(index.objects.len());
    for obj in index.objects.values() {
        if obj.hash.len() != 40 || !obj.hash.bytes().all(|c| c.is_ascii_hexdigit()) {
            bail!("Invalid asset hash");
        }
        if !seen.insert(obj.hash.as_str()) {
            continue;
        }
        let prefix = &obj.hash[..2];
        tasks.push(DownloadTask {
            url: format!("https://resources.download.minecraft.net/{prefix}/{}", obj.hash),
            path: assets_dir.join("objects").join(prefix).join(&obj.hash),
            sha1: Some(obj.hash.clone()),
            trust_existing: true,
        });
    }
    Ok(tasks)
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
    let manifest=manifest?;
    let target_id=if raw_mc_ver=="latest"{manifest.latest.release}else{raw_mc_ver.to_owned()};
    let selected=manifest.versions.into_iter().find(|v|v.id==target_id).context("Version not in official manifest")?;
    let digest=selected.sha1.as_deref().context("Missing version metadata checksum; connect once to refresh the manifest")?;
    let u=reqwest::Url::parse(&selected.url)?;
    anyhow::ensure!(u.scheme()=="https" && u.username().is_empty() && u.password().is_none()
        && u.port_or_known_default()==Some(443) && matches!(u.host_str(),Some("piston-meta.mojang.com"|"piston-data.mojang.com"|"launchermeta.mojang.com")),"Unexpected version metadata publisher");
    let version_dir=versions.join(&target_id);
    let version_json_path=version_dir.join(format!("{target_id}.json"));
    let version:VersionDetails=launch_json_checked(client,u.as_str(),base_dir,&version_json_path,on_log,Some(digest)).await?;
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

    let mut java_requirement=java_requirement(&version.id,loader,version.java_version.as_ref())?;
    let mut override_legacy_game_args: Option<Vec<String>> = None;

    match loader {
        LoaderKind::Fabric | LoaderKind::Quilt => {
            let profile = fetch_loader_profile(client, base_dir, &version.id, loader, on_log).await?;
            merge_loader_java(&mut java_requirement,profile.java_version.as_ref())?;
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
            crate::storage::local(base_dir, &vanilla_jar).map_err(anyhow::Error::msg)?;
            download_checked(client, &client_dl.url, &vanilla_jar, Some(&client_dl.sha1)).await?;

            let cache_dir = base_dir.join("cache").join("optifine");
            crate::storage::local(base_dir, &cache_dir).map_err(anyhow::Error::msg)?;
            tokio::fs::create_dir_all(&cache_dir).await?;
            let installer_jar = cache_dir.join(&of.filename);
            crate::storage::local(base_dir, &installer_jar).map_err(anyhow::Error::msg)?;
            let official_digest=crate::artifact_trust::optifine(base_dir,&installer_jar,&of.filename).await?;

            let ver_tag = format!("{}_{}_{}", of.mcversion, of.of_type, of.patch);
            let patched_jar = libraries_dir
                .join("optifine")
                .join("OptiFine")
                .join(&ver_tag)
                .join(format!("OptiFine-{ver_tag}.jar"));
            crate::storage::local(base_dir, &patched_jar).map_err(anyhow::Error::msg)?;
            let patched_source=format!("OptiFine:{official_digest}:{}",client_dl.sha1);
            if crate::artifact_trust::checked_receipt(base_dir,&patched_jar,&patched_source,128*1024*1024).await?.is_none() {
                let parent = patched_jar.parent().context("Missing OptiFine output directory")?;
                tokio::fs::create_dir_all(parent).await?;
                // Never expose partial output when patching fails, is cancelled, or
                // the JVM hangs. Keep any prior cache until a valid jar is ready.
                let staging = tempfile::Builder::new().prefix(".patch-").tempdir_in(parent)?;
                let candidate = staging.path().join("patched.jar");
                let java_exe=compatible_installer_java(client,base_dir,&java_requirement,on_log,on_progress,concurrency).await?;
                on_log("Патчинг клиента OptiFine...".to_string());
                let mut cmd = tokio::process::Command::new(&java_exe);
                cmd.arg("-cp")
                    .arg(&installer_jar)
                    .arg("optifine.Patcher")
                    .arg(&vanilla_jar)
                    .arg(&installer_jar)
                    .arg(&candidate)
                    .stdout(std::process::Stdio::piped())
                    .stderr(std::process::Stdio::piped());
                #[cfg(windows)]
                cmd.creation_flags(0x0800_0000);
                let (status, _, _, _) = run_bounded_installer(cmd).await.context("OptiFine patcher unavailable")?;
                anyhow::ensure!(status.success(), "INSTALLER_EXIT: {status}");
                anyhow::ensure!(is_nonempty_jar(&candidate), "Invalid OptiFine patch output");
                crate::storage::local(base_dir, &patched_jar).map_err(anyhow::Error::msg)?;
                tokio::fs::rename(&candidate, &patched_jar).await?;
                crate::artifact_trust::write_receipt(base_dir,&patched_jar,&patched_source,128*1024*1024).await?;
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
                &java_requirement,
                on_log,
                on_progress,
                concurrency,
            )
            .await?;
            merge_loader_java(&mut java_requirement,profile.java_version.as_ref())?;
            if loader == LoaderKind::ForgeOptiFine {
                let of = pick_optifine_for_mc(client, &version.id).await?;
                let mods_dir = game_dir.join("mods");
                tokio::fs::create_dir_all(&mods_dir).await?;
                let dest = mods_dir.join(&of.filename);
                crate::storage::local(base_dir, &dest).map_err(anyhow::Error::msg)?;
                crate::artifact_trust::optifine(base_dir,&dest,&of.filename).await?;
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
                // Cached installer libraries bypass the download queue, so
                // validate their entire path as well, even if already present.
                crate::storage::local(base_dir, &dest).map_err(anyhow::Error::msg)?;
                let present = dest.metadata().is_ok_and(|m| m.is_file() && m.len() > 0);
                if let Some(u) = url {
                    if !present || sha1.is_some() {
                        downloads.push(DownloadTask {
                            url: u,
                            path: dest.clone(),
                            sha1,
                            trust_existing: false,
                        });
                    }
                } else {
                    anyhow::ensure!(present, "Missing installer-generated library");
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

    let index_path = asset_index_path(base_dir, &version.asset_index.id)?;
    download_with_sha1(
        client,
        &version.asset_index.url,
        &index_path,
        &version.asset_index.sha1,
    )
    .await?;

    let asset_index: AssetIndex =
        serde_json::from_str(&tokio::fs::read_to_string(&index_path).await?)?;
    downloads.extend(asset_download_tasks(&asset_index, &assets_dir)?);

    on_log(format!("Проверка и загрузка файлов ({} шт.)...", downloads.len()));
    let mut checked = HashSet::new();
    for task in &downloads {
        anyhow::ensure!(task.path.file_name().and_then(|name|name.to_str()).is_some_and(crate::storage::valid_name), "Invalid launch artifact filename");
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

    let extract_to = natives_dir.clone();
    tokio::task::spawn_blocking(move || -> Result<()> {
        for jar in native_jars {
            extract_natives(&jar, &extract_to)?;
        }
        Ok(())
    }).await??;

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
        java_requirement,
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


// Export uses the same loader metadata selection as launch, but performs no
// installation and never guesses a fabricated dependency version.
const EXPORT_METADATA_LIMIT:usize=4*1024*1024;
async fn export_json<T:serde::de::DeserializeOwned>(request:reqwest::RequestBuilder)->Result<T>{
    let mut response=request.timeout(Duration::from_secs(8)).send().await?.error_for_status()?;
    if response.content_length().is_some_and(|n|n>EXPORT_METADATA_LIMIT as u64){bail!("Oversized loader metadata");}
    let mut data=Vec::new();
    while let Some(chunk)=response.chunk().await?{
        if data.len().saturating_add(chunk.len())>EXPORT_METADATA_LIMIT{bail!("Oversized loader metadata");}
        data.extend_from_slice(&chunk);
    }
    Ok(serde_json::from_slice(&data)?)
}
async fn export_cached_json<T:serde::de::DeserializeOwned>(base:&Path,path:&Path)->Result<Option<T>>{
    crate::storage::local(base,path).map_err(anyhow::Error::msg)?;
    let Ok(meta)=tokio::fs::metadata(path).await else{return Ok(None);};
    if !meta.is_file()||meta.len()>EXPORT_METADATA_LIMIT as u64{return Ok(None);}
    let file=tokio::fs::File::open(path).await?;
    use tokio::io::AsyncReadExt;
    let mut reader=file.take(EXPORT_METADATA_LIMIT as u64+1);
    let mut bytes=Vec::new();reader.read_to_end(&mut bytes).await?;
    if bytes.len()>EXPORT_METADATA_LIMIT{return Ok(None);}
    Ok(serde_json::from_slice(&bytes).ok())
}
fn exact_forge_metadata(json:&serde_json::Value,mc:&str,id:&str,coordinate:&str)->bool{
    json.get("id").and_then(|v|v.as_str())==Some(id)&&
        json.get("inheritsFrom").and_then(|v|v.as_str())==Some(mc)&&
        json.get("libraries").and_then(|v|v.as_array()).is_some_and(|libs|libs.iter().any(|lib|{
            lib.get("name").and_then(|v|v.as_str()).is_some_and(|name|name==coordinate||name.strip_prefix(coordinate).is_some_and(|suffix|suffix.starts_with(':')))
        }))
}
fn valid_export_loader_version(v:&str)->bool {
    !v.is_empty()&&v.len()<=128&&v.as_bytes()[0].is_ascii_digit()&&crate::safe_version_id(v).is_ok()
}
async fn installed_export_loader(base:&Path,mc:&str,loader:LoaderKind)->Result<Option<String>>{
    let versions=base.join("versions");
    crate::storage::local(base,&versions).map_err(anyhow::Error::msg)?;
    let Ok(mut dirs)=tokio::fs::read_dir(&versions).await else{return Ok(None);};
    let prefix=match loader{
        LoaderKind::Forge=>format!("{mc}-forge-"),
        LoaderKind::NeoForge=>format!("neoforge-{}.",neoforge_prefix_for_mc(mc).context("Unsupported NeoForge version")?),
        _=>return Ok(None),
    };
    let mut found=None;
    while let Some(entry)=dirs.next_entry().await?{
        let Some(id)=entry.file_name().to_str().map(str::to_owned) else{continue;};
        let Some(rest)=id.strip_prefix(&prefix) else{continue;};
        let v=if loader==LoaderKind::Forge{rest.to_owned()}else{id.trim_start_matches("neoforge-").to_owned()};
        if !valid_export_loader_version(&v){continue;}
        let path=entry.path().join(format!("{id}.json"));
        let Some(json):Option<serde_json::Value>=export_cached_json(base,&path).await? else{continue;};
        let coordinate=if loader==LoaderKind::Forge{format!("net.minecraftforge:forge:{mc}-{v}")}else{format!("net.neoforged:neoforge:{v}")};
        if !exact_forge_metadata(&json,mc,&id,&coordinate){continue;}
        if found.as_ref().is_some_and(|old|old!=&v){return Ok(None);}
        found=Some(v);
    }
    Ok(found)
}
pub(crate) async fn resolve_export_version(client:&reqwest::Client,base:&Path,requested:&str,loader:&str)->Result<(String,Option<(&'static str,String)>)>{
    let result=async{
        crate::safe_version_id(requested).map_err(anyhow::Error::msg)?;
        let mc=if requested=="latest"{
            let path=base.join("versions/version_manifest_v2.json");
            let manifest:VersionManifest=match export_cached_json(base,&path).await?{
                Some(manifest)=>manifest,
                None=>export_json(client.get(MANIFEST_URL)).await?,
            };
            manifest.latest.release
        }else{requested.to_owned()};
        crate::safe_version_id(&mc).map_err(anyhow::Error::msg)?;
        let pair=match loader{
            ""|"vanilla"=>None,
            "fabric"|"quilt"=>{
                let (name,api,key)=if loader=="fabric"{("Fabric","https://meta.fabricmc.net/v2","fabric-loader")}else{("Quilt","https://meta.quiltmc.org/v3","quilt-loader")};
                let cache=base.join("versions").join(&mc).join(format!("{name}-loaders.json"));
                let cached:Option<Vec<MetaLoaderEntry>>=export_cached_json(base,&cache).await?;
                let entries=match cached{Some(entries) if !entries.is_empty()=>entries,_=>export_json(client.get(format!("{api}/versions/loader/{mc}"))).await?};
                let version=entries.into_iter().next().context("No loader version")?.loader.version;
                Some((key,version))
            }
            "forge"=>{
                if let Some(version)=installed_export_loader(base,&mc,LoaderKind::Forge).await?{Some(("forge",version))}
                else{
                    #[derive(Deserialize)]struct Promos{promos:HashMap<String,String>}
                    let fp:Promos=export_json(client.get("https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json")).await?;
                    Some(("forge",fp.promos.get(&format!("{mc}-recommended")).or_else(||fp.promos.get(&format!("{mc}-latest"))).context("No Forge version")?.clone()))
                }
            }
            "neoforge"=>{
                if let Some(version)=installed_export_loader(base,&mc,LoaderKind::NeoForge).await?{Some(("neoforge",version))}
                else{
                    #[derive(Deserialize)]struct Releases{versions:Vec<String>}
                    let prefix=format!("{}.",neoforge_prefix_for_mc(&mc).context("Unsupported NeoForge version")?);
                    let versions:Releases=export_json(client.get("https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge")).await?;
                    let available=versions.versions.iter().filter(|v|v.starts_with(&prefix)).collect::<Vec<_>>();
                    let version=available.iter().rev().find(|v|!v.contains("-beta")).or_else(||available.last()).context("No NeoForge version")?;
                    Some(("neoforge",(**version).clone()))
                }
            }
            _=>bail!("EXPORT_UNSUPPORTED_LOADER"),
        };
        if pair.as_ref().is_some_and(|(_,v)|!valid_export_loader_version(v)){bail!("Invalid loader metadata");}
        Ok((mc,pair))
    }.await;
    result.map_err(|e:anyhow::Error|{
        if e.to_string()=="EXPORT_UNSUPPORTED_LOADER"{e}else{anyhow::anyhow!("EXPORT_LOADER_VERSION_UNAVAILABLE")}
    })
}

#[cfg(test)]
mod export_version_tests {
    use super::*;
    #[tokio::test]
    async fn installer_output_is_bounded_and_offline_profile_is_exact(){
        use tokio::io::AsyncWriteExt;
        let (mut writer,reader)=tokio::io::duplex(8192);
        let drain=tokio::spawn(drain_installer_output(reader));
        writer.write_all(&vec![b'a';INSTALLER_LOG_CAP+4096]).await.unwrap();drop(writer);
        let (retained,truncated)=drain.await.unwrap().unwrap();
        assert_eq!(retained.len(),INSTALLER_LOG_CAP);assert!(truncated);
        let base=tempfile::tempdir().unwrap();
        let id="1.21.1-forge-52.1.0";let dir=base.path().join("versions").join(id);std::fs::create_dir_all(&dir).unwrap();
        let file=dir.join(format!("{id}.json"));
        let valid=serde_json::json!({"id":id,"inheritsFrom":"1.21.1","mainClass":"test.Main","libraries":[{"name":"net.minecraftforge:forge:1.21.1-52.1.0"}]});
        std::fs::write(&file,valid.to_string()).unwrap();
        assert!(offline_forge_profile(base.path(),"1.21.1",LoaderKind::Forge).await.unwrap().is_some());
        let mut bad=valid;bad["inheritsFrom"]=serde_json::json!("1.20.1");
        std::fs::write(&file,bad.to_string()).unwrap();
        assert!(offline_forge_profile(base.path(),"1.21.1",LoaderKind::Forge).await.unwrap().is_none());
    }
    #[tokio::test]
    async fn selected_forge_profile_does_not_accept_substring_matches_or_wrong_main() {
        let root=tempfile::tempdir().unwrap();
        let base=root.path();
        let mc="1.12.2";
        let expected="1.12.2-forge-14.23.5.2860";
        let coordinate="net.minecraftforge:forge:1.12.2-14.23.5.2860";
        let old="1.12.2-forge1.12.2-14.23.5.2860";
        let wrong="1.12.2-forge-wrong-14.23.5.2860";
        let write=|name:&str,inherits:&str,lib:&str,main:Option<&str>|{
            let dir=base.join("versions").join(name);
            std::fs::create_dir_all(&dir).unwrap();
            std::fs::write(dir.join(format!("{name}.json")),serde_json::json!({"id":name,"inheritsFrom":inherits,"mainClass":main,"libraries":[{"name":lib}]}).to_string()).unwrap();
        };
        write(expected,"1.12.1",coordinate,Some("fixture.Main"));
        write(wrong,mc,"net.minecraftforge:forge:1.12.2-14.23.5.28600",Some("fixture.Main"));
        write(old,mc,coordinate,None);
        assert!(selected_installed_forge(base,mc,expected,LoaderKind::Forge).await.unwrap().is_none());
        write(old,mc,coordinate,Some("fixture.Main"));
        assert_eq!(selected_installed_forge(base,mc,expected,LoaderKind::Forge).await.unwrap().unwrap().id,old);
        write(wrong,mc,coordinate,Some("fixture.Main"));
        assert!(selected_installed_forge(base,mc,expected,LoaderKind::Forge).await.is_err());
        write(expected,mc,coordinate,Some("fixture.Main"));
        assert_eq!(selected_installed_forge(base,mc,expected,LoaderKind::Forge).await.unwrap().unwrap().id,expected);
    }

    #[tokio::test]
    async fn offline_export_loader_metadata_is_exact_or_unavailable(){
        let root=tempfile::tempdir().unwrap();
        let cache=root.path().join("versions/1.21.1");std::fs::create_dir_all(&cache).unwrap();
        std::fs::write(cache.join("Fabric-loaders.json"),r#"[{"loader":{"version":"0.16.14"}},{"loader":{"version":"0.16.12"}}]"#).unwrap();
        let client=reqwest::Client::new();
        let (mc,pair)=resolve_export_version(&client,root.path(),"1.21.1","fabric").await.unwrap();
        assert_eq!(mc,"1.21.1");assert_eq!(pair,Some(("fabric-loader","0.16.14".to_owned())));
        for v in ["52.1.0","52.1.1"]{
            let id=format!("1.21.1-forge-{v}");let dir=root.path().join("versions").join(&id);
            std::fs::create_dir_all(&dir).unwrap();
            std::fs::write(dir.join(format!("{id}.json")),serde_json::json!({"id":id,"inheritsFrom":"1.21.1","libraries":[{"name":format!("net.minecraftforge:forge:1.21.1-{v}")}]}).to_string()).unwrap();
            if v=="52.1.0"{assert_eq!(installed_export_loader(root.path(),"1.21.1",LoaderKind::Forge).await.unwrap(),Some(v.into()));}
        }
        assert_eq!(installed_export_loader(root.path(),"1.21.1",LoaderKind::Forge).await.unwrap(),None);
        assert!(!valid_export_loader_version("latest"));assert!(!valid_export_loader_version("../bad"));
    }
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
    #[serde(default)] java_version:Option<JavaVersionInfo>,
    #[serde(default)]
    libraries: Vec<ForgeLibrary>,
}

#[derive(Deserialize)]
struct ForgeLibrary {
    name: String,
    url: Option<String>,
    downloads: Option<LibraryDownloads>,
}

// Installed metadata must describe the exact requested Minecraft and loader,
// not merely a folder containing a similar version substring.
async fn offline_forge_profile(base:&Path,mc:&str,loader:LoaderKind)->Result<Option<ForgeVersionJson>>{
    let Some(version)=installed_export_loader(base,mc,loader).await? else{return Ok(None);};
    let (id,coordinate)=if loader==LoaderKind::Forge{
        (format!("{mc}-forge-{version}"),format!("net.minecraftforge:forge:{mc}-{version}"))
    }else if loader==LoaderKind::NeoForge{
        (format!("neoforge-{version}"),format!("net.neoforged:neoforge:{version}"))
    }else{return Ok(None);};
    let path=base.join("versions").join(&id).join(format!("{id}.json"));
    let Some(json):Option<serde_json::Value>=export_cached_json(base,&path).await? else{return Ok(None);};
    Ok(verified_forge_profile(json, mc, &id, &coordinate))
}

fn verified_forge_profile(json: serde_json::Value, mc: &str, id: &str, coordinate: &str) -> Option<ForgeVersionJson> {
    if !exact_forge_metadata(&json, mc, id, coordinate) { return None; }
    let profile: ForgeVersionJson = serde_json::from_value(json).ok()?;
    // A loader without a concrete main class must not silently launch Vanilla.
    profile.main_class.as_deref().filter(|name| !name.trim().is_empty())?;
    Some(profile)
}

async fn selected_installed_forge(base: &Path, mc: &str, expected: &str, loader: LoaderKind) -> Result<Option<ForgeVersionJson>> {
    let coordinate = match loader {
        LoaderKind::Forge => {
            let prefix = format!("{mc}-forge-");
            let version = expected.strip_prefix(&prefix).context("Invalid expected Forge id")?;
            format!("net.minecraftforge:forge:{mc}-{version}")
        }
        LoaderKind::NeoForge => {
            let version = expected.strip_prefix("neoforge-").context("Invalid expected NeoForge id")?;
            format!("net.neoforged:neoforge:{version}")
        }
        _ => bail!("Unsupported installer loader"),
    };
    let versions = base.join("versions");
    let canonical = versions.join(expected).join(format!("{expected}.json"));
    if let Some(json) = export_cached_json::<serde_json::Value>(base, &canonical).await? {
        if let Some(profile) = verified_forge_profile(json, mc, expected, &coordinate) { return Ok(Some(profile)); }
    }
    // Older Forge installers choose a different directory name. Accept only
    // an exact game/loader Maven coordinate, never first substring match.
    if loader != LoaderKind::Forge { return Ok(None); }
    let Ok(mut dirs)=tokio::fs::read_dir(&versions).await else { return Ok(None); };
    let prefix = format!("{mc}-forge");
    let mut matched = None;
    while let Some(entry) = dirs.next_entry().await? {
        let Some(name) = entry.file_name().to_str().map(str::to_owned) else { continue; };
        if name == expected || !name.starts_with(&prefix) || crate::safe_version_id(&name).is_err() || !entry.file_type().await?.is_dir() || crate::is_reparse_or_symlink(&entry.path()) { continue; }
        let path = entry.path().join(format!("{name}.json"));
        let Some(json) = export_cached_json::<serde_json::Value>(base, &path).await? else { continue; };
        if let Some(profile) = verified_forge_profile(json, mc, &name, &coordinate) {
            anyhow::ensure!(matched.is_none(), "Ambiguous installed Forge profiles");
            matched = Some(profile);
        }
    }
    Ok(matched)
}
const INSTALLER_LOG_CAP:usize=64*1024;
async fn drain_installer_output<R:tokio::io::AsyncRead+Unpin>(mut reader:R)->std::io::Result<(Vec<u8>,bool)>{
    use tokio::io::AsyncReadExt;
    let mut buffer=[0;8192];let mut retained=Vec::new();let mut truncated=false;
    loop{
        let n=reader.read(&mut buffer).await?;if n==0{break;}
        let keep=(INSTALLER_LOG_CAP-retained.len()).min(n);
        retained.extend_from_slice(&buffer[..keep]);truncated|=keep<n;
    }
    Ok((retained,truncated))
}
async fn run_bounded_installer(mut cmd:tokio::process::Command)->Result<(std::process::ExitStatus,Vec<u8>,Vec<u8>,bool)>{
    let mut child=cmd.kill_on_drop(true).spawn()?;
    let out=child.stdout.take().context("Installer stdout unavailable")?;
    let err=child.stderr.take().context("Installer stderr unavailable")?;
    let pipes=async{tokio::try_join!(drain_installer_output(out),drain_installer_output(err))};
    tokio::pin!(pipes);
    let mut captured=None;
    // The installer can legitimately take minutes on first install, but it
    // must not hold launch/instance locks forever. Only our installed child is
    // subject to kill-on-drop; no external process enumeration or termination.
    let status=tokio::time::timeout(Duration::from_secs(10*60),async{
        tokio::select!{
            status=child.wait()=>status,
            data=&mut pipes=>{
                captured=Some(data?);
                child.wait().await
            }
        }
    }).await.context("INSTALLER_TIMEOUT")??;
    if captured.is_none(){
        // A service/descendant may retain pipe handles after the installer exits.
        if let Ok(Ok(data))=tokio::time::timeout(Duration::from_millis(1500),&mut pipes).await{captured=Some(data);}
    }
    let ((out,o), (err,e))=captured.unwrap_or(((Vec::new(),true),(Vec::new(),true)));
    Ok((status,out,err,o||e))
}

async fn compatible_installer_java(client:&reqwest::Client,base:&Path,req:&JavaRequirement,log:&LogFn,progress:&ProgressFn,concurrency:usize)->Result<PathBuf>{
    if !req.component.is_empty(){if let Ok(path)=crate::java::ensure_runtime(client,base,&req.component,req.major,false,log,progress,concurrency).await{return Ok(path)}}
    let list=crate::java::discover(base).await;let runtime=crate::java::select_installed(&list,req.major,"auto").context("JAVA_COMPATIBLE_RUNTIME_REQUIRED")?;Ok(PathBuf::from(runtime.path))
}
async fn install_forge_or_neoforge(
    client: &reqwest::Client,
    base_dir: &Path,
    mc_version: &str,
    loader: LoaderKind,
    java_requirement: &JavaRequirement,
    on_log: &LogFn,
    on_progress: &ProgressFn,
    concurrency: usize,
) -> Result<ForgeVersionJson> {
    let selection:Result<_>=async {Ok(match loader {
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
    })}.await;
    let (expected_id,installer_url,display_name)=match selection{
        Ok(value)=>value,
        Err(e) if e.downcast_ref::<reqwest::Error>().is_some_and(|r|r.is_connect()||r.is_timeout()||r.status().is_some_and(|status|status.is_server_error()))=>{
            if let Some(profile)=offline_forge_profile(base_dir,mc_version,loader).await?{
                let _loaded=crate::activity::lock(base_dir,&format!("loader-{}",profile.id.to_ascii_lowercase()),false).map_err(anyhow::Error::msg)?;
                on_log("Loader API unavailable; using exact installed profile".into());
                return Ok(profile);
            }
            return Err(e.context("No unambiguous installed loader profile available offline"));
        }
        Err(e)=>return Err(e),
    };
    crate::safe_version_id(&expected_id).map_err(anyhow::Error::msg)?;
    // Installer writes shared libraries/profiles: do not run two installers
    // for the same selected version across instances/launcher processes.
    let _installation=crate::activity::lock(base_dir,&format!("loader-{}",expected_id.to_ascii_lowercase()),false).map_err(anyhow::Error::msg)?;

    let json_path = base_dir.join("versions").join(&expected_id).join(format!("{expected_id}.json"));
    crate::storage::local(base_dir, &json_path).map_err(anyhow::Error::msg)?;
    if let Some(profile) = selected_installed_forge(base_dir, mc_version, &expected_id, loader).await? {
        return Ok(profile);
    }

    // Инсталлятор Forge/NeoForge требует файл launcher_profiles.json в корне .minecraft
    let profiles_path = base_dir.join("launcher_profiles.json");
    crate::storage::local(base_dir,&profiles_path).map_err(anyhow::Error::msg)?;
    if !profiles_path.try_exists()? {
        use tokio::io::AsyncWriteExt;
        match tokio::fs::OpenOptions::new().write(true).create_new(true).open(&profiles_path).await{
            Ok(mut file)=>file.write_all(br#"{"profiles":{}}"#).await?,
            Err(e) if e.kind()==std::io::ErrorKind::AlreadyExists=>{},
            Err(e)=>return Err(e.into())
        }
    }

    on_log(format!("Скачивание установщика {display_name}..."));
    let work_dir = base_dir.join("versions").join(&expected_id);
    tokio::fs::create_dir_all(&work_dir).await?;
    let installer_jar = work_dir.join("installer.jar");
    crate::artifact_trust::forge(base_dir,&installer_jar,&installer_url).await?;

    let java_exe=compatible_installer_java(client,base_dir,java_requirement,on_log,on_progress,concurrency).await?;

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

    let (status,stdout,stderr,truncated)=run_bounded_installer(cmd).await.with_context(||format!("Не удалось завершить установщик {display_name}"))?;
    let _=tokio::fs::remove_file(&installer_jar).await;
    if !status.success(){
        let err_txt=String::from_utf8_lossy(&stderr);
        let out_txt=String::from_utf8_lossy(&stdout);
        on_log(format!("Установщик {display_name}: {status}; {}{}",if truncated{"вывод ограничен\n"}else{""},format!("{out_txt}\n{err_txt}")));
        bail!("INSTALLER_EXIT: {status}");
    }

    if let Some(profile) = selected_installed_forge(base_dir, mc_version, &expected_id, loader).await? {
        return Ok(profile);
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

pub async fn download_checked(
    client: &reqwest::Client, url: &str, path: &Path, expected: Option<&str>,
) -> Result<()> {
    stream_file(client, url, path, expected, u64::MAX, |_, _| {}).await?;
    Ok(())
}

// Resume only a single interrupted transfer within its disposable staging file.
// Expected SHA-1 or a strong entity tag protects against stitching different
// versions together; a server which ignores Range causes a clean restart.
fn complete_content_range(value: &reqwest::header::HeaderValue, start: u64) -> Option<u64> {
    let (interval,total)=value.to_str().ok()?.strip_prefix("bytes ")?.split_once('/')?;
    let (first,last)=interval.split_once('-')?;
    let (first,last,total)=(first.parse::<u64>().ok()?,last.parse::<u64>().ok()?,total.parse::<u64>().ok()?);
    (first==start && last>=first && last.checked_add(1)==Some(total)).then_some(total)
}
fn strong_etag(response: &reqwest::Response) -> Option<reqwest::header::HeaderValue> {
    response.headers().get(reqwest::header::ETAG).filter(|v| {
        v.to_str().is_ok_and(|s| s.len()>=2 && s.starts_with('"') && s.ends_with('"'))
    }).cloned()
}
pub async fn stream_file(
    client: &reqwest::Client, url: &str, path: &Path, expected: Option<&str>,
    limit: u64, mut on_bytes: impl FnMut(u64, u64),
) -> Result<u64> {
    use tokio::io::{AsyncSeekExt, AsyncWriteExt};
    use reqwest::header::{ACCEPT_ENCODING, CONTENT_ENCODING, CONTENT_RANGE, IF_RANGE, RANGE};
    anyhow::ensure!(path.file_name().and_then(|name|name.to_str()).is_some_and(crate::storage::valid_name), "Invalid download filename");
    if crate::is_reparse_or_symlink(path) { bail!("Linked destination"); }
    if path.try_exists()? {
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
    let _admission=crate::download_rate::acquire().await;
    let parent = path.parent().context("Missing download directory")?;
    tokio::fs::create_dir_all(parent).await?;
    let mut response = client.get(url).header(ACCEPT_ENCODING,"identity").send().await?.error_for_status()?;
    anyhow::ensure!(response.status()==reqwest::StatusCode::OK, "Unexpected download status");
    let identity_encoding = |r:&reqwest::Response| r.headers().get(CONTENT_ENCODING)
        .is_none_or(|v| v.to_str().is_ok_and(|s|s.eq_ignore_ascii_case("identity")));
    let mut total = response.content_length();
    if total.is_some_and(|n|n>limit) { bail!("Download exceeds declared size"); }
    let etag=strong_etag(&response);
    let resumable=identity_encoding(&response) && (expected.is_some() || etag.is_some());
    let _writer = crate::download_rate::acquire_write().await;
    let staged = tempfile::NamedTempFile::new_in(parent)?;
    let mut out = tokio::fs::File::from_std(staged.reopen()?);
    let mut hash = Sha1::new();
    let mut last = std::time::Instant::now();
    let mut done = 0u64;
    let mut resumed=false;
    on_bytes(0, total.unwrap_or(0));
    // Keep the staging guard until all pending asynchronous writes have
    // finished, including the error path on Windows.
    let transfer: Result<()> = async {
        loop {
            let interruption=match response.chunk().await {
                Ok(Some(chunk))=>{
                    done = done.checked_add(chunk.len() as u64).context("Oversized download")?;
                    if done > limit || total.is_some_and(|n|done>n) { bail!("Download exceeds declared size"); }
                    crate::download_rate::pace(chunk.len()).await;
                    out.write_all(&chunk).await?;
                    hash.update(&chunk);
                    if last.elapsed().as_millis() >= 80 && total.is_none_or(|n| done < n) {
                        on_bytes(done, total.unwrap_or(0));
                        last=std::time::Instant::now();
                    }
                    continue;
                }
                Ok(None) if total.is_none_or(|n|n==done)=>break,
                Ok(None)=>anyhow::anyhow!("Truncated download"),
                Err(error)=>anyhow::Error::from(error),
            };
            if resumed || !resumable || done==0 || total.is_some_and(|n|done>=n) {
                return Err(interruption);
            }
            resumed=true;
            out.flush().await?;
            let mut range=client.get(url).header(ACCEPT_ENCODING,"identity").header(RANGE,format!("bytes={done}-"));
            if let Some(tag)=&etag { range=range.header(IF_RANGE,tag.clone()); }
            let next=range.send().await?.error_for_status()?;
            anyhow::ensure!(identity_encoding(&next),"Unexpected encoding during resume");
            match next.status() {
                reqwest::StatusCode::PARTIAL_CONTENT=>{
                    let complete=next.headers().get(CONTENT_RANGE).and_then(|v|complete_content_range(v,done))
                        .context("Invalid partial download range")?;
                    anyhow::ensure!(complete<=limit && total.is_none_or(|n|n==complete),"Changed download length");
                    anyhow::ensure!(next.content_length().is_none_or(|n|n==complete-done),"Invalid partial download length");
                    if expected.is_none() {
                        anyhow::ensure!(etag.is_some() && strong_etag(&next)==etag,"Changed download entity");
                    }
                    total=Some(complete);
                }
                reqwest::StatusCode::OK=>{
                    // If-Range mismatch or no Range support: discard just the
                    // disposable prefix, never the existing destination.
                    total=next.content_length();
                    anyhow::ensure!(total.is_none_or(|n|n<=limit),"Download exceeds declared size");
                    out.set_len(0).await?;
                    out.seek(std::io::SeekFrom::Start(0)).await?;
                    done=0;hash=Sha1::new();
                    on_bytes(0,total.unwrap_or(0));
                }
                _=>bail!("Unexpected resume status"),
            }
            response=next;
        }
        out.flush().await?;
        Ok(())
    }.await;
    drop(out.into_std().await);
    transfer?;
    let actual = hex::encode(hash.finalize());
    if let Some(sha) = expected {
        if !actual.eq_ignore_ascii_case(sha) { bail!("SHA-1: expected {sha}, got {actual}"); }
    }
    if crate::is_reparse_or_symlink(path) { bail!("Linked destination"); }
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
            set.spawn(crate::download_rate::launch_priority(async move {
                if task.trust_existing
                    && task.path.file_name().and_then(|name|name.to_str()).is_some_and(crate::storage::valid_name)
                    && crate::existing_unlinked_nonempty_file(&task.path) {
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
            }));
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

const NATIVE_ENTRY_LIMIT: u64 = 128 * 1024 * 1024;
const NATIVE_ARCHIVE_LIMIT: u64 = 512 * 1024 * 1024;

fn is_nonempty_jar(path: &Path) -> bool {
    !crate::is_reparse_or_symlink(path)
        && std::fs::File::open(path)
            .ok()
            .and_then(|f| zip::ZipArchive::new(f).ok())
            .is_some_and(|archive| !archive.is_empty())
}

fn extract_natives(zip_path: &Path, dest_dir: &Path) -> Result<()> {
    extract_natives_bounded(zip_path, dest_dir, NATIVE_ENTRY_LIMIT, NATIVE_ARCHIVE_LIMIT)
}

fn extract_natives_bounded(zip_path: &Path, dest_dir: &Path, entry_limit: u64, archive_limit: u64) -> Result<()> {
    use std::io::Read;
    let file = std::fs::File::open(zip_path)?;
    let mut archive = zip::ZipArchive::new(file)?;
    anyhow::ensure!(archive.len() <= 4096, "Too many native archive entries");
    let stage = tempfile::Builder::new().prefix(".native-").tempdir_in(dest_dir)?;
    let mut files = Vec::new();
    let mut seen = HashSet::new();
    let mut total = 0u64;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i)?;
        let rel = entry.enclosed_name().context("Unsafe native archive path")?;
        if rel.starts_with("META-INF") { continue; }
        crate::storage::local(dest_dir, &dest_dir.join(&rel)).map_err(anyhow::Error::msg)?;
        if entry.is_dir() { continue; }
        anyhow::ensure!(entry.is_file() && seen.insert(rel.to_string_lossy().to_ascii_lowercase()),
            "Linked or duplicate native archive entry");
        let remaining = archive_limit.checked_sub(total).context("Oversized native archive")?;
        let limit = entry_limit.min(remaining);
        anyhow::ensure!(entry.size() <= limit, "Oversized native archive entry");
        let target = stage.path().join(&rel);
        std::fs::create_dir_all(target.parent().context("Missing native path parent")?)?;
        let mut out = std::fs::File::create_new(&target)?;
        let count = std::io::copy(&mut (&mut entry).take(limit.saturating_add(1)), &mut out)?;
        anyhow::ensure!(count == entry.size() && count <= limit, "Invalid native archive entry size");
        out.sync_all()?;
        total += count;
        files.push(rel);
    }
    // All entries have been validated and decoded before any existing native
    // file is replaced. Publication uses same-volume atomic renames.
    for rel in files {
        let target = dest_dir.join(&rel);
        crate::storage::local(dest_dir, &target).map_err(anyhow::Error::msg)?;
        std::fs::create_dir_all(target.parent().context("Missing native path parent")?)?;
        std::fs::rename(stage.path().join(&rel), target)?;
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
    let entry = matches
        .iter()
        .rfind(|x| !x.patch.to_lowercase().contains("pre"))
        .or_else(|| matches.last())
        .cloned()
        .context("OptiFine version unavailable")?;
    for component in [&entry.mcversion, &entry.of_type, &entry.patch, &entry.filename] {
        crate::safe_version_id(component).map_err(anyhow::Error::msg)?;
        anyhow::ensure!(crate::storage::valid_name(component), "Invalid OptiFine metadata");
    }
    anyhow::ensure!(entry.filename.to_ascii_lowercase().ends_with(".jar"), "Invalid OptiFine filename");
    Ok(entry)
}

fn extract_embedded_launchwrapper(installer: &Path, libraries: &Path) -> Result<Option<PathBuf>> {
    use std::io::Read;
    let file = std::fs::File::open(installer)?;
    let mut zip = zip::ZipArchive::new(file)?;
    anyhow::ensure!(zip.len() <= 65536, "Too many OptiFine archive entries");
    let version = match zip.by_name("launchwrapper-of.txt") {
        Ok(mut entry) => {
            anyhow::ensure!(entry.is_file() && entry.size() <= 256, "Invalid launchwrapper metadata");
            let mut s = String::new();
            (&mut entry).take(257).read_to_string(&mut s)?;
            anyhow::ensure!(s.len() <= 256, "Invalid launchwrapper metadata");
            s.trim().to_owned()
        }
        Err(zip::result::ZipError::FileNotFound) => return Ok(None),
        Err(e) => return Err(e.into()),
    };
    if version.is_empty() { return Ok(None); }
    crate::safe_version_id(&version).map_err(anyhow::Error::msg)?;
    anyhow::ensure!(crate::storage::valid_name(&version), "Invalid launchwrapper version");
    let filename = format!("launchwrapper-of-{version}.jar");
    let target = libraries.join("optifine").join("launchwrapper-of").join(&version).join(&filename);
    crate::storage::local(libraries, &target).map_err(anyhow::Error::msg)?;
    // Only use the embedded entry from the verified publisher archive.
    let mut entry = match zip.by_name(&filename) {
        Ok(entry) => entry,
        Err(zip::result::ZipError::FileNotFound) => return Ok(None),
        Err(e) => return Err(e.into()),
    };
    const LIMIT: u64 = 64 * 1024 * 1024;
    anyhow::ensure!(entry.is_file() && entry.size() <= LIMIT, "Oversized launchwrapper archive");
    let parent = target.parent().context("Missing launchwrapper directory")?;
    std::fs::create_dir_all(parent)?;
    let mut stage = tempfile::NamedTempFile::new_in(parent)?;
    let count = std::io::copy(&mut (&mut entry).take(LIMIT + 1), &mut stage)?;
    anyhow::ensure!(count == entry.size() && count <= LIMIT, "Invalid launchwrapper size");
    stage.as_file().sync_all()?;
    anyhow::ensure!(is_nonempty_jar(stage.path()), "Invalid embedded launchwrapper archive");
    crate::storage::local(libraries, &target).map_err(anyhow::Error::msg)?;
    stage.persist(&target)?;
    Ok(Some(target))
}

async fn extract_optifine_launchwrapper(
    client: &reqwest::Client,
    installer_jar: &Path,
    libraries_dir: &Path,
) -> Result<PathBuf> {
    let installer = installer_jar.to_owned();
    let libraries = libraries_dir.to_owned();
    let extracted = tokio::task::spawn_blocking(move || extract_embedded_launchwrapper(&installer, &libraries)).await??;
    if let Some(path) = extracted { return Ok(path); }
    let fallback = libraries_dir.join("net/minecraft/launchwrapper/1.12/launchwrapper-1.12.jar");
    crate::storage::local(libraries_dir, &fallback).map_err(anyhow::Error::msg)?;
    download_checked(
        client,
        "https://libraries.minecraft.net/net/minecraft/launchwrapper/1.12/launchwrapper-1.12.jar",
        &fallback,
        Some("111e7bea9c968cdb3d06ef4632bf7ff0824d0f36"),
    ).await?;
    anyhow::ensure!(is_nonempty_jar(&fallback), "Invalid launchwrapper archive");
    Ok(fallback)
}


#[cfg(test)]
mod native_archive_tests {
    use super::*;
    use std::io::{Cursor, Write};

    fn zip_bytes(entries: &[(&str, &[u8])]) -> Vec<u8> {
        let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for (name, data) in entries {
            zip.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
            zip.write_all(data).unwrap();
        }
        zip.finish().unwrap().into_inner()
    }

    #[test]
    fn native_archive_is_staged_and_rejects_traversal_duplicates_and_expansion() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join("natives");
        std::fs::create_dir(&dir).unwrap();
        std::fs::write(dir.join("existing.dll"), b"old").unwrap();
        let file = root.path().join("natives.jar");
        for bad in [
            zip_bytes(&[("existing.dll", b"new"), ("../outside.dll", b"evil")]),
            zip_bytes(&[("existing.dll", b"new"), ("EXISTING.DLL", b"collision")]),
            zip_bytes(&[("existing.dll", b"new"), ("large.dll", b"123456789")]),
        ] {
            std::fs::write(&file, bad).unwrap();
            assert!(extract_natives_bounded(&file, &dir, 8, 12).is_err());
            assert_eq!(std::fs::read(dir.join("existing.dll")).unwrap(), b"old");
            assert!(!root.path().join("outside.dll").exists());
            assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);
        }
        std::fs::write(&file, zip_bytes(&[("existing.dll", b"new"), ("nested/ok.dll", b"yes")])).unwrap();
        extract_natives_bounded(&file, &dir, 8, 12).unwrap();
        assert_eq!(std::fs::read(dir.join("existing.dll")).unwrap(), b"new");
        assert_eq!(std::fs::read(dir.join("nested/ok.dll")).unwrap(), b"yes");
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 2);
    }

    #[test]
    fn asset_index_and_embedded_launchwrapper_are_confined_and_bounded() {
        let root = tempfile::tempdir().unwrap();
        for bad in ["../escape", "C:\\escape", "file:stream", "CON", "a."] {
            assert!(asset_index_path(root.path(), bad).is_err(), "{bad}");
        }
        assert_eq!(asset_index_path(root.path(), "36").unwrap(), root.path().join("assets/indexes/36.json"));
        let libs = root.path().join("libraries");
        std::fs::create_dir(&libs).unwrap();
        let file = root.path().join("installer.jar");
        let nested = zip_bytes(&[("test.class", b"fake")]);
        for bad in ["../escape".to_owned(), "x".repeat(257), "C:\\escape".to_owned()] {
            std::fs::write(&file, zip_bytes(&[("launchwrapper-of.txt", bad.as_bytes())])).unwrap();
            assert!(extract_embedded_launchwrapper(&file, &libs).is_err());
            assert_eq!(std::fs::read_dir(&libs).unwrap().count(), 0);
        }
        std::fs::write(&file, zip_bytes(&[("launchwrapper-of.txt", b"2.3"), ("launchwrapper-of-2.3.jar", &nested)])).unwrap();
        let path = extract_embedded_launchwrapper(&file, &libs).unwrap().unwrap();
        assert_eq!(path, libs.join("optifine/launchwrapper-of/2.3/launchwrapper-of-2.3.jar"));
        assert_eq!(std::fs::read(path).unwrap(), nested);
    }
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


    // Opt-in smoke test for an EXPLICIT isolated cache. Only the version files,
    // libraries and assets are copied to a fresh temp directory. No account,
    // worlds, launcher settings or network access are involved.
    #[tokio::test]
    #[ignore = "requires PC_TEST_CACHE_PATH and PC_TEST_MC_VERSION for an isolated cache"]
    async fn real_cached_minecraft_prepares_without_external_network() {
        let source = PathBuf::from(std::env::var_os("PC_TEST_CACHE_PATH").expect("isolated cache"));
        let id = std::env::var("PC_TEST_MC_VERSION").expect("Minecraft version");
        crate::safe_version_id(&id).unwrap();
        assert!(source.is_absolute() && source.is_dir() && !crate::is_reparse_or_symlink(&source));
        let root = tempfile::tempdir().unwrap();
        fn copy_tree(src: &Path, dst: &Path) -> Result<()> {
            anyhow::ensure!(!crate::is_reparse_or_symlink(src), "Linked cache fixture path");
            std::fs::create_dir_all(dst)?;
            for item in std::fs::read_dir(src)? {
                let item=item?;
                let name=item.file_name();
                anyhow::ensure!(name.to_str().is_some_and(crate::storage::valid_name), "Invalid fixture filename");
                let path=item.path();
                anyhow::ensure!(!crate::is_reparse_or_symlink(&path), "Linked fixture entry");
                let target=dst.join(name);
                if item.file_type()?.is_dir() { copy_tree(&path, &target)?; }
                else { anyhow::ensure!(item.file_type()?.is_file(), "Invalid fixture entry type"); std::fs::copy(path,target)?; }
            }
            Ok(())
        }
        let base=root.path();
        copy_tree(&source.join("versions").join(&id), &base.join("versions").join(&id)).unwrap();
        for folder in ["libraries","assets"] { copy_tree(&source.join(folder), &base.join(folder)).unwrap(); }
        if std::env::var("PC_TEST_FETCH_MOJANG_ASSETS").as_deref() == Ok("1") {
            // Explicit optional authorization: only immutable, public, SHA-1
            // addressed Mojang resources; no metadata APIs, account, redirect or
            // modification of the original cache. Enforce verified index/size.
            let metadata:VersionDetails=serde_json::from_slice(&std::fs::read(base.join("versions").join(&id).join(format!("{id}.json"))).unwrap()).unwrap();
            assert_eq!(metadata.id,id);
            let path=asset_index_path(base,&metadata.asset_index.id).unwrap();
            let index_bytes=std::fs::read(path).unwrap();
            assert_eq!(hex::encode(Sha1::digest(&index_bytes)),metadata.asset_index.sha1.to_ascii_lowercase());
            let index:serde_json::Value=serde_json::from_slice(&index_bytes).unwrap();
            let mut tasks=Vec::new();
            let mut seen=HashSet::new();
            let mut bytes=0u64;
            for object in index["objects"].as_object().unwrap().values() {
                let hash=object["hash"].as_str().unwrap();
                assert!(hash.len()==40 && hash.bytes().all(|c|c.is_ascii_hexdigit()));
                let size=object["size"].as_u64().unwrap();
                let path=base.join("assets/objects").join(&hash[..2]).join(hash);
                crate::storage::local(base,&path).unwrap();
                if path.metadata().is_ok_and(|m|m.is_file()&&m.len()==size) || !seen.insert(hash.to_owned()) {continue;}
                bytes=bytes.checked_add(size).unwrap();
                tasks.push((format!("https://resources.download.minecraft.net/{}/{}",&hash[..2],hash),path,hash.to_owned(),size));
            }
            assert!(tasks.len()<=3000 && bytes<=256*1024*1024);
            println!("Fetching {} missing immutable Mojang assets ({} bytes) into disposable fixture only",tasks.len(),bytes);
            let client=reqwest::Client::builder().https_only(true).no_proxy().redirect(reqwest::redirect::Policy::none())
                .connect_timeout(Duration::from_secs(8)).read_timeout(Duration::from_secs(20)).timeout(Duration::from_secs(40)).build().unwrap();
            let expected=tasks.len();
            let result=tokio::time::timeout(Duration::from_secs(240),async{
                let mut pending=tasks.into_iter();
                let mut running=JoinSet::new();
                let mut complete=0;
                loop {
                    while running.len()<8 {
                        let Some((url,path,hash,size))=pending.next() else{break;};
                        let c=client.clone();
                        running.spawn(async move{
                            let count=stream_file(&c,&url,&path,Some(&hash),size,|_,_|{}).await?;
                            anyhow::ensure!(count==size,"Asset size mismatch");
                            Ok::<_,anyhow::Error>(())
                        });
                    }
                    let Some(done)=running.join_next().await else{break;};
                    done??;
                    complete+=1;
                    if complete%250==0||complete==expected{println!("Verified assets: {complete}/{expected}");}
                }
                Ok::<_,anyhow::Error>(())
            }).await.expect("Authorized asset prefetch time budget exhausted");
            result.expect("Official public Mojang asset download unavailable");
        }
        let listener=TcpListener::bind("127.0.0.1:0").await.unwrap();
        let proxy_addr=listener.local_addr().unwrap();
        drop(listener); // explicit loopback-only refused connection
        let client=reqwest::Client::builder().proxy(reqwest::Proxy::all(format!("http://{proxy_addr}")).unwrap())
            .connect_timeout(Duration::from_secs(2)).timeout(Duration::from_secs(5)).build().unwrap();
        let game=base.join("instances").join("qa-fixture");
        let log:LogFn=Arc::new(|_|{});
        let progress:ProgressFn=Arc::new(|_,_,_|{});
        let version=tokio::time::timeout(Duration::from_secs(90),
            prepare_version(&client,base,&game,&id,&log,&progress,4)).await.unwrap().unwrap();
        assert_eq!(version.minecraft_version,id);
        assert!(version.main_class.ends_with(".Main"));
        assert!(!version.classpath.is_empty() && version.classpath.iter().all(|p| p.starts_with(base) && p.metadata().is_ok_and(|m|m.is_file() && m.len()>0)));
        assert!(game.is_dir());
        println!("Cached real Minecraft {} prepared: {} classpath jars; no external network",version.id,version.classpath.len());
        if std::env::var("PC_TEST_MC_START").as_deref() != Ok("1") { return; }
        // A separate isolated game directory, a synthetic offline identity and
        // loopback-only JVM proxies (no changes to OS/network preferences).
        // No server is requested, no world is loaded, optional telemetry off.
        let java=PathBuf::from(std::env::var_os("PC_TEST_JAVA_PATH").expect("Java test path"));
        std::fs::write(game.join("options.txt"), b"telemetryOptInExtra:false\n").unwrap();
        let mut version=version;
        version.game_templates.extend(["--disableMultiplayer".into(), "--disableChat".into()]);
        let port=proxy_addr.port();
        let options=crate::runner::LaunchOptions{
            jvm_args:format!("-Djava.net.useSystemProxies=false -Dhttp.proxyHost=127.0.0.1 -Dhttp.proxyPort={port} -Dhttps.proxyHost=127.0.0.1 -Dhttps.proxyPort={port} -DsocksProxyHost=127.0.0.1 -DsocksProxyPort={port} -Dhttp.nonProxyHosts="),
            win_width:Some(640), win_height:Some(360), ..Default::default()
        };
        let auth=crate::runner::AuthPayload::default();
        let (events, mut rows)=tokio::sync::mpsc::unbounded_channel();
        let log:LogFn=Arc::new(move|line|{
            let lower=line.to_ascii_lowercase();
            // Report only curated evidence, never arbitrary game logs or tokens.
            if lower.contains("backend library") || lower.contains("lwjgl version") { let _=events.send("renderer"); }
            if lower.contains("sound engine started") || lower.contains("openal initialized") { let _=events.send("sound"); }
            if lower.contains("created:") && lower.contains("atlas") { let _=events.send("atlas"); }
            if lower.contains("crash report") || lower.contains("fatal error") { let _=events.send("error"); }
        });
        let (stop,rx)=tokio::sync::oneshot::channel();
        let runtime=crate::java::probe_runtime(&java,"manual").await.unwrap();
        assert!(crate::java::compatible(&runtime,version.java_requirement.major));
        let perf=crate::performance::options(&options,&runtime.path).unwrap();
        let plan=crate::performance::launch_plan(&version.java_requirement,&runtime,&perf,&options,2048,&version.jvm_templates,(Some(8192),Some(4096))).await.unwrap();
        let mut run=Box::pin(crate::runner::launch_game(&version,"PlanetQAFixture",&java,&plan,&options,&auth,log,rx,|_|{}));
        let readiness=async {
            let (mut renderer,mut assets,mut sound)=(false,false,false);
            while let Some(line)=rows.recv().await {
                match line { "renderer"=>renderer=true, "atlas"=>assets=true, "sound"=>sound=true, "error"=>return Err("Minecraft crash report"), _=>{} }
                if renderer && assets && sound { return Ok(()); }
            }
            Err("Game output closed before graphical initialization")
        };
        let ready=tokio::select! {
            result=run.as_mut()=>panic!("Minecraft exited before graphics were ready: {:?}",result.map_err(|_|"JAVA_EXIT")),
            result=tokio::time::timeout(Duration::from_secs(60),readiness)=>result.map_err(|_|"Graphics readiness timeout").and_then(|v|v),
        };
        // Always stop only our own actual Java child. Keep the runner alive
        // until it reaps that process; do not enumerate/kill unrelated processes.
        if ready.is_ok() {
            tokio::select! {
                result=run.as_mut()=>panic!("Minecraft exited immediately after graphical initialization: {:?}", result.map_err(|_|"JAVA_EXIT")),
                _=tokio::time::sleep(Duration::from_secs(2))=>{},
            }
        }
        let _=stop.send(());
        let outcome=tokio::time::timeout(Duration::from_secs(8), run.as_mut()).await.expect("Minecraft stop deadline").unwrap();
        assert!(outcome, "Minecraft stop was not acknowledged");
        ready.expect("Minecraft graphics startup not verified");
        println!("Real Minecraft offline Java client initialized renderer, atlas and audio; cancellation reaped our process");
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

#[cfg(test)]
mod optimization_tests {
    use super::*;
    use std::{sync::atomic::{AtomicUsize, Ordering}, time::Instant};
    use tokio::{io::{AsyncReadExt, AsyncWriteExt}, net::TcpListener};

    // Local, disposable HTTP fixture: count actual physical requests/bytes.
    // The old one-task-per-name planner and the new planner both execute the
    // real downloader with identical payloads/concurrency; no Mojang network.
    #[tokio::test]
    async fn optimization_asset_aliases_use_one_physical_download() {
        let root = tempfile::tempdir().unwrap();
        let data: HashMap<String, Vec<u8>> = (1..=3u8).map(|id| {
            let bytes=vec![id; 128*1024];
            (hex::encode(Sha1::digest(&bytes)), bytes)
        }).collect();
        let keys: Vec<String> = data.keys().cloned().collect();
        let index = AssetIndex {
            objects: (0..96).map(|i|(format!("synthetic/name-{i}"),AssetObject{
                hash:keys[i%keys.len()].clone()
            })).collect(),
            r#virtual:true, map_to_resources:true,
        };
        let listener=TcpListener::bind("127.0.0.1:0").await.unwrap();
        let endpoint=format!("http://{}",listener.local_addr().unwrap());
        let requests=Arc::new(AtomicUsize::new(0));
        let bytes_sent=Arc::new(AtomicUsize::new(0));
        let bodies=Arc::new(data);
        let (r,b,p)=(requests.clone(),bytes_sent.clone(),bodies.clone());
        let server=tokio::spawn(async move {
            while let Ok((mut socket,_))=listener.accept().await {
                let (r,b,p)=(r.clone(),b.clone(),p.clone());
                tokio::spawn(async move {
                    let mut request=[0u8;2048];
                    let n=socket.read(&mut request).await.unwrap_or(0);
                    let path=String::from_utf8_lossy(&request[..n]).split_whitespace().nth(1)
                        .unwrap_or("").trim_start_matches('/').to_owned();
                    let Some(payload)=p.get(&path) else {return;};
                    r.fetch_add(1,Ordering::Relaxed);b.fetch_add(payload.len(),Ordering::Relaxed);
                    tokio::time::sleep(Duration::from_millis(12)).await;
                    let head=format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",payload.len());
                    let _=socket.write_all(head.as_bytes()).await;
                    let _=socket.write_all(payload).await;
                });
            }
        });
        let old_dir=root.path().join("old");
        let new_dir=root.path().join("new");
        let old_tasks=|| index.objects.values().map(|obj| DownloadTask {
            url:format!("{endpoint}/{}",obj.hash),path:old_dir.join("objects").join(&obj.hash[..2]).join(&obj.hash),
            sha1:Some(obj.hash.clone()),trust_existing:true,
        }).collect::<Vec<_>>();
        let new_tasks=|| asset_download_tasks(&index,&new_dir).unwrap().into_iter()
            .map(|mut task|{task.url=format!("{endpoint}/{}",task.sha1.as_deref().unwrap());task}).collect::<Vec<_>>();
        assert_eq!(old_tasks().len(),96);
        assert_eq!(new_tasks().len(),3);
        // Virtual/assets legacy copy mapping remains every original logical name.
        assert_eq!(index.objects.len(),96);
        let client=reqwest::Client::builder().no_proxy().build().unwrap();
        let log:ProgressFn=Arc::new(|_,_,_|{});
        let start=Instant::now();
        run_downloads(&client,old_tasks(),9,"fixture",log.clone()).await.unwrap();
        let old_cold=start.elapsed();
        let old_requests=requests.swap(0,Ordering::Relaxed);
        let old_bytes=bytes_sent.swap(0,Ordering::Relaxed);
        let start=Instant::now();
        run_downloads(&client,new_tasks(),9,"fixture",log.clone()).await.unwrap();
        let new_cold=start.elapsed();
        let new_requests=requests.swap(0,Ordering::Relaxed);
        let new_bytes=bytes_sent.swap(0,Ordering::Relaxed);
        assert!(old_requests>new_requests && new_requests==3);
        assert_eq!(new_bytes,3*128*1024);
        assert!(old_bytes>new_bytes);
        for (hash,body) in bodies.iter(){
            let rel=Path::new("objects").join(&hash[..2]).join(hash);
            assert_eq!(std::fs::read(old_dir.join(&rel)).unwrap(),*body);
            assert_eq!(std::fs::read(new_dir.join(&rel)).unwrap(),*body);
        }
        let start=Instant::now();
        run_downloads(&client,old_tasks(),9,"fixture",log.clone()).await.unwrap();
        let old_warm=start.elapsed();
        let start=Instant::now();
        run_downloads(&client,new_tasks(),9,"fixture",log).await.unwrap();
        let new_warm=start.elapsed();
        assert_eq!(requests.load(Ordering::Relaxed),0,"warm cache must not redownload");
        println!("asset alias fixture cold: {old_requests}→{new_requests} requests, {old_bytes}→{new_bytes} bytes, {:?}→{:?}; warm: 96→3 tasks, {:?}→{:?}",old_cold,new_cold,old_warm,new_warm);
        server.abort();
    }

    #[test]
    fn optimization_asset_fast_path_keeps_validation() {
        let root=tempfile::tempdir().unwrap();
        let file=root.path().join("object");
        assert!(!crate::existing_unlinked_nonempty_file(&file));
        std::fs::write(&file,b"").unwrap();
        assert!(!crate::existing_unlinked_nonempty_file(&file));
        std::fs::write(&file,b"good").unwrap();
        assert!(crate::existing_unlinked_nonempty_file(&file));
        assert!(!crate::existing_unlinked_nonempty_file(root.path()));
        let index=AssetIndex {objects:HashMap::from([("bad".to_string(),AssetObject{hash:"not-a-hash".to_string()})]),r#virtual:false,map_to_resources:false};
        assert!(asset_download_tasks(&index,root.path()).is_err());
    }
}

#[cfg(test)]
mod download_resume_tests {
    use super::*;
    use tokio::{io::{AsyncReadExt,AsyncWriteExt},net::TcpListener};
    async fn interrupted_fixture(partial: &'static [u8]) -> (String,tokio::sync::oneshot::Receiver<String>) {
        let server=TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr=server.local_addr().unwrap();
        let (tx,rx)=tokio::sync::oneshot::channel();
        tokio::spawn(async move {
            let (mut socket,_)=server.accept().await.unwrap();
            let mut request=[0;2048];
            let _=socket.read(&mut request).await.unwrap();
            socket.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 8\r\nETag: \"pc-test\"\r\nConnection: close\r\n\r\nabcd").await.unwrap();
            socket.flush().await.unwrap();
            tokio::time::sleep(Duration::from_millis(40)).await;
            drop(socket);
            let (mut socket,_)=server.accept().await.unwrap();
            let mut request=[0;2048];
            let size=socket.read(&mut request).await.unwrap();
            let _=tx.send(String::from_utf8_lossy(&request[..size]).to_ascii_lowercase());
            socket.write_all(partial).await.unwrap();
            socket.flush().await.unwrap();
        });
        (format!("http://{addr}"),rx)
    }
    #[tokio::test]
    async fn download_resume_valid_range_or_verified_full_restart() {
        let good=b"HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 4-7/8\r\nContent-Length: 4\r\nETag: \"pc-test\"\r\nConnection: close\r\n\r\nefgh";
        let restart=b"HTTP/1.1 200 OK\r\nContent-Length: 8\r\nETag: \"pc-test\"\r\nConnection: close\r\n\r\nabcdefgh";
        let client=reqwest::Client::builder().no_proxy().timeout(Duration::from_secs(5)).build().unwrap();
        for response in [good.as_slice(),restart.as_slice()] {
            let folder=tempfile::tempdir().unwrap();
            let dest=folder.path().join("asset.jar");
            std::fs::write(&dest,b"old").unwrap();
            let (url,rx)=interrupted_fixture(response).await;
            let sha=hex::encode(Sha1::digest(b"abcdefgh"));
            let count=stream_file(&client,&url,&dest,Some(&sha),8,|_,_|{}).await.unwrap();
            let request=rx.await.unwrap();
            assert!(request.contains("range: bytes=4-"),"{request}");
            assert!(request.contains("if-range: \"pc-test\""),"{request}");
            assert_eq!(count,8);
            assert_eq!(std::fs::read(&dest).unwrap(),b"abcdefgh");
            assert_eq!(std::fs::read_dir(folder.path()).unwrap().count(),1);
        }
    }
    #[tokio::test]
    async fn download_resume_malformed_range_preserves_destination() {
        let client=reqwest::Client::builder().no_proxy().timeout(Duration::from_secs(5)).build().unwrap();
        let folder=tempfile::tempdir().unwrap();
        let dest=folder.path().join("asset.jar");
        std::fs::write(&dest,b"existing-file").unwrap();
        let (url,rx)=interrupted_fixture(b"HTTP/1.1 206 Partial Content\r\nContent-Range: bytes 3-7/8\r\nContent-Length: 5\r\nETag: \"pc-test\"\r\nConnection: close\r\n\r\ndefgh").await;
        let sha=hex::encode(Sha1::digest(b"abcdefgh"));
        assert!(stream_file(&client,&url,&dest,Some(&sha),8,|_,_|{}).await.is_err());
        assert!(rx.await.unwrap().contains("range: bytes=4-"));
        assert_eq!(std::fs::read(&dest).unwrap(),b"existing-file");
        assert_eq!(std::fs::read_dir(folder.path()).unwrap().count(),1);
    }
}

#[cfg(test)]
mod performance_java_requirements_tests{
 use super::*;
 #[test]fn perf_java_metadata_beats_release_table(){
   for (v,major) in [("1.16.5",8),("1.17.1",16),("1.18",17),("1.20.4",17),("1.20.5",21),("1.21.11",21),("26.1",25)]{assert_eq!(fallback_java_major(v),Some(major));}
   let actual:JavaVersionInfo=serde_json::from_str(r#"{"component":"java-runtime-delta","majorVersion":21}"#).unwrap();
   let mut req=java_requirement("1.20.4",LoaderKind::Fabric,Some(&actual)).unwrap();assert_eq!(req.major,21);assert_eq!(req.source,"mojang-metadata");
   let loader:JavaVersionInfo=serde_json::from_str(r#"{"majorVersion":25}"#).unwrap();merge_loader_java(&mut req,Some(&loader)).unwrap();assert_eq!(req.major,25);assert_eq!(req.source,"loader-metadata");
 }
}

#[cfg(test)] mod metadata_integrity_tests{
    use super::*;
    #[test] fn official_metadata_requires_the_expected_manifest_digest(){
        let raw=br#"{"id":"fixture"}"#; let digest=hex::encode(Sha1::digest(raw));
        assert!(checked_document::<serde_json::Value>(raw,Some(&digest)).is_ok());
        assert!(checked_document::<serde_json::Value>(raw,Some(&"0".repeat(40))).is_err());
        assert!(checked_document::<serde_json::Value>(raw,Some("")).is_err());
    }
}

#[cfg(test)]
mod list_source_tests {
    use super::*;
    #[tokio::test]
    async fn offline_list_requires_separate_matching_loader_data() {
        let temp=tempfile::tempdir().unwrap();
        let base=temp.path();
        let socket=std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr=socket.local_addr().unwrap();
        drop(socket);
        let client=reqwest::Client::builder().proxy(reqwest::Proxy::all(format!("http://{addr}")).unwrap())
            .timeout(std::time::Duration::from_secs(2)).build().unwrap();
        assert!(list_versions(&client,base,"vanilla").await.is_err());
        let manifest=base.join("versions/version_manifest_v2.json");
        crate::storage::atomic(&manifest,br#"{"latest":{"release":"1.20.1"},"versions":[{"id":"1.20.1","type":"release","url":"https://example.invalid/fixture"}]}"#).unwrap();
        let result=list_versions(&client,base,"vanilla").await.unwrap();
        assert!(result.manifest_cached_at.is_some() && result.loader_cached_at.is_none());
        assert!(list_versions(&client,base,"fabric").await.is_err());
        let file=base.join("versions/supported-fabric.json");
        crate::storage::atomic(&file,br#"["other"]"#).unwrap();
        assert!(list_versions(&client,base,"fabric").await.is_err());
        crate::storage::atomic(&file,br#"["1.20.1"]"#).unwrap();
        let result=list_versions(&client,base,"fabric").await.unwrap();
        assert!(result.loader_cached_at.is_some());
        assert_eq!(result.versions[0].id,"1.20.1");
        assert!(list_versions(&client,base,"quilt").await.is_err());
    }
}
