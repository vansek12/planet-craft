use crate::{is_reparse_or_symlink as link, safe_segment};
use anyhow::{bail, ensure, Context, Result};
use serde_json::Value;
use std::{
    fs::{self, File},
    io::{self, Write},
    path::Path,
};
use tempfile::NamedTempFile;
#[path="world_copy.rs"]
pub mod world_copy;

pub fn valid_name(name: &str) -> bool {
    let stem = name
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end()
        .to_ascii_uppercase();
    !name.is_empty()
        && !name.ends_with(['.', ' '])
        && !name.contains(['/', '\\', ':', '<', '>', '"', '|', '?', '*'])
        && !name.chars().any(char::is_control)
        && !matches!(
            stem.as_str(),
            "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
        )
        && !((stem.starts_with("COM") || stem.starts_with("LPT"))
            && stem
                .get(3..)
                .is_some_and(|s| s.chars().count() == 1 && "0123456789¹²³".contains(s)))
}

// Check the complete chain, including dangling Windows junctions.
pub fn local(base: &Path, path: &Path) -> Result<(), String> {
    let mut p = base.to_owned();
    if link(base) {
        return Err("Linked data root".into());
    }
    for part in path
        .strip_prefix(base)
        .map_err(|_| "Outside data directory")?
        .components()
    {
        let std::path::Component::Normal(name) = part else {
            return Err("Invalid path".into());
        };
        if !name.to_str().is_some_and(valid_name) {
            return Err("Invalid filename".into());
        }
        p.push(name);
        if link(&p) {
            return Err(format!("Linked path: {}", p.display()));
        }
        if let Err(e) = fs::symlink_metadata(&p) {
            if e.kind() != io::ErrorKind::NotFound {
                return Err(e.to_string());
            }
        }
    }
    Ok(())
}
fn check(base: &Path, p: &Path) -> Result<()> {
    local(base, p).map_err(anyhow::Error::msg)
}

pub fn atomic(path: &Path, data: &[u8]) -> Result<()> {
    let parent = path.parent().context("Missing parent")?;
    fs::create_dir_all(parent)?;
    ensure!(!link(path), "Linked destination");
    let mut tmp = NamedTempFile::new_in(parent)?;
    tmp.write_all(data)?;
    tmp.as_file().sync_all()?;
    tmp.persist(path)?;
    Ok(())
}

pub fn validate(raw: &str) -> Result<Value> {
    let v: Value = serde_json::from_str(raw)?;
    ensure!(v["settings"].is_object(), "Invalid settings");
    ensure!(
        v.get("servers").is_none_or(Value::is_array),
        "Invalid servers"
    );
    let mut ids = std::collections::HashSet::new();
    for item in v["instances"].as_array().context("Invalid instances")? {
        let id = item["id"].as_str().context("Missing id")?;
        ensure!(
            safe_segment(id).is_ok() && ids.insert(id.to_ascii_lowercase()),
            "Invalid or duplicate id"
        );
        ensure!(
            item["version"].is_string() && item["name"].is_string(),
            "Invalid instance"
        );
    }
    Ok(v)
}
pub fn data_root(default: &Path) -> Result<std::path::PathBuf> {
    let marker = default.join(".planet_craft_dir");
    check(default, &marker)?;
    let raw = match fs::read_to_string(marker) {
        Ok(value) => value,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(default.to_owned()),
        Err(e) => return Err(e.into()),
    };
    let path = Path::new(raw.trim());
    ensure!(
        path.is_absolute()
            && path.parent().is_some()
            && !path
                .components()
                .any(|c| matches!(c, std::path::Component::ParentDir))
            && !link(path)
            && path.is_dir(),
        "Invalid data directory"
    );
    Ok(path.to_owned())
}

