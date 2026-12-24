use crate::versions::{LogFn, PreparedVersion};
use anyhow::{Context, Result};
use std::{collections::HashMap, path::Path, process::Stdio};
use tokio::{
    io::{AsyncBufReadExt, AsyncRead, BufReader},
    process::Command,
    sync::oneshot,
};
use uuid::Uuid;

#[derive(serde::Deserialize, Default, Clone)]
pub struct AuthPayload {
    #[serde(default)]
    pub kind: String,
    #[serde(default)]
    pub uuid: String,
    #[serde(default)]
    pub access_token: String,
    #[serde(default)]
    pub authlib_path: String,
}

#[derive(serde::Deserialize, Default, Clone)]
pub struct LaunchOptions {
    #[serde(default)]
    pub jvm_args: String,
    #[serde(default)]
    pub env_vars: String,
    #[serde(default)]
    pub win_width: Option<u32>,
    #[serde(default)]
    pub win_height: Option<u32>,
    #[serde(default)]
    pub server_address: String,
    #[serde(default)] pub performance:Option<crate::performance::PerformanceOptions>,
    #[serde(default)] pub process_priority:crate::hardware::ProcessPriority,
}

fn is_legacy_mc_for_quickplay(id: &str) -> bool {
    let base = id.split('-').next().unwrap_or(id);
    let mut parts = base.split('.');
    let major: u32 = parts.next().and_then(|s| s.parse().ok()).unwrap_or(1);
    let minor: u32 = parts.next().and_then(|s| s.parse().ok()).unwrap_or(20);
    major == 1 && minor < 20
}

pub async fn launch_game(
    version: &PreparedVersion,
    username: &str,
    java_path: &Path,
    plan: &crate::performance::JvmPlan,
    opts: &LaunchOptions,
    auth: &AuthPayload,
    on_log: LogFn,
    kill_rx: oneshot::Receiver<()>,
    on_started: impl FnOnce(u32),
) -> Result<bool> {
    let sep = if cfg!(windows) { ";" } else { ":" };
    let classpath = version
        .classpath
        .iter()
        .map(|p| p.to_string_lossy().into_owned())
        .collect::<Vec<_>>()
        .join(sep);

    let offline_uuid = Uuid::new_v3(&Uuid::NAMESPACE_DNS, username.as_bytes())
        .hyphenated()
        .to_string();

    let mut vars = HashMap::new();
    vars.insert("${natives_directory}", version.natives_dir.to_string_lossy().into_owned());
    vars.insert("${launcher_name}", "mc-launcher".to_string());
    vars.insert("${launcher_version}", env!("CARGO_PKG_VERSION").to_string());
    vars.insert("${classpath}", classpath);
    vars.insert("${auth_player_name}", username.to_string());
    vars.insert("${version_name}", version.id.clone());
    vars.insert("${game_directory}", version.game_dir.to_string_lossy().into_owned());
    vars.insert("${assets_root}", version.assets_dir.to_string_lossy().into_owned());
    vars.insert("${assets_index_name}", version.asset_index_id.clone());
    let is_elyby = auth.kind == "elyby" && !auth.access_token.is_empty();
    let eff_uuid = if is_elyby && !auth.uuid.is_empty() { auth.uuid.clone() } else { offline_uuid };
    let eff_token = if is_elyby { auth.access_token.clone() } else { "0".to_string() };
    let eff_user_type = if is_elyby { "mojang".to_string() } else { "legacy".to_string() };
    vars.insert("${auth_uuid}", eff_uuid);
    vars.insert("${auth_access_token}", eff_token);
    vars.insert("${user_type}", eff_user_type);
    vars.insert("${version_type}", "release".to_string());
    vars.insert("${clientid}", "0".to_string());
    vars.insert("${auth_xuid}", "0".to_string());
    vars.insert("${auth_session}", "0".to_string());
    vars.insert("${user_properties}", "{}".to_string());
    vars.insert("${profile_name}", username.to_string());
    vars.insert("${game_assets}", version.game_assets_dir.to_string_lossy().into_owned());
    vars.insert("${library_directory}", version.libraries_dir.to_string_lossy().into_owned());
    vars.insert("${classpath_separator}", sep.to_string());

    // Actual args use the same validated plan shown in Performance Center.
    let mut jvm_args=plan.generated.clone();
    if is_elyby && !auth.authlib_path.is_empty() {
        jvm_args.push(format!("-javaagent:{}=ely.by", auth.authlib_path));
    }
    for t in &version.jvm_templates {jvm_args.push(replace_vars(t,&vars));}
    jvm_args.extend(plan.manual.iter().cloned());

    let mut game_args: Vec<String> = version
        .game_templates
        .iter()
        .map(|t| replace_vars(t, &vars))
        .collect();
    if let (Some(w), Some(h)) = (opts.win_width, opts.win_height) {
        if w > 0 && h > 0 {
            game_args.push("--width".to_string());
            game_args.push(w.to_string());
            game_args.push("--height".to_string());
            game_args.push(h.to_string());
        }
    }
    let srv = opts.server_address.trim();
    if !srv.is_empty() {
        if is_legacy_mc_for_quickplay(&version.id) {
            let (host, port) = srv.rsplit_once(':').unwrap_or((srv, "25565"));
            game_args.push("--server".to_string());
            game_args.push(host.to_string());
            game_args.push("--port".to_string());
            game_args.push(port.to_string());
        } else {
            game_args.push("--quickPlayMultiplayer".to_string());
            game_args.push(srv.to_string());
        }
    }

    let on_log:LogFn=if is_elyby {
        let target=on_log;let token=auth.access_token.clone();
        std::sync::Arc::new(move |line|target(redact_known_token(line,&token)))
    }else{on_log};
    on_log(format!(
        "Запуск {} под ником {username} (Xms: {} МБ, Xmx: {} МБ, GC: {})...",
        version.id,plan.memory.xms_mb,plan.memory.xmx_mb,plan.selected_gc
    ));

    let mut cmd = Command::new(java_path);
    cmd.args(&jvm_args)
        .arg(&version.main_class)
        .args(&game_args)
        .current_dir(&version.game_dir)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    for pair in opts.env_vars.split(|c: char| c == '\n' || c == ';') {
        let p = pair.trim();
        if let Some((k, v)) = p.split_once('=') {
            let key = k.trim();
            if !key.is_empty() {
                cmd.env(key, v.trim());
            }
        }
    }
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000|crate::hardware::priority_creation_flags(&opts.process_priority)); // CREATE_NO_WINDOW + child-only priority

    run_process(cmd, java_path, on_log, kill_rx, on_started).await
}

