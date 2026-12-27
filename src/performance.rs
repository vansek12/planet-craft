//! One policy for read-only preview and the actual launch. No shell, graphics
//! changes, hidden system tweaks, universal flags or fabricated FPS claims.
use crate::{java::{self,RuntimeInfo},versions::JavaRequirement,runner::LaunchOptions};
use anyhow::{bail,Context,Result};
use serde::{Deserialize,Serialize};
use std::path::Path;
#[derive(Debug,Clone,Deserialize,Serialize)]
#[serde(default)]
pub struct PerformanceOptions{
    pub profile:String,pub java_mode:String,pub java_distribution:String,pub java_major:Option<u32>,
    pub memory_mode:String,pub xms_mb:Option<u32>,pub gc:String,pub gc_logging:bool,
}
impl Default for PerformanceOptions{fn default()->Self{Self{profile:"standard".into(),java_mode:"auto".into(),java_distribution:"auto".into(),java_major:None,memory_mode:"manual".into(),xms_mb:None,gc:"standard".into(),gc_logging:false}}}
pub fn options(opts:&LaunchOptions,java_path:&str)->Result<PerformanceOptions>{
    let mut p=opts.performance.clone().unwrap_or_default();
    if opts.performance.is_none()&&!java_path.trim().is_empty(){p.java_mode="manual".into();}
    anyhow::ensure!(["standard","balanced","frame-stability","economy","custom"].contains(&p.profile.as_str()),"PERF_PROFILE_INVALID");
    anyhow::ensure!(["auto","manual"].contains(&p.java_mode.as_str()),"JAVA_MODE_INVALID");
    anyhow::ensure!(["auto","mojang","system","microsoft","temurin","zulu","corretto","graalvm"].contains(&p.java_distribution.as_str()),"JAVA_DISTRIBUTION_INVALID");
    anyhow::ensure!(["auto","recommended","manual"].contains(&p.memory_mode.as_str()),"PERF_MEMORY_MODE_INVALID");
    anyhow::ensure!(["auto","standard","g1","zgc","genzgc","shenandoah","parallel","manual"].contains(&p.gc.as_str()),"PERF_GC_INVALID");
    if let Some(m)=p.java_major{anyhow::ensure!((5..=100).contains(&m),"JAVA_MAJOR_INVALID");}
    Ok(p)
}
#[derive(Debug,Clone,Serialize,Deserialize)]
pub struct MemoryPlan{pub xms_mb:u32,pub xmx_mb:u32,pub recommended_xmx_mb:u32,pub ram_total_mb:Option<u64>,pub ram_available_mb:Option<u64>,pub reasons:Vec<String>,pub warnings:Vec<String>}
#[derive(Debug,Clone,Serialize,Deserialize)]
pub struct EffectivePerformance{pub java_path:String,pub java_major:u32,pub java_version:String,pub java_distribution:String,pub gc:String,pub memory:MemoryPlan,pub jvm_args:Vec<String>,pub gc_logging:bool,pub warnings:Vec<String>,pub reasons:Vec<String>,pub working:bool}
#[derive(Debug,Clone)]
pub struct JvmPlan{pub generated:Vec<String>,pub manual:Vec<String>,pub gc_flags:Vec<String>,pub selected_gc:String,pub memory:MemoryPlan,pub gc_logging:bool,pub warnings:Vec<String>,pub reasons:Vec<String>}
#[derive(Debug,Serialize)]
pub struct PerformancePreview{pub requirement:JavaRequirement,pub runtime:Option<RuntimeInfo>,pub runtime_pending:bool,pub supported_gc:Vec<String>,pub selected_gc:String,pub memory:MemoryPlan,pub jvm_args:Vec<String>,pub warnings:Vec<String>,pub reasons:Vec<String>,pub errors:Vec<String>}
fn is_modded(req:&JavaRequirement)->bool{!matches!(req.loader.as_str(),"vanilla"|"optifine")}
fn mc_zgc(req:&JavaRequirement)->bool{req.major>=25&&req.game_version.split('.').next().and_then(|v|v.parse::<u32>().ok()).is_some_and(|v|v>=26)}
fn round256(v:u64)->u32{((v/256)*256).clamp(512,65536) as u32}
pub fn memory_plan(req:&JavaRequirement,p:&PerformanceOptions,fallback:u32,manual_xms:Option<u32>,manual_xmx:Option<u32>,ram:(Option<u64>,Option<u64>))->Result<MemoryPlan>{
    let (total,available)=ram;let mut reasons=vec!["official-version-baseline".into(),"reserve-os-native-jvm-headroom".into()];let mut warnings=Vec::new();
    let baseline=if mc_zgc(req){4096}else if is_modded(req){3072}else{2048};
    if is_modded(req){reasons.push("loader-headroom-not-mod-count".into())}
    let total_cap=total.map(|n|n/2).unwrap_or(4096);
    // Reserve room for the VM native allocation, graphics/shared memory, OS
    // and launcher. Available memory already excludes working OS allocations.
    let native_reserve=if p.gc=="zgc"||p.gc=="genzgc"{1536}else{1024};
    let available_cap=available.map(|n|n.saturating_sub(native_reserve+512)).unwrap_or(total_cap);
    let safe=total_cap.min(available_cap).max(512);
    if total.is_none()||available.is_none(){warnings.push("ram-telemetry-unavailable".into());}
    let recommend=round256((baseline as u64).min(safe));
    if recommend<baseline{warnings.push("memory-headroom-limited".into());}
    let configured=if p.memory_mode=="manual"{fallback.clamp(512,65536)}else{recommend};
    let xmx=manual_xmx.unwrap_or(configured);if manual_xmx.is_some(){reasons.push("manual-xmx-kept".into())}
    anyhow::ensure!(xmx>=128&&xmx<=65536,"PERF_XMX_RANGE");
    if let (Some(a),Some(b))=(manual_xms,p.xms_mb){anyhow::ensure!(a==b,"PERF_XMS_CONFLICT");}
    let xms=manual_xms.or(p.xms_mb).unwrap_or_else(||(xmx/4).clamp(128,1024).min(xmx));
    anyhow::ensure!(xms>=16&&xms<=xmx,"PERF_XMS_EXCEEDS_XMX");
    if xmx<baseline{warnings.push("memory-below-game-baseline".into())}
    if xmx as u64>safe{warnings.push("memory-exceeds-current-headroom".into())}
    if xms==xmx{warnings.push("manual-fixed-heap".into())}
    Ok(MemoryPlan{xms_mb:xms,xmx_mb:xmx,recommended_xmx_mb:recommend,ram_total_mb:total,ram_available_mb:available,reasons,warnings})
}
// A direct argv parser (not a shell). Preserve quoted Windows paths, do not
// split within quotes, reject incomplete fields instead of stripping them.
pub fn tokenize(s:&str)->Result<Vec<String>>{
    anyhow::ensure!(s.len()<=32768&&!s.contains('\0'),"PERF_ARGUMENTS_LIMIT");let mut out=Vec::new();let mut token=String::new();let mut quote=None;let mut chars=s.chars().peekable();
    while let Some(c)=chars.next(){if let Some(q)=quote{if c==q{quote=None}else if c=='\\'&&chars.peek()==Some(&q){token.push(chars.next().unwrap());}else{token.push(c)}}else if c=='\''||c=='"'{quote=Some(c)}else if c.is_whitespace(){if !token.is_empty(){out.push(std::mem::take(&mut token));}}else{token.push(c)}}
    anyhow::ensure!(quote.is_none(),"PERF_ARGUMENT_QUOTE");if !token.is_empty(){out.push(token)}anyhow::ensure!(out.len()<=256,"PERF_ARGUMENTS_LIMIT");
    // JVM classpath/main-class dispatch is owned by the launcher metadata.
    let mut expects_value=false;
    for arg in &out{let lower=arg.to_ascii_lowercase();anyhow::ensure!(!arg.starts_with('@')&&!matches!(lower.as_str(),"-cp"|"-classpath"|"--class-path"|"-jar"|"-m"|"--module"|"--"|"-version"|"--version"|"-help"|"--help"|"--source")&&!lower.starts_with("--class-path=")&&!lower.starts_with("--module=")&&!lower.starts_with("--source="),"PERF_PROTECTED_JVM_ARGUMENT");
      if expects_value{anyhow::ensure!(!arg.starts_with('-'),"PERF_ARGUMENT_VALUE_MISSING");expects_value=false;continue;}
      anyhow::ensure!(arg.starts_with('-'),"PERF_PROTECTED_JVM_ARGUMENT");
      expects_value=matches!(lower.as_str(),"--add-opens"|"--add-exports"|"--add-reads"|"--add-modules"|"--limit-modules"|"--module-path"|"-p"|"--upgrade-module-path"|"--patch-module"|"--enable-native-access");
    }anyhow::ensure!(!expects_value,"PERF_ARGUMENT_VALUE_MISSING");
    Ok(out)
}
fn parse_heap(s:&str)->Result<u32>{let i=s.find(|c:char|!c.is_ascii_digit()).unwrap_or(s.len());let n=s[..i].parse::<u64>().context("PERF_HEAP_FORMAT")?;let mul=match s[i..].to_ascii_lowercase().as_str(){""=>1,"k"=>1024,"m"=>1024*1024,"g"=>1024*1024*1024,"t"=>1024u64.pow(4),_=>bail!("PERF_HEAP_FORMAT")};let bytes=n.checked_mul(mul).context("PERF_HEAP_RANGE")?;anyhow::ensure!(bytes>0&&bytes<=65536u64*1024*1024,"PERF_HEAP_RANGE");Ok(bytes.div_ceil(1024*1024) as u32)}
fn heap_arg(args:&[String],prefix:&str)->Result<Option<u32>>{
    // HotSpot long-form size aliases must prevent a second generated -Xms/-Xmx.
    let alias=match prefix{"-Xms"=>"-XX:InitialHeapSize=","-Xmx"=>"-XX:MaxHeapSize=",_=>prefix};
    let mut result=None;
    for arg in args{
        if let Some(v)=arg.strip_prefix(prefix).or_else(||arg.strip_prefix(alias)){
            anyhow::ensure!(result.is_none(),"PERF_DUPLICATE_HEAP");
            result=Some(parse_heap(v)?);
        }
    }
    Ok(result)
}
fn reject_percentage_heap(args:&[String])->Result<()>{
    // Explicit launcher heap sizes override ergonomic RAM percentage/fraction
    // options in HotSpot. Reject the contradictory plan instead of dropping
    // genuine manual flags or presenting them as effective.
    let ratios=["InitialRAMPercentage","MaxRAMPercentage","MinRAMPercentage",
        "InitialRAMFraction","MaxRAMFraction","MinRAMFraction"];
    anyhow::ensure!(!args.iter().any(|arg|arg.strip_prefix("-XX:").and_then(|v|v.split_once('='))
        .is_some_and(|(key,_)|ratios.contains(&key))),"PERF_HEAP_PERCENTAGE_CONFLICT");
    Ok(())
}
fn collector(args:&[String])->Result<Option<String>>{let flags:Vec<_>=args.iter().filter(|a|a.starts_with("-XX:+Use")&&a.ends_with("GC")).collect();anyhow::ensure!(flags.len()<=1,"PERF_CONFLICTING_GC");Ok(flags.first().map(|v|v.to_string()))}
fn generational(args:&[String])->Result<Option<bool>>{let flags:Vec<_>=args.iter().filter(|a|a.as_str()=="-XX:+ZGenerational"||a.as_str()=="-XX:-ZGenerational").collect();anyhow::ensure!(flags.len()<=1,"PERF_CONFLICTING_ZGC_MODE");Ok(flags.first().map(|v|v.as_str()=="-XX:+ZGenerational"))}
fn gc_flags(name:&str,major:u32)->Result<Vec<String>>{let flag=match name{
    "g1"=>"-XX:+UseG1GC","parallel"=>"-XX:+UseParallelGC","shenandoah"=>"-XX:+UseShenandoahGC",
    "zgc"|"genzgc"=>{anyhow::ensure!(major>=15,"PERF_GC_JAVA_INCOMPATIBLE");if name=="genzgc"{anyhow::ensure!(major>=21,"PERF_GC_JAVA_INCOMPATIBLE");}"-XX:+UseZGC"},
    "standard"|"manual"|"auto"|"vm-default"=>return Ok(vec![]),_=>bail!("PERF_GC_INVALID")};let mut args=vec![flag.into()];
    if name=="genzgc"&&(21..=22).contains(&major){args.push("-XX:+ZGenerational".into())}
    if name=="zgc"&&major==23{args.push("-XX:-ZGenerational".into())}
    Ok(args)
}
fn name_for_gc(flag:&str,major:u32,gen:Option<bool>)->String{match flag{"-XX:+UseG1GC"=>"g1".into(),"-XX:+UseParallelGC"=>"parallel".into(),"-XX:+UseShenandoahGC"=>"shenandoah".into(),"-XX:+UseZGC"=>if gen.unwrap_or(major>=23){"genzgc".into()}else{"zgc".into()},other=>other.trim_start_matches("-XX:+").into()}}
pub async fn verify_gc(runtime:&RuntimeInfo,flags:&[String])->bool{if flags.is_empty(){return true}let mut a=vec!["-Xms64M".into(),"-Xmx128M".into()];a.extend_from_slice(flags);a.push("-version".into());java::run_probe(Path::new(&runtime.path),&a).await.is_ok()}
pub async fn supported_gc(runtime:&RuntimeInfo)->Vec<String>{
    let mut result=vec!["auto".into(),"standard".into(),"manual".into()];let mut jobs=tokio::task::JoinSet::new();
    for name in ["g1","zgc","genzgc","shenandoah","parallel"]{if let Ok(flags)=gc_flags(name,runtime.major){let rt=runtime.clone();jobs.spawn(async move{verify_gc(&rt,&flags).await.then_some(name.to_owned())});}}
    while let Some(row)=jobs.join_next().await{if let Ok(Some(row))=row{result.push(row)}}result.sort();result
}
fn redact_arg(arg:&str)->String{
    let lower=arg.to_ascii_lowercase();
    if lower.contains("token")||lower.contains("password")||lower.contains("secret")||lower.contains("authorization")||lower.contains("credential")||lower.contains("auth_")||lower.starts_with("-javaagent:")||lower.starts_with("-agentlib:")||lower.starts_with("-agentpath:") {return "[redacted JVM argument]".into()}
    if arg.starts_with("-D")&&arg.contains('=') {return format!("{}=[redacted property]",arg.split_once('=').map(|p|p.0).unwrap_or("-D"))}
    arg.into()
}
pub fn displayed_args(plan:&JvmPlan,templates:&[String])->Vec<String>{plan.generated.iter().chain(templates).chain(&plan.manual).map(|v|redact_arg(v)).collect()}
pub fn make_plan(req:&JavaRequirement,p:&PerformanceOptions,opts:&LaunchOptions,memory:u32,templates:&[String],ram:(Option<u64>,Option<u64>))->Result<JvmPlan>{
    let manual=tokenize(&opts.jvm_args)?;
    let mut joined=templates.to_vec();joined.extend(manual.iter().cloned());
    reject_percentage_heap(&joined)?;
    let xms=heap_arg(&joined,"-Xms")?;let xmx=heap_arg(&joined,"-Xmx")?;let mem=memory_plan(req,p,memory,xms,xmx,ram)?;
    let mut generated=Vec::new();if xms.is_none(){generated.push(format!("-Xms{}M",mem.xms_mb))}if xmx.is_none(){generated.push(format!("-Xmx{}M",mem.xmx_mb))}
    let mut warnings=mem.warnings.clone();let mut reasons=mem.reasons.clone();
    let explicit=collector(&joined)?;let gen=generational(&joined)?;let major=req.major;
    if gen.is_some()&&(major<21||major>=24){bail!("PERF_ZGENERATIONAL_UNSUPPORTED")}
    let (selected,mut flags)=if let Some(flag)=explicit.as_deref(){
      let actual=name_for_gc(flag,major,gen);if gen.is_some()&&flag!="-XX:+UseZGC"{bail!("PERF_CONFLICTING_ZGC_MODE")}
      if !["auto","standard","manual"].contains(&p.gc.as_str())&&p.gc!=actual&&!(major>=24&&p.gc=="zgc"&&actual=="genzgc"){bail!("PERF_MANUAL_GC_CONFLICT")}
      let mut probe=vec![flag.into()];if let Some(g)=gen{probe.push(if g{"-XX:+ZGenerational".into()}else{"-XX:-ZGenerational".into()})};reasons.push("manual-or-loader-gc-kept".into());(actual,probe)
    }else if gen.is_some(){bail!("PERF_CONFLICTING_ZGC_MODE")}
    else if p.gc=="manual"||joined.iter().any(|a|a.starts_with("-XX:-Use")&&a.ends_with("GC")){("vm-default".into(),vec![])}
    else{
      let selected=if ["auto","standard"].contains(&p.gc.as_str()){
        if p.profile=="frame-stability"{reasons.push("frame-stability-needs-measurement".into());}
        if mc_zgc(req){reasons.push("minecraft-26-official-zgc".into());"genzgc"}else{reasons.push("standard-launcher-g1".into());"g1"}
      }else{p.gc.as_str()};let selected=if major>=24&&selected=="zgc"{warnings.push("zgc-generational-only".into());"genzgc"}else{selected};let flags=gc_flags(selected,major)?;generated.extend(flags.iter().cloned());(selected.into(),flags)
    };
    if joined.iter().any(|a|a=="-XX:+UnlockExperimentalVMOptions")&&!flags.is_empty(){flags.insert(0,"-XX:+UnlockExperimentalVMOptions".into());}
    let gc_logging=p.gc_logging&&!joined.iter().any(|a|a.starts_with("-Xloggc:")||a.starts_with("-Xlog:gc")||a.starts_with("-XX:+PrintGC"));
    if p.gc_logging&&!gc_logging{warnings.push("manual-gc-logging-kept".into());}
    if gc_logging{
        if major>=9{
            // ZGC summary events alone do not describe stop-the-world phases.
            // Verify and log explicit pause phases only for opted-in ZGC.
            let tags=if matches!(selected.as_str(),"zgc"|"genzgc"){"gc,gc+phases=info,safepoint"}else{"gc,safepoint"};
            generated.push(format!("-Xlog:{tags}:file=logs/pc-gc.log:time,uptime,level,tags:filecount=1,filesize=16M"));
        }else{generated.extend(["-Xloggc:logs/pc-gc.log".into(),"-XX:+PrintGCDetails".into(),"-XX:+PrintGCTimeStamps".into()]);}
    }
    if !joined.iter().any(|a|a.starts_with("-Dfile.encoding=")){generated.push("-Dfile.encoding=UTF-8".into());}
    // Active JVM option env is deliberately not logged; do not claim those
    // flags were parsed. Explicit fields that inject JVM args are rejected.
    for key in ["JAVA_TOOL_OPTIONS","JDK_JAVA_OPTIONS","_JAVA_OPTIONS"]{if opts.env_vars.split(|c|c=='\n'||c==';').any(|v|v.split_once('=').is_some_and(|(k,_)|k.trim().eq_ignore_ascii_case(key))){bail!("PERF_ENV_JVM_OPTIONS")};if std::env::var_os(key).is_some(){warnings.push("ambient-jvm-options-present".into());}}
    Ok(JvmPlan{generated,manual,gc_flags:flags,selected_gc:selected,memory:mem,gc_logging,warnings,reasons})
}
async fn validate_manual_flags(runtime:&RuntimeInfo,manual:&[String])->Result<()> {
    let flags:Vec<&str>=manual.iter().filter_map(|s|s.strip_prefix("-XX:")).map(|s|s.trim_start_matches(['+','-']).split('=').next().unwrap_or("")).collect();
    if flags.is_empty(){return Ok(())}
    anyhow::ensure!(flags.iter().all(|n|!n.is_empty()&&n.len()<128&&n.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'_')),"PERF_JVM_FLAG_INVALID");
    // PrintFlagsFinal is a stock diagnostic, not execution of the supplied
    // flags. Ask for the same unlock visibility the user explicitly selected.
    let mut query=vec!["-Xms64M".into(),"-Xmx128M".into()];for unlock in ["-XX:+UnlockDiagnosticVMOptions","-XX:+UnlockExperimentalVMOptions"]{if manual.iter().any(|a|a==unlock){query.push(unlock.into())}}
    query.extend(["-XX:+PrintFlagsFinal".into(),"-version".into()]);
    if let Ok(text)=java::run_probe(Path::new(&runtime.path),&query).await{
        let known:std::collections::HashSet<&str>=text.lines().filter_map(|line|{let mut fields=line.split_whitespace();let _ty=fields.next()?;let name=fields.next()?;let op=fields.next()?;(op=="="||op==":=").then_some(name)}).collect();
        if known.len()>100{for flag in flags{anyhow::ensure!(known.contains(flag),"PERF_JVM_FLAG_UNAVAILABLE: {flag}");}}
    }
    Ok(())
}
async fn validate_or_fallback(req:&JavaRequirement,runtime:&RuntimeInfo,p:&PerformanceOptions,opts:&LaunchOptions,memory:u32,templates:&[String],ram:(Option<u64>,Option<u64>))->Result<JvmPlan>{
    let mut plan=make_plan(req,p,opts,memory,templates,ram)?;
    validate_manual_flags(runtime,&plan.manual).await?;
    if p.memory_mode!="manual"&&!plan.reasons.iter().any(|r|r=="manual-xmx-kept")&&ram.1.is_some_and(|available|available<1536){bail!("PERF_AVAILABLE_RAM_TOO_LOW")}
    if verify_gc(runtime,&plan.gc_flags).await{return Ok(plan)}
    // Only automatic/standard generated choices may fall back. Never remove
    // a user's manual flag or a loader's explicit GC requirement.
    if ["auto","standard"].contains(&p.gc.as_str())&&collector(templates)?.is_none()&&collector(&plan.manual)?.is_none(){
       let selected=plan.gc_flags.clone();plan.generated.retain(|a|!selected.contains(a));plan.gc_flags.clear();
       if plan.selected_gc!="g1"&&verify_gc(runtime,&["-XX:+UseG1GC".into()]).await{plan.generated.push("-XX:+UseG1GC".into());plan.gc_flags.push("-XX:+UseG1GC".into());plan.selected_gc="g1".into();}else{plan.selected_gc="vm-default".into();}
       plan.warnings.push("automatic-gc-runtime-fallback".into());return Ok(plan)
    }
    bail!("PERF_GC_NOT_SUPPORTED_BY_RUNTIME")
}
fn required_matches(req:&JavaRequirement,p:&PerformanceOptions)->Result<()> {if let Some(m)=p.java_major{anyhow::ensure!(m==req.major,"JAVA_REQUIRED_MAJOR_MISMATCH: expected {}",req.major)}Ok(())}
async fn manual_runtime(req:&JavaRequirement,p:&PerformanceOptions,java_path:&str)->Result<RuntimeInfo>{
    anyhow::ensure!(!java_path.trim().is_empty(),"JAVA_MANUAL_PATH_REQUIRED");let runtime=java::probe_runtime(Path::new(java_path.trim()),"manual").await?;
    anyhow::ensure!(java::compatible(&runtime,req.major),"JAVA_INCOMPATIBLE: required {}",req.major);
    if !["auto","system","mojang"].contains(&p.java_distribution.as_str()){anyhow::ensure!(runtime.distribution==p.java_distribution,"JAVA_DISTRIBUTION_MISMATCH");}
    Ok(runtime)
}
pub async fn choose_runtime(client:&reqwest::Client,base:&Path,req:&JavaRequirement,p:&PerformanceOptions,java_path:&str,log:&crate::versions::LogFn,progress:&crate::versions::ProgressFn,concurrency:usize)->Result<RuntimeInfo>{
    required_matches(req,p)?;
    if p.java_mode=="manual"{return manual_runtime(req,p,java_path).await;}
    if ["auto","mojang"].contains(&p.java_distribution.as_str())&&!req.component.is_empty(){
      match java::ensure_runtime(client,base,&req.component,req.major,false,log,progress,concurrency).await{
        Ok(path)=>return java::probe_runtime(&path,"mojang").await,
        Err(_) if p.java_distribution=="auto"=>log("Official Java unavailable; checking installed compatible runtimes.".into()),Err(e)=>return Err(e),
      }
    }
    let list=java::discover(base).await;java::select_installed(&list,req.major,&p.java_distribution).context("JAVA_COMPATIBLE_RUNTIME_REQUIRED")
}
pub async fn launch_plan(req:&JavaRequirement,runtime:&RuntimeInfo,p:&PerformanceOptions,opts:&LaunchOptions,memory:u32,templates:&[String],ram:(Option<u64>,Option<u64>))->Result<JvmPlan>{validate_or_fallback(req,runtime,p,opts,memory,templates,ram).await}
pub fn effective(runtime:&RuntimeInfo,plan:&JvmPlan,templates:&[String])->EffectivePerformance{EffectivePerformance{java_path:runtime.path.clone(),java_major:runtime.major,java_version:runtime.version.clone(),java_distribution:runtime.distribution.clone(),gc:plan.selected_gc.clone(),memory:plan.memory.clone(),jvm_args:displayed_args(plan,templates),gc_logging:plan.gc_logging,warnings:plan.warnings.clone(),reasons:plan.reasons.clone(),working:false}}
pub async fn preview(client:&reqwest::Client,base:&Path,spec:&str,java_path:&str,memory:u32,opts:LaunchOptions)->Result<PerformancePreview>{
    let (req,templates)=crate::versions::inspect_java_requirement(client,base,spec).await?;let p=options(&opts,java_path)?;required_matches(&req,&p)?;
    let ram=crate::hardware::memory_mb();let mut errors=Vec::new();
    let runtime=if p.java_mode=="manual"{match manual_runtime(&req,&p,java_path).await{Ok(r)=>Some(r),Err(e)=>{errors.push(e.to_string());None}}}else{java::select_preview_runtime(base,&java::discover(base).await,&req.component,req.major,&p.java_distribution)};
    let pending=runtime.is_none()&&p.java_mode=="auto"&&["auto","mojang"].contains(&p.java_distribution.as_str())&&!req.component.is_empty();
    if runtime.is_none()&&!pending&&errors.is_empty(){errors.push("JAVA_COMPATIBLE_RUNTIME_REQUIRED".into());}
    let base_plan=make_plan(&req,&p,&opts,memory,&templates,ram)?;
    let (plan,supported)=if let Some(ref r)=runtime {let support=supported_gc(r).await;match validate_or_fallback(&req,r,&p,&opts,memory,&templates,ram).await{Ok(plan)=>(plan,support),Err(e)=>{errors.push(e.to_string());(base_plan,support)}}}else{(base_plan,vec!["auto".into(),"standard".into(),"manual".into()])};
    Ok(PerformancePreview{requirement:req,runtime,runtime_pending:pending,supported_gc:supported,selected_gc:plan.selected_gc.clone(),memory:plan.memory.clone(),jvm_args:displayed_args(&plan,&templates),warnings:plan.warnings,reasons:plan.reasons,errors})
}
#[cfg(test)]mod tests{
 use super::*;
 fn req(major:u32,version:&str)->JavaRequirement{JavaRequirement{game_version:version.into(),loader:"vanilla".into(),major,component:"".into(),source:"fixture".into()}}
 #[test]fn perf_gc_versions_and_flags(){assert_eq!(gc_flags("genzgc",21).unwrap(),vec!["-XX:+UseZGC","-XX:+ZGenerational"]);assert_eq!(gc_flags("genzgc",25).unwrap(),vec!["-XX:+UseZGC"]);assert_eq!(gc_flags("zgc",23).unwrap(),vec!["-XX:+UseZGC","-XX:-ZGenerational"]);assert!(gc_flags("zgc",8).is_err());assert!(gc_flags("genzgc",17).is_err());}
 #[test]
 fn perf_gc_logging_phase_coverage(){
   let o=LaunchOptions::default();let request=req(25,"26.3");let ram=(Some(16384),Some(8000));
   let mut p=PerformanceOptions{gc_logging:true,..Default::default()};
   let z=make_plan(&request,&p,&o,4096,&[],ram).unwrap();
   assert_eq!(z.selected_gc,"genzgc");
   assert!(z.generated.iter().any(|a|a.starts_with("-Xlog:gc,gc+phases=info,safepoint:")));
   p.gc="g1".into();
   let g1=make_plan(&request,&p,&o,4096,&[],ram).unwrap();
   assert!(g1.generated.iter().any(|a|a.starts_with("-Xlog:gc,safepoint:")));
   assert!(!g1.generated.iter().any(|a|a.contains("gc+phases")));
   p.gc_logging=false;
   let off=make_plan(&request,&p,&o,4096,&[],ram).unwrap();
   assert!(!off.generated.iter().any(|a|a.starts_with("-Xlog:")));
 }
 #[test]fn perf_memory_headroom_and_explicit_manual(){let mut p=PerformanceOptions{memory_mode:"auto".into(),..Default::default()};let m=memory_plan(&req(25,"26.1"),&p,8192,None,None,(Some(8192),Some(3072))).unwrap();assert!(m.xmx_mb<=1536);assert!(m.xms_mb<m.xmx_mb);p.memory_mode="manual".into();assert_eq!(memory_plan(&req(17,"1.20.1"),&p,2048,None,Some(4096),(Some(16384),Some(8000))).unwrap().xmx_mb,4096);assert!(memory_plan(&req(17,"1.20.1"),&p,2048,Some(4096),None,(Some(8192),Some(6000))).is_err());}
 #[test]fn perf_manual_preservation_conflicts_and_redaction(){let mut o=LaunchOptions::default();o.jvm_args="-Xms512M -Xmx3072M -XX:+UseG1GC -Dpassword=private -Dpath=\"C:\\Test Space\"".into();let p=PerformanceOptions::default();let plan=make_plan(&req(17,"1.20.1"),&p,&o,2048,&[],(Some(8192),Some(4096))).unwrap();assert_eq!(plan.memory.xmx_mb,3072);assert!(!plan.generated.iter().any(|x|x.starts_with("-Xmx")||x.contains("UseG1GC")));assert!(!format!("{:?}",displayed_args(&plan,&[])).contains("private"));assert_eq!(plan.manual.last().unwrap(),"-Dpath=C:\\Test Space");let bad=PerformanceOptions{gc:"zgc".into(),..p};assert!(make_plan(&req(21,"1.21"),&bad,&o,2048,&[],(Some(8192),Some(4096))).is_err());assert!(tokenize("-cp malicious.jar").is_err());assert!(tokenize("@args").is_err());}
 #[test]
 fn perf_heap_aliases_and_percentage_conflicts(){
   let mut o=LaunchOptions::default();let p=PerformanceOptions::default();
   let request=req(17,"1.20.1");let ram=(Some(16384),Some(8000));
   o.jvm_args="-XX:InitialHeapSize=536870912 -XX:MaxHeapSize=3G".into();
   let plan=make_plan(&request,&p,&o,2048,&[],ram).unwrap();
   assert_eq!((plan.memory.xms_mb,plan.memory.xmx_mb),(512,3072));
   assert_eq!(plan.manual,vec!["-XX:InitialHeapSize=536870912","-XX:MaxHeapSize=3G"]);
   assert!(!plan.generated.iter().any(|a|a.starts_with("-Xms")||a.starts_with("-Xmx")));
   o.jvm_args.push_str(" -Xmx3072M");
   assert_eq!(make_plan(&request,&p,&o,2048,&[],ram).unwrap_err().to_string(),"PERF_DUPLICATE_HEAP");
   for setting in ["InitialRAMPercentage","MaxRAMPercentage","MinRAMPercentage","InitialRAMFraction","MaxRAMFraction","MinRAMFraction"]{
      o.jvm_args=format!("-XX:{setting}=25");
      assert_eq!(make_plan(&request,&p,&o,2048,&[],ram).unwrap_err().to_string(),"PERF_HEAP_PERCENTAGE_CONFLICT");
   }
   o.jvm_args.clear();
   assert_eq!(make_plan(&request,&p,&o,2048,&["-XX:MaxRAMPercentage=50".into()],ram).unwrap_err().to_string(),"PERF_HEAP_PERCENTAGE_CONFLICT");
 }
 #[tokio::test]
 #[ignore="requires explicit PC_TEST_JAVA_PATH trusted installed JDK"]
 async fn perf_actual_java_probe_gc_and_manual_flags(){
   let path=std::env::var_os("PC_TEST_JAVA_PATH").expect("explicit Java fixture path");let runtime=java::probe_runtime(Path::new(&path),"manual").await.unwrap();
   assert!(java::compatible(&runtime,runtime.major));let collectors=supported_gc(&runtime).await;assert!(collectors.contains(&"g1".into()));
   if runtime.major>=24&&collectors.contains(&"genzgc".into()){assert!(verify_gc(&runtime,&["-XX:+UseZGC".into()]).await);}
   assert!(validate_manual_flags(&runtime,&["-XX:+UseG1GC".into()]).await.is_ok());
   assert!(validate_manual_flags(&runtime,&["-XX:+PlanetCraftUnknownFixtureFlag".into()]).await.is_err());
   println!("Actual Java {} {} {} verified collectors {:?}",runtime.major,runtime.distribution,runtime.arch,collectors);
 }
 #[test]fn perf_official_25_and_incompatible_obsolete_mode(){let mut o=LaunchOptions::default();let p=PerformanceOptions::default();let plan=make_plan(&req(25,"26.1"),&p,&o,4096,&[],(Some(16384),Some(8000))).unwrap();assert_eq!(plan.selected_gc,"genzgc");assert_eq!(plan.generated.iter().filter(|a|a.contains("UseZGC")).count(),1);o.jvm_args="-XX:+UseZGC -XX:+ZGenerational".into();assert!(make_plan(&req(25,"26.1"),&p,&o,4096,&[],(Some(16384),Some(8000))).is_err());}
}