pub fn read(base: &Path) -> Result<String> {
    let path = base.join("launcher_data.json");
    check(base, &path)?;
    match fs::read_to_string(path) {
        Ok(raw) => crate::credential_store::decode(&raw),
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            let backup = base.join("launcher_data.json.bak");
            check(base, &backup)?;
            ensure!(!backup.try_exists()?, "Missing launcher_data.json");
            Ok(String::new())
        }
        Err(e) => Err(e.into()),
    }
}
// Called while the caller owns the settings writer lock. Check the real primary
// before upgrading its backup; either file remains valid across interruption.
pub fn read_migrating(base:&Path)->Result<String> {
    let primary=base.join("launcher_data.json");
    let backup=base.join("launcher_data.json.bak");
    check(base,&primary)?; check(base,&backup)?;
    let result=read(base)?;
    if result.is_empty(){return Ok(result)}
    let raw=fs::read_to_string(&primary)?;
    let next=crate::credential_store::migrated(&raw,false)?;
    if backup.try_exists()? {
        let old=fs::read_to_string(&backup)?;
        if let Some(clean)=crate::credential_store::migrated(&old,true)? {
            atomic(&backup, clean.as_bytes())?;
        }
    }
    if let Some(new)=next {atomic(&primary,new.as_bytes())?; return crate::credential_store::decode(&new)}
    Ok(result)
}
// Only used to detect stale local snapshots. The file lock serializes commits.
pub fn revision(json: &str) -> u64 {
    use std::hash::{DefaultHasher, Hash, Hasher};
    let mut hash = DefaultHasher::new();
    // Credential fields are reconstructed from a protected envelope: whitespace
    // and object serialization order are not part of a logical revision.
    if let Ok(value)=serde_json::from_str::<Value>(json) { value.hash(&mut hash); }
    else { json.hash(&mut hash); }
    hash.finish()
}

pub fn save(base: &Path, json: &str) -> Result<()> {
    save_checked(base, json, None)
}

pub fn save_checked(base: &Path, json: &str, expected: Option<u64>) -> Result<()> {
    validate(json)?;
    let previous = read(base)?;
    ensure!(
        expected.is_none_or(|value| value == revision(&previous)),
        "STALE_SETTINGS"
    );
    if previous == json {
        return Ok(());
    }
    let output=crate::credential_store::encode(json,false)?;
    if !previous.is_empty() {
        let backup=base.join("launcher_data.json.bak"); check(base,&backup)?;
        atomic(&backup, crate::credential_store::encode(&previous,true)?.as_bytes())?;
    }
    atomic(&base.join("launcher_data.json"), output.as_bytes())
}

fn check_tree(p: &Path) -> Result<()> {
    ensure!(!link(p), "Linked path: {}", p.display());
    if p.is_dir() {
        for e in fs::read_dir(p)? {
            check_tree(&e?.path())?;
        }
    }
    Ok(())
}

fn move_unique(src: &Path, dir: &Path) -> Result<()> {
    let name = src.file_name().context("Missing filename")?;
    let mut dest = dir.join(name);
    let mut n = 1;
    while link(&dest) || dest.try_exists()? {
        let stem = if src.is_dir() {
            name
        } else {
            src.file_stem().unwrap_or(name)
        };
        let mut next = stem.to_owned();
        next.push(format!(" ({n})"));
        if src.is_file() {
            if let Some(ext) = src.extension() {
                next.push(".");
                next.push(ext);
            }
        }
        dest = dir.join(next);
        n += 1;
    }
    // Both paths are local to the same storage volume. EXDEV or a locked file
    // aborts conversion, leaving this and all unprocessed entries in place.
    fs::rename(src, &dest).with_context(|| format!("{} -> {}", src.display(), dest.display()))
}

fn make_link(target: &Path, path: &Path) -> Result<()> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        for p in [target, path] {
            ensure!(
                !p.to_string_lossy()
                    .contains(['%', '"', '&', '|', '^', '<', '>', '\r', '\n']),
                "Unsafe junction path"
            );
        }
        let status = std::process::Command::new("cmd.exe")
            .args(["/D", "/V:OFF", "/C", "mklink", "/J"])
            .arg(path.components().collect::<std::path::PathBuf>())
            .arg(target.components().collect::<std::path::PathBuf>())
            .creation_flags(0x0800_0000)
            .status()?;
        ensure!(status.success(), "Could not create junction");
    }
    #[cfg(unix)]
    std::os::unix::fs::symlink(target, path)?;
    ensure!(
        link(path) && fs::canonicalize(target)? == fs::canonicalize(path)?,
        "Invalid junction"
    );
    Ok(())
}