const MAX_GAME_LOG_LINE:usize=64*1024;
const PIPE_DRAIN_MS:u64=1500;
fn redact_known_token(line:String,token:&str)->String{
    if token.is_empty(){line}else{line.replace(token,"[REDACTED]")}
}
async fn pump_game_log<R:AsyncRead+Unpin>(input:R,log:LogFn){
    let mut reader=BufReader::new(input);
    let mut line=Vec::new();let mut overflow=false;
    fn emit(line:&mut Vec<u8>,overflow:&mut bool,log:&LogFn){
        if *overflow{
            log("[Game log line omitted: exceeds 64 KiB]".to_owned());
        }else{
            if line.last()==Some(&b'\r'){line.pop();}
            log(String::from_utf8_lossy(line).into_owned());
        }
        line.clear();*overflow=false;
    }
    loop{
        let chunk=match reader.fill_buf().await{Ok(v)=>v,Err(_)=>break};
        if chunk.is_empty(){break;}
        let end=chunk.iter().position(|&b|b==b'\n');
        let n=end.unwrap_or(chunk.len());
        if !overflow{
            if line.len()+n>MAX_GAME_LOG_LINE{line.clear();overflow=true;}else{line.extend_from_slice(&chunk[..n]);}
        }
        reader.consume(n+usize::from(end.is_some()));
        if end.is_some(){emit(&mut line,&mut overflow,&log);}
    }
    if overflow||!line.is_empty(){emit(&mut line,&mut overflow,&log);}
}
// Descendant processes can retain inherited Windows pipe handles after the JVM
// exits. Never leave the launch state/close guard waiting indefinitely for EOF.
async fn finish_game_readers(mut out:tokio::task::JoinHandle<()>,mut err:tokio::task::JoinHandle<()>,limit:std::time::Duration)->bool{
    if tokio::time::timeout(limit,async{let _=tokio::join!(&mut out,&mut err);}).await.is_ok(){true}
    else{out.abort();err.abort();false}
}

