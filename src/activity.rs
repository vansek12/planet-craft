//! OS locks also protect against another launcher opened on the same data root.
//! Never wait on the UI thread. Dropping the operation releases every lock.
use crate::{safe_segment, storage::local, AppState};
use std::{
    fs::{self, File},
    path::Path,
};

pub fn lock(base: &Path, name: &str, shared: bool) -> Result<File, String> {
    let dir = base.join(".planet-locks");
    let file = dir.join(format!("{name}.lock"));
    local(base, &file)?;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let handle = File::options()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(file)
        .map_err(|e| e.to_string())?;
    let result = if shared {
        handle.try_lock_shared()
    } else {
        handle.try_lock()
    };
    result.map_err(|_| format!("BUSY: {name}"))?;
    Ok(handle)
}

impl AppState {
    pub fn operation(&self, id: &str) -> Result<(File, File), String> {
        let id = safe_segment(id)?;
        let gate = lock(&self.base_dir, "storage", true)?;
        local(&self.base_dir, &self.base_dir.join("instances").join(&id))?;
        let instance = lock(
            &self.base_dir,
            &format!("instance-{}", id.to_ascii_lowercase()),
            false,
        )?;
        Ok((gate, instance))
    }
    pub fn content(&self, folder: &str) -> Result<((File, File), std::path::PathBuf), String> {
        let parts: Vec<_> = folder.split(['/', '\\']).collect();
        let ["instances", id, "mods" | "shaderpacks" | "resourcepacks" | "datapacks"] =
            parts.as_slice()
        else {
            return Err("Invalid content folder".into());
        };
        let guard = self.operation(id)?;
        let dir = self.base_dir.join(folder);
        local(&self.base_dir, &dir)?;
        Ok((guard, dir))
    }
    pub fn maintenance(&self) -> Result<File, String> {
        lock(&self.base_dir, "storage", false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn maintenance_and_launch_are_exclusive() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let first = lock(root, "storage", true).unwrap();
        let second = lock(root, "storage", true).unwrap();
        assert!(lock(root, "storage", false).is_err());
        let game = lock(root, "worlds", false).unwrap();
        assert!(lock(root, "worlds", false).is_err());
        drop((first, second, game));
        let _cleanup = lock(root, "storage", false).unwrap();
        assert!(lock(root, "storage", true).is_err());
    }
}

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use tokio::sync::watch;

#[derive(Clone, Copy, PartialEq, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TransferState {
    Running,
    Paused,
    Cancelled,
}

static TRANSFERS: LazyLock<Mutex<HashMap<String, watch::Sender<TransferState>>>> =
    LazyLock::new(Default::default);

#[tauri::command]
pub fn control_pack(task_id: String, action: TransferState) -> Result<bool, String> {
    let map = TRANSFERS.lock().map_err(|e| e.to_string())?;
    let Some(tx) = map.get(&task_id) else {
        return Ok(false);
    };
    if *tx.borrow() == TransferState::Cancelled {
        return Ok(false);
    }
    tx.send_replace(action);
    Ok(true)
}

pub struct PackTransfer {
    id: Option<String>,
    pub rx: watch::Receiver<TransferState>,
    _standalone: Option<watch::Sender<TransferState>>,
}
impl PackTransfer {
    pub fn register(id: Option<String>) -> anyhow::Result<Self> {
        let (tx, rx) = watch::channel(TransferState::Running);
        let standalone = if let Some(key) = id.as_ref() {
            safe_segment(key).map_err(anyhow::Error::msg)?;
            let mut active = TRANSFERS
                .lock()
                .map_err(|_| anyhow::anyhow!("Transfer registry unavailable"))?;
            anyhow::ensure!(!active.contains_key(key), "Duplicate transfer id");
            active.insert(key.clone(), tx);
            None
        } else {
            Some(tx)
        };
        Ok(Self {
            id,
            rx,
            _standalone: standalone,
        })
    }
    // Seal before swapping folders. No cancellation can be acknowledged after this point.
    pub async fn seal(mut self) -> anyhow::Result<()> {
        if let Some(key) = self.id.clone() {
            loop {
                {
                    let mut active = TRANSFERS
                        .lock()
                        .map_err(|_| anyhow::anyhow!("Transfer registry unavailable"))?;
                    match *self.rx.borrow_and_update() {
                        TransferState::Running => {
                            active.remove(&key);
                            self.id = None;
                            return Ok(());
                        }
                        TransferState::Cancelled => anyhow::bail!("PACK_CANCELLED"),
                        TransferState::Paused => {}
                    }
                }
                self.rx.changed().await?;
            }
        }
        Ok(())
    }
}
impl Drop for PackTransfer {
    fn drop(&mut self) {
        if let Some(key) = self.id.take() {
            if let Ok(mut active) = TRANSFERS.lock() {
                active.remove(&key);
            }
        }
    }
}

pub async fn controlled<T>(
    mut rx: watch::Receiver<TransferState>,
    work: impl std::future::Future<Output = anyhow::Result<T>>,
) -> anyhow::Result<T> {
    tokio::pin!(work);
    loop {
        let state = *rx.borrow_and_update();
        match state {
            TransferState::Cancelled => anyhow::bail!("PACK_CANCELLED"),
            TransferState::Paused => rx.changed().await?,
            TransferState::Running => tokio::select! {
                biased;
                change=rx.changed()=>change?,
                value=&mut work=>return value,
            },
        }
    }
}

#[cfg(test)]
mod transfer_tests {
    use super::*;
    #[tokio::test]
    async fn pause_cancel_and_reuse_are_task_specific() {
        let a = PackTransfer::register(Some("a".into())).unwrap();
        let b = PackTransfer::register(Some("b".into())).unwrap();
        assert!(control_pack("a".into(), TransferState::Paused).unwrap());
        assert_eq!(
            controlled(b.rx.clone(), async { Ok(42) }).await.unwrap(),
            42
        );
        let mut work = Box::pin(controlled(a.rx.clone(), async { Ok(1) }));
        assert!(
            tokio::time::timeout(std::time::Duration::from_millis(10), &mut work)
                .await
                .is_err()
        );
        assert!(control_pack("a".into(), TransferState::Cancelled).unwrap());
        assert!(work.await.is_err());
        assert!(a.seal().await.is_err());
        let next = PackTransfer::register(Some("a".into())).unwrap();
        next.seal().await.unwrap();
        assert!(!control_pack("a".into(), TransferState::Cancelled).unwrap());
    }
}
