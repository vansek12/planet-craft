//! Trust boundaries for automatically installed executable artifacts.
//! Vendor requests have no cookies/credentials; every redirect is checked.
use anyhow::{anyhow, ensure, Context, Result};
use reqwest::Url;
use sha2::{Digest,Sha256};
use std::io::Read;
use std::path::Path;
use std::time::Duration;

#[derive(Clone,Copy,Debug)] pub(crate) enum Origin {Catalog,Authlib,Forge,Optifine,Elyby}
fn allows(u:&Url, origin:Origin, redirect:bool)->bool {
    if u.scheme()!="https" || !u.username().is_empty() || u.password().is_some() ||
        u.port_or_known_default()!=Some(443) {return false;}
    let host=u.host_str().unwrap_or("");
    match origin{
        Origin::Catalog => matches!(host,"cdn.modrinth.com"|"github.com"|"raw.githubusercontent.com"|"gitlab.com")
            || (redirect && matches!(host,"release-assets.githubusercontent.com"|"objects.githubusercontent.com"|"cdn-raw.modrinth.com")),
        Origin::Authlib=>host=="authlib-injector.yushi.moe",
        Origin::Forge=>matches!(host,"maven.minecraftforge.net"|"maven.neoforged.net"),
        Origin::Optifine=>matches!(host,"optifine.net"|"www.optifine.net"),
        Origin::Elyby=>host=="authserver.ely.by",
    }
}
pub(crate) fn checked_url(s:&str,origin:Origin)->Result<Url>{
    ensure!(s.len()<=8192 && !s.chars().any(|c|c.is_control()||c.is_whitespace()),"Invalid artifact URL");
    let url=Url::parse(s).map_err(|_|anyhow!("Invalid artifact URL"))?;
    ensure!(allows(&url,origin,false),"Untrusted artifact origin");
    Ok(url)
}
pub(crate) fn client(origin:Origin)->Result<reqwest::Client>{
    Ok(reqwest::Client::builder().connect_timeout(Duration::from_secs(12))
        .read_timeout(Duration::from_secs(45)).timeout(Duration::from_secs(210))
        .user_agent(concat!("PlanetCraft/",env!("CARGO_PKG_VERSION")))
        .redirect(reqwest::redirect::Policy::custom(move|a|{
            if !matches!(origin,Origin::Elyby) && a.previous().len()<5 && allows(a.url(),origin,true) {a.follow()}
            else{a.error("Artifact redirect refused")}
        })).build()?)
}
async fn bytes(http:&reqwest::Client,url:Url,max:usize)->Result<Vec<u8>> {
    let mut res=http.get(url).send().await.map_err(|_|anyhow!("Artifact source unavailable"))?;
    ensure!(res.status()==reqwest::StatusCode::OK && res.content_length().is_none_or(|n|n<=max as u64),"Invalid artifact response");
    let mut out=Vec::new();
    while let Some(chunk)=res.chunk().await.map_err(|_|anyhow!("Incomplete artifact response"))?{
        ensure!(chunk.len()<=max-out.len(),"Artifact exceeds limit"); out.extend_from_slice(&chunk);
    }
    ensure!(!out.is_empty(),"Empty artifact response"); Ok(out)
}
pub(crate) fn sha256(data:&[u8])->String{hex::encode(Sha256::digest(data))}
fn is_digest(s:&str)->bool{s.len()==64&&s.bytes().all(|c|c.is_ascii_hexdigit())}
fn file_digest(path:&Path,max:usize)->Result<Option<String>>{
    if !path.try_exists()?{return Ok(None)}
    let metadata=std::fs::symlink_metadata(path)?;
    ensure!(metadata.is_file()&&!crate::is_reparse_metadata(&metadata),"Invalid artifact file");
    if metadata.len()==0 || metadata.len()>max as u64{return Ok(None)}
    let mut source=std::fs::File::open(path)?.take(max as u64+1);
    let mut buf=[0u8;32768]; let mut n=0usize; let mut hash=Sha256::new();
    loop {let read=source.read(&mut buf)?; if read==0{break} n+=read; if n>max{return Ok(None)} hash.update(&buf[..read]);}
    Ok(Some(hex::encode(hash.finalize())))
}
fn verify(expected:&str,data:&[u8])->Result<()>{
    ensure!(is_digest(expected)&&sha256(data).eq_ignore_ascii_case(expected),"Artifact checksum mismatch"); Ok(())
}
async fn verified_cached(path:&Path,max:usize,hash:&str)->Result<bool>{
    let path=path.to_owned(); let hash=hash.to_owned();
    tokio::task::spawn_blocking(move||Ok(file_digest(&path,max)?.is_some_and(|v|v.eq_ignore_ascii_case(&hash)))).await?
}
async fn publish(path:&Path,buffer:Vec<u8>)->Result<()> {
    let p=path.to_owned();
    tokio::task::spawn_blocking(move ||crate::storage::atomic(&p,&buffer)).await?
}
pub(crate) async fn pinned_jar(base:&Path,path:&Path,origin:Origin,url:&str,hash:&str,max:usize)->Result<()>{
    crate::storage::local(base,path).map_err(anyhow::Error::msg)?;
    ensure!(is_digest(hash),"Missing artifact checksum");
    let url=checked_url(url,origin)?;
    if verified_cached(path,max,hash).await? {return Ok(())}
    let data=bytes(&client(origin)?,url,max).await?;
    verify(hash,&data)?;
    crate::storage::local(base,path).map_err(anyhow::Error::msg)?;
    publish(path,data).await
}
pub(crate) async fn authlib(base:&Path,path:&Path)->Result<()>{
    // Owner's build 56 metadata and GitHub release asset agree on this pin.
    // Updating the agent requires reviewing both sources; no floating "latest".
    pinned_jar(base,path,Origin::Authlib,"https://authlib-injector.yushi.moe/artifact/56/authlib-injector-1.2.8.jar",
        "9c7f4343e6c82034958ffb48c14a2cb0c85928be7283103ce17da00c6d5a7b10",2*1024*1024).await
}
pub(crate) async fn forge(base:&Path,path:&Path,jar:&str)->Result<()>{
    let sidecar=checked_url(&format!("{jar}.sha256"),Origin::Forge)?;
    let checksum=bytes(&client(Origin::Forge)?,sidecar,256).await?;
    let hash=std::str::from_utf8(&checksum)?.trim();
    ensure!(is_digest(hash),"Publisher SHA-256 unavailable");
    pinned_jar(base,path,Origin::Forge,jar,hash,64*1024*1024).await
}
const OF_MAX:usize=32*1024*1024;
fn of_name(name:&str)->bool{
    name.len()<=128 && (name.starts_with("OptiFine_")||name.starts_with("preview_OptiFine_"))
        && name.ends_with(".jar") && name.bytes().all(|b|b.is_ascii_alphanumeric()||b"_.-".contains(&b))
}
fn of_link(html:&str,name:&str)->Result<Url>{
    ensure!(of_name(name),"Invalid OptiFine filename");
    let base=Url::parse("https://optifine.net/")?;
    // Only the explicit exact-file Download link displayed by the official
    // publisher is accepted. No alternate mirror, guessed token or manual gate.
    for field in html.split("href=").skip(1) {
        let quoted=field.trim_start();
        let Some(q)=quoted.chars().next().filter(|c|matches!(c,'\''|'"')) else {continue};
        let Some(end)=quoted[1..].find(q) else{continue};
        let value=quoted[1..1+end].replace("&amp;","&");
        let Ok(url)=base.join(&value) else{continue};
        if !allows(&url,Origin::Optifine,false)||!matches!(url.path(),"/downloadx"|"/downloadx.php"){continue}
        let mut files=url.query_pairs().filter(|(k,_)| k=="f");
        if files.next().is_some_and(|(_,v)|v==name) && files.next().is_none(){return Ok(url)}
    }
    Err(anyhow!("No official OptiFine download link available. Visit https://optifine.net/downloads"))
}
fn receipt_path(file:&Path)->Result<std::path::PathBuf>{
    let name=file.file_name().and_then(|n|n.to_str()).context("Invalid artifact name")?;
    Ok(file.with_file_name(format!("{name}.pc-vendor-sha256-v1")))
}
pub(crate) async fn checked_receipt(base:&Path,file:&Path,source:&str,max:usize)->Result<Option<String>>{
    let receipt=receipt_path(file)?;
    crate::storage::local(base,&receipt).map_err(anyhow::Error::msg)?;
    crate::storage::local(base,file).map_err(anyhow::Error::msg)?;
    if !receipt.is_file()||receipt.metadata()?.len()>1024{return Ok(None)}
    let text=tokio::fs::read_to_string(&receipt).await?;
    let Some((id,digest))=text.trim().split_once('\n') else{return Ok(None)};
    if id!=source || !is_digest(digest){return Ok(None)}
    Ok(verified_cached(file,max,digest).await?.then(||digest.to_owned()))
}
pub(crate) async fn write_receipt(base:&Path,file:&Path,source:&str,max:usize)->Result<String>{
    let receipt=receipt_path(file)?;
    crate::storage::local(base,&receipt).map_err(anyhow::Error::msg)?;
    crate::storage::local(base,file).map_err(anyhow::Error::msg)?;
    let p=file.to_owned();
    let digest=tokio::task::spawn_blocking(move||file_digest(&p,max)).await??.context("Invalid artifact file")?;
    publish(&receipt,format!("{source}\n{digest}\n").into_bytes()).await?; Ok(digest)
}
pub(crate) async fn optifine(base:&Path,path:&Path,name:&str)->Result<String>{
    ensure!(of_name(name),"Invalid OptiFine filename");
    let source=format!("https://optifine.net/{name}");
    if let Some(hash)=checked_receipt(base,path,&source,OF_MAX).await?{return Ok(hash)}
    let http=client(Origin::Optifine)?;
    let page=checked_url(&format!("https://optifine.net/adloadx?f={name}"),Origin::Optifine)?;
    let html=bytes(&http,page,1024*1024).await?;
    let official=of_link(std::str::from_utf8(&html)?,name)?;
    let data=bytes(&http,official,OF_MAX).await?;
    ensure!(data.starts_with(b"PK\x03\x04") && zip::ZipArchive::new(std::io::Cursor::new(&data)).is_ok(),"Official OptiFine response is not a JAR");
    crate::storage::local(base,path).map_err(anyhow::Error::msg)?; publish(path,data).await?;
    write_receipt(base,path,&source,OF_MAX).await
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test] fn sources_are_exact_https_origins_including_each_redirect() {
        for s in ["https://cdn.modrinth.com/a","https://raw.githubusercontent.com/x/y/z"]{assert!(checked_url(s,Origin::Catalog).is_ok())}
        for s in ["https://127.0.0.1/a","http://cdn.modrinth.com/a","https://example.test/a","https://cdn.modrinth.com:8443/a","https://user@github.com/x"]{assert!(checked_url(s,Origin::Catalog).is_err())}
        assert!(allows(&Url::parse("https://release-assets.githubusercontent.com/download").unwrap(),Origin::Catalog,true));
        assert!(!allows(&Url::parse("https://example.test/a").unwrap(),Origin::Catalog,true));
    }
    #[test] fn publisher_link_must_match_exact_file_and_origin(){
        let n="OptiFine_1.20_HD_U_I5.jar";
        let ok=format!("<a href='downloadx?f={n}&amp;x=fixture'>Download</a>");
        assert_eq!(of_link(&ok,n).unwrap().host_str(),Some("optifine.net"));
        for html in [ok.replace("downloadx?","https://example.test/downloadx?"),ok.replace(n,"other.jar"),"no link".into()] {assert!(of_link(&html,n).is_err())}
    }
    #[test] fn bad_and_missing_digest_never_publish() {
        let fixture=b"benign fixture";
        assert!(verify(&sha256(fixture),fixture).is_ok());
        assert!(verify("",fixture).is_err());
        assert!(verify(&sha256(b"other"),fixture).is_err());
    }
    #[tokio::test] async fn only_receipted_unchanged_files_can_be_reused(){
        let d=tempfile::tempdir().unwrap();let f=d.path().join("test.jar");
        std::fs::write(&f,b"fixture").unwrap();
        assert_eq!(checked_receipt(d.path(),&f,"vendor",128).await.unwrap(),None);
        let digest=write_receipt(d.path(),&f,"vendor",128).await.unwrap();
        assert_eq!(checked_receipt(d.path(),&f,"vendor",128).await.unwrap(),Some(digest));
        assert_eq!(checked_receipt(d.path(),&f,"other",128).await.unwrap(),None);
        std::fs::write(&f,b"updated fixture").unwrap();
        assert_eq!(checked_receipt(d.path(),&f,"vendor",128).await.unwrap(),None);
    }
}
