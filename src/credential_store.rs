//! Only the native Windows user may recover persisted session credentials.
//! Libraries and preferences stay portable: backups never contain a usable session.
use anyhow::{anyhow, ensure, Result};
use serde_json::{json, Value};

const SLOT: &str = "_pcSessionDpapiV1";
const FIELDS: [&str; 4] = ["/settings/pcToken", "/settings/friendsToken",
    "/settings/elyby/accessToken", "/settings/elyby/clientToken"];

fn blank(snapshot: &mut Value) -> Result<Vec<(usize, String)>> {
    let mut tokens = Vec::new();
    for (i,p) in FIELDS.iter().enumerate() {
        if let Some(value) = snapshot.pointer_mut(p) {
            if value.is_null() || value.as_str() == Some("") { continue; }
            let s=value.as_str().ok_or_else(||anyhow!("Invalid credential field"))?;
            ensure!(s.len()<=16384, "Invalid credential size");
            tokens.push((i, s.to_owned()));
            *value = Value::String(String::new());
        }
    }
    Ok(tokens)
}
fn binding(v:&Value) -> Value {
    // Bind social tokens to the exact account AND original authority. Changing a
    // portable preference must never redirect an existing session to a new host.
    json!([v.pointer("/settings/pcLogin"),v.pointer("/settings/pcAccountEndpoint"),
        v.pointer("/settings/friendsServer"),v.pointer("/settings/elyby/username"),
        v.pointer("/settings/elyby/uuid")])
}
#[cfg(windows)]
fn dpapi(input:&[u8], protect:bool)->Result<zeroize::Zeroizing<Vec<u8>>> {
    use windows::core::w;
    use windows::Win32::Foundation::{LocalFree,HLOCAL};
    use windows::Win32::Security::Cryptography::{CryptProtectData,CryptUnprotectData,
        CRYPTPROTECT_UI_FORBIDDEN,CRYPT_INTEGER_BLOB};
    use zeroize::{Zeroize,Zeroizing};
    ensure!(!input.is_empty() && input.len() < 128*1024,"Invalid credential envelope");
    let mut source=Zeroizing::new(input.to_vec());
    let blob=CRYPT_INTEGER_BLOB{cbData:source.len() as u32,pbData:source.as_mut_ptr()};
    struct Alloc(CRYPT_INTEGER_BLOB);
    impl Drop for Alloc {fn drop(&mut self){unsafe{
        if !self.0.pbData.is_null() {
            std::slice::from_raw_parts_mut(self.0.pbData,self.0.cbData as usize).zeroize();
            let _=LocalFree(Some(HLOCAL(self.0.pbData.cast())));
        }
    }}}
    let mut dest=Alloc(CRYPT_INTEGER_BLOB::default());
    unsafe {if protect{
        CryptProtectData(&blob,w!("Planet Craft launcher sessions v1"),None,None,None,
            CRYPTPROTECT_UI_FORBIDDEN,&mut dest.0)
    }else{
        CryptUnprotectData(&blob,None,None,None,None,CRYPTPROTECT_UI_FORBIDDEN,&mut dest.0)
    }}.map_err(|_|anyhow!("Windows session protection unavailable"))?;
    ensure!(!dest.0.pbData.is_null() && (1..128*1024).contains(&dest.0.cbData),
        "Invalid credential envelope");
    Ok(Zeroizing::new(unsafe{std::slice::from_raw_parts(dest.0.pbData,dest.0.cbData as usize)}.to_vec()))
}
pub fn encode(raw:&str, backup:bool)->Result<String>{
    let mut v=crate::storage::validate(raw)?;
    let tokens=blank(&mut v)?;
    ensure!(v.get(SLOT).is_none(),"Unexpected credential envelope");
    if tokens.is_empty(){return Ok(raw.to_owned())}
    #[cfg(windows)]
    if !backup {
        let bytes=zeroize::Zeroizing::new(serde_json::to_vec(&(binding(&v),tokens))?);
        v[SLOT]=Value::String(hex::encode(&*dpapi(&bytes,true)?));
    }
    #[cfg(not(windows))] let _=backup; // no plaintext fallback
    Ok(serde_json::to_string(&v)?)
}
pub fn decode(raw:&str)->Result<String>{
    let mut v=crate::storage::validate(raw)?;
    let Some(blob)=v.as_object_mut().and_then(|o|o.remove(SLOT)) else {return Ok(raw.to_owned())};
    ensure!(blank(&mut v)?.is_empty(),"Mixed credential formats");
    #[cfg(windows)] {
        let encoded=blob.as_str().ok_or_else(||anyhow!("Invalid credential envelope"))?;
        ensure!(encoded.len()<256*1024,"Invalid credential envelope");
        let bytes=hex::decode(encoded).map_err(|_|anyhow!("Invalid credential envelope"))?;
        // Portable restoration in a new Windows account preserves all settings
        // and instances, but not the session. A fresh login remains possible.
        // On this path the on-disk ciphertext is not modified during hydration.
        if let Ok(plain)=dpapi(&bytes,false) {
            let (bound,tokens):(Value,Vec<(usize,String)>)=serde_json::from_slice(&plain)
                .map_err(|_|anyhow!("Invalid credential envelope"))?;
            if bound == binding(&v) {
                for (idx,token) in tokens {
                    let p=FIELDS.get(idx).ok_or_else(||anyhow!("Invalid credential field"))?;
                    let field=v.pointer_mut(p).ok_or_else(||anyhow!("Invalid credential field"))?;
                    ensure!(field.as_str()==Some("") && token.len()<=16384,"Invalid credential field");
                    *field=Value::String(token);
                }
            }
        }
    }
    #[cfg(not(windows))] let _=blob;
    Ok(serde_json::to_string(&v)?)
}
pub fn migrated(raw:&str,backup:bool)->Result<Option<String>>{
    if !backup && crate::storage::validate(raw)?.get(SLOT).is_some(){
        // Validate non-secret structure only; don't replace cross-user ciphertext.
        return Ok(None)
    }
    if backup {
        let mut v=crate::storage::validate(raw)?;
        let sealed=v.as_object_mut().is_some_and(|o|o.remove(SLOT).is_some());
        if !blank(&mut v)?.is_empty() || sealed {return Ok(Some(serde_json::to_string(&v)?))}
        return Ok(None)
    }
    let encoded=encode(raw,false)?;
    Ok((encoded!=raw).then_some(encoded))
}