fn shared_dir(base: &Path, game: &Path, name: &str, shared: bool) -> Result<()> {
    let src = game.join(name);
    let dst = base.join(name);
    check(base, &dst)?;
    if link(&src) {
        ensure!(
            dst.is_dir() && fs::canonicalize(&src)? == fs::canonicalize(&dst)?,
            "Unexpected junction: {}",
            src.display()
        );
        if !shared {
            #[cfg(windows)]
            fs::remove_dir(&src)?;
            #[cfg(unix)]
            fs::remove_file(&src)?;
            fs::create_dir(&src)?;
        }
        return Ok(());
    }
    if !shared {
        return Ok(());
    }
    fs::create_dir_all(&dst)?;
    if src.try_exists()? {
        check_tree(&src)?;
        for e in fs::read_dir(&src)? {
            move_unique(&e?.path(), &dst)?;
        }
        fs::remove_dir(&src)?; // Only succeeds when empty.
    }
    make_link(&dst, &src)
}

fn sync_file(base: &Path, game: &Path, name: &str, shared: bool, after_play: bool) -> Result<()> {
    let remote = base.join(name);
    let own = game.join(name);
    check(base, &own)?;
    check(base, &remote)?;
    if !shared && !remote.try_exists()? {
        return Ok(());
    }
    let read_small = |p: &Path| -> Result<Option<Vec<u8>>> {
        if !p.try_exists()? {
            return Ok(None);
        }
        ensure!(
            fs::metadata(p)?.len() <= 32 * 1024 * 1024,
            "Oversized {name}"
        );
        Ok(Some(fs::read(p)?))
    };
    let a = read_small(&own)?;
    let b = read_small(&remote)?;
    if !shared {
        // Detach legacy hard links even when the file contents match.
        if let Some(data) = a.or(b) {
            atomic(&own, &data)?;
        }
        return Ok(());
    }
    let use_local = match (&a, &b) {
        (None, None) => return Ok(()),
        (Some(_), None) => true,
        (None, Some(_)) => false,
        (Some(x), Some(y)) if x == y => {
            if !after_play {
                atomic(&own, x)?;
            }
            return Ok(());
        }
        (Some(x), Some(y)) => {
            !x.is_empty()
                && (y.is_empty()
                    || after_play
                    || fs::metadata(&own)?.modified()? > fs::metadata(&remote)?.modified()?)
        }
    };
    let (to, old, new) = if use_local {
        (&remote, b, a)
    } else {
        (&own, a, b)
    };
    if let Some(old) = old {
        let recovery = base.join("recovery");
        check(base, &recovery)?;
        fs::create_dir_all(&recovery)?;
        let mut copy = tempfile::Builder::new()
            .prefix(&format!("{name}-"))
            .tempfile_in(&recovery)?;
        copy.write_all(&old)?;
        copy.as_file().sync_all()?;
        copy.keep()?;
    }
    atomic(to, &new.context("Missing source")?)
}

pub fn setup(
    base: &Path,
    game: &Path,
    shared: bool,
    version: &str,
    confirm_version: Option<&str>,
) -> Result<()> {
    check(base, game)?;
    fs::create_dir_all(game)?;
    if shared {
        let marker = base.join(".planet-world-version");
        let saves = base.join("saves");
        check(base, &marker)?;
        check(base, &saves)?;
        let has_worlds = saves.try_exists()? && fs::read_dir(&saves)?.next().transpose()?.is_some();
        let local = game.join("saves");
        let importing = !link(&local)
            && local.try_exists()?
            && fs::read_dir(&local)?.next().transpose()?.is_some();
        let bound = marker.try_exists()? && has_worlds;
        if bound {
            let previous = fs::read_to_string(&marker)?;
            ensure!(previous == version, "WORLD_VERSION:{previous}");
        }
        ensure!(
            (!importing && (!has_worlds || bound)) || confirm_version == Some(version),
            "WORLD_CONFIRM:{version}"
        );
        if importing {
            for entry in fs::read_dir(&local)? {
                let world = entry?.path();
                check(base, &world)?;
                if world.is_dir() {
                    world_session(base, &world)?;
                }
            }
        }
        if !bound {
            atomic(&marker, version.as_bytes())?;
        }
    }
    for name in ["saves", "screenshots"] {
        shared_dir(base, game, name, shared)?;
    }
    for name in ["options.txt", "servers.dat"] {
        sync_file(base, game, name, shared, false)?;
    }
    Ok(())
}
pub fn finish_shared(base: &Path, game: &Path) -> Result<()> {
    for name in ["options.txt", "servers.dat"] {
        sync_file(base, game, name, true, true)?;
    }
    Ok(())
}

