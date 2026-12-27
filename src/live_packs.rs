use std::{
    collections::HashSet,
    fs::{self, File},
    io::{self, Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use anyhow::{bail, Context, Result};
use serde::{Deserialize, Serialize};
use tauri::State;
use tokio::io::AsyncWriteExt;
use zip::{write::SimpleFileOptions, ZipArchive, ZipWriter};

const FOLDERS: [&str; 3] = ["mods", "resourcepacks", "shaderpacks"];
const MAX_BYTES: u64 = 1024 * 1024 * 1024;
const MAX_ARCHIVE_BYTES: u64 = MAX_BYTES + 1024 * 1024;
const TOO_LARGE: &str = "LIVE_TOO_LARGE";
const MAX_FILES: usize = 2000;
const MAX_VIEW_BYTES: usize = 64 * 1024;
const LOCAL_MISSING: &str = "LIVE_LOCAL_SOURCE_MISSING";
const LOCAL_EMPTY: &str = "LIVE_LOCAL_SOURCE_EMPTY";
const LOCAL_CHANGED: &str = "LIVE_LOCAL_SOURCE_CHANGED";
const LOCAL_INVALID: &str = "LIVE_LOCAL_SOURCE_INVALID";
const LOCAL_IO: &str = "LIVE_LOCAL_IO";
const LOCAL_RECOVERY: &str = "LIVE_LOCAL_RECOVERY_REQUIRED";
const ARCHIVE_INVALID: &str = "LIVE_ARCHIVE_INVALID";

fn transfer_code(status:Option<u16>,timeout:bool,decode:bool)->&'static str {
    if timeout{return "LIVE_TRANSFER_TIMEOUT";}
    match status{
        Some(401)=>"LIVE_AUTH_REQUIRED",
        Some(403)=>"LIVE_FORBIDDEN",
        Some(423)=>"LIVE_FEATURE_DISABLED",
        Some(404)=>"LIVE_SNAPSHOT_MISSING",
        Some(409)=>"LIVE_CONFLICT",
        Some(413|429)=>"LIVE_SERVER_LIMIT",
        Some(422)=>ARCHIVE_INVALID,
        Some(503)=>"LIVE_STORAGE_UNAVAILABLE",
        Some(_)=>"LIVE_SERVER_ERROR",
        None if decode=>"LIVE_INVALID_RESPONSE",
        None=>"LIVE_TRANSFER_NETWORK",
    }
}
fn transfer_error(error:reqwest::Error)->String{
    // Do not surface transport chains containing hosts, private URLs or request data.
    transfer_code(error.status().map(|status|status.as_u16()),error.is_timeout(),error.is_decode()).into()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Transfer {
    endpoint: String,
    login: String,
    token: String,
    pack_id: String,
    revision: u64,
    instance_id: String,
    #[serde(default)]
    require_existing: bool,
    #[serde(default)]
    require_non_empty: bool,
}

impl Transfer {
    fn request(&self, method: reqwest::Method) -> Result<reqwest::RequestBuilder> {
        let lower_hex = |value: &str, len| value.len() == len && value.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b));
        if !lower_hex(&self.pack_id, 32) || self.revision > 9_007_199_254_740_991 {
            bail!("LIVE_INVALID_ID");
        }
        if !(3..=24).contains(&self.login.len()) || !self.login.bytes().all(|b| b.is_ascii_alphanumeric() || b"_.-".contains(&b)) || !lower_hex(&self.token, 48) {
            bail!("LIVE_AUTH_REQUIRED");
        }
        let mut url = reqwest::Url::parse(&self.endpoint).map_err(|_| anyhow::anyhow!("LIVE_ENDPOINT_INVALID"))?;
        let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
        if (!matches!(url.scheme(), "https") && !(url.scheme() == "http" && local))
            || !url.username().is_empty() || url.password().is_some() || url.host_str().is_none()
        {
            bail!("LIVE_ENDPOINT_INVALID");
        }
        url.set_query(None);
        url.set_fragment(None);
        url.set_path(&format!("/live-packs/{}/snapshot", self.pack_id));
        let client = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(12))
            .read_timeout(Duration::from_secs(90))
            .timeout(Duration::from_secs(900))
            .build().map_err(|_| anyhow::anyhow!("LIVE_TRANSFER_NETWORK"))?;
        Ok(client.request(method, url)
            .bearer_auth(format!("{}:{}", self.login, self.token))
            .header("X-Pack-Revision", self.revision.to_string()))
    }
}

// Avoid forwarding private paths, URLs or arbitrary server messages to the UI.
fn local_error(error: anyhow::Error) -> String {
    let msg = error.to_string();
    if let Some(size) = msg.strip_prefix("LIVE_TOO_LARGE:") {
        if !size.is_empty() && size.bytes().all(|b| b.is_ascii_digit()) { return msg; }
    }
    for code in [TOO_LARGE,LOCAL_MISSING,LOCAL_EMPTY,LOCAL_CHANGED,LOCAL_INVALID,LOCAL_IO,LOCAL_RECOVERY,ARCHIVE_INVALID] {
        if msg == code { return msg; }
    }
    LOCAL_IO.into()
}

