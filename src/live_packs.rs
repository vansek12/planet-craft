use std::{
    collections::HashSet,
    fs::{self, File},
    io::{self, Read, Seek, SeekFrom},
    path::Path,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use anyhow::{bail, Context, Result};
use serde::Deserialize;
use tauri::State;
use tokio::io::AsyncWriteExt;
use zip::{write::SimpleFileOptions, ZipArchive, ZipWriter};

const FOLDERS: [&str; 3] = ["mods", "resourcepacks", "shaderpacks"];
const MAX_BYTES: u64 = 1024 * 1024 * 1024;
const MAX_ARCHIVE_BYTES: u64 = MAX_BYTES + 1024 * 1024;
const TOO_LARGE: &str = "LIVE_TOO_LARGE";
const MAX_FILES: usize = 2000;

fn transfer_code(status:Option<u16>,timeout:bool,decode:bool)->&'static str {
    if timeout{return "LIVE_TRANSFER_TIMEOUT";}
    match status{
        Some(401)=>"LIVE_AUTH_REQUIRED",
        Some(403)=>"LIVE_FORBIDDEN",
        Some(404)=>"LIVE_SNAPSHOT_MISSING",
        Some(409)=>"LIVE_CONFLICT",
        Some(413)=>"LIVE_SERVER_LIMIT",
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
}

impl Transfer {
    fn request(&self, method: reqwest::Method) -> Result<reqwest::RequestBuilder> {
        if self.pack_id.len() != 32 || !self.pack_id.bytes().all(|b| b.is_ascii_hexdigit()) {
            bail!("Invalid shared pack identifier");
        }
        let mut url = reqwest::Url::parse(&self.endpoint)?;
        let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
        if (!matches!(url.scheme(), "https") && !(url.scheme() == "http" && local))
            || !url.username().is_empty() || url.password().is_some()
        {
            bail!("Use HTTPS for the friends server");
        }
        url.set_query(None);
        url.set_fragment(None);
        url.set_path(&format!("/live-packs/{}/snapshot", self.pack_id));
        let client = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(900))
            .build()?;
        Ok(client.request(method, url)
            .bearer_auth(format!("{}:{}", self.login, self.token))
            .header("X-Pack-Revision", self.revision.to_string()))
    }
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

fn pack(instance: &Path) -> Result<(File, u64)> {
    let mut zip = ZipWriter::new(tempfile::tempfile_in(instance)?);
    let mut total = 0_u64;
    let mut names = HashSet::new();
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
            let name = item.file_name().into_string().map_err(|_| anyhow::anyhow!("Invalid filename"))?;
            if !shared_file(folder, &name) || !item.file_type()?.is_file()
                || super::is_reparse_or_symlink(&item.path())
            {
                continue;
            }
            if !names.insert(format!("{folder}/{}", name.to_lowercase())) || names.len() > MAX_FILES {
                bail!("Duplicate file or file limit exceeded");
            }
            zip.start_file(format!("{folder}/{name}"), SimpleFileOptions::default())?;
            let source = File::open(item.path())?;
            let observed = total.saturating_add(source.metadata()?.len());
            if observed > MAX_BYTES {
                bail!("{TOO_LARGE}:{observed}");
            }
            let copied = io::copy(&mut source.take(MAX_BYTES - total + 1), &mut zip)?;
            total += copied;
            if total > MAX_BYTES {
                bail!("{TOO_LARGE}");
            }
        }
    }
    let mut file = zip.finish()?;
    let length = file.metadata()?.len();
    if length > MAX_ARCHIVE_BYTES {
        bail!("{TOO_LARGE}");
    }
    file.seek(SeekFrom::Start(0))?;
    Ok((file, length))
}

