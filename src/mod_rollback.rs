use std::{fs, io, path::Path};

pub const SNAPSHOT: &str = ".mods-rollback";

pub fn copy_mods(source: &Path, target: &Path) -> io::Result<()> {
    fs::create_dir(target)?;
    for entry in fs::read_dir(source)? {
        let entry = entry?;
        if super::is_reparse_or_symlink(&entry.path()) {
            return Err(io::Error::other("Links are unsupported in mod snapshots"));
        }
        let kind = entry.file_type()?;
        let dest = target.join(entry.file_name());
        if kind.is_dir() {
            copy_mods(&entry.path(), &dest)?;
        } else if kind.is_file() {
            fs::copy(entry.path(), dest)?;
        } else {
            return Err(io::Error::other("Unsupported file in mods directory"));
        }
    }
    Ok(())
}

pub fn publish(instance: &Path, stage: &Path) -> io::Result<()> {
    let mods = instance.join("mods");
    let snapshot = instance.join(SNAPSHOT);
    let previous = stage.join("previous");
    if snapshot.try_exists()? {
        fs::rename(&snapshot, &previous)?;
    }
    if let Err(error) = fs::rename(&mods, &snapshot) {
        if previous.exists() {
            fs::rename(&previous, &snapshot)?;
        }
        return Err(error);
    }
    if let Err(error) = fs::rename(stage.join("mods"), &mods) {
        fs::rename(&snapshot, &mods)?;
        if previous.exists() {
            fs::rename(&previous, &snapshot)?;
        }
        return Err(error);
    }
    Ok(())
}

pub fn restore(instance: &Path) -> io::Result<()> {
    let mods = instance.join("mods");
    let snapshot = instance.join(SNAPSHOT);
    let displaced = instance.join(".mods-before-rollback");
    if !snapshot.is_dir() {
        return Err(io::Error::new(io::ErrorKind::NotFound, "Mod snapshot not found"));
    }
    if displaced.try_exists()? {
        return Err(io::Error::new(io::ErrorKind::AlreadyExists, "Previous rollback is incomplete"));
    }
    let has_mods = mods.try_exists()?;
    if has_mods {
        fs::rename(&mods, &displaced)?;
    }
    if let Err(error) = fs::rename(&snapshot, &mods) {
        if has_mods {
            fs::rename(&displaced, &mods)?;
        }
        return Err(error);
    }
    if has_mods {
        let _ = fs::remove_dir_all(displaced);
    }
    Ok(())
}
