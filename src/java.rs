use crate::versions::{run_downloads, DownloadTask, LogFn, ProgressFn};
use anyhow::{bail, Context, Result};
use serde::{Deserialize,Serialize};
use sha1::{Digest,Sha1};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
};

const ALL_JSON_URL: &str = "https://launchermeta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json";

#[derive(Deserialize)]
struct RuntimeManifest {
    files: HashMap<String, RuntimeFile>,
}

#[derive(Deserialize)]
struct RuntimeFile {
    #[serde(rename = "type")]
    kind: String,
    #[serde(default)]
    executable: bool,
    downloads: Option<RuntimeDownloads>,
    target: Option<String>,
}

#[derive(Deserialize)]
struct RuntimeDownloads {
    raw: Option<RuntimeRaw>,
}

#[derive(Deserialize)]
struct RuntimeRaw {
    sha1: String,
    url: String,
}

fn platform_key() -> Option<&'static str> {
    if cfg!(all(target_os = "windows", target_arch = "x86_64")) {
        Some("windows-x64")
    } else if cfg!(all(target_os = "windows", target_arch = "aarch64")) {
        Some("windows-arm64")
    } else if cfg!(all(target_os = "macos", target_arch = "aarch64")) {
        Some("mac-os-arm64")
    } else if cfg!(target_os = "macos") {
        Some("mac-os")
    } else if cfg!(all(target_os = "linux", target_arch = "x86_64")) {
        Some("linux")
    } else {
        None
    }
}

fn java_bin(root: &Path) -> PathBuf {
    if cfg!(target_os = "windows") {
        root.join("bin").join("java.exe")
    } else if cfg!(target_os = "macos") {
        root.join("jre.bundle")
            .join("Contents")
            .join("Home")
            .join("bin")
            .join("java")
    } else {
        root.join("bin").join("java")
    }
}

