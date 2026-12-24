//! Manual, process-scoped measurements. No injection, mods, privilege changes,
//! graphics modifications or fabricated metrics.
use crate::{activity, safe_segment, storage, AppState};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap, fs::{self, File}, io::{BufRead, BufReader, Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf}, process::{Child, Command, Stdio},
    sync::{atomic::{AtomicU64, AtomicU8, Ordering}, Arc, Mutex, OnceLock},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::State;

const PM_VERSION: &str = "2.6.1";
const PM_NAME: &str = "PresentMon-2.6.1-x64.exe";
// Official release asset digest, not a filename/metadata trust heuristic.
// https://github.com/GameTechDev/PresentMon/releases/expanded_assets/v2.6.1
const PM_SHA256: &str = "809c339627136cb618b1c702a330045614d90bed42a9a4c74f0d817d8142845a";
const PM_LINK: &str = "https://github.com/GameTechDev/PresentMon/releases/tag/v2.6.1";
const PM_ASSET: &str = "https://github.com/GameTechDev/PresentMon/releases/download/v2.6.1/PresentMon-2.6.1-x64.exe";
const PM_MAX_BYTES: u64 = 8 * 1024 * 1024;
const INSTALL_DOWNLOADING:u8=0;
const INSTALL_VERIFYING:u8=1;
const INSTALL_COMMITTING:u8=2;
const HISTORY_LIMIT: usize = 24;
const MAX_HISTORY_BYTES: u64 = 4 * 1024 * 1024;
const MAX_CSV_BYTES: u64 = 96 * 1024 * 1024;
const MAX_FRAMES: usize = 240_000;
const MIN_FRAMES: usize = 30;
const MAX_LOG_BYTES: u64 = 16 * 1024 * 1024;
const PREP_SECONDS: u64 = 3;

fn timestamp() -> u64 { SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64 }
fn safe_label(s: &str, max: usize) -> String {
    s.chars().filter(|c| !c.is_control()).take(max).collect()
}
fn safe_technical(s: &str) -> String {
    s.chars().filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.'|'_'|'-'|'+')).take(96).collect()
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub(crate) struct BenchmarkConfig {
    pub version: String,
    pub loader: String,
    pub java_major: Option<u32>,
    #[serde(default)] pub java_version:Option<String>,
    #[serde(default)] pub java_distribution:Option<String>,
    pub gc: String,
    pub xms_mb: Option<u32>,
    pub xmx_mb: Option<u32>,
    pub gc_logging: bool,
}
impl BenchmarkConfig {
    fn clean(mut self) -> Self {
        self.version=safe_technical(&self.version);self.loader=safe_technical(&self.loader);
        self.gc=safe_technical(&self.gc);
        self.java_major=self.java_major.filter(|n|(1..=99).contains(n));
        self.java_version=self.java_version.map(|s|safe_technical(&s)).filter(|s|!s.is_empty());
        self.java_distribution=self.java_distribution.map(|s|safe_technical(&s)).filter(|s|!s.is_empty()&&s!="unknown");
        self.xms_mb=self.xms_mb.filter(|n|*n>0);self.xmx_mb=self.xmx_mb.filter(|n|*n>0);
        self
    }
}
#[derive(Clone)]
struct Game {
    operation: String, pid: u32, stamp: Option<u64>, directory: PathBuf,
    config: BenchmarkConfig, prepare_spawn_ms: u64,
}
#[derive(Clone, Serialize)]
pub(crate) struct CaptureView {
    id: String, instance_id: String, requested_secs: u64,
    started_at: u64, elapsed_ms: u64, preparing: bool, cancelling: bool,
}
struct Active { id:String,instance_id:String,operation:String,requested_secs:u64,started_at:u64,clock:Instant,cancel:Arc<AtomicU8> }
struct Registry {
    games:HashMap<String,Game>,last_spawn:Vec<(String,u64)>,active:Option<Active>,last_error:Option<String>,
    install:Option<InstallJob>,last_install:Option<InstallOutcome>,
}
static REGISTRY: OnceLock<Mutex<Registry>>=OnceLock::new();
fn registry()->&'static Mutex<Registry>{REGISTRY.get_or_init(||Mutex::new(Registry{games:HashMap::new(),last_spawn:vec![],active:None,last_error:None,install:None,last_install:None}))}
impl Active {
    fn view(&self)->CaptureView{
        let elapsed=self.clock.elapsed().as_millis() as u64;
        CaptureView{id:self.id.clone(),instance_id:self.instance_id.clone(),requested_secs:self.requested_secs,
            started_at:self.started_at,elapsed_ms:elapsed.saturating_sub(PREP_SECONDS*1000),
            preparing:elapsed<PREP_SECONDS*1000,cancelling:self.cancel.load(Ordering::Relaxed)!=0}
    }
}
/// Called solely by the launcher's child-spawn callback, never by renderer IPC.
pub(crate) fn register_instance(id:&str, operation:&str, pid:u32, game_dir:&Path, prepare_spawn_ms:u64, config:BenchmarkConfig) {
    let stamp=ProcessProbe::open(pid).and_then(|p|p.times().map(|(stamp,_)|stamp));
    if let Ok(mut r)=registry().lock(){
        r.games.insert(id.to_owned(),Game{operation:operation.to_owned(),pid,stamp,directory:game_dir.to_owned(),config:config.clean(),prepare_spawn_ms});
        r.last_spawn.retain(|(old,_)|old!=id);r.last_spawn.push((id.to_owned(),prepare_spawn_ms));
        if r.last_spawn.len()>HISTORY_LIMIT {r.last_spawn.remove(0);}
    }
}
pub(crate) fn unregister_instance(id:&str,operation:&str){
    if let Ok(mut r)=registry().lock(){
        if r.games.get(id).is_some_and(|g|g.operation==operation){r.games.remove(id);}
        if let Some(active)=r.active.as_ref().filter(|a|a.instance_id==id&&a.operation==operation){
            let _=active.cancel.compare_exchange(0,2,Ordering::Relaxed,Ordering::Relaxed);
        }
    }
}
pub(crate) fn cancel_all(){
    if let Ok(r)=registry().lock(){if let Some(active)=&r.active{active.cancel.store(1,Ordering::Relaxed);}
        if let Some(job)=&r.install{if job.progress.phase.load(Ordering::Acquire)!=INSTALL_COMMITTING{let _=job.cancel.send(true);}}
    }
    // Called after the launcher event loop exits, not on the UI thread.
    // Give the owned trace worker time to stop its unique ETW session.
    let clock=Instant::now();
    while clock.elapsed()<Duration::from_secs(3)&&registry().lock().ok().is_some_and(|r|r.active.is_some()||r.install.is_some()){
        std::thread::sleep(Duration::from_millis(50));
    }
}

#[cfg(windows)]
struct ProcessProbe(windows::Win32::Foundation::HANDLE);
#[cfg(windows)]
impl Drop for ProcessProbe {
    fn drop(&mut self){unsafe{let _=windows::Win32::Foundation::CloseHandle(self.0);}}
}
#[cfg(windows)]
impl ProcessProbe {
    fn open(pid:u32)->Option<Self>{
        use windows::Win32::System::Threading::{OpenProcess,PROCESS_QUERY_LIMITED_INFORMATION,PROCESS_VM_READ};
        if pid==0{return None}
        unsafe{OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION|PROCESS_VM_READ,false,pid)
            .or_else(|_|OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION,false,pid)).ok().map(Self)}
    }
    fn times(&self)->Option<(u64,u64)>{
        use windows::Win32::{Foundation::FILETIME,System::Threading::{GetProcessTimes,GetExitCodeProcess}};
        let mut code=0;
        unsafe{GetExitCodeProcess(self.0,&mut code).ok()?}
        if code!=259{return None}
        let (mut a,mut b,mut c,mut d)=(FILETIME::default(),FILETIME::default(),FILETIME::default(),FILETIME::default());
        unsafe{GetProcessTimes(self.0,&mut a,&mut b,&mut c,&mut d).ok()?}
        let n=|x:FILETIME|((x.dwHighDateTime as u64)<<32)|x.dwLowDateTime as u64;
        Some((n(a),n(c).saturating_add(n(d))))
    }
    fn memory(&self)->(Option<u64>,Option<u64>){
        use windows::Win32::System::ProcessStatus::{K32GetProcessMemoryInfo,PROCESS_MEMORY_COUNTERS,PROCESS_MEMORY_COUNTERS_EX};
        let mut counters=PROCESS_MEMORY_COUNTERS_EX::default();counters.cb=std::mem::size_of::<PROCESS_MEMORY_COUNTERS_EX>() as u32;
        let ok=unsafe{K32GetProcessMemoryInfo(self.0,(&mut counters as *mut PROCESS_MEMORY_COUNTERS_EX).cast::<PROCESS_MEMORY_COUNTERS>(),counters.cb).as_bool()};
        if ok{(Some(counters.WorkingSetSize as u64),Some(counters.PrivateUsage as u64))}else{(None,None)}
    }
}
#[cfg(not(windows))]
struct ProcessProbe;
#[cfg(not(windows))]
impl ProcessProbe {
    fn open(_:u32)->Option<Self>{None}
    fn times(&self)->Option<(u64,u64)>{None}
    fn memory(&self)->(Option<u64>,Option<u64>){(None,None)}
}
#[derive(Clone,Serialize,Deserialize,Debug)]
struct ProcessSample { at_ms:u64,cpu_cores:Option<f64>,working_set_bytes:Option<u64>,private_bytes:Option<u64> }