pub fn recover_content(base: &Path, file: &Path) -> Result<()> {
    check(base, file)?;
    ensure!(file.is_file(), "Missing file");
    let relative = file
        .parent()
        .context("Missing directory")?
        .strip_prefix(base.join("instances"))?;
    let dir = base.join("recovery/content").join(relative);
    check(base, &dir)?;
    fs::create_dir_all(&dir)?;
    move_unique(file, &dir)
}

pub fn recover_instances(base: &Path, ids: &[String], orphans_only: bool) -> Result<()> {
    let data = validate(&read(base)?)?;
    let mut paths = Vec::new();
    for id in ids {
        safe_segment(id).map_err(anyhow::Error::msg)?;
        if orphans_only {
            ensure!(
                !data["instances"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .any(|v| v["id"].as_str().unwrap().eq_ignore_ascii_case(id)),
                "Instance is registered: {id}"
            );
        }
        let path = base.join("instances").join(id);
        check(base, &path)?;
        if path.try_exists()? {
            paths.push(path);
        }
    }
    let recovery = base.join("recovery");
    check(base, &recovery)?;
    fs::create_dir_all(&recovery)?;
    for src in paths {
        move_unique(&src, &recovery)?;
    }
    Ok(())
}

#[derive(Default, serde::Serialize, Debug)]
pub struct Removal {
    pub freed: u64,
    pub errors: Vec<String>,
}
impl Removal {
    fn remove(&mut self, path: &Path) -> Result<()> {
        ensure!(!link(path), "Linked path: {}", path.display());
        if !path.try_exists()? {
            return Ok(());
        }
        if path.is_dir() {
            for e in fs::read_dir(path)? {
                if let Err(error) = self.remove(&e?.path()) {
                    self.errors.push(error.to_string());
                }
            }
            fs::remove_dir(path)?;
        } else {
            let len = fs::symlink_metadata(path)?.len();
            fs::remove_file(path)?;
            self.freed += len;
        }
        Ok(())
    }
    fn add(&mut self, base: &Path, path: &Path) {
        if let Err(error) = check(base, path).and_then(|_| self.remove(path)) {
            self.errors.push(format!("{}: {error}", path.display()));
        }
    }
}
pub fn remove_version(base: &Path, id: &str) -> Result<Removal> {
    crate::safe_version_id(id).map_err(anyhow::Error::msg)?;
    let data = validate(&read(base)?)?;
    for inst in data["instances"].as_array().unwrap() {
        let version = inst["version"].as_str().unwrap().to_ascii_lowercase();
        ensure!(
            version != "latest" && version != "..." && !id.to_ascii_lowercase().contains(&version),
            "Version in use: {id}"
        );
    }
    let mut result = Removal::default();
    result.add(base, &base.join("versions").join(id));
    Ok(result)
}
pub fn cleanup(base: &Path, targets: Vec<String>) -> Result<Removal> {
    let mut result = Removal::default();
    for t in targets {
        match t.as_str() {
            "logs" => {
                let mut roots = vec![base.to_owned()];
                let dir = base.join("instances");
                check(base, &dir)?;
                if dir.try_exists()? {
                    for entry in fs::read_dir(dir)? {
                        let p = entry?.path();
                        if link(&p) {
                            result.errors.push(format!("Linked path: {}", p.display()));
                            continue;
                        }
                        if p.is_dir() {
                            roots.push(p);
                        }
                    }
                }
                for p in roots {
                    for sub in ["logs", "crash-reports"] {
                        result.add(base, &p.join(sub));
                    }
                }
            }
            "cache" | "assets" | "libraries" | "runtime" => result.add(base, &base.join(t)),
            _ => bail!("Invalid cleanup target"),
        }
    }
    Ok(result)
}

// Cooperate with Minecraft's own lock for worlds opened outside this launcher.
// Do not create files in a world just to inspect it.
fn world_session(base: &Path, world: &Path) -> Result<Option<File>> {
    let path = world.join("session.lock");
    check(base, &path)?;
    if !path.try_exists()? {
        return Ok(None);
    }
    let file = File::open(path)?;
    file.try_lock_shared()
        .map_err(|_| anyhow::anyhow!("WORLD_BUSY"))?;
    Ok(Some(file))
}

pub fn backup(base: &Path, world: &Path) -> Result<String> {
    backup_named(base, world, "")
}

// The caller holds the maintenance lock through enumeration, verification and publication.
pub fn backup_worlds(base: &Path, id: &str, shared: bool) -> Result<usize> {
    let game = base
        .join("instances")
        .join(safe_segment(id).map_err(anyhow::Error::msg)?);
    check(base, &game)?;
    let global = base.join("saves");
    let own = game.join("saves");
    let mut roots = vec![];
    if shared || link(&own) {
        check(base, &global)?;
    }
    if shared {
        roots.push((&global, "shared-".to_string()));
    }
    if link(&own) {
        ensure!(
            global.is_dir() && fs::canonicalize(&own)? == fs::canonicalize(&global)?,
            "Unexpected junction"
        );
    } else {
        check(base, &own)?;
        roots.push((&own, format!("local-{id}-")));
    }
    let mut count = 0;
    for (root, prefix) in roots {
        if !root.try_exists()? {
            continue;
        }
        for item in fs::read_dir(root)? {
            let path = item?.path();
            check(base, &path)?;
            if path.is_dir() {
                backup_named(base, &path, &prefix)?;
                count += 1;
            }
        }
    }
    Ok(count)
}

fn backup_named(base: &Path, world: &Path, prefix: &str) -> Result<String> {
    check(base, world)?;
    ensure!(world.is_dir(), "Missing world");
    let _session = world_session(base, world)?;
    let dest = base.join("backups");
    check(base, &dest)?;
    fs::create_dir_all(&dest)?;
    let mut tmp = NamedTempFile::new_in(&dest)?;
    let mut zip = zip::ZipWriter::new(tmp.as_file_mut());
    fn add(zip: &mut zip::ZipWriter<&mut File>, p: &Path, relative: &str) -> Result<()> {
        ensure!(!link(p), "Linked world entry: {}", p.display());
        let opts = zip::write::SimpleFileOptions::default().large_file(true);
        if p.is_dir() {
            zip.add_directory(format!("{relative}/"), opts)?;
            for e in fs::read_dir(p)? {
                let e = e?;
                let name = e
                    .file_name()
                    .into_string()
                    .map_err(|_| anyhow::anyhow!("Invalid name"))?;
                ensure!(valid_name(&name), "Invalid name");
                if !relative.contains('/') && name.eq_ignore_ascii_case("session.lock") {
                    continue;
                }
                add(zip, &e.path(), &format!("{relative}/{name}"))?;
            }
        } else {
            zip.start_file(relative, opts)?;
            let mut input = File::open(p)?;
            let size = input.metadata()?.len();
            ensure!(
                io::copy(&mut input, zip)? == size,
                "World changed during backup"
            );
        }
        Ok(())
    }
    let name = world
        .file_name()
        .and_then(|x| x.to_str())
        .context("Missing world")?;
    add(&mut zip, world, name)?;
    zip.finish()?.sync_all()?;
    let mut archive = zip::ZipArchive::new(tmp.reopen()?)?;
    for i in 0..archive.len() {
        let mut f = archive.by_index(i)?;
        ensure!(
            io::copy(&mut f, &mut io::sink())? == f.size(),
            "Incomplete ZIP"
        );
    }
    drop(archive);
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)?
        .as_nanos();
    let file = format!("{prefix}{name}-{ts}.zip");
    tmp.persist_noclobber(dest.join(&file))?;
    Ok(file)
}