#[derive(Debug,Clone,Serialize,Deserialize)]
pub struct RuntimeInfo {
    pub path:String,pub major:u32,pub version:String,pub vendor:String,pub distribution:String,
    pub arch:String,pub source:String,pub version_line:String,
}
pub fn java_major(version:&str)->Option<u32>{
    let v=version.trim().trim_matches('"');let v=v.strip_prefix("1.").unwrap_or(v);
    let digits:String=v.chars().take_while(|c|c.is_ascii_digit()).collect();
    digits.parse::<u32>().ok().filter(|n|*n>=5&&*n<=100)
}
fn canonical_arch(value:&str)->String{match value.trim().to_ascii_lowercase().as_str(){"amd64"|"x86_64"=>"x86_64".into(),"aarch64"|"arm64"=>"aarch64".into(),"x86"|"i386"|"i686"=>"x86".into(),other=>other.into()}}
pub fn compatible(info:&RuntimeInfo,major:u32)->bool{
    info.major==major&&info.arch==canonical_arch(std::env::consts::ARCH)
}
fn distribution(vendor:&str,vm:&str,source:&str)->String{
    if source=="mojang"{return "mojang".into()}
    let text=format!("{vendor} {vm}").to_ascii_lowercase();
    for (needle,name) in [("graal","graalvm"),("microsoft","microsoft"),("temurin","temurin"),("adoptium","temurin"),("adoptopenjdk","temurin"),("zulu","zulu"),("azul","zulu"),("corretto","corretto"),("amazon","corretto")]{if text.contains(needle){return name.into()}}
    "system".into()
}
fn local_absolute(path:&Path)->bool{
    if !path.is_absolute(){return false}
    #[cfg(windows)] {
        matches!(path.components().next(),Some(std::path::Component::Prefix(p))
            if matches!(p.kind(),std::path::Prefix::Disk(_)|std::path::Prefix::VerbatimDisk(_)))
    }
    #[cfg(not(windows))] {true}
}
pub(crate) fn console_path(path:&Path)->Result<PathBuf>{
    let name=path.file_name().and_then(|s|s.to_str()).unwrap_or_default().to_ascii_lowercase();
    anyhow::ensure!(matches!(name.as_str(),"java"|"java.exe"|"javaw.exe"),"JAVA_EXECUTABLE_INVALID");
    // A legacy manual value of 'java' explicitly means normal PATH lookup,
    // not an arbitrary executable in the launcher's working directory.
    let supplied=if path.components().count()==1{let binary=if cfg!(windows){if name=="javaw.exe"{"javaw.exe"}else{"java.exe"}}else{"java"};std::env::var_os("PATH").and_then(|paths|std::env::split_paths(&paths).filter(|p|local_absolute(p)).map(|p|p.join(binary)).find(|p|p.is_file())).context("JAVA_NOT_FOUND")?}else{path.to_owned()};
    anyhow::ensure!(local_absolute(&supplied),"JAVA_EXECUTABLE_INVALID");
    let path=supplied.as_path();
    #[cfg(windows)] let path=if name=="javaw.exe"{path.with_file_name("java.exe")}else{path.to_owned()};
    #[cfg(not(windows))] let path=path.to_owned();
    anyhow::ensure!(path.is_file(),"JAVA_NOT_FOUND");
    let p=std::fs::canonicalize(&path)?;
    anyhow::ensure!(local_absolute(&p) && p.is_file(),"JAVA_EXECUTABLE_INVALID");
    #[cfg(windows)] anyhow::ensure!(p.file_name().and_then(|n|n.to_str()).is_some_and(|n|n.eq_ignore_ascii_case("java.exe")),"JAVA_EXECUTABLE_INVALID");
    Ok(p)
}
// Do not run agents/argument files or inherited JVM option variables while
// probing. Only explicitly trusted runtime discovery paths and stock flags.
pub async fn run_probe(path:&Path,args:&[String])->Result<String>{
    use tokio::io::AsyncReadExt;use std::process::Stdio;
    let mut cmd=tokio::process::Command::new(path);
    cmd.args(args).stdout(Stdio::piped()).stderr(Stdio::piped()).kill_on_drop(true);
    for k in ["_JAVA_OPTIONS","JAVA_TOOL_OPTIONS","JDK_JAVA_OPTIONS","CLASSPATH"]{cmd.env_remove(k);}
    #[cfg(windows)]cmd.creation_flags(0x0800_0000);
    let mut child=cmd.spawn().context("JAVA_NOT_FOUND")?;
    const CAP:u64=512*1024;let mut stdout=child.stdout.take().context("JAVA_PROBE_FAILED")?.take(CAP+1);let mut stderr=child.stderr.take().context("JAVA_PROBE_FAILED")?.take(CAP+1);
    let mut out=Vec::new();let mut err=Vec::new();
    let status=tokio::time::timeout(std::time::Duration::from_secs(8),async{let (status,_,_)=tokio::try_join!(child.wait(),stdout.read_to_end(&mut out),stderr.read_to_end(&mut err))?;Ok::<_,std::io::Error>(status)}).await.context("JAVA_PROBE_TIMEOUT")??;
    anyhow::ensure!(out.len() as u64<=CAP&&err.len() as u64<=CAP,"JAVA_PROBE_OUTPUT_LIMIT");
    anyhow::ensure!(status.success(),"JAVA_PROBE_FAILED");
    Ok(format!("{}\n{}",String::from_utf8_lossy(&out),String::from_utf8_lossy(&err)))
}
fn property<'a>(text:&'a str,key:&str)->Option<&'a str>{text.lines().filter_map(|line|line.trim().split_once('=')).find_map(|(k,v)|(k.trim()==key).then_some(v.trim()))}
pub async fn probe_runtime(path:&Path,source:&str)->Result<RuntimeInfo>{
    let probe=console_path(path)?;
    let text=run_probe(&probe,&["-XshowSettings:properties".into(),"-version".into()]).await?;
    let version_line=crate::java_version_line(&text).context("JAVA_VERSION_UNAVAILABLE")?;
    let version=property(&text,"java.version").or_else(||version_line.split('"').nth(1)).context("JAVA_VERSION_UNAVAILABLE")?;
    let major=java_major(version).context("JAVA_VERSION_UNAVAILABLE")?;
    let vendor=property(&text,"java.vendor").unwrap_or("Unknown Java vendor");
    let arch=canonical_arch(property(&text,"os.arch").context("JAVA_ARCH_UNKNOWN")?);
    let vm=property(&text,"java.vm.name").unwrap_or_default();
    Ok(RuntimeInfo{path:probe.to_string_lossy().into_owned(),major,version:version.into(),vendor:vendor.into(),distribution:distribution(vendor,vm,source),arch,source:source.into(),version_line:version_line.into()})
}
fn candidate_bin(root:&Path)->PathBuf {root.join("bin").join(if cfg!(windows){"java.exe"}else{"java"})}
fn collect_children(root:&Path,depth:u8,out:&mut Vec<(PathBuf,String)>,source:&str){
    if out.len()>=40{return}let bin=candidate_bin(root);if bin.is_file(){out.push((bin,source.into()));return}
    if depth==0{return}if let Ok(mut dirs)=std::fs::read_dir(root){for entry in dirs.by_ref().take(40).flatten(){if entry.file_type().is_ok_and(|t|t.is_dir()&&!t.is_symlink()){collect_children(&entry.path(),depth-1,out,source);}}}
}
// A verified refresh is installed side by side. Persist its manifest ID only
// after probing the runtime; neither unordered read_dir nor the old unversioned
// installation should win on the next launch. Treat the pointer as untrusted.
const ACTIVE_MANIFEST: &str = ".active-manifest";
fn valid_manifest_id(id:&str)->bool {id.len()==40 && id.bytes().all(|c|c.is_ascii_hexdigit())}
fn active_manifest(base:&Path,platform:&Path)->Option<String>{
    use std::io::Read;
    let path=platform.join(ACTIVE_MANIFEST);
    crate::storage::local(base,&path).ok()?;
    let file=std::fs::File::open(path).ok()?;
    if !file.metadata().ok()?.is_file(){return None}
    let mut id=String::new();file.take(41).read_to_string(&mut id).ok()?;
    valid_manifest_id(&id).then(||id.to_ascii_lowercase())
}
fn ready_managed_bins(base:&Path,platform:&Path)->Vec<PathBuf>{
    if crate::storage::local(base,platform).is_err(){return Vec::new()}
    let mut roots:Vec<PathBuf>=active_manifest(base,platform).map(|id|platform.join(id)).into_iter().collect();
    roots.push(platform.to_owned()); // Preserve offline fallback for legacy installations.
    if let Ok(dirs)=std::fs::read_dir(platform){
        for dir in dirs.take(32).flatten(){
            if dir.file_type().is_ok_and(|t|t.is_dir()&&!t.is_symlink())&&!roots.contains(&dir.path()){roots.push(dir.path())}
        }
    }
    roots.into_iter().filter_map(|root|{
        let bin=java_bin(&root);let marker=root.join(".ready");
        (crate::storage::local(base,&bin).is_ok() && crate::storage::local(base,&marker).is_ok() && bin_ready(&bin,&marker)).then_some(bin)
    }).collect()
}
fn activate_manifest(base:&Path,platform:&Path,id:&str)->Result<()> {
    anyhow::ensure!(valid_manifest_id(id),"JAVA_RUNTIME_HASH_INVALID");
    let id=id.to_ascii_lowercase();let root=platform.join(&id);
    let bin=java_bin(&root);let marker=root.join(".ready");let pointer=platform.join(ACTIVE_MANIFEST);
    for path in [&bin,&marker,&pointer]{crate::storage::local(base,path).map_err(anyhow::Error::msg)?;}
    anyhow::ensure!(bin_ready(&bin,&marker),"JAVA_RUNTIME_UNAVAILABLE");
    if active_manifest(base,platform).as_deref()!=Some(&id){crate::storage::atomic(&pointer,id.as_bytes())?;}
    Ok(())
}
fn runtime_candidates(base:&Path)->Vec<(PathBuf,String)>{
    let mut all=Vec::new();
    // Managed legacy component/platform layout and new versioned manifests.
    if let Some(platform)=platform_key(){if crate::storage::local(base,&base.join("runtime")).is_ok(){
        if let Ok(components)=std::fs::read_dir(base.join("runtime")){for component in components.take(32).flatten(){
            if component.file_type().is_ok_and(|t|t.is_dir()&&!t.is_symlink()){
                all.extend(ready_managed_bins(base,&component.path().join(platform)).into_iter().map(|bin|(bin,"mojang".into())));
            }
        }}
    }}
    if let Some(home)=std::env::var_os("JAVA_HOME"){all.push((candidate_bin(Path::new(&home)),"JAVA_HOME".into()));}
    if let Some(path)=std::env::var_os("PATH"){for folder in std::env::split_paths(&path).take(100){if !local_absolute(&folder){continue}let j=folder.join(if cfg!(windows){"java.exe"}else{"java"});if j.is_file(){all.push((j,"PATH".into()));}}}
    #[cfg(windows)]for variable in ["ProgramFiles","ProgramW6432"]{if let Some(p)=std::env::var_os(variable){for folder in ["Java","Microsoft","Eclipse Adoptium","AdoptOpenJDK","Amazon Corretto","Zulu","Azul Systems","GraalVM"]{collect_children(&PathBuf::from(&p).join(folder),2,&mut all,"installed");}}}
    #[cfg(target_os="linux")]collect_children(Path::new("/usr/lib/jvm"),2,&mut all,"installed");
    #[cfg(target_os="macos")]collect_children(Path::new("/Library/Java/JavaVirtualMachines"),3,&mut all,"installed");
    let mut seen=std::collections::HashSet::new();all.into_iter().filter_map(|(p,source)|{let p=console_path(&p).ok()?;if seen.insert(p.clone()){Some((p,source))}else{None}}).take(32).collect()
}
async fn discover_uncached(base:&Path)->Vec<RuntimeInfo>{
    let base=base.to_owned();let candidates=tokio::task::spawn_blocking(move||runtime_candidates(&base)).await.unwrap_or_default();
    let mut set=tokio::task::JoinSet::new();let mut list=Vec::new();let gate=std::sync::Arc::new(tokio::sync::Semaphore::new(4));
    for (path,source) in candidates{let gate=gate.clone();set.spawn(async move{let _permit=gate.acquire().await.ok()?;probe_runtime(&path,&source).await.ok()});}
    while let Some(row)=set.join_next().await{if let Ok(Some(row))=row{list.push(row)}}
    list.sort_by(|a,b|b.major.cmp(&a.major).then_with(||b.version.cmp(&a.version)).then_with(||a.path.cmp(&b.path)));list
}
// A settings preview can change several times while typing. Probe installed
// executables once per bounded TTL, explicit Refresh bypasses the inventory.
struct Inventory{root:PathBuf,at:std::time::Instant,rows:Vec<RuntimeInfo>}
fn inventory_cache()-> &'static tokio::sync::Mutex<Option<Inventory>>{static CACHE:std::sync::OnceLock<tokio::sync::Mutex<Option<Inventory>>>=std::sync::OnceLock::new();CACHE.get_or_init(||tokio::sync::Mutex::new(None))}
pub async fn discover_refresh(base:&Path,refresh:bool)->Vec<RuntimeInfo>{
    let mut slot=inventory_cache().lock().await;
    if !refresh {if let Some(row)=slot.as_ref(){if row.root==base&&row.at.elapsed()<std::time::Duration::from_secs(60){return row.rows.clone()}}}
    let rows=discover_uncached(base).await;*slot=Some(Inventory{root:base.to_owned(),at:std::time::Instant::now(),rows:rows.clone()});rows
}
pub async fn discover(base:&Path)->Vec<RuntimeInfo>{discover_refresh(base,false).await}
pub fn select_installed(list:&[RuntimeInfo],major:u32,distribution:&str)->Option<RuntimeInfo>{
    let eligible=|r:&&RuntimeInfo|compatible(r,major)&&match distribution{"auto"=>r.distribution!="graalvm","system"=>r.source!="mojang"&&r.distribution!="graalvm",d=>r.distribution==d};
    // Prefer trusted Mojang bundle automatically, but never experimental Graal.
    if distribution=="auto"{if let Some(r)=list.iter().find(|r|eligible(r)&&r.source=="mojang"){return Some(r.clone())}}
    list.iter().find(eligible).cloned()
}
// The preview and automatic launch must agree when multiple patch versions
// of one official component are installed. Compare the same canonical paths
// inventory produced; don't re-run Java just to render a preview.
pub fn select_preview_runtime(base:&Path,list:&[RuntimeInfo],component:&str,major:u32,distribution:&str)->Option<RuntimeInfo>{
    if matches!(distribution,"auto"|"mojang") && crate::storage::valid_name(component) {
        if let Some(platform)=platform_key(){
            let root=base.join("runtime").join(component).join(platform);
            for bin in ready_managed_bins(base,&root) {
                if let Ok(path)=console_path(&bin) {
                    if let Some(row)=list.iter().find(|row| row.source=="mojang" && compatible(row,major) && Path::new(&row.path)==path){
                        return Some(row.clone())
                    }
                }
            }
        }
    }
    select_installed(list,major,distribution)
}
fn official_runtime_url(url:&str)->Result<()> {let u=reqwest::Url::parse(url)?;let host=u.host_str().unwrap_or_default();anyhow::ensure!(u.scheme()=="https"&&u.username().is_empty()&&u.password().is_none()&&(host=="mojang.com"||host.ends_with(".mojang.com")),"JAVA_RUNTIME_SOURCE_INVALID");Ok(())}
/// Скачивает (при необходимости) официальную Java от Mojang нужной версии
/// и возвращает путь к исполняемому файлу java.
pub async fn ensure_runtime(
    client: &reqwest::Client,
    base_dir: &Path,
    component: &str,
    required_major:u32,
    refresh:bool,
    on_log: &LogFn,
    on_progress: &ProgressFn,
    concurrency: usize,
) -> Result<PathBuf> {
    let platform = platform_key().context("Для этой ОС нет готовой Java от Mojang")?;
    crate::safe_version_id(component).map_err(anyhow::Error::msg)?;
    anyhow::ensure!(crate::storage::valid_name(component), "Invalid Java runtime component");
    let platform_root = base_dir.join("runtime").join(component).join(platform);
    crate::storage::local(base_dir,&platform_root).map_err(anyhow::Error::msg)?;
    if !refresh{
        for bin in ready_managed_bins(base_dir,&platform_root){
            if let Ok(info)=probe_runtime(&bin,"mojang").await {if compatible(&info,required_major){return Ok(bin)}}
        }
    }

    on_log(format!("Загрузка Java ({component})..."));
    let all: serde_json::Value = client
        .get(ALL_JSON_URL)
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;

    let manifest_info=all.get(platform).and_then(|p|p.get(component)).and_then(|v|v.get(0)).and_then(|e|e.get("manifest")).context("JAVA_RUNTIME_UNAVAILABLE")?;
    let manifest_url=manifest_info.get("url").and_then(|u|u.as_str()).context("JAVA_RUNTIME_SOURCE_INVALID")?;
    let hash=manifest_info.get("sha1").and_then(|u|u.as_str()).context("JAVA_RUNTIME_HASH_MISSING")?;
    anyhow::ensure!(valid_manifest_id(hash),"JAVA_RUNTIME_HASH_INVALID");official_runtime_url(manifest_url)?;
    // Side-by-side official manifests: a failed patch download never replaces
    // any already working version/component runtime.
    let root=platform_root.join(hash.to_ascii_lowercase());let bin=java_bin(&root);let marker=root.join(".ready");
    crate::storage::local(base_dir,&bin).map_err(anyhow::Error::msg)?;crate::storage::local(base_dir,&marker).map_err(anyhow::Error::msg)?;
    if bin_ready(&bin,&marker){
        let info=probe_runtime(&bin,"mojang").await?;anyhow::ensure!(compatible(&info,required_major),"JAVA_INCOMPATIBLE");
        if refresh{activate_manifest(base_dir,&platform_root,hash)?;*inventory_cache().lock().await=None;}
        return Ok(bin);
    }
    let bytes=client.get(manifest_url).send().await?.error_for_status()?.bytes().await?;
    anyhow::ensure!(bytes.len()<=16*1024*1024&&hex::encode(Sha1::digest(&bytes)).eq_ignore_ascii_case(hash),"JAVA_RUNTIME_HASH_INVALID");
    let manifest:RuntimeManifest=serde_json::from_slice(&bytes)?;
    tokio::fs::create_dir_all(&root).await?;

    let mut tasks = Vec::new();
    let mut executables = Vec::new();
    let mut links = Vec::new();

    for (rel, file) in &manifest.files {
        anyhow::ensure!(!rel.is_empty()&&Path::new(rel).components().all(|c|matches!(c,std::path::Component::Normal(_))),"JAVA_RUNTIME_PATH_INVALID");
        let dest = root.join(rel);
        crate::storage::local(base_dir, &dest).map_err(anyhow::Error::msg)?;
        match file.kind.as_str() {
            "directory" => {
                tokio::fs::create_dir_all(&dest).await?;
            }
            "file" => {
                let raw = file.downloads.as_ref().and_then(|d| d.raw.as_ref())
                    .context("Missing Java runtime file download")?;
                anyhow::ensure!(raw.sha1.len() == 40 && raw.sha1.bytes().all(|c| c.is_ascii_hexdigit()),
                    "Invalid Java runtime file hash");
                official_runtime_url(&raw.url)?;
                tasks.push(DownloadTask {
                    url: raw.url.clone(),
                    path: dest.clone(),
                    sha1: Some(raw.sha1.clone()),
                    trust_existing: false,
                });
                if file.executable {
                    executables.push(dest);
                }
            }
            "link" => {
                let target = file.target.as_ref().context("Missing Java runtime link target")?;
                #[cfg(unix)]
                validate_runtime_link(&root, &dest, target)?;
                links.push((dest, target.clone()));
            }
            _ => bail!("Unknown Java runtime entry type"),
        }
    }

    run_downloads(client, tasks, concurrency, "java", on_progress.clone()).await?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        for exe in &executables {
            let mut perms = std::fs::metadata(&exe)?.permissions();
            perms.set_mode(0o755);
            std::fs::set_permissions(exe, perms)?;
        }
        for (link, target) in &links {
            let parent = link.parent().context("Missing Java runtime link parent")?;
            std::fs::create_dir_all(parent)?;
            // A runtime link may only name an internal path; do not overwrite
            // an unrelated existing file or follow an external link.
            crate::storage::local(base_dir, &link).map_err(anyhow::Error::msg)?;
            if std::fs::read_link(link).ok().as_deref()!=Some(Path::new(target)){std::os::unix::fs::symlink(target, link)?;}
        }
    }
    #[cfg(not(unix))]
    {
        let _ = (&executables, &links);
    }

    if !bin.metadata().is_ok_and(|m| m.is_file() && m.len() > 0) {
        bail!("После установки Java не найден файл {}", bin.display());
    }
    let info=probe_runtime(&bin,"mojang").await?;anyhow::ensure!(compatible(&info,required_major),"JAVA_INCOMPATIBLE");
    // Marker is trusted only if complete and the expected executable exists.
    crate::storage::local(base_dir, &marker).map_err(anyhow::Error::msg)?;
    crate::storage::atomic(&marker, b"ok")?;
    if refresh{activate_manifest(base_dir,&platform_root,hash)?;}
    *inventory_cache().lock().await=None;
    on_log("Java установлена".to_string());
    Ok(bin)
}

