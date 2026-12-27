//! Optional cache of *extra* verified catalog/pack downloads. Never evict
//! from an instance, a loader/runtime installation, or the general cache.
use anyhow::{anyhow, ensure, Context, Result};
use sha1::{Digest, Sha1};
use std::{
    fs::{self, File},
    io::{self, Read, Write},
    path::{Path, PathBuf},
    sync::{atomic::{AtomicU64, Ordering}, Arc, LazyLock, Mutex},
    time::SystemTime,
};
use tauri::Manager;
use tempfile::NamedTempFile;

const DIRECTORY: &str = "pc-downloads-v1";
const OWNER: &[u8] = b"Planet Craft: catalog download cache v1\n";
const DEFAULT_BYTES: u64 = 5 * 1024 * 1024 * 1024;
static CACHE: LazyLock<Arc<Cache>> = LazyLock::new(|| Arc::new(Cache::new(DEFAULT_BYTES)));

fn local(base: &Path, path: &Path) -> Result<()> {
    crate::storage::local(base, path).map_err(anyhow::Error::msg)
}
fn dir(base: &Path) -> PathBuf { base.join("cache").join(DIRECTORY) }
fn digest_name(digest: &str) -> Option<String> {
    (digest.len() == 40 && digest.bytes().all(|c| c.is_ascii_hexdigit()))
        .then(|| format!("{}.pcblob", digest.to_ascii_lowercase()))
}
fn is_blob(name: &str) -> bool {
    name.strip_suffix(".pcblob").is_some_and(|s| digest_name(s).as_deref()==Some(name))
}
fn regular(base: &Path, path: &Path) -> Result<Option<fs::Metadata>> {
    local(base, path)?;
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.is_file() && !crate::is_reparse_metadata(&meta) => Ok(Some(meta)),
        Ok(_) => Err(anyhow!("Not a regular download cache file")),
        Err(e) if e.kind()==io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.into()),
    }
}

// Claim only a directory created by this code. A preexisting directory with an
// absent/different owner marker is left alone, even if it has hash-like names.
fn managed_dir(base: &Path, create: bool) -> Result<Option<PathBuf>> {
    let path=dir(base);
    let marker=path.join("owner-v1");
    local(base, &marker)?;
    if !path.try_exists()? {
        if !create { return Ok(None); }
        fs::create_dir_all(path.parent().unwrap())?;
        fs::create_dir(&path)?;
        File::options().write(true).create_new(true).open(&marker)?.write_all(OWNER)?;
    }
    let Some(meta)=regular(base,&marker)? else {return Ok(None)};
    if meta.len()!=OWNER.len() as u64 {return Ok(None)}
    let mut tag=Vec::new();
    File::open(&marker)?.take(OWNER.len() as u64+1).read_to_end(&mut tag)?;
    Ok((tag==OWNER).then_some(path))
}

// Never recurse. Temp files (including active transfers), unknown entries and
// reparse points are not in the budget and cannot become eviction candidates.
fn prune(base:&Path, path:&Path, limit:u64)->Result<()> {
    local(base,path)?;
    let mut entries=Vec::new();
    let mut total=0u64;
    for entry in fs::read_dir(path)? {
        let entry=entry?;
        if !entry.file_name().to_str().is_some_and(is_blob) {continue}
        let entry=entry.path();
        let meta=fs::symlink_metadata(&entry)?;
        if !meta.is_file() || crate::is_reparse_metadata(&meta) {continue}
        total=total.checked_add(meta.len()).context("Cache size overflow")?;
        entries.push((meta.modified().unwrap_or(SystemTime::UNIX_EPOCH),entry,meta.len()));
    }
    if total<=limit {return Ok(())}
    entries.sort_unstable_by(|a,b| a.0.cmp(&b.0).then_with(|| a.1.cmp(&b.1)));
    for (_,entry,size) in entries {
        if total<=limit {break}
        // An open file may be undeletable on Windows; it still counts against
        // the budget. Continue with other eligible entries rather than giving
        // up at the first one or admitting a copy that cannot fit.
        let gone=match regular(base,&entry) {
            Ok(None)=>true,
            Ok(Some(_))=>fs::remove_file(&entry).is_ok(),
            Err(_)=>false,
        };
        if gone {total=total.saturating_sub(size);}
    }
    ensure!(total<=limit,"Download cache remains above the budget (one or more files are busy)");
    Ok(())
}