fn operation_error(error: String) -> String {
    if error.starts_with("BUSY:") { "LIVE_BUSY".into() }
    else if error.contains("Linked") || error.contains("Invalid filename") || error.contains("Invalid path") { LOCAL_INVALID.into() }
    else { LOCAL_IO.into() }
}

fn confirmed_response(response: reqwest::Response) -> Result<reqwest::Response, String> {
    if response.status().as_u16() == 200 { return Ok(response); }
    Err(transfer_code(Some(response.status().as_u16()),false,false).into())
}

fn validate_publication(view: &serde_json::Value, transfer: &Transfer) -> Result<(), String> {
    let expected = transfer.revision.checked_add(1).ok_or("LIVE_INVALID_RESPONSE")?;
    if view["id"].as_str() != Some(transfer.pack_id.as_str()) || view["revision"].as_u64() != Some(expected)
        || !matches!(view["role"].as_str(),Some("owner"|"editor")) || view["snapshotAvailable"].as_bool() != Some(true)
        || !view["name"].as_str().is_some_and(|s| !s.is_empty() && s.chars().count()<=48)
        || !view["version"].as_str().is_some_and(|s| !s.is_empty() && s.len()<=32 && s.bytes().all(|b| b.is_ascii_alphanumeric() || b"_.-".contains(&b)))
        || !matches!(view["loader"].as_str(),Some("vanilla"|"fabric"|"forge"|"quilt"|"neoforge"|"forgeoptifine"|"optifine"))
        || !view["owner"].as_str().is_some_and(|s| !s.is_empty() && s.len()<=24)
    { return Err("LIVE_INVALID_RESPONSE".into()); }
    Ok(())
}

async fn read_publication(mut response: reqwest::Response, transfer: &Transfer) -> Result<serde_json::Value,String> {
    if response.content_length().is_some_and(|len| len>MAX_VIEW_BYTES as u64) { return Err("LIVE_INVALID_RESPONSE".into()); }
    let mut body=Vec::new();
    while let Some(chunk)=response.chunk().await.map_err(transfer_error)? {
        if chunk.len()>MAX_VIEW_BYTES-body.len() { return Err("LIVE_INVALID_RESPONSE".into()); }
        body.extend_from_slice(&chunk);
    }
    let view=serde_json::from_slice(&body).map_err(|_| "LIVE_INVALID_RESPONSE")?;
    validate_publication(&view,transfer)?;
    Ok(view)
}