fn unpack(mut archive: File, stage: &Path) -> Result<()> {
    archive.seek(SeekFrom::Start(0))?;
    let mut zip = ZipArchive::new(archive)?;
    if zip.len() > MAX_FILES {
        bail!("Shared archive has too many files");
    }
    for folder in FOLDERS {
        fs::create_dir(stage.join(folder))?;
    }
    let mut total = 0;
    let mut names = HashSet::new();
    for index in 0..zip.len() {
        let mut entry = zip.by_index(index)?;
        let (folder, name) = entry.name().split_once('/').context("Invalid shared filename")?;
        if !entry.is_file() || !shared_file(folder, name)
            || !names.insert(format!("{folder}/{}", name.to_lowercase()))
        {
            bail!("Invalid or duplicate shared file");
        }
        let mut file = File::options().write(true).create_new(true).open(stage.join(folder).join(name))?;
        let copied = io::copy(&mut (&mut entry).take(MAX_BYTES - total + 1), &mut file)?;
        total += copied;
        if total > MAX_BYTES {
            bail!("{TOO_LARGE}");
        }
        if copied != entry.size() {
            bail!("Invalid shared file size");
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
            if kind.is_file() && name.to_str().is_some_and(|name| shared_file(folder, name)) {
                continue;
            }
            if super::is_reparse_or_symlink(&item.path()) {
                bail!("Cannot move a local link in {folder}");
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
        for (folder, existed, installed) in swapped.into_iter().rev() {
            let target = instance.join(folder);
            if installed { fs::rename(&target, staged.join(folder))?; }
            if existed { fs::rename(backup.join(folder), &target)?; }
        }
        return Err(error);
    }
    Ok(())
}

#[tauri::command]
pub async fn publish_live_pack(state: State<'_, super::AppState>, transfer: Transfer) -> Result<serde_json::Value, String> {
    let _guard = state.operation(&transfer.instance_id)?;
    let id = super::safe_segment(&transfer.instance_id)?;
    let instance = state.base_dir.join("instances").join(id);
    let (archive, length) = tokio::task::spawn_blocking(move || {
        fs::create_dir_all(&instance)?;
        pack(&instance)
    }).await
        .map_err(|e| e.to_string())?.map_err(|e| e.to_string())?;
    let response = transfer.request(reqwest::Method::PUT).map_err(|e| e.to_string())?
        .header(reqwest::header::CONTENT_LENGTH, length)
        .body(tokio::fs::File::from_std(archive)).send().await.map_err(transfer_error)?;
    response.error_for_status().map_err(transfer_error)?
        .json().await.map_err(transfer_error)
}

#[tauri::command]
pub async fn apply_live_pack(state: State<'_, super::AppState>, transfer: Transfer) -> Result<Option<String>, String> {
    let _guard = state.operation(&transfer.instance_id)?;
    let id = super::safe_segment(&transfer.instance_id)?;
    let mut response = transfer.request(reqwest::Method::GET).map_err(|e| e.to_string())?
        .send().await.map_err(transfer_error)?.error_for_status().map_err(transfer_error)?;
    if response.content_length().is_some_and(|n| n > MAX_ARCHIVE_BYTES) {
        return Err(TOO_LARGE.into());
    }
    let instance = state.base_dir.join("instances").join(&id);
    tokio::fs::create_dir_all(&instance).await.map_err(|e| e.to_string())?;
    let temporary = tempfile::tempfile_in(&instance).map_err(|e| e.to_string())?;
    let mut archive = tokio::fs::File::from_std(temporary);
    let mut received = 0;
    while let Some(chunk) = response.chunk().await.map_err(transfer_error)? {
        received += chunk.len() as u64;
        if received > MAX_ARCHIVE_BYTES {
            return Err(TOO_LARGE.into());
        }
        archive.write_all(&chunk).await.map_err(|e| e.to_string())?;
    }
    archive.flush().await.map_err(|e| e.to_string())?;
    let archive = archive.into_std().await;
    let _batch = state.mod_batch.try_lock().map_err(|e| e.to_string())?;
    let running = state.running.lock().map_err(|e| e.to_string())?;
    if running.contains_key(&id) { return Err("Close Minecraft before syncing the pack".into()); }
    fs::create_dir_all(&instance).map_err(|e| e.to_string())?;
    let stage = stage(&instance).map_err(|e| e.to_string())?;
    let staged = stage.join("new");
    let backup = stage.join("previous");
    let result = (|| -> Result<()> {
        fs::create_dir(&staged)?;
        fs::create_dir(&backup)?;
        unpack(archive, &staged)?;
        preserve_local_content(&instance, &staged)?;
        replace(&instance, &staged, &backup, &FOLDERS)
    })();
    let backup_empty = fs::read_dir(&backup).is_ok_and(|mut items| items.next().is_none());
    if let Err(error) = result {
        if backup_empty || !backup.exists() {
            let _ = fs::remove_dir_all(&stage);
        }
        return Err(error.to_string());
    }
    if backup_empty {
        let _ = fs::remove_dir_all(&stage);
        return Ok(None);
    }
    let latest = instance.join(".live-previous");
    let older = stage.join("older");
    if !latest.exists() || fs::rename(&latest, &older).is_ok() {
        if fs::rename(&backup, &latest).is_ok() {
            let _ = fs::remove_dir_all(&stage);
            return Ok(Some(".live-previous".into()));
        }
        let _ = fs::rename(&older, &latest);
    }
    // Preserve the backup in staging if the stable path is locked.
    Ok(Some(format!("{}/previous", stage.file_name().unwrap().to_string_lossy())))
}

#[cfg(test)]
mod transfer_codes_tests {
    use super::*;
    #[test]
    fn live_transfer_codes_are_distinct_and_sanitized(){
        assert_eq!(transfer_code(Some(401),false,false),"LIVE_AUTH_REQUIRED");
        assert_eq!(transfer_code(Some(403),false,false),"LIVE_FORBIDDEN");
        assert_eq!(transfer_code(Some(404),false,false),"LIVE_SNAPSHOT_MISSING");
        assert_eq!(transfer_code(Some(503),false,false),"LIVE_STORAGE_UNAVAILABLE");
        assert_eq!(transfer_code(None,false,false),"LIVE_TRANSFER_NETWORK");
        assert_eq!(transfer_code(None,false,true),"LIVE_INVALID_RESPONSE");
        assert_eq!(transfer_code(None,true,false),"LIVE_TRANSFER_TIMEOUT");
        assert!(!shared_file("mods","NUL.jar"));
        assert!(shared_file("mods","test.jar"));
    }
}