async fn run_process(
    mut cmd: Command,
    java_path: &Path,
    on_log: LogFn,
    mut kill_rx: oneshot::Receiver<()>,
    on_started: impl FnOnce(u32),
) -> Result<bool> {
    if kill_rx.try_recv().is_ok() { return Ok(true); }
    let mut child = cmd.spawn().with_context(|| {
        format!(
            "Не удалось запустить Java ({}). Проверьте путь к Java в настройках",
            java_path.display()
        )
    })?;

    let pid=child.id().context("JAVA_PROCESS_PID_UNAVAILABLE")?;
    on_started(pid);
    let stdout = child.stdout.take().context("Нет stdout")?;
    let stderr = child.stderr.take().context("Нет stderr")?;

    let out_task=tokio::spawn(pump_game_log(stdout,on_log.clone()));
    let err_task=tokio::spawn(pump_game_log(stderr,on_log.clone()));

    // Если отправитель сброшен без сигнала — просто ждём завершения игры.
    let kill_fut = async move {
        if kill_rx.await.is_err() {
            std::future::pending::<()>().await;
        }
    };
    tokio::pin!(kill_fut);

    let mut cancelled = false;
    let result=tokio::select! {
        biased;
        s=child.wait()=>s,
        _=&mut kill_fut=>{
            on_log("Остановка игры...".to_string());cancelled=true;
            match child.kill().await{Ok(())=>child.wait().await,Err(e)=>Err(e)}
        }
    };
    let status=match result{
        Ok(status)=>status,
        Err(e)=>{out_task.abort();err_task.abort();return Err(e.into());}
    };
    if !finish_game_readers(out_task,err_task,std::time::Duration::from_millis(PIPE_DRAIN_MS)).await {
        on_log("[Game exited; a child process kept a log pipe open]".into());
    }
    on_log(format!("Игра завершилась со статусом: {status}"));

    if !cancelled && !status.success() {
        anyhow::bail!("JAVA_EXIT: {status}");
    }
    Ok(cancelled)
}