fn bin_ready(bin: &Path, marker: &Path) -> bool {
    bin.metadata().is_ok_and(|m| m.is_file() && m.len() > 0)
        && std::fs::metadata(marker).is_ok_and(|m| m.is_file() && m.len() == 2)
        && std::fs::read(marker).is_ok_and(|bytes| bytes == b"ok")
}

#[cfg(unix)]
fn validate_runtime_link(root: &Path, link: &Path, target: &str) -> Result<()> {
    use std::path::Component;
    let mut resolved = link.parent().context("Missing runtime link parent")?.to_owned();
    for component in Path::new(target).components() {
        match component {
            Component::Normal(name) if name.to_str().is_some_and(crate::storage::valid_name) => resolved.push(name),
            Component::CurDir => {},
            Component::ParentDir if resolved != root => { resolved.pop(); }
            _ => bail!("Runtime link escapes runtime directory"),
        }
    }
    anyhow::ensure!(resolved.starts_with(root), "Runtime link escapes runtime directory");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn fixture_bin(root:&Path)->PathBuf {
        let bin=java_bin(root);
        std::fs::create_dir_all(bin.parent().unwrap()).unwrap();
        std::fs::write(&bin,b"fixture executable, never run").unwrap();
        std::fs::write(root.join(".ready"),b"ok").unwrap();
        bin
    }
    #[test]
    fn refresh_prefers_verified_manifest_for_launch_and_preview_without_deleting_legacy() {
        let dir=tempfile::tempdir().unwrap();let base=dir.path();let component="java-runtime-gamma";
        let platform=base.join("runtime").join(component).join(platform_key().unwrap_or("fixture-platform"));
        let legacy=fixture_bin(&platform);let id="b".repeat(40);let updated=fixture_bin(&platform.join(&id));
        assert_eq!(ready_managed_bins(base,&platform).first(),Some(&legacy));
        activate_manifest(base,&platform,&id).unwrap();
        assert_eq!(ready_managed_bins(base,&platform).first(),Some(&updated));
        assert!(bin_ready(&legacy,&platform.join(".ready")));
        if platform_key().is_some(){
            let row=|bin:&Path|RuntimeInfo{path:console_path(bin).unwrap().to_string_lossy().into_owned(),major:17,version:"17".into(),vendor:"fixture".into(),distribution:"mojang".into(),arch:canonical_arch(std::env::consts::ARCH),source:"mojang".into(),version_line:"fixture".into()};
            let rows=[row(&legacy),row(&updated)];
            for dist in ["auto","mojang"]{assert_eq!(select_preview_runtime(base,&rows,component,17,dist).unwrap().path,rows[1].path);}
            assert!(select_preview_runtime(base,&rows,component,17,"system").is_none());
        }
    }
    #[test]
    fn incomplete_or_invalid_manifest_preserves_working_selection() {
        let dir=tempfile::tempdir().unwrap();let base=dir.path();let platform=base.join("runtime");
        let legacy=fixture_bin(&platform);let id="a".repeat(40);let current=fixture_bin(&platform.join(&id));
        activate_manifest(base,&platform,&id).unwrap();
        for bad in ["../outside".to_owned(),"e".repeat(40)]{
            assert!(activate_manifest(base,&platform,&bad).is_err());
            assert_eq!(ready_managed_bins(base,&platform).first(),Some(&current));
        }
        std::fs::write(platform.join(ACTIVE_MANIFEST),b"../outside").unwrap();
        assert_eq!(ready_managed_bins(base,&platform).first(),Some(&legacy));
    }
    #[test]
    fn incomplete_runtime_marker_is_not_a_ready_java() {
        let dir = tempfile::tempdir().unwrap();
        let executable = dir.path().join("java.exe");
        let marker = dir.path().join(".ready");
        std::fs::write(&marker, b"ok").unwrap();
        assert!(!bin_ready(&executable, &marker));
        std::fs::write(&executable, b"").unwrap();
        assert!(!bin_ready(&executable, &marker));
        std::fs::write(&executable, b"fixture").unwrap();
        std::fs::write(&marker, b"o").unwrap();
        assert!(!bin_ready(&executable, &marker));
        std::fs::write(&marker, b"ok").unwrap();
        assert!(bin_ready(&executable, &marker));
    }
}

#[cfg(test)]
mod probe_boundary_tests {
    use super::*;
    #[test] fn only_a_local_java_can_be_a_probe_candidate() {
        assert!(console_path(Path::new("not-a-java-program.exe")).is_err());
        assert!(console_path(Path::new("relative/bin/java.exe")).is_err());
        #[cfg(windows)] assert!(!local_absolute(Path::new(r"\\fixture.invalid\runtime\java.exe")));
    }
}