fn checked_copy(source:&mut File, out:&mut NamedTempFile, size:u64, digest:&str)->Result<()> {
    let mut hash=Sha1::new();
    let mut buf=vec![0u8;128*1024];
    let mut left=size;
    while left>0 {
        let max=left.min(buf.len() as u64) as usize;
        let n=source.read(&mut buf[..max])?;
        ensure!(n>0,"Truncated download cache entry");
        out.write_all(&buf[..n])?;
        hash.update(&buf[..n]);
        left-=n as u64;
    }
    ensure!(source.read(&mut buf[..1])?==0, "Changed download cache size");
    ensure!(hex::encode(hash.finalize()).eq_ignore_ascii_case(digest),"Invalid download cache digest");
    out.flush()?;
    Ok(())
}

struct Cache {
    limit:AtomicU64,
    // Settings changes and producers reserve space and publish under the same
    // transaction. No network request runs under this or the process lock.
    writer:Mutex<()>,
}
impl Cache {
    fn new(limit:u64)->Self {Self{limit:AtomicU64::new(limit),writer:Mutex::new(())}}
    fn budget(&self)->u64 {self.limit.load(Ordering::Acquire)}
    fn lock(&self)->std::sync::MutexGuard<'_,()> {self.writer.lock().unwrap_or_else(|e|e.into_inner())}
    fn set(&self,base:&Path,bytes:u64)->Result<()> {
        let _local=self.lock();
        self.limit.store(bytes,Ordering::Release);
        if managed_dir(base,false)?.is_none() {return Ok(())}
        let _storage=crate::activity::lock(base,"storage",true).map_err(anyhow::Error::msg)?;
        let _cache=crate::activity::lock(base,"download-cache",false).map_err(anyhow::Error::msg)?;
        if let Some(directory)=managed_dir(base,false)? {prune(base,&directory,bytes)?;}
        Ok(())
    }
    // Reader returns an uncommitted sibling temporary. Only the original async
    // operation may publish it; cancelling never writes a target afterwards.
    fn stage_hit(&self,base:&Path,target:&Path,digest:&str,max:u64)->Result<Option<(NamedTempFile,u64)>> {
        let Some(name)=digest_name(digest) else {return Ok(None)};
        let cap=self.budget();
        if cap==0 {return Ok(None)}
        let Some(directory)=managed_dir(base,false)? else {return Ok(None)};
        let path=directory.join(name);
        let Some(meta)=regular(base,&path)? else {return Ok(None)};
        let size=meta.len();
        if size>cap || size>max || size==0 {return Ok(None)}
        local(base,target)?;
        let _storage=crate::activity::lock(base,"storage",true).map_err(anyhow::Error::msg)?;
        let mut source=File::open(&path)?;
        let parent=target.parent().context("Missing content parent")?;
        fs::create_dir_all(parent)?;
        let mut tmp=NamedTempFile::new_in(parent)?;
        checked_copy(&mut source,&mut tmp,size,digest)?;
        Ok(Some((tmp,size)))
    }
    fn retain(&self,base:&Path,source:&Path,digest:&str)->Result<()> {
        let Some(name)=digest_name(digest) else{return Ok(())};
        let _local=self.lock();
        let cap=self.budget();
        if cap==0 {return Ok(())}
        let Some(meta)=regular(base,source)? else {return Ok(())};
        let size=meta.len();
        if size==0 || size>cap {return Ok(())}
        let _storage=crate::activity::lock(base,"storage",true).map_err(anyhow::Error::msg)?;
        let _cache=crate::activity::lock(base,"download-cache",false).map_err(anyhow::Error::msg)?;
        let Some(directory)=managed_dir(base,true)? else {return Ok(())};
        let path=directory.join(name);
        // A miss might have been a corrupt blob; republish verified bytes rather
        // than trusting an existing name, and reserve room *before* copying.
        if regular(base,&path)?.is_some() {fs::remove_file(&path)?;}
        prune(base,&directory,cap-size)?;
        let mut input=File::open(source)?;
        let mut tmp=NamedTempFile::new_in(&directory)?;
        checked_copy(&mut input,&mut tmp,size,digest)?;
        local(base,&path)?;
        tmp.persist_noclobber(path)?;
        Ok(())
    }
}

pub async fn configure(base:PathBuf,bytes:u64)->Result<(),String> {
    tokio::task::spawn_blocking(move||CACHE.set(&base,bytes)).await
        .map_err(|e|e.to_string())?.map_err(|e|e.to_string())
}

pub async fn catalog_file(app:&tauri::AppHandle, _client:&reqwest::Client, url:&str,
    target:&Path,digest:&str,max:u64,on_bytes:impl FnMut(u64,u64))->Result<u64> {
    use crate::artifact_trust::{self,Origin};
    let checked=artifact_trust::checked_url(url,Origin::Catalog)?;
    ensure!(digest_name(digest).is_some(),"Missing content digest");
    static HTTP:std::sync::OnceLock<reqwest::Client>=std::sync::OnceLock::new();
    if HTTP.get().is_none(){let _=HTTP.set(artifact_trust::client(Origin::Catalog)?);}
    let base=app.state::<crate::AppState>().base_dir.clone();
    cached_file(&CACHE,&base,HTTP.get().context("Catalog unavailable")?,checked.as_str(),target,digest,max.min(512*1024*1024),on_bytes).await
}

