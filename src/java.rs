use crate::versions::{run_downloads, DownloadTask, LogFn, ProgressFn};
use anyhow::{bail, Context, Result};
use serde::Deserialize;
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

/// Скачивает (при необходимости) официальную Java от Mojang нужной версии
/// и возвращает путь к исполняемому файлу java.
pub async fn ensure_runtime(
    client: &reqwest::Client,
    base_dir: &Path,
    component: &str,
    on_log: &LogFn,
    on_progress: &ProgressFn,
    concurrency: usize,
) -> Result<PathBuf> {
    let platform = platform_key().context("Для этой ОС нет готовой Java от Mojang")?;
    crate::safe_version_id(component).map_err(anyhow::Error::msg)?;
    anyhow::ensure!(crate::storage::valid_name(component), "Invalid Java runtime component");
    let root = base_dir.join("runtime").join(component).join(platform);
    let bin = java_bin(&root);
    let marker = root.join(".ready");
    crate::storage::local(base_dir, &bin).map_err(anyhow::Error::msg)?;
    crate::storage::local(base_dir, &marker).map_err(anyhow::Error::msg)?;

    if bin_ready(&bin, &marker) {
        return Ok(bin);
    }

    on_log(format!("Загрузка Java ({component})..."));
    let all: serde_json::Value = client
        .get(ALL_JSON_URL)
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;

    let manifest_url = all
        .get(platform)
        .and_then(|p| p.get(component))
        .and_then(|v| v.get(0))
        .and_then(|e| e.get("manifest"))
        .and_then(|m| m.get("url"))
        .and_then(|u| u.as_str())
        .with_context(|| format!("Mojang не предоставляет Java {component} для {platform}"))?
        .to_string();

    let manifest: RuntimeManifest = client
        .get(&manifest_url)
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;

    tokio::fs::create_dir_all(&root).await?;

    let mut tasks = Vec::new();
    let mut executables = Vec::new();
    let mut links = Vec::new();

    for (rel, file) in &manifest.files {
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
            std::os::unix::fs::symlink(target, link)?;
        }
    }
    #[cfg(not(unix))]
    {
        let _ = (&executables, &links);
    }

    if !bin.metadata().is_ok_and(|m| m.is_file() && m.len() > 0) {
        bail!("После установки Java не найден файл {}", bin.display());
    }
    // Marker is trusted only if complete and the expected executable exists.
    crate::storage::local(base_dir, &marker).map_err(anyhow::Error::msg)?;
    crate::storage::atomic(&marker, b"ok")?;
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