fn shared_file(folder: &str, name: &str) -> bool {
    if !crate::storage::valid_name(name) || name.len() > 200 || name.starts_with('.') || name.contains("..")
        || name.chars().any(|c| c.is_control() || "<>:\"/\\|?*".contains(c))
    {
        return false;
    }
    let lower = name.to_ascii_lowercase();
    let stem = lower.split('.').next().unwrap_or("").trim_end();
    if matches!(stem, "con" | "prn" | "aux" | "nul")
        || ["com", "lpt"].iter().any(|prefix| {
            stem.strip_prefix(*prefix).is_some_and(|suffix| {
                matches!(suffix, "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³")
            })
        })
    {
        return false;
    }
    let base = lower.strip_suffix(".disabled").unwrap_or(&lower);
    match folder {
        "mods" => base.ends_with(".jar"),
        "resourcepacks" | "shaderpacks" => base.ends_with(".zip"),
        _ => false,
    }
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct LiveSourceInfo {
    files: usize,
    bytes: u64,
}
struct SharedSource {
    folder: &'static str,
    name: String,
    path: PathBuf,
    bytes: u64,
}

// The read-only recovery preflight and the real uploader enumerate exactly the
// same files. No directory/ZIP is created to inspect a missing/empty source.
fn shared_sources(instance: &Path) -> Result<(Vec<SharedSource>, LiveSourceInfo)> {
    if super::is_reparse_or_symlink(instance) { bail!("{LOCAL_INVALID}"); }
    if !instance.try_exists()? { bail!("{LOCAL_MISSING}"); }
    if !instance.is_dir() { bail!("{LOCAL_INVALID}"); }
    let mut sources=Vec::new();let mut total=0_u64;let mut names=HashSet::new();
    for folder in FOLDERS {
        let path=instance.join(folder);
        if super::is_reparse_or_symlink(&path) { bail!("{LOCAL_INVALID}"); }
        if !path.try_exists()? { continue; }
        if !path.is_dir() { bail!("{LOCAL_INVALID}"); }
        for item in fs::read_dir(path)? {
            let item=item?;
            let name=item.file_name().into_string().map_err(|_| anyhow::anyhow!("{LOCAL_INVALID}"))?;
            if !shared_file(folder,&name) { continue; }
            // Do not silently drop a linked shareable jar/zip from a published
            // snapshot, even if the remaining source is otherwise valid.
            if super::is_reparse_or_symlink(&item.path()) { bail!("{LOCAL_INVALID}"); }
            if !item.file_type()?.is_file() { continue; }
            if !names.insert(format!("{folder}/{}",name.to_lowercase())) || names.len()>MAX_FILES { bail!("{LOCAL_INVALID}"); }
            let bytes=item.metadata()?.len();total=total.saturating_add(bytes);
            if total>MAX_BYTES { bail!("{TOO_LARGE}:{total}"); }
            sources.push(SharedSource{folder,name,path:item.path(),bytes});
        }
    }
    let info=LiveSourceInfo{files:sources.len(),bytes:total};
    Ok((sources,info))
}

fn pack(instance: &Path, require_existing: bool, require_non_empty: bool) -> Result<(File, u64)> {
    // Only an ordinary first publication may create an empty unopened instance.
    // Updating or recovering a linked pack must never turn a missing source into
    // a seemingly valid empty server snapshot.
    if !require_existing && !require_non_empty { fs::create_dir_all(instance)?; }
    let (sources,info)=shared_sources(instance)?;
    if require_non_empty && (info.files==0 || info.bytes==0) { bail!("{LOCAL_EMPTY}"); }
    let mut zip=ZipWriter::new(tempfile::tempfile_in(instance)?);
    let mut total=0_u64;
    for item in sources {
        if super::is_reparse_or_symlink(&item.path) { bail!("{LOCAL_CHANGED}"); }
        let source=File::open(&item.path)?;
        let metadata=source.metadata()?;
        if !metadata.is_file() || metadata.len()!=item.bytes { bail!("{LOCAL_CHANGED}"); }
        zip.start_file(format!("{}/{}",item.folder,item.name),SimpleFileOptions::default())?;
        let copied=io::copy(&mut source.take(MAX_BYTES-total+1),&mut zip)?;
        total+=copied;
        if total>MAX_BYTES { bail!("{TOO_LARGE}:{total}"); }
        if copied!=item.bytes { bail!("{LOCAL_CHANGED}"); }
    }
    let mut file=zip.finish()?;let length=file.metadata()?.len();
    if length>MAX_ARCHIVE_BYTES { bail!("{TOO_LARGE}:{length}"); }
    file.seek(SeekFrom::Start(0))?;Ok((file,length))
}

fn unpack(mut archive: File, stage: &Path) -> Result<()> {
    archive.seek(SeekFrom::Start(0))?;
    let mut zip = ZipArchive::new(archive).map_err(|_| anyhow::anyhow!("{ARCHIVE_INVALID}"))?;
    if zip.len() > MAX_FILES {
        bail!("{ARCHIVE_INVALID}");
    }
    for folder in FOLDERS {
        fs::create_dir(stage.join(folder))?;
    }
    let mut total = 0;
    let mut names = HashSet::new();
    for index in 0..zip.len() {
        let mut entry = zip.by_index(index).map_err(|_| anyhow::anyhow!("{ARCHIVE_INVALID}"))?;
        let entry_name=entry.name().context(ARCHIVE_INVALID)?.into_owned();
        let (folder, name) = entry_name.split_once('/').context(ARCHIVE_INVALID)?;
        if !entry.is_file() || !shared_file(folder, name)
            || !names.insert(format!("{folder}/{}", name.to_lowercase()))
        {
            bail!("{ARCHIVE_INVALID}");
        }
        if entry.size()>MAX_BYTES-total { bail!("{TOO_LARGE}"); }
        let mut file = File::options().write(true).create_new(true).open(stage.join(folder).join(name))?;
        let copied=io::copy(&mut (&mut entry).take(MAX_BYTES-total+1),&mut file).map_err(|error| {
            if matches!(error.kind(),io::ErrorKind::InvalidData|io::ErrorKind::UnexpectedEof) { anyhow::anyhow!("{ARCHIVE_INVALID}") } else { error.into() }
        })?;
        total += copied;
        if total > MAX_BYTES {
            bail!("{TOO_LARGE}");
        }
        if copied != entry.size() {
            bail!("{ARCHIVE_INVALID}");
        }
    }
    Ok(())
}

fn stage(instance: &Path) -> Result<std::path::PathBuf> {
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH)?.as_nanos();
    let path = instance.join(format!(".live-sync-{stamp}"));
    fs::create_dir(&path)?;
    Ok(path)
}