async fn cached_file(cache:&Arc<Cache>,base:&Path,client:&reqwest::Client,url:&str,
    target:&Path,digest:&str,max:u64,mut on_bytes:impl FnMut(u64,u64))->Result<u64> {
    local(base,target)?;
    let eligible=cache.budget()>0 && digest_name(digest).is_some() && !target.try_exists()?;
    // Missing files are common. Do not spend a writer slot / worker on a
    // known miss. stage_hit independently revalidates the full path and digest.
    if eligible && regular(base,&dir(base).join(digest_name(digest).unwrap())).is_ok_and(|m|m.is_some()) {
        let writer=crate::download_rate::acquire_write().await;
        let (c,b,t,d)=(cache.clone(),base.to_owned(),target.to_owned(),digest.to_owned());
        let hit=tokio::task::spawn_blocking(move|| {
            let _writer=writer;
            c.stage_hit(&b,&t,&d,max)
        }).await;
        if let Ok(Ok(Some((tmp,size))))=hit {
            local(base,target)?;
            if tmp.persist_noclobber(target).is_ok() {on_bytes(size,size);return Ok(size)}
        }
    }
    let size=crate::versions::stream_file(client,url,target,Some(digest),max,on_bytes).await?;
    if eligible && size<=cache.budget() && size>0 {
        let writer=crate::download_rate::acquire_write().await;
        let (c,b,t,d)=(cache.clone(),base.to_owned(),target.to_owned(),digest.to_owned());
        // Optional retention failures (full disk, another process, permissions)
        // cannot turn a successfully verified installation into a failure.
        let _=tokio::task::spawn_blocking(move|| {
            let _writer=writer;
            c.retain(&b,&t,&d)
        }).await;
    }
    Ok(size)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;
    use tokio::io::{AsyncReadExt,AsyncWriteExt};

    fn sha(bytes:&[u8])->String {hex::encode(Sha1::digest(bytes))}
    fn write(base:&Path,rel:&str,bytes:&[u8])->PathBuf {
        let path=base.join(rel);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path,bytes).unwrap();path
    }
    fn blob(base:&Path,bytes:&[u8])->PathBuf {dir(base).join(digest_name(&sha(bytes)).unwrap())}
    fn age(path:&Path,age:u64) {
        File::options().write(true).open(path).unwrap()
            .set_modified(SystemTime::UNIX_EPOCH+Duration::from_secs(age)).unwrap();
    }
    async fn one_request(body:&'static [u8])->(String,tokio::task::JoinHandle<()>) {
        let server=tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url=format!("http://{}/content",server.local_addr().unwrap());
        let task=tokio::spawn(async move {
            let (mut socket,_)=server.accept().await.unwrap();
            let mut request=[0;512]; socket.read(&mut request).await.unwrap();
            socket.write_all(format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",body.len()).as_bytes()).await.unwrap();
            socket.write_all(body).await.unwrap();
        });
        (url,task)
    }

    #[tokio::test]
    async fn install_reuses_verified_artifact_offline_and_corruption_falls_back_to_download() {
        let root=tempfile::tempdir().unwrap();
        let base=root.path();let cache=Arc::new(Cache::new(32));
        let body=b"fixture only";let hash=sha(body);
        let client=reqwest::Client::builder().no_proxy().timeout(Duration::from_secs(3)).build().unwrap();
        let (url,server)=one_request(body).await;
        let first=base.join("instances/a/mods/first.jar");
        let mut bytes=Vec::new();
        assert_eq!(cached_file(&cache,base,&client,&url,&first,&hash,32,|d,t|bytes.push((d,t))).await.unwrap(),body.len() as u64);
        server.await.unwrap(); // TCP listener is gone: any new HTTP request fails.
        assert_eq!(fs::read(blob(base,body)).unwrap(),body);
        let second=base.join("instances/b/mods/second.jar");
        let mut hit=Vec::new();
        cached_file(&cache,base,&client,&url,&second,&hash,32,|d,t|hit.push((d,t))).await.unwrap();
        assert_eq!(hit,vec![(body.len() as u64,body.len() as u64)]);
        assert_eq!(fs::read(&second).unwrap(),body);
        // No hardlink to either the first install or a cache entry.
        fs::write(&second,b"user modified instance b").unwrap();
        assert_eq!(fs::read(&first).unwrap(),body);
        assert_eq!(fs::read(blob(base,body)).unwrap(),body);
        let new=base.join("instances/c/mods/third.jar");
        assert!(cached_file(&cache,base,&client,&url,&new,&hash,1,|_,_|{}).await.is_err());
        assert!(!new.exists());
        fs::write(blob(base,body),b"bad contents").unwrap();
        assert!(cached_file(&cache,base,&client,&url,&new,&hash,32,|_,_|{}).await.is_err());
        assert!(!new.exists());
        let (retry,server)=one_request(body).await;
        cached_file(&cache,base,&client,&retry,&new,&hash,32,|_,_|{}).await.unwrap();
        server.await.unwrap();
        assert_eq!(fs::read(blob(base,body)).unwrap(),body);
        cache.set(base,0).unwrap();
        assert!(!blob(base,body).exists());
        assert_eq!(fs::read(first).unwrap(),body);
        assert!(cached_file(&cache,base,&client,&url,&base.join("instances/fourth.jar"),&hash,32,|_,_|{}).await.is_err());
    }

    #[test]
    fn lowering_budget_and_zero_only_prune_owned_committed_blobs() {
        let root=tempfile::tempdir().unwrap();
        let base=root.path();let cache=Cache::new(10);
        let source_a=write(base,"instances/a/mods/a.jar",b"1234");
        let source_b=write(base,"instances/a/mods/b.jar",b"abcd");
        cache.retain(base,&source_a,&sha(b"1234")).unwrap();
        cache.retain(base,&source_b,&sha(b"abcd")).unwrap();
        let a=blob(base,b"1234");let b=blob(base,b"abcd");
        age(&a,1000);age(&b,2000);
        let mut keep=vec![source_a.clone(),source_b.clone()];
        for name in [
            "instances/a/saves/world/level.dat", "instances/a/screenshots/shot.png",
            "launcher_data.json","backgrounds/custom.jpg","recoverable/instance.save",
            "instances/a/.planet-rollback/rollback.jar","shared-packs/original.zip",
            "cache/authlib-injector.jar","cache/optifine/installed.jar",
            "assets/objects/44/immutable","runtime/jre/bin/java.exe",
            "cache/pc-downloads-v1/.partial-transfer","cache/pc-downloads-v1/notes",
            "cache/pc-downloads-v1/nested/1111111111111111111111111111111111111111.pcblob",
        ] {keep.push(write(base,name,b"sentinel"));}
        let retained:Vec<_>=keep.iter().map(|p|fs::read(p).unwrap()).collect();
        cache.set(base,4).unwrap();assert!(!a.exists()&&b.exists());
        let outside=write(base,"instances/large/mods/large.jar",b"too large");
        cache.retain(base,&outside,&sha(b"too large")).unwrap();
        assert!(!blob(base,b"too large").exists()&&b.exists());
        cache.set(base,0).unwrap();
        assert!(!b.exists());
        for (path,original) in keep.iter().zip(retained) {assert_eq!(fs::read(path).unwrap(),original);}
        // A disabled budget cannot be repopulated by a previously queued retain.
        cache.retain(base,&source_b,&sha(b"abcd")).unwrap();assert!(!b.exists());
    }

    #[test]
    fn unknown_directory_is_never_claimed_or_cleaned() {
        let root=tempfile::tempdir().unwrap();let base=root.path();
        let candidate=blob(base,b"user");fs::create_dir_all(dir(base)).unwrap();
        fs::write(&candidate,b"user").unwrap();
        let source=write(base,"instances/mods/src.jar",b"fixture");
        let cache=Cache::new(15);
        cache.retain(base,&source,&sha(b"fixture")).unwrap();
        cache.set(base,0).unwrap();
        assert_eq!(fs::read(candidate).unwrap(),b"user");
        assert!(!dir(base).join("owner-v1").exists());
    }

    #[cfg(windows)]
    #[test]
    fn locked_oldest_stays_accounted_and_yields_to_other_evictable_files() {
        use std::os::windows::fs::OpenOptionsExt;
        let root=tempfile::tempdir().unwrap();let base=root.path();let cache=Cache::new(8);
        let a=write(base,"instances/a/mods/one.jar",b"1111");let b=write(base,"instances/a/mods/two.jar",b"2222");
        cache.retain(base,&a,&sha(b"1111")).unwrap();cache.retain(base,&b,&sha(b"2222")).unwrap();
        let a=blob(base,b"1111");let b=blob(base,b"2222");
        age(&a,1000);age(&b,2000);
        let lock=File::options().read(true).share_mode(1).open(&a).unwrap();
        cache.set(base,4).unwrap();assert!(a.exists()&&!b.exists());
        assert!(cache.set(base,0).is_err(),"locked bytes cannot be reported as evicted");
        assert!(a.exists());drop(lock);cache.set(base,0).unwrap();assert!(!a.exists());
    }
}