#[derive(Clone,Serialize)]
pub(crate) struct ToolStatus {state:String,version:Option<String>,official_url:&'static str,license:&'static str}
fn tool_status(state:&str)->ToolStatus{ToolStatus{state:state.into(),version:(state=="available").then(||PM_VERSION.into()),official_url:PM_LINK,license:"MIT"}}
fn local_tool_path(path:&Path)->Option<()>{
    if !path.is_absolute(){return None}
    #[cfg(windows)] {
        use std::{path::{Component,Prefix},os::windows::ffi::OsStrExt};
        use windows::{core::PCWSTR,Win32::Storage::FileSystem::GetDriveTypeW};
        // Never allow UNC, mapped network drives, devices, junctions or
        // alternate streams. Test the drive before touching any child path.
        let mut components=path.components();
        if !matches!(components.next(),Some(Component::Prefix(p)) if matches!(p.kind(),Prefix::Disk(_)|Prefix::VerbatimDisk(_))){return None}
        if !matches!(components.next(),Some(Component::RootDir))||components.any(|c|!matches!(c,Component::Normal(_))){return None}
        let root=path.ancestors().last().filter(|p|p.is_absolute())?;
        let root_w:Vec<u16>=root.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
        if !matches!(unsafe{GetDriveTypeW(PCWSTR(root_w.as_ptr()))},2|3){return None}
        if storage::local(root,path).is_err(){return None}
    }
    Some(())
}
fn exact_asset(bytes:&[u8],digest:&str)->bool{
    !bytes.is_empty()&&bytes.len() as u64<=PM_MAX_BYTES&&bytes.starts_with(b"MZ")&&hex::encode(Sha256::digest(bytes))==digest
}
fn checked_asset(path:&Path,digest:&str)->Option<Vec<u8>>{
    local_tool_path(path)?;
    if !path.extension().is_some_and(|e|e.eq_ignore_ascii_case("exe")){return None}
    let metadata=fs::symlink_metadata(path).ok()?;if !metadata.is_file()||metadata.file_type().is_symlink(){return None}
    let mut f=File::open(path).ok()?;let size=f.metadata().ok()?.len();
    if size==0||size>PM_MAX_BYTES{return None}
    let mut bytes=Vec::with_capacity(size as usize);
    (&mut f).take(PM_MAX_BYTES+1).read_to_end(&mut bytes).ok()?;
    (bytes.len() as u64==size&&exact_asset(&bytes,digest)).then_some(bytes)
}
fn binary_bytes(path:&Path)->Option<Vec<u8>>{checked_asset(path,PM_SHA256)}
fn check_tool(base:&Path,path:Option<&str>)->(ToolStatus,Option<Vec<u8>>){
    if !cfg!(all(windows,target_arch="x86_64")){return (tool_status("unsupported"),None)}
    if let Some(p)=path.filter(|s|!s.trim().is_empty()){
        return match binary_bytes(Path::new(p.trim())){Some(b)=>(tool_status("available"),Some(b)),None=>(tool_status("unverified"),None)}
    }
    let own=base.join("tools").join(PM_NAME);
    let mut candidates=vec![];
    if storage::local(base,&own).is_ok(){candidates.push(own);}
    if let Some(program)=std::env::var_os("ProgramFiles"){
        for directory in ["Intel/PresentMon","Intel/Intel PresentMon"]{
            candidates.push(PathBuf::from(&program).join(directory).join(PM_NAME));
        }
    }
    let mut seen=false;
    for p in candidates{if local_tool_path(&p).is_some()&&p.is_file(){seen=true;if let Some(bytes)=binary_bytes(&p){return (tool_status("available"),Some(bytes))}}}
    (tool_status(if seen{"unverified"}else{"not-found"}),None)
}