fn preserve_local_content(instance: &Path, staged: &Path) -> Result<()> {
    for folder in FOLDERS {
        let path = instance.join(folder);
        if super::is_reparse_or_symlink(&path) {
            bail!("Links are unsupported in shared content: {folder}");
        }
        if !path.try_exists()? {
            continue;
        }
        for item in fs::read_dir(path)? {
            let item = item?;
            let kind = item.file_type()?;
            let name = item.file_name();
            if super::is_reparse_or_symlink(&item.path()) { bail!("{LOCAL_INVALID}"); }
            if kind.is_file() && name.to_str().is_some_and(|name| shared_file(folder, name)) {
                continue;
            }
            let target = staged.join(folder).join(name);
            if kind.is_dir() {
                super::mod_rollback::copy_mods(&item.path(), &target)?;
            } else if kind.is_file() {
                fs::copy(item.path(), target)?;
            } else {
                bail!("Unsupported local content in {folder}");
            }
        }
    }
    Ok(())
}

pub(crate) fn replace(instance: &Path, staged: &Path, backup: &Path, entries: &[&str]) -> Result<()> {
    let mut swapped = Vec::new();
    let result = (|| -> Result<()> {
        for &folder in entries {
            let target = instance.join(folder);
            if super::is_reparse_or_symlink(&target) {
                bail!("Links are unsupported in shared content: {folder}");
            }
            let existed = target.try_exists()?;
            if existed { fs::rename(&target, backup.join(folder))?; }
            swapped.push((folder, existed, false));
            fs::rename(staged.join(folder), &target)?;
            swapped.last_mut().unwrap().2 = true;
        }
        Ok(())
    })();
    if let Err(error) = result {
        let mut incomplete=false;
        for (folder, existed, installed) in swapped.into_iter().rev() {
            let target = instance.join(folder);
            if installed && fs::rename(&target, staged.join(folder)).is_err() { incomplete=true; continue; }
            if existed && fs::rename(backup.join(folder), &target).is_err() { incomplete=true; }
        }
        if incomplete { bail!("{LOCAL_RECOVERY}"); }
        return Err(error);
    }
    Ok(())
}

#[tauri::command]
pub async fn inspect_live_pack_source(state: State<'_, super::AppState>, instance_id: String) -> Result<LiveSourceInfo,String> {
    let id=super::safe_segment(&instance_id).map_err(|_|LOCAL_INVALID)?;
    let guard=state.operation(&id).map_err(operation_error)?;
    let instance=state.base_dir.join("instances").join(id);
    tokio::task::spawn_blocking(move||{
        let _guard=guard;
        shared_sources(&instance).map(|(_,info)|info).map_err(local_error)
    }).await.map_err(|_| LOCAL_IO)?
}

#[tauri::command]
pub async fn publish_live_pack(state: State<'_, super::AppState>, transfer: Transfer) -> Result<serde_json::Value, String> {
    // Validate the destination and authentication before touching the local source.
    let request=transfer.request(reqwest::Method::PUT).map_err(|e| e.to_string())?;
    let id=super::safe_segment(&transfer.instance_id).map_err(|_|LOCAL_INVALID)?;
    let guard=state.operation(&id).map_err(operation_error)?;
    let instance=state.base_dir.join("instances").join(id);
    let require_existing=transfer.require_existing || transfer.require_non_empty || transfer.revision>0;
    let require_non_empty=transfer.require_non_empty;
    let (archive,length,_guard)=tokio::task::spawn_blocking(move||->Result<_>{
        let (archive,length)=pack(&instance,require_existing,require_non_empty)?;
        // If the IPC is abandoned during packing, the worker still holds the
        // instance lock until the temporary archive has finished/dropped.
        Ok((archive,length,guard))
    }).await.map_err(|_| LOCAL_IO)?.map_err(local_error)?;
    let response=request.header(reqwest::header::CONTENT_LENGTH,length)
        .body(tokio::fs::File::from_std(archive)).send().await.map_err(transfer_error)?;
    read_publication(confirmed_response(response)?,&transfer).await
}