#[cfg(test)]
mod tests {
    use super::*;
    const JSON: &str =
        r#"{"settings":{"legacy":true},"instances":[{"id":"abc","version":"1.20","name":"One"}]}"#;
    #[test]
    fn conflicts_survive_conversion_and_detach() {
        let d = tempfile::tempdir().unwrap();
        let base = d.path();
        let game = base.join("instances/a");
        for (root, data) in [(base, "first"), (game.as_path(), "second")] {
            fs::create_dir_all(root.join("saves/World")).unwrap();
            fs::write(root.join("saves/World/level.dat"), data).unwrap();
            fs::write(root.join("options.txt"), data).unwrap();
        }
        assert!(setup(base, &game, true, "1.21", None).is_err());
        setup(base, &game, true, "1.21", Some("1.21")).unwrap();
        assert_eq!(
            fs::read_to_string(game.join("saves/World/level.dat")).unwrap(),
            "first"
        );
        assert_eq!(
            fs::read_to_string(game.join("saves/World (1)/level.dat")).unwrap(),
            "second"
        );
        assert_eq!(fs::read_dir(base.join("recovery")).unwrap().count(), 1);
        assert!(setup(base, &game, true, "1.20", None).is_err());
        setup(base, &game, false, "1.21", None).unwrap();
        assert!(!link(&game.join("saves")));
        assert!(base.join("saves/World (1)/level.dat").exists());
        fs::write(game.join("options.txt"), "independent").unwrap();
        assert_ne!(
            fs::read_to_string(base.join("options.txt")).unwrap(),
            "independent"
        );
    }
    #[test]
    fn failed_move_and_interruption_keep_sources() {
        let d = tempfile::tempdir().unwrap();
        let base = d.path();
        let game = base.join("instances/a");
        let src = game.join("saves");
        fs::create_dir_all(&src).unwrap();
        fs::write(src.join("one"), "one").unwrap();
        fs::write(src.join("two"), "two").unwrap();
        assert!(move_unique(&src.join("one"), &base.join("absent")).is_err());
        fs::create_dir(base.join("saves")).unwrap();
        move_unique(&src.join("one"), &base.join("saves")).unwrap();
        setup(base, &game, true, "1.20", Some("1.20")).unwrap();
        assert!(game.join("saves/one").is_file() && game.join("saves/two").is_file());
    }
    #[test]
    fn linked_paths_are_never_cleaned_or_archived() {
        let d = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let b = d.path();
        fs::write(outside.path().join("keep"), "keep").unwrap();
        fs::create_dir(b.join("cache")).unwrap();
        fs::write(b.join("cache/safe"), "123").unwrap();
        make_link(outside.path(), &b.join("cache/link")).unwrap();
        assert!(backup(b, &b.join("cache")).is_err());
        let res = cleanup(b, vec!["cache".into()]).unwrap();
        assert_eq!(res.freed, 3);
        assert!(!res.errors.is_empty());
        assert!(outside.path().join("keep").exists());
        assert_eq!(fs::read_dir(b.join("backups")).unwrap().count(), 0);
    }
    #[test]
    fn backups_are_unique_and_readable() {
        let d = tempfile::tempdir().unwrap();
        let b = d.path();
        let world = b.join("мир");
        fs::create_dir(&world).unwrap();
        fs::write(world.join("level.dat"), "contents").unwrap();
        let first = backup(b, &world).unwrap();
        assert_ne!(first, backup(b, &world).unwrap());
        let mut zip =
            zip::ZipArchive::new(File::open(b.join("backups").join(first)).unwrap()).unwrap();
        assert_eq!(zip.by_name("мир/level.dat").unwrap().size(), 8);
    }
    #[test]
    fn corrupted_config_cannot_authorize_deletion_or_overwrite() {
        let d = tempfile::tempdir().unwrap();
        let b = d.path();
        fs::create_dir_all(b.join("instances/abc")).unwrap();
        fs::create_dir_all(b.join("instances/unused")).unwrap();
        assert!(recover_instances(b, &["abc".into()], true).is_err());
        save(b, JSON).unwrap();
        assert!(remove_version(b, "1.20").is_err());
        assert!(recover_instances(b, &["ABC".into()], true).is_err());
        recover_instances(b, &["unused".into()], true).unwrap();
        assert!(b.join("recovery/unused").is_dir());
        save(b, &JSON.replace("true", "false")).unwrap();
        assert_eq!(
            fs::read_to_string(b.join("launcher_data.json.bak")).unwrap(),
            JSON
        );
        fs::write(b.join("launcher_data.json"), "{").unwrap();
        assert!(save(b, JSON).is_err());
        assert!(recover_instances(b, &["abc".into()], true).is_err());
        assert!(b.join("instances/abc").exists());
    }
    #[test]
    fn individual_content_can_be_recovered() {
        let d = tempfile::tempdir().unwrap();
        let base = d.path();
        let mods = base.join("instances/one/mods");
        fs::create_dir_all(&mods).unwrap();
        for value in ["old", "new"] {
            fs::write(mods.join("mod.jar"), value).unwrap();
            recover_content(base, &mods.join("mod.jar")).unwrap();
        }
        let dir = base.join("recovery/content/one/mods");
        assert_eq!(fs::read_to_string(dir.join("mod.jar")).unwrap(), "old");
        assert_eq!(fs::read_to_string(dir.join("mod (1).jar")).unwrap(), "new");
    }

