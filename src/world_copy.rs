//! Explicit conversion of the one link shape produced by shared_dir.
//! The shared source stays intact. Only a verified, complete new directory is published.
use super::*;

#[derive(serde::Serialize, serde::Deserialize, PartialEq, Debug)]
pub struct CopyPlan {
    worlds: Vec<String>,
    bytes: u64,
    required: u64,
    conflicts: Vec<String>,
    backups: Vec<String>,
}

fn inspect(base: &Path, src: &Path, dest: &Path) -> Result<()> {
    check(base, src)?;
    check(base, dest.parent().context("WORLD_LINK")?)?;
    ensure!(link(dest) && src.is_dir(), "WORLD_LINK");
    let raw = fs::read_link(dest)?;
    let normal = |p: &Path| {
        p.to_string_lossy()
            .trim_start_matches(r"\\?\")
            .replace('/', "\\")
    };
    ensure!(
        normal(&raw) == normal(src) && fs::canonicalize(dest)? == fs::canonicalize(src)?,
        "WORLD_LINK"
    );
    Ok(())
}

fn tree_size(base: &Path, p: &Path) -> Result<u64> {
    check(base, p)?;
    let meta = fs::symlink_metadata(p)?;
    if meta.is_file() {
        return Ok(meta.len());
    }
    ensure!(meta.is_dir(), "WORLD_LINK");
    let mut size = 0u64;
    for entry in fs::read_dir(p)? {
        size = size
            .checked_add(tree_size(base, &entry?.path())?)
            .context("WORLD_SPACE")?;
    }
    Ok(size)
}

pub fn convert(
    base: &Path,
    id: &str,
    expected: Option<CopyPlan>,
    available: Option<u64>,
) -> Result<CopyPlan> {
    let id = safe_segment(id).map_err(anyhow::Error::msg)?;
    let game = base.join("instances").join(id);
    let src = base.join("saves");
    let dest = game.join("saves");
    inspect(base, &src, &dest)?;
    let mut plan = CopyPlan {
        worlds: vec![],
        bytes: 0,
        required: 0,
        conflicts: vec![],
        backups: vec![],
    };
    let mut names = std::collections::HashSet::new();
    let mut locks = vec![];
    for entry in fs::read_dir(&src)? {
        let entry = entry?;
        let path = entry.path();
        check(base, &path)?;
        let name = entry
            .file_name()
            .into_string()
            .map_err(|_| anyhow::anyhow!("WORLD_NAME"))?;
        if !path.is_dir() || !names.insert(name.to_lowercase()) {
            plan.conflicts.push(name);
            continue;
        }
        locks.push(world_session(base, &path)?);
        plan.bytes = plan
            .bytes
            .checked_add(tree_size(base, &path)?)
            .context("WORLD_SPACE")?;
        plan.worlds.push(name);
    }
    plan.worlds.sort();
    plan.required = plan
        .bytes
        .saturating_mul(2)
        .saturating_add(16 * 1024 * 1024);
    let Some(reviewed) = expected else {
        return Ok(plan);
    };
    ensure!(
        plan == reviewed && plan.conflicts.is_empty(),
        "WORLD_CHANGED"
    );
    ensure!(available.is_some_and(|n| n >= plan.required), "WORLD_SPACE");
    let stage = tempfile::Builder::new()
        .prefix(".world-copy-")
        .tempdir_in(&game)?;
    for name in &plan.worlds {
        let archive = backup_named(base, &src.join(name), "local-")?;
        let path = base.join("backups").join(&archive);
        check(base, &path)?;
        // Extract only our own verified, newly published ZIP, with a second
        // check of every component. Never merge with an existing directory.
        let mut zip = zip::ZipArchive::new(File::open(&path)?)?;
        for i in 0..zip.len() {
            let mut item = zip.by_index(i)?;
            let rel = item.enclosed_name().context("WORLD_NAME")?;
            ensure!(rel.starts_with(name) && !item.is_symlink(), "WORLD_NAME");
            let to = stage.path().join(rel);
            check(base, &to)?;
            if item.is_dir() {
                fs::create_dir(&to)?;
            } else {
                let mut out = File::create_new(&to)?;
                ensure!(
                    io::copy(&mut item, &mut out)? == item.size(),
                    "WORLD_INCOMPLETE"
                );
                out.sync_all()?;
            }
        }
        plan.backups.push(archive);
    }
    inspect(base, &src, &dest)?;
    // Remove just the junction. The source and its backups are never moved.
    #[cfg(windows)]
    fs::remove_dir(&dest)?;
    #[cfg(unix)]
    fs::remove_file(&dest)?;
    if let Err(e) = fs::rename(stage.path(), &dest) {
        if !dest.try_exists()? && !link(&dest) {
            make_link(&src, &dest)?;
        }
        return Err(e.into());
    }
    Ok(plan)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn world_copy_is_explicit_checked_and_independent() {
        let t = tempfile::tempdir().unwrap();
        let base = t.path();
        let game = base.join("instances/test");
        fs::create_dir_all(&game).unwrap();
        let src = base.join("saves");
        fs::create_dir_all(src.join("Example")).unwrap();
        fs::write(src.join("Example/level.dat"), "original").unwrap();
        let dest = game.join("saves");
        make_link(&src, &dest).unwrap();
        let plan = convert(base, "test", None, None).unwrap();
        assert!(link(&dest));
        assert!(convert(base, "test", Some(plan), Some(0)).is_err());
        let plan = convert(base, "test", None, None).unwrap();
        fs::write(src.join("other"), "conflict").unwrap();
        assert!(convert(base, "test", Some(plan), Some(u64::MAX)).is_err());
        assert_eq!(
            convert(base, "test", None, None).unwrap().conflicts,
            ["other"]
        );
        fs::remove_file(src.join("other")).unwrap();
        let plan = convert(base, "test", None, None).unwrap();
        let result = convert(base, "test", Some(plan), Some(u64::MAX)).unwrap();
        assert!(base.join("backups").join(&result.backups[0]).exists());
        assert!(!link(&dest));
        assert_eq!(
            fs::read_to_string(dest.join("Example/level.dat")).unwrap(),
            "original"
        );
        fs::write(dest.join("Example/level.dat"), "local").unwrap();
        assert_eq!(
            fs::read_to_string(src.join("Example/level.dat")).unwrap(),
            "original"
        );
        assert!(convert(base, "test", None, None).is_err());
    }
    #[test]
    fn world_copy_refuses_unrelated_or_missing_link() {
        let t = tempfile::tempdir().unwrap();
        let base = t.path();
        let game = base.join("instances/test");
        fs::create_dir_all(&game).unwrap();
        fs::create_dir(base.join("saves")).unwrap();
        let other = tempfile::tempdir().unwrap();
        make_link(other.path(), &game.join("saves")).unwrap();
        assert!(convert(base, "test", None, None).is_err());
        drop(other);
        assert!(convert(base, "test", None, None).is_err());
    }
}