// Called only after a complete, bounded HTTP body has reached a temporary file.
// Local filesystem work runs on a blocking worker, with the per-instance lock
// owned by that worker (including if the initiating renderer disappears).
fn apply_archive(instance: &Path, archive: File) -> Result<Option<String>> {
    if super::is_reparse_or_symlink(instance) { bail!("{LOCAL_INVALID}"); }
    let created_instance=!instance.try_exists()?;
    fs::create_dir_all(instance)?;
    let stage=stage(instance)?;
    let staged=stage.join("new");let backup=stage.join("previous");
    let result=(||->Result<()>{
        fs::create_dir(&staged)?;fs::create_dir(&backup)?;
        unpack(archive,&staged)?;
        preserve_local_content(instance,&staged)?;
        replace(instance,&staged,&backup,&FOLDERS)
    })();
    let backup_empty=fs::read_dir(&backup).is_ok_and(|mut items|items.next().is_none());
    if let Err(error)=result {
        // Preserve the staged originals whenever rollback is incomplete, even
        // if another process temporarily prevents reading the backup directory.
        if error.to_string()!=LOCAL_RECOVERY && (backup_empty || !backup.exists()) {
            let _=fs::remove_dir_all(&stage);
            if created_instance { let _=fs::remove_dir(instance); }
        }
        return Err(error);
    }
    if backup_empty { let _=fs::remove_dir_all(&stage);return Ok(None); }
    let latest=instance.join(".live-previous");let older=stage.join("older");
    // A linked or locked stable backup must not make us delete/repoint it.
    // Return the intact backup in the owned staging directory instead.
    if !super::is_reparse_or_symlink(&latest) && (!latest.exists() || fs::rename(&latest,&older).is_ok()) {
        if fs::rename(&backup,&latest).is_ok() { let _=fs::remove_dir_all(&stage);return Ok(Some(".live-previous".into())); }
        let _=fs::rename(&older,&latest);
    }
    Ok(Some(format!("{}/previous",stage.file_name().context(LOCAL_RECOVERY)?.to_string_lossy())))
}

async fn download_archive(request: reqwest::RequestBuilder, base: &Path) -> Result<File,String> {
    let mut response=confirmed_response(request.send().await.map_err(transfer_error)?)?;
    let expected=response.content_length();
    if expected.is_some_and(|n|n>MAX_ARCHIVE_BYTES) { return Err(TOO_LARGE.into()); }
    if expected.is_some_and(|n|n<22) { return Err(ARCHIVE_INVALID.into()); }
    if response.headers().get(reqwest::header::CONTENT_TYPE).is_some_and(|h| {
        !h.to_str().ok().and_then(|v|v.split(';').next()).is_some_and(|v| matches!(v.trim(),"application/zip"|"application/octet-stream"|"application/x-zip-compressed"))
    }) { return Err(ARCHIVE_INVALID.into()); }
    // No target instance directory is created for missing/unauthorized/truncated
    // remote data. The anonymous temporary file belongs to this request only.
    let temporary=tempfile::tempfile_in(base).map_err(|_| LOCAL_IO)?;
    let mut archive=tokio::fs::File::from_std(temporary);let mut received=0u64;
    let outcome=async {
        while let Some(chunk)=response.chunk().await.map_err(transfer_error)? {
            received=received.saturating_add(chunk.len() as u64);
            if received>MAX_ARCHIVE_BYTES { return Err(TOO_LARGE.into()); }
            archive.write_all(&chunk).await.map_err(|_| LOCAL_IO)?;
        }
        if received<22 || expected.is_some_and(|len|len!=received) { return Err(ARCHIVE_INVALID.into()); }
        archive.flush().await.map_err(|_| LOCAL_IO)?;
        Ok::<(),String>(())
    }.await;
    // Tokio may still own a pending buffered write after a truncated response.
    // Join it and close the delete-on-close temporary handle before reporting
    // failure, so an incomplete ZIP never lingers in the data root.
    let archive=archive.into_std().await;
    match outcome { Ok(())=>Ok(archive), Err(error)=>{drop(archive);Err(error)} }
}

#[tauri::command]
pub async fn apply_live_pack(state: State<'_, super::AppState>, transfer: Transfer) -> Result<Option<String>, String> {
    if transfer.revision==0 { return Err("LIVE_SNAPSHOT_MISSING".into()); }
    let request=transfer.request(reqwest::Method::GET).map_err(|e|e.to_string())?;
    let id=super::safe_segment(&transfer.instance_id).map_err(|_|LOCAL_INVALID)?;
    let guard=state.operation(&id).map_err(operation_error)?;
    let instance=state.base_dir.join("instances").join(&id);
    let archive=download_archive(request,&state.base_dir).await?;
    let _batch=state.mod_batch.try_lock().map_err(|_|"LIVE_BUSY")?;
    // Launch keeps the same instance file lock until the process exits, so the
    // running map is only a short defensive check, not a global copy/ZIP lock.
    {
        let running=state.running.lock().map_err(|_|"LIVE_BUSY")?;
        if running.contains_key(&id) { return Err("LIVE_BUSY".into()); }
    }
    tokio::task::spawn_blocking(move||{
        let _guard=guard;
        apply_archive(&instance,archive).map_err(local_error)
    }).await.map_err(|_| LOCAL_IO)?
}