#[cfg(test)]
mod tests{
    use super::*;
    const RAW:&str=r#"{"settings":{"pcLogin":"fixture","friendsServer":"https://example.test","pcAccountEndpoint":"wss://example.test","pcToken":"fixture-session","friendsToken":"fixture-friends","elyby":{"accessToken":"fixture-access","clientToken":"fixture-client","username":"fixture"}},"instances":[],"servers":[]}"#;
    #[test] fn backups_never_include_credentials() {
        let backup=encode(RAW,true).unwrap();
        for v in ["fixture-session","fixture-friends","fixture-access","fixture-client",SLOT] {assert!(!backup.contains(v))}
    }
    #[test] fn projects_remain_portable_without_plaintext_fallback(){
        let sealed=encode(RAW,false).unwrap();
        for v in ["fixture-session","fixture-friends","fixture-access","fixture-client"] {assert!(!sealed.contains(v))}
        let seen:Value=serde_json::from_str(&decode(&sealed).unwrap()).unwrap();
        #[cfg(windows)] assert_eq!(seen,serde_json::from_str::<Value>(RAW).unwrap());
        #[cfg(not(windows))] assert_eq!(seen["settings"]["pcToken"],"");
        let changed=sealed.replace("example.test","other.invalid");
        let recovered:Value=serde_json::from_str(&decode(&changed).unwrap()).unwrap();
        assert_eq!(recovered["settings"]["pcToken"],"");
        assert_eq!(recovered["settings"]["pcLogin"],"fixture");
    }
    #[test] fn old_primary_and_backup_are_migrated_without_touching_a_real_profile(){
        let d=tempfile::tempdir().unwrap();
        let data=d.path().join("launcher_data.json");
        let backup=d.path().join("launcher_data.json.bak");
        std::fs::write(&data,RAW).unwrap(); std::fs::write(&backup,RAW).unwrap();
        let original:Value=serde_json::from_str(RAW).unwrap();
        let hydrated=crate::storage::read_migrating(d.path()).unwrap();
        assert_eq!(serde_json::from_str::<Value>(&hydrated).unwrap()["instances"],original["instances"]);
        assert!(!std::fs::read_to_string(&data).unwrap().contains("fixture-session"));
        assert!(!std::fs::read_to_string(&backup).unwrap().contains("fixture-session"));
        let first=std::fs::read(&data).unwrap();
        assert_eq!(crate::storage::read_migrating(d.path()).unwrap(),hydrated);
        assert_eq!(std::fs::read(&data).unwrap(),first);
        let mut next:Value=serde_json::from_str(&hydrated).unwrap(); next["settings"]["label"]=json!("new");
        let next=serde_json::to_string(&next).unwrap();
        crate::storage::save_checked(d.path(),&next,Some(crate::storage::revision(&hydrated))).unwrap();
        let actual=crate::storage::read(d.path()).unwrap();
        assert_eq!(crate::storage::revision(&actual),crate::storage::revision(&next));
        assert!(!std::fs::read_to_string(&backup).unwrap().contains("fixture-session"));
    }
}
