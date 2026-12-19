use crate::versions::{LogFn, PreparedVersion};
use anyhow::{Context, Result};
use std::{collections::HashMap, path::Path, process::Stdio};
use tokio::{
    io::{AsyncBufReadExt, BufReader},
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
    memory_mb: u32,
    opts: &LaunchOptions,
    auth: &AuthPayload,
    on_log: LogFn,
    kill_rx: oneshot::Receiver<()>,
    on_started: impl FnOnce(),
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

    let memory_mb = memory_mb.clamp(512, 65536);
    // Avoid committing several GiB at startup for large modpack heap limits.
    let extra_args = opts.jvm_args.split_whitespace().collect::<Vec<_>>();
    let mut jvm_args = Vec::new();
    if !extra_args.iter().any(|arg| arg.starts_with("-Xms")) {
        jvm_args.push(format!("-Xms{}M", (memory_mb / 4).clamp(512, 1024)));
    }
    if !extra_args.iter().any(|arg| arg.starts_with("-Xmx")) {
        jvm_args.push(format!("-Xmx{memory_mb}M"));
    }
    if !extra_args.iter().any(|arg| arg.starts_with("-XX:+Use") && arg.ends_with("GC")) {
        jvm_args.push("-XX:+UseG1GC".to_string());
    }
    jvm_args.push("-Dfile.encoding=UTF-8".to_string());
    if is_elyby && !auth.authlib_path.is_empty() {
        jvm_args.push(format!("-javaagent:{}=ely.by", auth.authlib_path));
    }
    for t in &version.jvm_templates {
        jvm_args.push(replace_vars(t, &vars));
    }
    for extra in extra_args {
        jvm_args.push(extra.to_string());
    }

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

    on_log(format!(
        "Запуск {} под ником {username} (ОЗУ: {memory_mb} МБ)...",
        version.id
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
    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW

    run_process(cmd, java_path, on_log, kill_rx, on_started).await
}

async fn run_process(
    mut cmd: Command,
    java_path: &Path,
    on_log: LogFn,
    mut kill_rx: oneshot::Receiver<()>,
    on_started: impl FnOnce(),
) -> Result<bool> {
    if kill_rx.try_recv().is_ok() { return Ok(true); }
    let mut child = cmd.spawn().with_context(|| {
        format!(
            "Не удалось запустить Java ({}). Проверьте путь к Java в настройках",
            java_path.display()
        )
    })?;

    on_started();
    let stdout = child.stdout.take().context("Нет stdout")?;
    let stderr = child.stderr.take().context("Нет stderr")?;

    let log_out = on_log.clone();
    let out_task = tokio::spawn(async move {
        let mut lines = BufReader::new(stdout).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            log_out(line);
        }
    });

    let log_err = on_log.clone();
    let err_task = tokio::spawn(async move {
        let mut lines = BufReader::new(stderr).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            log_err(line);
        }
    });

    // Если отправитель сброшен без сигнала — просто ждём завершения игры.
    let kill_fut = async move {
        if kill_rx.await.is_err() {
            std::future::pending::<()>().await;
        }
    };
    tokio::pin!(kill_fut);

    let mut cancelled = false;
    let status = tokio::select! {
        biased;
        s = child.wait() => s?,
        _ = &mut kill_fut => {
            on_log("Остановка игры...".to_string());
            cancelled = true;
            child.kill().await?;
            child.wait().await?
        }
    };
    let _ = tokio::join!(out_task, err_task);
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
            run_process(cmd, &path, Arc::new(|_| {}), rx, || {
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
            let result = run_process(cmd, &path, Arc::new(|_| {}), rx, || started = true).await;
            assert_eq!(started, !cancelled);
            assert_eq!(result.is_err(), failed);
            if !failed { assert_eq!(result.unwrap(), cancelled); }
        }
        let missing = path.with_extension("does-not-exist");
        let (_tx, rx) = oneshot::channel();
        assert!(run_process(Command::new(&missing), &missing, Arc::new(|_| {}), rx, || panic!("phantom start")).await.is_err());
    }
}