#[cfg(test)]
mod transfer_codes_tests {
    use super::*;
    #[test]
    fn live_transfer_codes_are_distinct_and_sanitized(){
        assert_eq!(transfer_code(Some(401),false,false),"LIVE_AUTH_REQUIRED");
        assert_eq!(transfer_code(Some(403),false,false),"LIVE_FORBIDDEN");
        assert_eq!(transfer_code(Some(423),false,false),"LIVE_FEATURE_DISABLED");
        assert_eq!(transfer_code(Some(404),false,false),"LIVE_SNAPSHOT_MISSING");
        assert_eq!(transfer_code(Some(503),false,false),"LIVE_STORAGE_UNAVAILABLE");
        assert_eq!(transfer_code(Some(422),false,false),ARCHIVE_INVALID);
        assert_eq!(transfer_code(Some(429),false,false),"LIVE_SERVER_LIMIT");
        assert_eq!(transfer_code(None,false,false),"LIVE_TRANSFER_NETWORK");
        assert_eq!(transfer_code(None,false,true),"LIVE_INVALID_RESPONSE");
        assert_eq!(transfer_code(None,true,false),"LIVE_TRANSFER_TIMEOUT");
        assert!(!shared_file("mods","NUL.jar"));
        assert!(shared_file("mods","test.jar"));
    }