fn replace_vars(input: &str, vars: &HashMap<&str, String>) -> String {
    let mut result = input.to_string();
    for (k, v) in vars {
        result = result.replace(k, v);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    #[tokio::test]
    async fn bounded_game_logs_and_pipe_drain_survive_child_processes(){
        use tokio::io::AsyncWriteExt;
        let (mut writer,reader)=tokio::io::duplex(8192);
        let received=Arc::new(std::sync::Mutex::new(Vec::new()));let sink=received.clone();
        let log:LogFn=Arc::new(move|line|sink.lock().unwrap().push(redact_known_token(line,"TEST_SECRET")));
        let reader_task=tokio::spawn(pump_game_log(reader,log));
        writer.write_all(b"first\r\ninvalid \xff TEST_SECRET\n").await.unwrap();
        writer.write_all(&vec![b'x';MAX_GAME_LOG_LINE+1]).await.unwrap();
        writer.write_all(b"\nafter\n").await.unwrap();drop(writer);
        reader_task.await.unwrap();
        let rows=received.lock().unwrap();
        assert_eq!(rows.len(),4);assert_eq!(rows[0],"first");assert!(rows[1].contains("[REDACTED]"));
        assert!(!rows[1].contains("TEST_SECRET"));assert!(rows[2].contains("omitted"));assert_eq!(rows[3],"after");
        drop(rows);
        let (_inherited,reader)=tokio::io::duplex(128);
        let pending=tokio::spawn(pump_game_log(reader,Arc::new(|_|{})));
        let finished=tokio::spawn(async{});
        assert!(!finish_game_readers(pending,finished,std::time::Duration::from_millis(30)).await);
    }

    // Explicit, local JDK opt-in. No game files, accounts or network are needed:
    // this executes a tiny source-mode Java program through the real launcher.
    #[tokio::test]
    #[ignore = "requires PC_TEST_JAVA_PATH pointing at a local trusted JDK 11+"]
    async fn actual_java_runtime_launch_output_exit_and_cancel() {
        use std::{path::PathBuf, time::Duration};
        let java = PathBuf::from(std::env::var_os("PC_TEST_JAVA_PATH").expect("Java test path"));
        let probe = crate::check_java(java.to_string_lossy().into_owned()).await.unwrap();
        assert!(probe.starts_with("openjdk") || probe.starts_with("java"));
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("PlanetFixture.java");
        std::fs::write(&source, r#"
class PlanetFixture {
    public static void main(String[] a) throws Exception {
        System.out.println("PC_JAVA_STARTED " + a[0]);
        System.err.println("token=" + a[1]);
        if ("wait".equals(a[2])) Thread.sleep(10000L);
        if ("fail".equals(a[2])) System.exit(7);
    }
}
"#).unwrap();
        let token = "PC_QA_TEST_ONLY_CREDENTIAL";
        let auth = AuthPayload { kind: "elyby".to_owned(), uuid: "fixture".into(), access_token: token.into(), authlib_path: String::new() };
        for mode in ["success", "fail", "wait"] {
            let game = PreparedVersion {
                minecraft_version: "fixture".into(), id: "fixture".into(),
                main_class: source.to_string_lossy().into_owned(), asset_index_id: "fixture".into(),
                classpath: vec![], natives_dir: dir.path().to_owned(), assets_dir: dir.path().to_owned(),
                libraries_dir: dir.path().to_owned(), game_dir: dir.path().to_owned(), jvm_templates: vec![],
                game_templates: vec!["${auth_player_name}".into(), "${auth_access_token}".into(), mode.into()],
                java_requirement:crate::versions::JavaRequirement{game_version:"fixture".into(),loader:"vanilla".into(),major:crate::java::probe_runtime(&java,"manual").await.unwrap().major,component:"fixture".into(),source:"fixture".into()}, game_assets_dir: dir.path().to_owned(),
            };
            let rows = Arc::new(std::sync::Mutex::new(Vec::<String>::new()));
            let (visible, mut started_line) = tokio::sync::mpsc::unbounded_channel();
            let sink = rows.clone();
            let log:LogFn = Arc::new(move |line| {
                if line.contains("PC_JAVA_STARTED") { let _=visible.send(()); }
                sink.lock().unwrap().push(line);
            });
            let (stop, rx) = oneshot::channel();
            let options = LaunchOptions::default();
            let mut spawned=false;
            let runtime=crate::java::probe_runtime(&java,"manual").await.unwrap();let perf=crate::performance::options(&options,&runtime.path).unwrap();let plan=crate::performance::launch_plan(&game.java_requirement,&runtime,&perf,&options,512,&game.jvm_templates,(Some(8192),Some(4096))).await.unwrap();
            let run = launch_game(&game, "FixtureUser", &java, &plan, &options, &auth, log, rx, |_| spawned=true);
            let (outcome, _) = tokio::time::timeout(Duration::from_secs(30), async {
                tokio::join!(run, async {
                    if mode == "wait" {
                        // Cancel after Java actually executes, not merely spawn().
                        started_line.recv().await.expect("Java did not run fixture");
                        stop.send(()).expect("Java already exited");
                    }
                })
            }).await.expect("Java test deadline");
            assert!(spawned);
            if mode == "fail" { assert!(outcome.unwrap_err().to_string().contains("JAVA_EXIT")); }
            else { assert_eq!(outcome.unwrap(), mode=="wait"); }
            let rows=rows.lock().unwrap();
            assert!(rows.iter().any(|r| r.contains("PC_JAVA_STARTED FixtureUser")));
            assert!(rows.iter().all(|r| !r.contains(token)));
            if mode != "wait" { assert!(rows.iter().any(|r| r.contains("[REDACTED]"))); }
        }
    }

    #[tokio::test]
    async fn stop_after_spawn_reaps_the_child() {
        use std::time::Duration;
        const CHILD: &str = "PLANET_CRAFT_TEST_WAIT_FOR_STOP";
        if std::env::var_os(CHILD).is_some() {
            tokio::time::sleep(Duration::from_secs(10)).await;
            return;
        }

        let path = std::env::current_exe().unwrap();
        let mut cmd = Command::new(&path);
        cmd.args(["--exact", "runner::tests::stop_after_spawn_reaps_the_child"])
            .env(CHILD, "1")
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);
        let (tx, rx) = oneshot::channel();
        let mut starts = 0;
        let result = tokio::time::timeout(
            Duration::from_secs(5),
            run_process(cmd, &path, Arc::new(|_| {}), rx, |_| {
                starts += 1;
                tx.send(()).unwrap();
            }),
        )
        .await
        .expect("stop timed out")
        .unwrap();
        assert_eq!(starts, 1);
        assert!(result);
    }

    #[tokio::test]
    async fn process_start_exit_and_stop_are_distinct() {
        let path = std::env::current_exe().unwrap();
        for (arg, cancelled, failed) in [("--list", false, false), ("--bad-argument", false, true), ("--list", true, false)] {
            let mut cmd = Command::new(&path);
            cmd.arg(arg).stdout(Stdio::piped()).stderr(Stdio::piped()).kill_on_drop(true);
            let (tx, rx) = oneshot::channel();
            let mut started = false;
            if cancelled { tx.send(()).unwrap(); }
            let result = run_process(cmd, &path, Arc::new(|_| {}), rx, |_| started = true).await;
            assert_eq!(started, !cancelled);
            assert_eq!(result.is_err(), failed);
            if !failed { assert_eq!(result.unwrap(), cancelled); }
        }
        let missing = path.with_extension("does-not-exist");
        let (_tx, rx) = oneshot::channel();
        assert!(run_process(Command::new(&missing), &missing, Arc::new(|_| {}), rx, |_| panic!("phantom start")).await.is_err());
    }
}