    #[test]
    fn stale_writer_never_replaces_newer_snapshot() {
        let d = tempfile::tempdir().unwrap();
        let base = d.path();
        save_checked(base, JSON, Some(revision(""))).unwrap();
        let newer = JSON.replace("One", "Two");
        save_checked(base, &newer, Some(revision(JSON))).unwrap();
        assert!(save_checked(base, JSON, Some(revision(JSON))).is_err());
        assert_eq!(read(base).unwrap(), newer);
    }

    #[test]
    fn unavailable_custom_root_and_missing_primary_fail_closed() {
        let d = tempfile::tempdir().unwrap();
        let base = d.path();
        let marker = base.join(".planet_craft_dir");
        assert_eq!(data_root(base).unwrap(), base);
        for invalid in ["", "relative", "../elsewhere"] {
            fs::write(&marker, invalid).unwrap();
            assert!(data_root(base).is_err());
        }
        let alternate = base.join("other");
        fs::write(&marker, alternate.to_str().unwrap()).unwrap();
        assert!(data_root(base).is_err());
        fs::create_dir(&alternate).unwrap();
        assert_eq!(data_root(base).unwrap(), alternate);
        fs::write(base.join("launcher_data.json.bak"), JSON).unwrap();
        assert!(read(base).is_err());
        assert!(save(base, JSON).is_err());
        assert!(!base.join("launcher_data.json").exists());
    }