#[derive(Default)]
struct InstallCounters {received:AtomicU64,total:AtomicU64,phase:AtomicU8}
#[derive(Clone)]
struct InstallJob {request_id:String,progress:Arc<InstallCounters>,cancel:tokio::sync::watch::Sender<bool>}
#[derive(Clone,Serialize)]
struct InstallProgress {request_id:String,phase:&'static str,received_bytes:u64,total_bytes:Option<u64>,cancelling:bool}
impl InstallJob{
    fn view(&self)->InstallProgress{
        let total=self.progress.total.load(Ordering::Acquire);
        let phase=match self.progress.phase.load(Ordering::Acquire){INSTALL_DOWNLOADING=>"downloading",INSTALL_VERIFYING=>"verifying",INSTALL_COMMITTING=>"saving",_=>"unknown"};
        InstallProgress{request_id:self.request_id.clone(),phase,received_bytes:self.progress.received.load(Ordering::Acquire),total_bytes:(total>0).then_some(total),cancelling:*self.cancel.borrow()}
    }
}
#[derive(Clone,Serialize)]
struct InstallOutcome{request_id:String,state:&'static str,error:Option<String>}
#[derive(Serialize)]
pub(crate) struct InstallStatus{active:Option<InstallProgress>,last:Option<InstallOutcome>}
struct InstallLease{request_id:String,done:bool}
impl InstallLease{
    fn finish(&mut self,result:&Result<ToolStatus,String>){
        if let Ok(mut r)=registry().lock(){
            if r.install.as_ref().is_some_and(|job|job.request_id==self.request_id){
                r.install=None;
                let (state,error)=match result{Ok(_)=>("installed",None),Err(e) if e=="PRESENTMON_CANCELLED"=>("cancelled",None),Err(e)=>("failed",Some(e.clone()))};
                r.last_install=Some(InstallOutcome{request_id:self.request_id.clone(),state,error});
            }
        }
        self.done=true;
    }
}
impl Drop for InstallLease{
    fn drop(&mut self){
        if self.done{return}
        if let Ok(mut r)=registry().lock(){
            if let Some(job)=r.install.as_ref().filter(|j|j.request_id==self.request_id){
                let committing=job.progress.phase.load(Ordering::Acquire)==INSTALL_COMMITTING;
                if !committing{let _=job.cancel.send(true);}
                r.install=None;r.last_install=Some(InstallOutcome{request_id:self.request_id.clone(),state:if committing{"recheck"}else{"cancelled"},error:None});
            }
        }
    }
}
fn release_url(url:&reqwest::Url)->bool{
    url.scheme()=="https"&&url.port_or_known_default()==Some(443)&&url.username().is_empty()&&url.password().is_none()&&
        url.host_str().is_some_and(|host|matches!(host,"github.com"|"release-assets.githubusercontent.com"|"objects.githubusercontent.com"|"github-releases.githubusercontent.com"))&&url.fragment().is_none()
}
fn release_client()->Result<reqwest::Client,String>{
    reqwest::Client::builder().https_only(true).connect_timeout(Duration::from_secs(10)).timeout(Duration::from_secs(90))
        .redirect(reqwest::redirect::Policy::custom(|attempt|{
            if attempt.previous().len()>=5||!release_url(attempt.url()){attempt.error("PRESENTMON_REDIRECT_NOT_ALLOWED")}else{attempt.follow()}
        }))
        .user_agent(concat!("Planet-Craft-PresentMon/",env!("CARGO_PKG_VERSION"))).build().map_err(|_|"PRESENTMON_NETWORK".into())
}
async fn wait_install_cancel(cancel:&mut tokio::sync::watch::Receiver<bool>){
    loop{
        if *cancel.borrow(){return}
        if cancel.changed().await.is_err(){return}
    }
}
async fn download_asset(client:&reqwest::Client,url:reqwest::Url,digest:&str,progress:&InstallCounters,cancel:&mut tokio::sync::watch::Receiver<bool>)->Result<Vec<u8>,String>{
    let mut response=tokio::select!{
        biased;
        _=wait_install_cancel(cancel)=>return Err("PRESENTMON_CANCELLED".into()),
        r=client.get(url).send()=>r.map_err(|_|"PRESENTMON_NETWORK")?,
    };
    if !response.status().is_success(){return Err("PRESENTMON_HTTP".into())}
    let length=response.content_length();
    if length.is_some_and(|n|n==0||n>PM_MAX_BYTES){return Err("PRESENTMON_SIZE".into())}
    progress.total.store(length.unwrap_or(0),Ordering::Release);
    let mut bytes=Vec::with_capacity(length.unwrap_or(0) as usize);
    loop{
        let chunk=tokio::select!{
            biased;
            _=wait_install_cancel(cancel)=>return Err("PRESENTMON_CANCELLED".into()),
            r=response.chunk()=>r.map_err(|_|"PRESENTMON_NETWORK")?,
        };
        let Some(chunk)=chunk else{break};
        if bytes.len() as u64+chunk.len() as u64>PM_MAX_BYTES{return Err("PRESENTMON_SIZE".into())}
        bytes.extend_from_slice(&chunk);progress.received.store(bytes.len() as u64,Ordering::Release);
    }
    if *cancel.borrow(){return Err("PRESENTMON_CANCELLED".into())}
    if length.is_some_and(|n|n!=bytes.len() as u64){return Err("PRESENTMON_SIZE".into())}
    progress.phase.store(INSTALL_VERIFYING,Ordering::Release);
    if !exact_asset(&bytes,digest){return Err("PRESENTMON_CHECKSUM".into())}
    Ok(bytes)
}
fn local_install_target(base:&Path)->Result<PathBuf,String>{
    let target=base.join("tools").join(PM_NAME);
    if local_tool_path(&target).is_none()||storage::local(base,&target).is_err(){return Err("PRESENTMON_PATH".into())}
    Ok(target)
}
/// The exact app-local target may already contain the official file. A wrong
/// or unknown file is never overwritten, even if the user requests installation.
fn installed_asset(base:&Path,digest:&str)->Result<bool,String>{
    let target=local_install_target(base)?;
    match fs::symlink_metadata(&target){
        Ok(_)=>if checked_asset(&target,digest).is_some(){Ok(true)}else{Err("PRESENTMON_TARGET_OCCUPIED".into())},
        Err(e) if e.kind()==std::io::ErrorKind::NotFound=>Ok(false),
        Err(_)=>Err("PRESENTMON_PATH".into())
    }
}
fn publish_asset(base:&Path,bytes:&[u8],digest:&str,commit_allowed:impl FnOnce()->bool)->Result<(),String>{
    if !exact_asset(bytes,digest){return Err("PRESENTMON_CHECKSUM".into())}
    local_install_target(base)?;
    // No OS-wide locks, no lock while networking. This lock serializes only
    // the local commit against another launcher on the same data root.
    let _guard=activity::lock(base,"presentmon-install",false).map_err(|_|"PRESENTMON_BUSY".to_owned())?;
    if installed_asset(base,digest)?{return if commit_allowed(){Ok(())}else{Err("PRESENTMON_CANCELLED".into())}}
    let target=local_install_target(base)?;
    let dir=target.parent().ok_or("PRESENTMON_PATH")?;
    fs::create_dir_all(dir).map_err(|_|"PRESENTMON_WRITE")?;
    // Check again after creation, then stage in the same directory; no partial
    // executable becomes visible, and the temp file is cleaned on cancellation.
    let target=local_install_target(base)?;
    let mut stage=tempfile::Builder::new().prefix("presentmon-download-").suffix(".part").tempfile_in(dir).map_err(|_|"PRESENTMON_WRITE")?;
    stage.write_all(bytes).map_err(|_|"PRESENTMON_WRITE")?;
    stage.as_file_mut().sync_all().map_err(|_|"PRESENTMON_WRITE")?;
    let file=File::open(stage.path()).map_err(|_|"PRESENTMON_WRITE")?;
    let mut staged=Vec::with_capacity(bytes.len());file.take(PM_MAX_BYTES+1).read_to_end(&mut staged).map_err(|_|"PRESENTMON_WRITE")?;
    if !exact_asset(&staged,digest){return Err("PRESENTMON_CHECKSUM".into())}
    let target2=local_install_target(base)?;
    if target2!=target{return Err("PRESENTMON_PATH".into())}
    if !commit_allowed(){return Err("PRESENTMON_CANCELLED".into())}
    match stage.persist_noclobber(&target){
        Ok(_)=>{},
        Err(_)=>if installed_asset(base,digest)?{return Ok(())}else{return Err("PRESENTMON_WRITE".into())},
    }
    if checked_asset(&target,digest).is_none(){return Err("PRESENTMON_CHECKSUM".into())}
    Ok(())
}
#[tauri::command]
pub(crate) fn benchmark_tool_install_status()->Result<InstallStatus,String>{
    let r=registry().lock().map_err(|_|"BENCHMARK_UNAVAILABLE")?;
    Ok(InstallStatus{active:r.install.as_ref().map(InstallJob::view),last:r.last_install.clone()})
}
#[tauri::command]
pub(crate) fn benchmark_tool_install_cancel(request_id:String)->Result<bool,String>{
    let r=registry().lock().map_err(|_|"BENCHMARK_UNAVAILABLE")?;
    let Some(job)=r.install.as_ref().filter(|j|j.request_id==request_id) else{return Ok(false)};
    if job.progress.phase.load(Ordering::Acquire)==INSTALL_COMMITTING{return Ok(false)}
    let _=job.cancel.send(true);Ok(true)
}
#[tauri::command]
pub(crate) async fn benchmark_tool_install(state:State<'_,AppState>,request_id:String,consent:bool)->Result<ToolStatus,String>{
    if !consent{return Err("PRESENTMON_CONSENT_REQUIRED".into())}
    if !cfg!(all(windows,target_arch="x86_64")){return Err("PRESENTMON_UNSUPPORTED".into())}
    if state.root_unavailable{return Err("ROOT_UNAVAILABLE".into())}
    let request_id=safe_segment(&request_id).map_err(|_|"PRESENTMON_INVALID_REQUEST")?;
    let base=state.base_dir.clone();let progress=Arc::new(InstallCounters::default());
    let (cancel,mut receiver)=tokio::sync::watch::channel(false);
    {
        let mut r=registry().lock().map_err(|_|"BENCHMARK_UNAVAILABLE")?;
        if r.active.is_some()||r.install.is_some(){return Err("PRESENTMON_BUSY".into())}
        r.install=Some(InstallJob{request_id:request_id.clone(),progress:progress.clone(),cancel});r.last_install=None;
    }
    let mut lease=InstallLease{request_id:request_id.clone(),done:false};
    let result=async{
        let existing_base=base.clone();
        let already=tokio::task::spawn_blocking(move||installed_asset(&existing_base,PM_SHA256)).await.map_err(|_|"PRESENTMON_PATH".to_owned())??;
        if *receiver.borrow(){return Err("PRESENTMON_CANCELLED".into())}
        if already{return Ok(tool_status("available"))}
        let client=release_client()?;let endpoint=reqwest::Url::parse(PM_ASSET).map_err(|_|"PRESENTMON_NETWORK")?;
        if !release_url(&endpoint){return Err("PRESENTMON_NETWORK".into())}
        let bytes=download_asset(&client,endpoint,PM_SHA256,&progress,&mut receiver).await?;
        if *receiver.borrow(){return Err("PRESENTMON_CANCELLED".into())}
        let commit_id=request_id.clone();
        tokio::task::spawn_blocking(move||publish_asset(&base,&bytes,PM_SHA256,||{
            // The cancellation check and transition to atomic commit are
            // serialized with cancel(). No cancellation can claim success
            // after we have begun publishing the verified local binary.
            registry().lock().ok().and_then(|r|{
                let job=r.install.as_ref().filter(|j|j.request_id==commit_id)?;
                if *job.cancel.borrow(){return None}
                job.progress.phase.store(INSTALL_COMMITTING,Ordering::Release);Some(())
            }).is_some()
        })).await.map_err(|_|"PRESENTMON_WRITE".to_owned())??;
        Ok(tool_status("available"))
    }.await;
    lease.finish(&result);result
}

#[derive(Clone,Debug,Serialize,Deserialize)]
struct FrameBin {avg_ms:f64,max_ms:f64}
#[derive(Clone,Debug,Serialize,Deserialize)]
struct FrameStats {
    frames:usize,average_fps:f64,low_1_fps:Option<f64>,low_01_fps:Option<f64>,
    median_ms:f64,p95_ms:f64,p99_ms:f64,p999_ms:Option<f64>,max_ms:f64,series:Vec<FrameBin>,
}
fn finite_positive(x:f64)->bool{x.is_finite()&&x>0.0}
fn percentile(sorted:&[f64],p:f64)->f64{sorted[((sorted.len() as f64*p).ceil() as usize).saturating_sub(1).min(sorted.len()-1)]}
fn frame_stats(samples:&[f64])->Option<FrameStats>{
    if samples.len()<MIN_FRAMES||samples.len()>MAX_FRAMES||samples.iter().any(|&v|!finite_positive(v)){return None}
    let n=samples.len();let mut sorted=samples.to_vec();sorted.sort_by(f64::total_cmp);
    let sum=sorted.iter().sum::<f64>();if !finite_positive(sum){return None}
    let low=|percent:f64,min:usize|if n<min{None}else{let count=(n as f64*percent).ceil() as usize;
        Some(1000.0*count as f64/sorted[n-count..].iter().sum::<f64>())};
    let step=n.div_ceil(96);
    let series=samples.chunks(step).map(|values|FrameBin{avg_ms:values.iter().sum::<f64>()/values.len() as f64,max_ms:values.iter().copied().fold(0.,f64::max)}).collect();
    Some(FrameStats{frames:n,average_fps:1000.*n as f64/sum,low_1_fps:low(0.01,100),low_01_fps:low(0.001,1000),
        median_ms:percentile(&sorted,0.5),p95_ms:percentile(&sorted,0.95),p99_ms:percentile(&sorted,0.99),
        p999_ms:(n>=1000).then(||percentile(&sorted,0.999)),max_ms:*sorted.last()?,series})
}
fn csv_fields(s:&str)->Option<Vec<String>>{
    let mut fields=Vec::new();let mut field=String::new();let mut quoted=false;let mut chars=s.trim_end_matches('\r').chars().peekable();
    while let Some(c)=chars.next(){match c{
        '"' if quoted&&chars.peek()==Some(&'"')=>{field.push('"');chars.next();}
        '"'=>quoted=!quoted,
        ',' if !quoted=>{fields.push(std::mem::take(&mut field)); if fields.len()>128{return None}}
        c=>field.push(c),
    }}
    if quoted{return None}fields.push(field);Some(fields)
}
#[derive(Default)]
struct Chain {events:usize,presents:Vec<f64>,display:Vec<f64>,gpu:Vec<f64>,other_runtime:bool}
#[derive(Default,Clone,Debug,Serialize,Deserialize)]
struct FrameMeasurements {presents:Option<FrameStats>,displayed:Option<FrameStats>,#[serde(default)] display_field:Option<String>,gpu_busy_ms_mean:Option<f64>,runtime_other:bool,reason:Option<String>}
fn parse_frame_csv(path:&Path,pid:u32)->FrameMeasurements{
    let fail=|why:&str|FrameMeasurements{reason:Some(why.into()),..FrameMeasurements::default()};
    let Ok(file)=File::open(path) else{return fail("no-csv")};
    if file.metadata().map_or(true,|m|m.len()>MAX_CSV_BYTES){return fail("csv-too-large")}
    let mut lines=BufReader::new(file).lines();
    let Some(Ok(line))=lines.next() else{return fail("no-frames")};
    let Some(header)=csv_fields(line.trim_start_matches('\u{feff}')) else{return fail("unsupported-csv")};
    let find=|key:&str|header.iter().position(|v|v==key);
    let (Some(process),Some(chain))=(find("ProcessID"),find("SwapChainAddress")) else{return fail("unsupported-csv")};
    // Do not substitute CPU FrameTime for OpenGL present timing. The pinned
    // v2.6.1 default schema writes MsBetweenDisplayChange (NA when unavailable);
    // its optional v2 metrics schema may instead contain DisplayedTime.
    // Official v2.6.1 PresentMon/CsvOutput.cpp, WriteCsvHeader and WriteCsvRow.
    let display_field=if find("MsBetweenDisplayChange").is_some(){Some("MsBetweenDisplayChange")}else if find("DisplayedTime").is_some(){Some("DisplayedTime")}else{None};
    let (present,display,gpu)=(find("MsBetweenPresents"),display_field.and_then(find),find("MsGPUBusy").or_else(||find("GPUBusy")));
    let runtime=find("PresentRuntime").or_else(||find("Runtime"));
    if present.is_none()&&display.is_none(){return fail("unsupported-csv")}
    let mut chains:HashMap<String,Chain>=HashMap::new();let mut total=0usize;
    for line in lines{
        let Ok(line)=line else{return fail("invalid-csv")};
        if line.len()>16384{return fail("invalid-csv")}
        let Some(row)=csv_fields(&line) else{return fail("invalid-csv")};
        if row.get(process).and_then(|v|v.parse::<u32>().ok())!=Some(pid){continue}
        let Some(key)=row.get(chain).filter(|s|!s.is_empty()&&s.len()<64) else{continue};
        total+=1;if total>MAX_FRAMES||chains.len()>32{return fail("too-many-frames")}
        let value=|col:Option<usize>|col.and_then(|i|row.get(i)).and_then(|s|s.parse::<f64>().ok()).filter(|v|finite_positive(*v));
        let c=chains.entry(key.clone()).or_default();c.events+=1;
        if let Some(v)=value(present){c.presents.push(v)}
        if let Some(v)=value(display){c.display.push(v)}
        if let Some(v)=value(gpu){c.gpu.push(v)}
        c.other_runtime|=runtime.and_then(|i|row.get(i)).is_some_and(|s|s.eq_ignore_ascii_case("other"));
    }
    let Some(c)=chains.into_values().max_by_key(|c|c.events) else{return fail("no-frames")};
    // Multiple surfaces cannot be summed into game FPS. Require a clear
    // dominant target-process swapchain, otherwise report ambiguity.
    if c.events<MIN_FRAMES||c.events*5<total*4{return fail("ambiguous-swapchain")}
    let presents=if c.presents.len()*10>=c.events*9{frame_stats(&c.presents)}else{None};
    // NA on undisplayed frames is documented; exclude them only from the
    // displayed-duration series, never the present interval series.
    let displayed=frame_stats(&c.display);
    let gpu_busy_ms_mean=if c.gpu.len()*10>=c.events*7&&!c.gpu.is_empty(){
        Some(c.gpu.iter().sum::<f64>()/c.gpu.len() as f64)
    }else{None};
    let reason=(presents.is_none()&&displayed.is_none()).then(||"insufficient-frames".into());
    let display_field=displayed.as_ref().and(display_field.map(str::to_owned));
    FrameMeasurements{presents,displayed,display_field,gpu_busy_ms_mean,runtime_other:c.other_runtime,reason}
}

type OptionValues=std::collections::BTreeMap<String,serde_json::Value>;
fn option_values(text:&str)->OptionValues {
    use serde_json::Value;
    let mut out=OptionValues::new();
    for line in text.lines(){
        let Some((key,value))=line.split_once(':') else{continue};
        let val=value.trim();
        let parsed=match key{
            "renderDistance"|"simulationDistance"=>val.parse::<u32>().ok().filter(|n|(2..=128).contains(n)).map(Value::from),
            "maxFps"=>val.parse::<u32>().ok().filter(|n|*n<=1000).map(Value::from),
            "enableVsync"|"fullscreen"|"fancyGraphics"=>val.parse::<bool>().ok().map(Value::from),
            "graphicsMode"|"graphics"|"particles"|"clouds"|"mipmapLevels"|"guiScale"=>val.parse::<u32>().ok().filter(|n|*n<=16).map(Value::from)
                .or_else(||["fast","fancy","fabulous","off","true","false","all","decreased","minimal"].contains(&val).then(||Value::from(val))),
            _=>None,
        };
        if let Some(v)=parsed{out.insert(key.into(),v);}
    }
    out
}
fn read_options(base:&Path,game_dir:&Path)->Option<OptionValues>{
    let p=game_dir.join("options.txt");
    if storage::local(base,&p).is_err(){return None}
    let mut file=File::open(p).ok()?;if file.metadata().ok()?.len()>512*1024{return None}
    let mut text=String::new();(&mut file).take(512*1024+1).read_to_string(&mut text).ok()?;
    if text.len()>512*1024{return None}
    Some(option_values(&text))
}
#[derive(Clone,Debug,Serialize,Deserialize)]
struct GcStats {
    pause_count:usize,total_pause_ms:f64,max_pause_ms:Option<f64>,
    // Legacy zero values did not establish that the collection log included
    // pauses. Preserve old positive observations, but do not claim zero.
    #[serde(default)] source:Option<String>,
}
#[derive(Clone,Copy,PartialEq,Eq)]
enum GcSource { Summary, ZgcPhases }
impl GcSource {
    fn tag(self)->&'static str{match self{Self::Summary=>"gc",Self::ZgcPhases=>"gc,phases"}}
    fn name(self)->&'static str{match self{Self::Summary=>"hotspot-gc-summary",Self::ZgcPhases=>"hotspot-zgc-phases"}}
}
fn unified_info(line:&str)->Option<(&str,&str)>{
    // HotSpot pads level and tag fields after the first event.
    let mut rest=line.trim_start();let mut previous="";let mut last="";
    while let Some(bracket)=rest.strip_prefix('['){
        let (tag,suffix)=bracket.split_once(']')?;
        previous=last;last=tag.trim();rest=suffix.trim_start();
    }
    (previous=="info").then_some((last,rest))
}
fn gc_payload(line:&str)->Option<(&str,&str)>{
    let (tag,text)=unified_info(line)?;
    let (number,after)=text.strip_prefix("GC(")?.split_once(") ")?;
    number.parse::<u64>().ok()?;
    Some((tag,after))
}
fn gc_source(prefix:&str)->Option<GcSource>{
    // Recognize the actual JVM startup banner, not merely a configured flag.
    prefix.lines().find_map(|line|{
        let (tag,body)=unified_info(line)?;
        if tag!="gc"{return None}
        match body{
            "Using G1"|"Using Parallel"|"Using Serial"=>Some(GcSource::Summary),
            "Using The Z Garbage Collector"=>Some(GcSource::ZgcPhases),
            _=>None,
        }
    })
}
fn explicit_pause(line:&str)->Option<(&str,&str)>{
    let (tag,mut body)=gc_payload(line)?;
    if tag=="gc,phases" {
        // Generational ZGC labels the young/old phase; traditional ZGC
        // does not. Other collectors' phase lines are excluded by source.
        body=body.strip_prefix("Y: ").or_else(||body.strip_prefix("O: ")).unwrap_or(body);
    }else if tag!="gc"{return None}
    body.starts_with("Pause ").then_some((tag,body))
}
fn pause_ms(line:&str)->Option<f64>{
    let (_,body)=explicit_pause(line)?;
    let ms=body.split_whitespace().last()?.strip_suffix("ms")?.parse::<f64>().ok()?;
    (ms.is_finite()&&ms>=0.).then_some(ms)
}
fn phase_evidence(text:&str)->bool{
    text.lines().any(|line|gc_payload(line).is_some_and(|(tag,_)|tag=="gc,phases"))
}
fn summarize_gc(source:GcSource,prior_phases:bool,text:&str)->Option<GcStats>{
    if source==GcSource::ZgcPhases&&!prior_phases&&!phase_evidence(text){return None}
    let mut count=0;let mut total=0.;let mut max:Option<f64>=None;
    for line in text.lines(){
        // Count only explicit finished pauses in the correct source. A
        // concurrent collection summary or a safepoint duration is not a
        // GC pause, and summary+phase logging must never double-count.
        if explicit_pause(line).is_some_and(|(tag,_)|tag==source.tag()){
            let ms=pause_ms(line)?;
            count+=1;total+=ms;max=Some(max.map_or(ms,|old|old.max(ms)));
        }
    }
    if !total.is_finite(){return None}
    Some(GcStats{pause_count:count,total_pause_ms:total,max_pause_ms:max,source:Some(source.name().into())})
}
struct GcReader{path:PathBuf,offset:u64,prefix:Vec<u8>,tail:Vec<u8>,source:GcSource,prior_phases:bool}
impl GcReader{
    fn start(base:&Path,game:&Game)->Option<Self>{
        if !game.config.gc_logging||!game.config.java_major.is_some_and(|n|n>=9){return None}
        let path=game.directory.join("logs").join("pc-gc.log");
        if storage::local(base,&path).is_err(){return None}
        let mut file=File::open(&path).ok()?;let offset=file.metadata().ok()?.len();
        if offset==0||offset>MAX_LOG_BYTES{return None}
        let mut prefix=vec![0;offset.min(256) as usize];file.read_exact(&mut prefix).ok()?;
        let source=gc_source(&String::from_utf8_lossy(&prefix))?;
        let sample_size=if source==GcSource::ZgcPhases{64*1024}else{64};
        let mut sample=vec![0;offset.min(sample_size) as usize];file.seek(SeekFrom::Start(offset-sample.len() as u64)).ok()?;
        file.read_exact(&mut sample).ok()?;
        // Never conclude zero from a partial-write boundary. A ZGC gc-only
        // log has no proof phase logging is active, even if GC/safepoint
        // records happened. Bounded prior evidence allows a genuine zero.
        if sample.last()!=Some(&b'\n'){return None}
        let prior_phases=source==GcSource::ZgcPhases&&phase_evidence(&String::from_utf8_lossy(&sample));
        let tail=sample[sample.len().saturating_sub(64)..].to_vec();
        Some(Self{path,offset,prefix,tail,source,prior_phases})
    }
    fn finish(self,base:&Path)->Option<GcStats>{
        if storage::local(base,&self.path).is_err(){return None}
        let mut file=File::open(&self.path).ok()?;let size=file.metadata().ok()?.len();
        if size<self.offset||size>MAX_LOG_BYTES{return None}
        let mut prefix=vec![0;self.prefix.len()];file.read_exact(&mut prefix).ok()?;
        if prefix!=self.prefix{return None} // truncated/rotated/replaced
        file.seek(SeekFrom::Start(self.offset-self.tail.len() as u64)).ok()?;
        let mut tail=vec![0;self.tail.len()];file.read_exact(&mut tail).ok()?;if tail!=self.tail{return None}
        file.seek(SeekFrom::Start(self.offset)).ok()?;
        let mut text=String::new();(&mut file).take(MAX_LOG_BYTES+1).read_to_string(&mut text).ok()?;
        if text.len() as u64>MAX_LOG_BYTES||(!text.is_empty()&&!text.ends_with('\n')){return None}
        summarize_gc(self.source,self.prior_phases,&text)
    }
}
#[derive(Clone,Serialize,Deserialize,Debug)]
struct Record {
    id:String,instance_id:String,scenario:String,timestamp:u64,status:String,
    requested_secs:u64,elapsed_ms:u64,config:BenchmarkConfig,prepare_spawn_ms:u64,
    tool_state:String,tool_version:Option<String>,frames:FrameMeasurements,
    process:Vec<ProcessSample>,gc:Option<GcStats>,options:Option<OptionValues>,
}
#[derive(Serialize,Deserialize)]
struct History{schema:u32,records:Vec<Record>}
fn history_path(base:&Path)->Result<PathBuf,String>{
    let file=base.join("performance").join("benchmarks-v1.json");storage::local(base,&file)?;Ok(file)
}
fn load_history(base:&Path)->Result<Vec<Record>,String>{
    let path=history_path(base)?;
    let file=match File::open(path){Ok(file)=>file,Err(e) if e.kind()==std::io::ErrorKind::NotFound=>return Ok(vec![]),Err(_)=>return Err("BENCHMARK_HISTORY_UNAVAILABLE".into())};
    if file.metadata().map_or(true,|m|m.len()>MAX_HISTORY_BYTES){return Err("BENCHMARK_HISTORY_INVALID".into())}
    let mut h:History=serde_json::from_reader(file.take(MAX_HISTORY_BYTES+1)).map_err(|_|"BENCHMARK_HISTORY_INVALID".to_owned())?;
    if h.schema!=1||h.records.len()>HISTORY_LIMIT{return Err("BENCHMARK_HISTORY_INVALID".into())}
    // History is not used as authority for PID/process/action. Reject malformed
    // external edits instead of silently substituting fake measurement records.
    for r in &h.records{
        if safe_segment(&r.instance_id).is_err()||r.process.len()>190||r.scenario.len()>480||
            !["completed","cancelled","interrupted"].contains(&r.status.as_str())||
            !(15..=180).contains(&r.requested_secs)||r.frames.presents.as_ref().is_some_and(|f|f.series.len()>96)||
            r.frames.displayed.as_ref().is_some_and(|f|f.series.len()>96){return Err("BENCHMARK_HISTORY_INVALID".into())}
    }
    for record in &mut h.records{
        if record.gc.as_ref().is_some_and(|g|g.pause_count==0&&!matches!(g.source.as_deref(),Some("hotspot-gc-summary"|"hotspot-zgc-phases"))){
            record.gc=None;
        }
    }
    Ok(h.records)
}
fn append_history(base:&Path,record:Record)->Result<(),String>{
    let _guard=activity::lock(base,"benchmark-history",false)?;
    let mut records=load_history(base)?;
    records.retain(|r|r.id!=record.id);records.insert(0,record);
    records.truncate(HISTORY_LIMIT);
    let data=serde_json::to_vec(&History{schema:1,records}).map_err(|_|"BENCHMARK_HISTORY_INVALID".to_owned())?;
    if data.len() as u64>MAX_HISTORY_BYTES{return Err("BENCHMARK_HISTORY_LIMIT".into())}
    storage::atomic(&history_path(base)?,&data).map_err(|_|"BENCHMARK_HISTORY_WRITE".into())
}

// Inspect only a bounded diagnostic from our verified child. Never persist
// CLI stderr (it could include paths), and never infer permissions from an
// exit code alone: PresentMon uses 6 for multiple unrelated failures.
fn trace_failure(code:Option<i32>,stderr:&[u8])->&'static str {
    let bytes=&stderr[..stderr.len().min(16*1024)];
    let phrase="failed to start trace session: access denied";
    let narrow=String::from_utf8_lossy(bytes).to_ascii_lowercase();
    let wide=String::from_utf16_lossy(&bytes.chunks_exact(2)
        .map(|pair|u16::from_le_bytes([pair[0],pair[1]])).collect::<Vec<_>>()).to_ascii_lowercase();
    if code==Some(6)&&(narrow.contains(phrase)||wide.contains(phrase)){"etw-access-denied"}
    else{"trace-failed"}
}
struct CaptureTool { child:Child, csv:PathBuf, diagnostic:PathBuf, directory:tempfile::TempDir, session:String }
impl CaptureTool {
    fn failure(&self,code:Option<i32>)->&'static str {
        let mut bytes=Vec::new();
        if let Ok(file)=File::open(&self.diagnostic){let _=file.take(16*1024).read_to_end(&mut bytes);}
        trace_failure(code,&bytes)
    }
}
fn verified_tool_command(dir:&Path)->Command{
    let mut cmd=Command::new(dir.join(PM_NAME));cmd.current_dir(dir).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    // Avoid inheriting launcher/Java environment variables, PATH or secrets.
    cmd.env_clear();
    for key in ["SystemRoot","WINDIR","TEMP","TMP"]{if let Some(value)=std::env::var_os(key){cmd.env(key,value);}}
    #[cfg(windows)] {use std::os::windows::process::CommandExt;cmd.creation_flags(0x08000000);}
    cmd
}
impl Drop for CaptureTool {
    fn drop(&mut self){
        if self.child.try_wait().ok().flatten().is_some(){return}
        // PresentMon documents --terminate_existing_session. Use it only
        // with our unique known session, not the default or another trace.
        if let Ok(mut stop)=verified_tool_command(self.directory.path()).args(["--session_name",&self.session,"--terminate_existing_session","--no_console_stats"]).spawn(){
            let clock=Instant::now();
            while clock.elapsed()<Duration::from_millis(900){
                if stop.try_wait().ok().flatten().is_some(){break}
                std::thread::sleep(Duration::from_millis(40));
            }
            if stop.try_wait().ok().flatten().is_none(){let _=stop.kill();let _=stop.wait();}
        }
        let clock=Instant::now();
        while clock.elapsed()<Duration::from_millis(900){
            if self.child.try_wait().ok().flatten().is_some(){return}
            std::thread::sleep(Duration::from_millis(40));
        }
        // Last resort: kill only our own verified console child. Never game.
        let _=self.child.kill();let _=self.child.wait();
    }
}
fn spawn_tool(bytes:&[u8],pid:u32,secs:u64,session:&str)->Option<CaptureTool>{
    // Place the *verified bytes* in a new private working directory, not an
    // arbitrary path supplied by renderer. No shell, PATH execution or admin.
    let dir=tempfile::Builder::new().prefix("pc-presentmon-").tempdir().ok()?;
    let exe=dir.path().join(PM_NAME);let csv=dir.path().join("frames.csv");
    fs::write(&exe,bytes).ok()?;
    let diagnostic=dir.path().join("diagnostic.txt");
    let mut cmd=verified_tool_command(dir.path());
    // v2.6.1 ParseCommandLine defaults mTryToElevate=false. Do not pass
    // --restart_as_admin for capture or session cleanup.
    cmd.stderr(Stdio::from(File::create(&diagnostic).ok()?));
    cmd.args(["--process_id",&pid.to_string(),"--timed",&secs.to_string(),"--terminate_after_timed",
            "--terminate_on_proc_exit","--session_name",session,"--no_console_stats","--no_track_input","--output_file"])
        .arg(&csv);
    let child=cmd.spawn().ok()?;
    Some(CaptureTool{child,csv,diagnostic,directory:dir,session:session.into()})
}
fn tracked_game(id:&str,game:&Game)->bool{
    registry().lock().ok().is_some_and(|r|r.games.get(id).is_some_and(|g|g.operation==game.operation&&g.pid==game.pid&&g.stamp==game.stamp))
}
fn still_alive(probe:&ProcessProbe,game:&Game)->bool{probe.times().is_some_and(|(stamp,_)|Some(stamp)==game.stamp)}
fn run_capture(base:&Path, id:String, instance_id:String, game:Game, duration:u64, scenario:String,
    cancelled:Arc<AtomicU8>,tool_status:ToolStatus,tool_bytes:Option<Vec<u8>>)->Record {
    let created=timestamp();let mut state=tool_status.state;
    let mut row=Record{id:id.clone(),instance_id:instance_id.clone(),scenario,timestamp:created,status:"interrupted".into(),
        requested_secs:duration,elapsed_ms:0,config:game.config.clone(),prepare_spawn_ms:game.prepare_spawn_ms,
        tool_state:state.clone(),tool_version:tool_status.version,frames:FrameMeasurements::default(),
        process:vec![],gc:None,options:None};
    let Some(probe)=ProcessProbe::open(game.pid) else{row.frames.reason=Some("process-unavailable".into());return row};
    if !still_alive(&probe,&game)||!tracked_game(&instance_id,&game){row.frames.reason=Some("process-unavailable".into());return row}
    // Three seconds to manually return to the same scene. Do not sample the
    // launcher settings UI or foreground-switch the game on the user's behalf.
    let wait=Instant::now();
    while wait.elapsed()<Duration::from_secs(PREP_SECONDS){
        if cancelled.load(Ordering::Relaxed)!=0||!still_alive(&probe,&game)||!tracked_game(&instance_id,&game){
            row.status=if cancelled.load(Ordering::Relaxed)==1{"cancelled"}else{"interrupted"}.into();
            row.frames.reason=Some("not-completed".into());return row
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    row.options=read_options(base,&game.directory);
    let gc_reader=GcReader::start(base,&game);
    let mut child=tool_bytes.as_deref().and_then(|bytes|spawn_tool(bytes,game.pid,duration,&format!("PC-{}",id)));
    if tool_bytes.is_some()&&child.is_none(){state="start-failed".into()}
    drop(tool_bytes);
    let clock=Instant::now();let mut previous=None;
    let mut next_sample=Duration::ZERO;let mut completed=false;
    while clock.elapsed()<Duration::from_secs(duration){
        if cancelled.load(Ordering::Relaxed)!=0||!tracked_game(&instance_id,&game){break}
        let Some((stamp,ticks))=probe.times() else{break};
        if Some(stamp)!=game.stamp{break}
        let elapsed=clock.elapsed();
        if elapsed>=next_sample{
            let cpu_cores=previous.and_then(|(prior,at):(u64,Duration)|{
                let wall=elapsed.checked_sub(at)?.as_secs_f64();let used=ticks.checked_sub(prior)? as f64/10_000_000.;
                let n=used/wall;(wall>0.0&&n.is_finite()&&n>=0.).then_some(n)
            });
            previous=Some((ticks,elapsed));
            let (working_set_bytes,private_bytes)=probe.memory();
            row.process.push(ProcessSample{at_ms:elapsed.as_millis() as u64,cpu_cores,working_set_bytes,private_bytes});
            next_sample=elapsed+Duration::from_secs(1);
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    row.elapsed_ms=clock.elapsed().as_millis() as u64;
    let cancel=cancelled.load(Ordering::Relaxed);
    if cancel==0&&row.elapsed_ms>=duration*1000&&still_alive(&probe,&game)&&tracked_game(&instance_id,&game){completed=true;}
    row.status=if cancel==1{"cancelled"}else if completed{"completed"}else{"interrupted"}.into();
    row.gc=if completed{gc_reader.and_then(|r|r.finish(base))}else{None};
    if !completed {
        drop(child.take());row.frames.reason=Some("not-completed".into());row.tool_state=state;return row
    }
    if let Some(mut tool)=child {
        // --timed --terminate_after_timed owns the session. A nonzero exit,
        // access denial, timeout, empty/ambiguous CSV are unavailable metrics.
        let began=Instant::now();let mut ok=false;let mut exit_code=None;
        while began.elapsed()<Duration::from_secs(6)&&cancelled.load(Ordering::Relaxed)==0{
            match tool.child.try_wait(){
                Ok(Some(status))=>{ok=status.success();exit_code=status.code();break}
                Ok(None)=>std::thread::sleep(Duration::from_millis(100)),
                Err(_)=>break,
            }
        }
        if ok {row.frames=parse_frame_csv(&tool.csv,game.pid);state=if row.frames.reason.is_none(){"captured"}else{"no-reliable-frames"}.into();}
        else{
            let reason=tool.failure(exit_code);
            state=if reason=="etw-access-denied"{"permission-unavailable"}else{"capture-unavailable"}.into();
            // The complete process-only samples remain valid even if ETW refused access.
            row.frames.reason=Some(reason.into());
        }
    }else{row.frames.reason=Some(state.clone());}
    if cancelled.load(Ordering::Relaxed)==1{row.status="cancelled".into();row.frames=FrameMeasurements{reason:Some("not-completed".into()),..FrameMeasurements::default()};row.gc=None;}
    row.tool_state=state;row
}

#[derive(Serialize)]
pub(crate) struct BenchmarkStatus {
    running:bool,can_capture:bool,pid:Option<u32>,prepare_spawn_ms:Option<u64>,active:Option<CaptureView>,
    records:Vec<Record>,history_error:Option<String>,last_error:Option<String>,
}
#[tauri::command]
pub(crate) async fn benchmark_status(state:State<'_,AppState>,instance_id:String,include_history:Option<bool>)->Result<BenchmarkStatus,String>{
    let id=safe_segment(&instance_id)?;let base=state.base_dir.clone();
    let (game,spawn,active,last_error)={
        let r=registry().lock().map_err(|_|"BENCHMARK_UNAVAILABLE")?;
        (r.games.get(&id).cloned(),r.last_spawn.iter().find(|(k,_)|k==&id).map(|(_,n)|*n),r.active.as_ref().map(Active::view),r.last_error.clone())
    };
    tokio::task::spawn_blocking(move||{
        let can_capture=game.as_ref().is_some_and(|g|ProcessProbe::open(g.pid).is_some_and(|p|still_alive(&p,g)));
        let (records,history_error)=if include_history.unwrap_or(true) {match load_history(&base){
            Ok(mut all)=>{all.retain(|r|r.instance_id==id);(all,None)},Err(e)=>(vec![],Some(e))
        }}else{(vec![],None)};
        Ok(BenchmarkStatus{running:game.is_some(),can_capture,pid:game.as_ref().map(|g|g.pid),prepare_spawn_ms:spawn,active,records,history_error,last_error})
    }).await.map_err(|_|"BENCHMARK_UNAVAILABLE".to_owned())?
}
#[tauri::command]
pub(crate) async fn benchmark_tool_check(state:State<'_,AppState>,tool_path:Option<String>)->Result<ToolStatus,String>{
    let base=state.base_dir.clone();
    tokio::task::spawn_blocking(move||check_tool(&base,tool_path.as_deref()).0).await.map_err(|_|"BENCHMARK_UNAVAILABLE".to_owned())
}
#[tauri::command]
pub(crate) async fn benchmark_start(state:State<'_,AppState>,instance_id:String,duration_secs:u64,tool_path:Option<String>,scenario:String)->Result<CaptureView,String>{
    if state.root_unavailable{return Err("ROOT_UNAVAILABLE".into())}
    let instance_id=safe_segment(&instance_id)?;
    if !(15..=180).contains(&duration_secs){return Err("BENCHMARK_DURATION".into())}
    let base=state.base_dir.clone();let game={
        let r=registry().lock().map_err(|_|"BENCHMARK_UNAVAILABLE")?;
        if r.active.is_some()||r.install.is_some(){return Err("BENCHMARK_BUSY".into())}
        r.games.get(&instance_id).cloned().ok_or("BENCHMARK_GAME_NOT_RUNNING")?
    };
    let base2=base.clone();let explicit=tool_path.as_ref().is_some_and(|s|!s.trim().is_empty());
    let (tool_status,bytes)=tokio::task::spawn_blocking(move||check_tool(&base2,tool_path.as_deref())).await.map_err(|_|"BENCHMARK_UNAVAILABLE")?;
    if explicit&&bytes.is_none(){return Err("BENCHMARK_TOOL_UNVERIFIED".into())}
    static SEQ:AtomicU64=AtomicU64::new(0);
    let id=format!("{:x}-{:x}-{:x}",timestamp(),game.pid,SEQ.fetch_add(1,Ordering::Relaxed));let cancel=Arc::new(AtomicU8::new(0));
    let active=Active{id:id.clone(),instance_id:instance_id.clone(),operation:game.operation.clone(),requested_secs:duration_secs,
        started_at:timestamp(),clock:Instant::now(),cancel:cancel.clone()};
    let view=active.view();
    {
        let mut r=registry().lock().map_err(|_|"BENCHMARK_UNAVAILABLE")?;
        if r.active.is_some()||r.install.is_some(){return Err("BENCHMARK_BUSY".into())}
        if game.stamp.is_none()||!r.games.get(&instance_id).is_some_and(|g|g.operation==game.operation&&g.stamp==game.stamp){
            return Err("BENCHMARK_PROCESS_UNAVAILABLE".into())
        }
        r.last_error=None;r.active=Some(active);
    }
    let scenario=safe_label(&scenario,120);
    tokio::task::spawn_blocking(move||{
        let record=run_capture(&base,id.clone(),instance_id,game,duration_secs,scenario,cancel,tool_status,bytes);
        let error=append_history(&base,record).err();
        if let Ok(mut r)=registry().lock(){
            if r.active.as_ref().is_some_and(|a|a.id==id){r.active=None;r.last_error=error;}
        }
    });
    Ok(view)
}
#[tauri::command]
pub(crate) fn benchmark_cancel(capture_id:String)->Result<bool,String>{
    let r=registry().lock().map_err(|_|"BENCHMARK_UNAVAILABLE")?;
    let Some(active)=r.active.as_ref().filter(|a|a.id==capture_id) else{return Ok(false)};
    active.cancel.store(1,Ordering::Relaxed);Ok(true)
}
#[derive(Serialize)]
pub(crate) struct DiagnosticData {options:Option<OptionValues>,running:bool,config:Option<BenchmarkConfig>,latest:Option<Record>,prepare_spawn_ms:Option<u64>}
#[tauri::command]
pub(crate) async fn benchmark_diagnostics(state:State<'_,AppState>,instance_id:String)->Result<DiagnosticData,String>{
    let id=safe_segment(&instance_id)?;let base=state.base_dir.clone();
    let (game,spawn)={
        let r=registry().lock().map_err(|_|"BENCHMARK_UNAVAILABLE")?;
        (r.games.get(&id).cloned(),r.last_spawn.iter().find(|(k,_)|k==&id).map(|(_,n)|*n))
    };
    tokio::task::spawn_blocking(move||{
        let options=read_options(&base,&base.join("instances").join(&id));
        let latest=load_history(&base)?.into_iter().find(|r|r.instance_id==id&&r.status=="completed");
        Ok(DiagnosticData{options,running:game.is_some(),config:game.map(|g|g.config),latest,prepare_spawn_ms:spawn})
    }).await.map_err(|_|"BENCHMARK_UNAVAILABLE".to_owned())?
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]fn frame_math_and_independent_sources(){
        let mut values=vec![10.;1000];values[999]=100.;
        let f=frame_stats(&values).unwrap();
        assert_eq!(f.low_01_fps,Some(10.));
        assert!((f.low_1_fps.unwrap()-10000./190.).abs()<1e-8);
        assert!(f.p99_ms==10.&&f.max_ms==100.);
        assert!(frame_stats(&[10.;50]).unwrap().low_1_fps.is_none());
        assert!(frame_stats(&[0.;50]).is_none());
        let file=tempfile::NamedTempFile::new().unwrap();
        let mut csv="Application,ProcessID,SwapChainAddress,PresentRuntime,MsBetweenPresents,DisplayedTime,MsGPUBusy\n".to_owned();
        for n in 0..100 {csv+=&format!("javaw.exe,42,abc,Other,10,{},4\n",if n%4==0{"NA"}else{"16"});}
        for _ in 0..100{csv+="unrelated.exe,999,zzz,DXGI,1,1,1\n"}
        fs::write(file.path(),csv).unwrap();
        let m=parse_frame_csv(file.path(),42);assert!(m.runtime_other);assert_eq!(m.presents.unwrap().average_fps,100.);assert_eq!(m.displayed.unwrap().average_fps,62.5);
        assert_eq!(m.gpu_busy_ms_mean,Some(4.));
        assert!(parse_frame_csv(file.path(),123).presents.is_none());
    }
    #[test]fn trace_failure_identifies_only_explicit_permission_denial(){
        let text="error: failed to start trace session: access denied.";
        assert_eq!(trace_failure(Some(6),text.as_bytes()),"etw-access-denied");
        let wide=text.encode_utf16().flat_map(|u|u.to_le_bytes()).collect::<Vec<_>>();
        assert_eq!(trace_failure(Some(6),&wide),"etw-access-denied");
        assert_eq!(trace_failure(Some(6),b"error: failed to start trace session: invalid parameter"),"trace-failed");
        assert_eq!(trace_failure(None,text.as_bytes()),"trace-failed");
        assert_eq!(trace_failure(Some(1),text.as_bytes()),"trace-failed");
    }
    #[test]fn default_console_display_change_is_not_cpu_frametime(){
        let file=tempfile::NamedTempFile::new().unwrap();
        let mut csv="ProcessID,SwapChainAddress,PresentRuntime,MsBetweenPresents,MsBetweenDisplayChange,MsBetweenAppStart,MsGPUBusy\n".to_owned();
        for n in 0..100 {csv+=&format!("42,abc,Other,10,{},1,4\n",if n%4==0{"NA"}else{"16"});}
        fs::write(file.path(),csv).unwrap();let m=parse_frame_csv(file.path(),42);
        assert_eq!(m.presents.unwrap().average_fps,100.0);
        let displayed=m.displayed.unwrap();assert_eq!(displayed.frames,75);assert_eq!(displayed.average_fps,62.5);
        assert_eq!(m.display_field.as_deref(),Some("MsBetweenDisplayChange"));
    }
    #[test]fn ambiguous_swapchain_and_only_cpu_metrics_unavailable(){
        let file=tempfile::NamedTempFile::new().unwrap();let mut csv="ProcessID,SwapChainAddress,MsBetweenPresents,DisplayedTime\n".to_owned();
        for n in 0..100 {csv+=&format!("42,{},10,10\n",n%2);}
        fs::write(file.path(),csv).unwrap();
        assert_eq!(parse_frame_csv(file.path(),42).reason.as_deref(),Some("ambiguous-swapchain"));
        fs::write(file.path(),"ProcessID,SwapChainAddress,FrameTime\n42,a,1\n").unwrap();
        assert_eq!(parse_frame_csv(file.path(),42).reason.as_deref(),Some("unsupported-csv"));
    }
    #[test]fn only_whitelisted_diagnostics_and_real_gc_pauses(){
        let options=option_values("renderDistance:16\nmaxFps:144\nenableVsync:true\nlastServer:private.invalid\nresourcePacks:[\"secret\"]\nsimulationDistance:bad");
        assert_eq!(options.len(),3);assert_eq!(options["maxFps"],144);assert!(!options.contains_key("lastServer"));
        assert_eq!(pause_ms("[0.032s][info][gc] GC(7) Pause Young (Normal) 100M->20M(200M) 6.123ms"),Some(6.123));
        assert_eq!(pause_ms("[0.032s][info][gc       ] GC(7) Pause Young 6.123ms"),Some(6.123));
        assert_eq!(pause_ms("[0.032s][info][gc,start] GC(7) Pause Young 6.123ms"),None);
        assert_eq!(pause_ms("[0.032s][info][gc] GC(7) Concurrent Mark 99.0ms"),None);
    }
    #[test]fn gc_source_coverage_and_real_phase_format(){
        // Sanitized actual Java25 syntax: padded tags, distinct G1 final
        // events, ZGC concurrent collection and young/old explicit phases.
        let g1="[0.013s][info ][gc] Using G1\n";
        let z="[0.014s][info][gc       ] Using The Z Garbage Collector\n";
        assert!(gc_source(g1)==Some(GcSource::Summary));
        assert!(gc_source(z)==Some(GcSource::ZgcPhases));
        assert!(gc_source("[0.015s][info][gc] Using other collector").is_none());
        let g1_events="[0.032s][info][gc,start] GC(7) Pause Young 1.0ms\n[0.038s][info][gc       ] GC(7) Pause Young (Normal) 100M->20M(200M) 6.123ms\n[0.041s][info][gc,phases] GC(7) Pause Other 90.0ms\n";
        let measured=summarize_gc(GcSource::Summary,false,g1_events).unwrap();
        assert_eq!(measured.pause_count,1);assert_eq!(measured.max_pause_ms,Some(6.123));
        assert_eq!(summarize_gc(GcSource::Summary,false,"").unwrap().pause_count,0);
        let nonphase="[0.2s][info][gc       ] GC(0) Major Collection (Warmup) 82M(2%)->70M(2%) 0.049s\n[0.3s][info][safepoint] Safepoint \"ZMarkStartYoungAndOld\", Total: 98765 ns\n";
        assert!(summarize_gc(GcSource::ZgcPhases,false,nonphase).is_none());
        let zgc_events="[0.270s][info][gc,phases] GC(0) Y: Pause Mark Start 0.008ms\n[0.290s][info][gc,phases] GC(0) Y: Concurrent Mark 99.0ms\n[0.292s][info][gc,phases] GC(0) Y: Pause Mark End 0.010ms\n[0.302s][info][gc,phases] GC(0) Y: Pause Relocate Start 0.006ms\n[0.310s][info][gc,phases] GC(0) O: Pause Mark End 0.012ms\n";
        let phases=summarize_gc(GcSource::ZgcPhases,false,&format!("{zgc_events}{nonphase}")).unwrap();
        assert_eq!(phases.pause_count,4);assert_eq!(phases.max_pause_ms,Some(0.012));
        assert!((phases.total_pause_ms-0.036).abs()<1e-10);
        assert!(summarize_gc(GcSource::ZgcPhases,false,"").is_none());
        assert_eq!(summarize_gc(GcSource::ZgcPhases,true,"").unwrap().pause_count,0);
        assert!(summarize_gc(GcSource::ZgcPhases,true,"[1s][info][gc,phases] GC(1) Pause Mark End malformed").is_none());
    }
    #[cfg(windows)]
    #[test]fn actual_owned_process_sample_cancel_and_history(){
        // This is the test binary's own PID, not a game or external program.
        // Native sampler must capture only registered process identity; cancel
        // does not terminate the process being observed.
        let temp=tempfile::tempdir().unwrap();
        let base=temp.path();let game_dir=base.join("instances").join("fixture");
        fs::create_dir_all(&game_dir).unwrap();
        let options=game_dir.join("options.txt");fs::write(&options,b"renderDistance:16\nmaxFps:144\n").unwrap();
        register_instance("fixture","synthetic-test",std::process::id(),&game_dir,321,BenchmarkConfig{version:"fixture".into(),..BenchmarkConfig::default()});
        let game=registry().lock().unwrap().games.get("fixture").unwrap().clone();assert!(game.stamp.is_some());
        let cancel=Arc::new(AtomicU8::new(0));let signal=cancel.clone();
        let cancel_thread=std::thread::spawn(move||{std::thread::sleep(Duration::from_millis(4250));signal.store(1,Ordering::Relaxed);});
        let row=run_capture(base,"fixture-capture".into(),"fixture".into(),game,15,"controlled fixture".into(),cancel,tool_status("not-found"),None);
        cancel_thread.join().unwrap();unregister_instance("fixture","synthetic-test");
        assert_eq!(row.status,"cancelled");assert!(row.process.len()>=2);
        assert!(row.process.iter().any(|s|s.working_set_bytes.is_some_and(|n|n>0)));
        assert!(row.process.iter().any(|s|s.cpu_cores.is_some()));
        assert!(row.frames.presents.is_none());assert!(row.frames.displayed.is_none());
        assert_eq!(fs::read(&options).unwrap(),b"renderDistance:16\nmaxFps:144\n");
        append_history(base,row).unwrap();let saved=load_history(base).unwrap();assert_eq!(saved.len(),1);assert_eq!(saved[0].status,"cancelled");
    }

    #[test]
    fn only_official_https_release_hosts(){
        for url in [
            PM_ASSET,"https://release-assets.githubusercontent.com/github-production-release-asset/a?signature=fixture",
            "https://objects.githubusercontent.com/asset"
        ]{assert!(release_url(&reqwest::Url::parse(url).unwrap()));}
        for url in [
            "http://github.com/x","https://github.com.evil.invalid/x","https://github.com:444/x","https://user@github.com/x",
            "https://127.0.0.1/x","https://evil.invalid/x"
        ]{assert!(!release_url(&reqwest::Url::parse(url).unwrap()));}
    }
    #[test]
    fn verified_local_publish_is_atomic_idempotent_and_non_destructive(){
        // Synthetic non-executable MZ-shaped bytes only, never executed or
        // installed outside this isolated temp directory.
        let temp=tempfile::tempdir().unwrap();let base=temp.path();
        let blob=b"MZ-fixture-not-a-binary";let digest=hex::encode(Sha256::digest(blob));
        let target=local_install_target(base).unwrap();
        assert_eq!(publish_asset(base,blob,&digest,||false).unwrap_err(),"PRESENTMON_CANCELLED");
        assert!(!target.exists());
        assert_eq!(fs::read_dir(target.parent().unwrap()).unwrap().count(),0);
        assert!(publish_asset(base,blob,"wrong",||true).is_err());assert!(!target.exists());
        publish_asset(base,blob,&digest,||true).unwrap();assert_eq!(checked_asset(&target,&digest).unwrap(),blob);
        publish_asset(base,blob,&digest,||true).unwrap();assert_eq!(fs::read(&target).unwrap(),blob);
        let another=b"MZ-other-fixture";let hash=hex::encode(Sha256::digest(another));
        assert_eq!(publish_asset(base,another,&hash,||true).unwrap_err(),"PRESENTMON_TARGET_OCCUPIED");
        assert_eq!(fs::read(&target).unwrap(),blob);
    }
    async fn fixture_http(body:Vec<u8>,declared:usize,hold:bool)->(reqwest::Url,tokio::task::JoinHandle<()>){
        use tokio::io::{AsyncReadExt,AsyncWriteExt};
        let listener=tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let endpoint=reqwest::Url::parse(&format!("http://{}/fixture",listener.local_addr().unwrap())).unwrap();
        let task=tokio::spawn(async move{
            let (mut socket,_)=listener.accept().await.unwrap();
            let mut request=[0;4096];let _=socket.read(&mut request).await;
            let response=format!("HTTP/1.1 200 OK\r\nContent-Length: {declared}\r\nConnection: close\r\n\r\n");
            let _=socket.write_all(response.as_bytes()).await;
            if hold{let _=socket.write_all(&body[..2]).await;tokio::time::sleep(Duration::from_secs(3)).await;let _=socket.write_all(&body[2..]).await;}
            else{let _=socket.write_all(&body).await;}
        });
        (endpoint,task)
    }
    #[tokio::test]
    async fn loopback_download_checks_integrity_size_and_interrupts_pending_io(){
        // No release or real binary is fetched by this test; the production
        // wrapper fixes HTTPS official URL + SHA256. Inner streaming transport
        // is exercised over a disposable loopback HTTP server.
        let blob=b"MZ-local-fixture".to_vec();let digest=hex::encode(Sha256::digest(&blob));
        let client=reqwest::Client::builder().no_proxy().timeout(Duration::from_secs(4)).build().unwrap();
        let (_tx,mut rx)=tokio::sync::watch::channel(false);let progress=InstallCounters::default();
        let (url,server)=fixture_http(blob.clone(),blob.len(),false).await;
        assert_eq!(download_asset(&client,url,&digest,&progress,&mut rx).await.unwrap(),blob);server.await.unwrap();
        assert_eq!(progress.received.load(Ordering::Acquire),blob.len() as u64);
        assert_eq!(progress.phase.load(Ordering::Acquire),INSTALL_VERIFYING);
        let (url,server)=fixture_http(blob.clone(),blob.len(),false).await;
        assert_eq!(download_asset(&client,url,"incorrect",&InstallCounters::default(),&mut rx).await.unwrap_err(),"PRESENTMON_CHECKSUM");
        server.await.unwrap();
        let (url,server)=fixture_http(blob.clone(),PM_MAX_BYTES as usize+1,false).await;
        assert_eq!(download_asset(&client,url,&digest,&InstallCounters::default(),&mut rx).await.unwrap_err(),"PRESENTMON_SIZE");server.await.unwrap();
        let (url,server)=fixture_http(blob.clone(),blob.len(),true).await;
        let (tx,mut rx)=tokio::sync::watch::channel(false);let progress=InstallCounters::default();
        let timer=tokio::spawn(async move{tokio::time::sleep(Duration::from_millis(100)).await;tx.send(true).unwrap();});
        let start=Instant::now();
        assert_eq!(download_asset(&client,url,&digest,&progress,&mut rx).await.unwrap_err(),"PRESENTMON_CANCELLED");
        assert!(start.elapsed()<Duration::from_secs(2));server.abort();timer.await.unwrap();
    }
    #[test]fn unverified_binary_is_not_executed(){
        let dir=tempfile::tempdir().unwrap();let file=dir.path().join(PM_NAME);
        fs::write(&file,b"MZnot-an-official-binary").unwrap();
        assert!(binary_bytes(&file).is_none());
    }
}