    fn synthetic_transfer(endpoint: String, revision: u64) -> Transfer {
        serde_json::from_value(serde_json::json!({"endpoint":endpoint,"login":"fixture-user","token":"a".repeat(48),"packId":"b".repeat(32),"revision":revision,"instanceId":"fixture-id","requireExisting":true,"requireNonEmpty":true})).unwrap()
    }
    fn synthetic_view(revision: u64) -> serde_json::Value {
        serde_json::json!({"id":"b".repeat(32),"revision":revision,"name":"Fixture pack","version":"1.20.1","loader":"fabric","role":"owner","owner":"fixture-user","snapshotAvailable":true,"storageWritable":true})
    }
    fn put(path:&Path,bytes:&[u8]) { fs::create_dir_all(path.parent().unwrap()).unwrap();fs::write(path,bytes).unwrap(); }
    fn zip_fixture(entries:&[(&str,&[u8])])->File {
        use std::io::Write;
        let mut writer=ZipWriter::new(tempfile::tempfile().unwrap());
        for (name,bytes) in entries { writer.start_file(*name,SimpleFileOptions::default()).unwrap();writer.write_all(bytes).unwrap(); }
        let mut f=writer.finish().unwrap();f.seek(SeekFrom::Start(0)).unwrap();f
    }
    #[test]
    fn recovery_preflight_and_pack_never_create_missing_or_empty_source() {
        let root=tempfile::tempdir().unwrap();let path=root.path().join("instance");
        assert_eq!(local_error(shared_sources(&path).err().unwrap()),LOCAL_MISSING);
        assert_eq!(local_error(pack(&path,true,true).err().unwrap()),LOCAL_MISSING);
        assert!(!path.exists());
        fs::create_dir(&path).unwrap();
        assert_eq!(shared_sources(&path).unwrap().1,LiveSourceInfo{files:0,bytes:0});
        assert_eq!(local_error(pack(&path,true,true).err().unwrap()),LOCAL_EMPTY);
        assert_eq!(fs::read_dir(&path).unwrap().count(),0);
        put(&path.join("mods/empty.jar"),b"");
        assert_eq!(local_error(pack(&path,true,true).err().unwrap()),LOCAL_EMPTY);
        // Existing intentionally empty and ordinary first-publication behavior are preserved.
        assert!(pack(&path,true,false).is_ok());
        let unopened=root.path().join("ordinary");let (archive,length)=pack(&unopened,false,false).unwrap();
        assert_eq!(length,22);assert_eq!(ZipArchive::new(archive).unwrap().len(),0);
    }
    #[test]
    fn recovery_source_and_actual_archive_have_same_safe_material_and_preserve_local_backup() {
        let root=tempfile::tempdir().unwrap();let source=root.path().join("source");let target=root.path().join("target");
        put(&source.join("mods/new.jar"),b"new");put(&source.join("mods/disabled.jar.disabled"),b"disabled");put(&source.join("resourcepacks/skin.zip"),b"pack");
        put(&source.join("mods/readme.txt"),b"not shared");put(&source.join("saves/world/level.dat"),b"private");
        assert_eq!(shared_sources(&source).unwrap().1,LiveSourceInfo{files:3,bytes:15});
        let (archive,_)=pack(&source,true,true).unwrap();
        put(&target.join("mods/old.jar"),b"old");put(&target.join("mods/notes.txt"),b"notes");put(&target.join("mods/local-directory/file.txt"),b"local");put(&target.join("saves/fixture-world/level.dat"),b"world");
        let receipt=apply_archive(&target,archive).unwrap().unwrap();
        assert_eq!(receipt,".live-previous");assert_eq!(fs::read(target.join(&receipt).join("mods/old.jar")).unwrap(),b"old");
        assert_eq!(fs::read(target.join("mods/new.jar")).unwrap(),b"new");assert_eq!(fs::read(target.join("mods/disabled.jar.disabled")).unwrap(),b"disabled");assert_eq!(fs::read(target.join("resourcepacks/skin.zip")).unwrap(),b"pack");
        assert_eq!(fs::read(target.join("mods/notes.txt")).unwrap(),b"notes");assert_eq!(fs::read(target.join("mods/local-directory/file.txt")).unwrap(),b"local");assert_eq!(fs::read(target.join("saves/fixture-world/level.dat")).unwrap(),b"world");
        assert!(!target.join("mods/readme.txt").exists());assert!(!target.join("saves/world").exists());assert!(!target.join("mods/old.jar").exists());
        assert_eq!(fs::read(source.join("mods/new.jar")).unwrap(),b"new");
    }
    #[test]
    fn invalid_archive_and_failed_swap_leave_originals_and_new_instance_absent() {
        let root=tempfile::tempdir().unwrap();let target=root.path().join("target");
        put(&target.join("mods/old.jar"),b"original");put(&target.join("resourcepacks/old.zip"),b"original-pack");
        let malicious=zip_fixture(&[("mods/evil.jar",b"new"),("mods/../outside.jar",b"bad")]);
        assert_eq!(local_error(apply_archive(&target,malicious).err().unwrap()),ARCHIVE_INVALID);
        assert_eq!(fs::read(target.join("mods/old.jar")).unwrap(),b"original");assert!(!target.join("mods/evil.jar").exists());assert!(!root.path().join("outside.jar").exists());
        let absent=root.path().join("never-imported");let malformed=zip_fixture(&[("mods/one.jar",b"a"),("mods/ONE.jar",b"b")]);
        assert_eq!(local_error(apply_archive(&absent,malformed).err().unwrap()),ARCHIVE_INVALID);assert!(!absent.exists());
        let staged=root.path().join("staged");let backup=root.path().join("backup");fs::create_dir(&backup).unwrap();put(&staged.join("mods/new.jar"),b"new");
        // Second folder missing in stage: first and second originals both restored.
        assert!(replace(&target,&staged,&backup,&["mods","resourcepacks"]).is_err());
        assert_eq!(fs::read(target.join("mods/old.jar")).unwrap(),b"original");assert_eq!(fs::read(target.join("resourcepacks/old.zip")).unwrap(),b"original-pack");assert_eq!(fs::read(staged.join("mods/new.jar")).unwrap(),b"new");
    }
    #[test]
    fn native_publication_ack_is_exact_and_validation_does_not_log_private_auth() {
        let t=synthetic_transfer("http://127.0.0.1:12345".into(),3);
        assert!(t.require_existing && t.require_non_empty);
        assert!(validate_publication(&synthetic_view(4),&t).is_ok());
        for (key,bad) in [("id",serde_json::json!("c".repeat(32))),("revision",serde_json::json!(3)),("role",serde_json::json!("viewer")),("snapshotAvailable",serde_json::json!(false)),("version",serde_json::json!("../bad"))] {
            let mut view=synthetic_view(4);view[key]=bad;assert_eq!(validate_publication(&view,&t).unwrap_err(),"LIVE_INVALID_RESPONSE");
        }
        let mut insecure=synthetic_transfer("http://example.test".into(),3);assert_eq!(insecure.request(reqwest::Method::GET).err().unwrap().to_string(),"LIVE_ENDPOINT_INVALID");
        insecure.endpoint="http://127.0.0.1:12345".into();insecure.token="not-a-token".into();assert_eq!(insecure.request(reqwest::Method::GET).err().unwrap().to_string(),"LIVE_AUTH_REQUIRED");
    }
    // Strict local HTTP fixture. Never resolve a public host, use actual signed-in
    // users or write to a launcher profile. Record only synthetic request bytes.
    async fn loopback_server(status:u16,mime:&str,body:Vec<u8>,declared:Option<usize>)->(String,tokio::task::JoinHandle<Vec<u8>>){
        use tokio::{net::TcpListener,io::AsyncReadExt};
        let server=TcpListener::bind("127.0.0.1:0").await.unwrap();let endpoint=format!("http://{}",server.local_addr().unwrap());
        let mime=mime.to_owned();
        let task=tokio::spawn(async move{
            let (mut socket,_)=server.accept().await.unwrap();let mut data=Vec::new();let mut buf=[0u8;4096];
            // Parse the full actual upload before replying; max fixture is tiny.
            let header_end=loop{let n=socket.read(&mut buf).await.unwrap();assert!(n>0);data.extend_from_slice(&buf[..n]);assert!(data.len()<128*1024);if let Some(at)=data.windows(4).position(|w|w==b"\r\n\r\n"){break at+4}};
            let headers=String::from_utf8_lossy(&data[..header_end]).to_ascii_lowercase();
            assert!(headers.contains("/live-packs/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb/snapshot"));
            assert!(headers.contains("authorization: bearer fixture-user:"));assert!(headers.contains("x-pack-revision:"));
            let length=headers.lines().find_map(|line|line.strip_prefix("content-length:").and_then(|v|v.trim().parse::<usize>().ok())).unwrap_or(0);
            while data.len()-header_end<length{let n=socket.read(&mut buf).await.unwrap();assert!(n>0);data.extend_from_slice(&buf[..n]);}
            let head=format!("HTTP/1.1 {status} Fixture\r\nContent-Type: {mime}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",declared.unwrap_or(body.len()));
            socket.write_all(head.as_bytes()).await.unwrap();socket.write_all(&body).await.unwrap();let _=socket.shutdown().await;
            data[header_end..header_end+length].to_vec()
        });
        (endpoint,task)
    }
    #[tokio::test]
    async fn actual_http_transfer_refuses_status_html_truncation_and_invalid_ack() {
        let root=tempfile::tempdir().unwrap();
        for (status,code) in [(401,"LIVE_AUTH_REQUIRED"),(403,"LIVE_FORBIDDEN"),(423,"LIVE_FEATURE_DISABLED"),(404,"LIVE_SNAPSHOT_MISSING"),(409,"LIVE_CONFLICT"),(503,"LIVE_STORAGE_UNAVAILABLE")] {
            let (endpoint,server)=loopback_server(status,"text/plain",vec![],None).await;
            let transfer=synthetic_transfer(endpoint,1);let error=download_archive(transfer.request(reqwest::Method::GET).unwrap(),root.path()).await.err().unwrap();
            assert_eq!(error,code);server.await.unwrap();assert_eq!(fs::read_dir(root.path()).unwrap().count(),0);
        }
        let (endpoint,server)=loopback_server(200,"text/plain",vec![b'x';100],None).await;
        let transfer=synthetic_transfer(endpoint,1);assert_eq!(download_archive(transfer.request(reqwest::Method::GET).unwrap(),root.path()).await.err().unwrap(),ARCHIVE_INVALID);server.await.unwrap();
        let (endpoint,server)=loopback_server(200,"application/zip",vec![0;30],Some(80)).await;
        let transfer=synthetic_transfer(endpoint,1);assert!(download_archive(transfer.request(reqwest::Method::GET).unwrap(),root.path()).await.is_err());server.await.unwrap();
        assert_eq!(fs::read_dir(root.path()).unwrap().count(),0);
        let (endpoint,server)=loopback_server(200,"application/json",serde_json::to_vec(&synthetic_view(99)).unwrap(),None).await;
        let transfer=synthetic_transfer(endpoint,1);let response=transfer.request(reqwest::Method::PUT).unwrap().body(vec![1u8,2]).send().await.unwrap();
        assert_eq!(read_publication(confirmed_response(response).unwrap(),&transfer).await.unwrap_err(),"LIVE_INVALID_RESPONSE");assert_eq!(server.await.unwrap(),vec![1,2]);
    }
    #[tokio::test]
    async fn actual_loopback_recovery_upload_and_download_use_exact_archive_and_receipt() {
        let root=tempfile::tempdir().unwrap();let source=root.path().join("source");let target=root.path().join("target");put(&source.join("mods/local.jar"),b"preserved local data");put(&target.join("mods/previous.jar"),b"previous user files");
        let (file,len)=pack(&source,true,true).unwrap();let (endpoint,server)=loopback_server(200,"application/json",serde_json::to_vec(&synthetic_view(1)).unwrap(),None).await;
        let transfer=synthetic_transfer(endpoint,0);
        let response=transfer.request(reqwest::Method::PUT).unwrap().header(reqwest::header::CONTENT_LENGTH,len).body(tokio::fs::File::from_std(file)).send().await.unwrap();
        let got=read_publication(confirmed_response(response).unwrap(),&transfer).await.unwrap();assert_eq!(got["revision"],1);
        let uploaded=server.await.unwrap();let mut zip=ZipArchive::new(io::Cursor::new(&uploaded)).unwrap();let mut bytes=Vec::new();zip.by_name("mods/local.jar").unwrap().read_to_end(&mut bytes).unwrap();assert_eq!(bytes,b"preserved local data");drop(zip);
        let (endpoint,server)=loopback_server(200,"application/zip",uploaded,None).await;let transfer=synthetic_transfer(endpoint,1);
        let archive=download_archive(transfer.request(reqwest::Method::GET).unwrap(),root.path()).await.unwrap();server.await.unwrap();
        let backup=apply_archive(&target,archive).unwrap().unwrap();assert_eq!(fs::read(target.join("mods/local.jar")).unwrap(),b"preserved local data");assert_eq!(fs::read(target.join(backup).join("mods/previous.jar")).unwrap(),b"previous user files");
        assert_eq!(fs::read(source.join("mods/local.jar")).unwrap(),b"preserved local data");
    }
}