    #[test]
    fn importing_local_worlds_always_requires_confirmation() {
        let d = tempfile::tempdir().unwrap();
        let base = d.path();
        for id in ["one", "two"] {
            let game = base.join("instances").join(id);
            let world = game.join("saves").join(id);
            fs::create_dir_all(&world).unwrap();
            fs::write(world.join("level.dat"), id).unwrap();
            let refusal = setup(base, &game, true, "1.21", None).unwrap_err();
            assert_eq!(refusal.to_string(), "WORLD_CONFIRM:1.21");
            assert!(!link(&game.join("saves")));
            assert!(world.join("level.dat").is_file());
            setup(base, &game, true, "1.21", Some("1.21")).unwrap();
            assert!(base.join("saves").join(id).join("level.dat").is_file());
            setup(base, &game, true, "1.21", None).unwrap();
        }
    }

    #[test]
    fn backup_rejects_an_externally_locked_world() {
        let d = tempfile::tempdir().unwrap();
        let base = d.path();
        let world = base.join("saves/locked");
        fs::create_dir_all(&world).unwrap();
        fs::write(world.join("level.dat"), "contents").unwrap();
        let session = File::create(world.join("session.lock")).unwrap();
        session.try_lock().unwrap();
        assert!(backup(base, &world).is_err());
        assert!(!base.join("backups").exists());
        drop(session);
        let file = backup(base, &world).unwrap();
        let mut zip =
            zip::ZipArchive::new(File::open(base.join("backups").join(file)).unwrap()).unwrap();
        assert!(zip.by_name("locked/level.dat").is_ok());
        assert!(zip.by_name("locked/session.lock").is_err());
    }

    #[test]
    fn backup_scope_includes_local_worlds_and_counts_junctions_once() {
        let d = tempfile::tempdir().unwrap();
        let base = d.path();
        let game = base.join("instances/a");
        for root in [base, game.as_path()] {
            fs::create_dir_all(root.join("saves/World")).unwrap();
            fs::write(root.join("saves/World/level.dat"), "contents").unwrap();
        }
        assert_eq!(backup_worlds(base, "a", false).unwrap(), 1);
        assert_eq!(backup_worlds(base, "a", true).unwrap(), 2);
        let lock = File::create(game.join("saves/World/session.lock")).unwrap();
        lock.try_lock().unwrap();
        assert!(backup_worlds(base, "a", false).is_err());
        assert!(setup(base, &game, true, "1.21", Some("1.21")).is_err());
        assert!(game.join("saves/World/level.dat").exists());
        drop(lock);
        setup(base, &game, true, "1.21", Some("1.21")).unwrap();
        assert_eq!(backup_worlds(base, "a", true).unwrap(), 2);
        assert_eq!(backup_worlds(base, "a", false).unwrap(), 0);
        assert_eq!(fs::read_dir(base.join("backups")).unwrap().count(), 5);
    }

    #[test]
    fn invalid_segments_rejected() {
        for name in [
            ".", "..", "nul.txt", "Foo ", "a:ads", "COM1", "../x", "a\\b",
        ] {
            assert!(!valid_name(name));
        }
    }
}
