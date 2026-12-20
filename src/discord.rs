//! One owner for the Discord pipe. Dropping the pipe also releases our activity.
use serde::Deserialize;
use serde_json::{json, Value};
use std::io::{self, ErrorKind};
use std::time::Duration;
use tauri::{Emitter, Manager};
use tokio::{
    io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt},
    sync::watch,
    time::{sleep, timeout, Instant},
};

#[cfg(windows)]
type IpcStream = tokio::net::windows::named_pipe::NamedPipeClient;
#[cfg(unix)]
type IpcStream = tokio::net::UnixStream;

async fn open_ipc_stream() -> io::Result<IpcStream> {
    #[cfg(windows)]
    for i in 0..10 {
        if let Ok(pipe) = tokio::net::windows::named_pipe::ClientOptions::new()
            .open(format!(r"\\.\pipe\discord-ipc-{i}"))
        {
            return Ok(pipe);
        }
    }
    #[cfg(unix)]
    for dir in ["XDG_RUNTIME_DIR", "TMPDIR", "TMP", "TEMP"]
        .iter()
        .filter_map(|key| std::env::var_os(key))
        .map(std::path::PathBuf::from)
        .chain(std::iter::once(std::env::temp_dir()))
    {
        for i in 0..10 {
            if let Ok(stream) = IpcStream::connect(dir.join(format!("discord-ipc-{i}"))).await {
                return Ok(stream);
            }
        }
    }
    Err(ErrorKind::NotConnected.into())
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Presence {
    client_id: String,
    details: String,
    state: String,
    loader: String,
    start: Option<u64>,
    buttons: bool,
    english: bool,
}

impl Presence {
    fn valid(&self) -> bool {
        (17..=20).contains(&self.client_id.len())
            && self.client_id.parse::<u64>().is_ok_and(|n| n > 0)
            && self.client_id.bytes().all(|b| b.is_ascii_digit())
            && !self.details.is_empty()
            && [&self.details, &self.state].iter().all(|s| {
                s.chars().count() <= 128
                    && !s.contains(['/', '\\', '@', ':'])
                    && !s.chars().any(char::is_control)
            })
            && matches!(
                self.loader.as_str(),
                "" | "vanilla" | "fabric" | "forge" | "neoforge" | "quilt" | "optifine"
            )
    }

    fn activity(&self) -> Value {
        let mut a = json!({"details":self.details, "type":0,
            "assets":{"large_image":"planet_craft","large_text":"Planet Craft"}});
        if !self.state.is_empty() {
            a["state"] = json!(self.state);
        }
        if let Some(start) = self.start {
            a["timestamps"] = json!({"start":start});
        }
        if !self.loader.is_empty() {
            a["assets"]["small_image"] = json!(self.loader);
            a["assets"]["small_text"] = json!(self.loader);
        }
        if self.buttons {
            let (site, download) = if self.english {
                ("Website", "Download")
            } else {
                ("Сайт", "Скачать")
            };
            a["buttons"] = json!([
                {"label":site,"url":if self.english {"https://vansek12.github.io/planet-craft/en/"} else {"https://vansek12.github.io/planet-craft/"}},
                {"label":download,"url":"https://github.com/vansek12/planet-craft/releases/latest"}
            ]);
        }
        a
    }
}

async fn write_frame(s: &mut (impl AsyncWrite + Unpin), op: u32, value: &Value) -> io::Result<()> {
    let bytes = serde_json::to_vec(value)?;
    let mut frame = Vec::with_capacity(8 + bytes.len());
    frame.extend_from_slice(&op.to_le_bytes());
    frame.extend_from_slice(&(bytes.len() as u32).to_le_bytes());
    frame.extend_from_slice(&bytes);
    s.write_all(&frame).await
}

async fn read_frame(s: &mut (impl AsyncRead + Unpin)) -> io::Result<(u32, Value)> {
    let op = s.read_u32_le().await?;
    let len = s.read_u32_le().await? as usize;
    if len > 1024 * 1024 {
        return Err(ErrorKind::InvalidData.into());
    }
    let mut bytes = vec![0; len];
    s.read_exact(&mut bytes).await?;
    Ok((op, serde_json::from_slice(&bytes)?))
}

fn command(activity: Value, nonce: u64) -> Value {
    json!({"cmd":"SET_ACTIVITY","args":{"pid":std::process::id(),"activity":activity},"nonce":nonce.to_string()})
}

async fn exchange(
    s: &mut (impl AsyncRead + AsyncWrite + Unpin),
    op: u32,
    body: Value,
) -> io::Result<()> {
    write_frame(s, op, &body).await?;
    loop {
        let (code, response) = read_frame(s).await?;
        match code {
            2 => return Err(ErrorKind::ConnectionAborted.into()),
            3 => write_frame(s, 4, &response).await?,
            4 if op == 3 => return Ok(()),
            1 if response["evt"] == "ERROR" => return Err(ErrorKind::InvalidData.into()),
            1 if op == 0 && response["evt"] == "READY" => return Ok(()),
            1 if op == 1
                && response["cmd"] == "SET_ACTIVITY"
                && response["nonce"] == body["nonce"] =>
            {
                return Ok(())
            }
            _ => {}
        }
    }
}

pub struct ManagerState(watch::Sender<Option<Presence>>);
impl ManagerState {
    pub fn set(&self, desired: Option<Presence>) {
        let next = desired.filter(Presence::valid);
        self.0.send_if_modified(|old| {
            if *old == next {
                return false;
            }
            *old = next;
            true
        });
    }
}
pub fn start(app: &tauri::App) {
    let (tx, rx) = watch::channel(None);
    app.manage(ManagerState(tx));
    tauri::async_runtime::spawn(worker(app.handle().clone(), rx));
}

async fn worker(app: tauri::AppHandle, mut rx: watch::Receiver<Option<Presence>>) {
    let status = |value: &str| {
        let _ = app.emit("discord-status", value);
    };
    let mut pipe: Option<IpcStream> = None;
    let mut published: Option<Presence> = None;
    let mut backoff = 1;
    let mut nonce = 0u64;
    let mut next = Instant::now();
    loop {
        let desired = rx.borrow_and_update().clone();
        if desired.is_none()
            || published.as_ref().map(|p| &p.client_id) != desired.as_ref().map(|p| &p.client_id)
        {
            if let Some(mut old) = pipe.take() {
                nonce += 1;
                let _ = timeout(
                    Duration::from_millis(300),
                    write_frame(&mut old, 1, &command(Value::Null, nonce)),
                )
                .await;
            }
            published = None;
        }
        let Some(p) = desired else {
            status("off");
            backoff = 1;
            next = Instant::now();
            if rx.changed().await.is_err() {
                break;
            }
            continue;
        };
        let ping = published.as_ref() == Some(&p);
        let wait = if ping {
            Duration::from_secs(15)
        } else {
            next.saturating_duration_since(Instant::now())
        };
        tokio::select! {
            _=sleep(wait)=>{},
            result=rx.changed()=>{if result.is_err(){break}continue;}
        }
        nonce += 1;
        let operation = async {
            if pipe.is_none() {
                status("connecting");
                let mut stream = open_ipc_stream().await?;
                exchange(&mut stream, 0, json!({"v":1,"client_id":p.client_id})).await?;
                pipe = Some(stream);
            }
            let s = pipe.as_mut().unwrap();
            if ping {
                exchange(s, 3, json!({"nonce":nonce})).await
            } else {
                exchange(s, 1, command(p.activity(), nonce)).await
            }
        };
        let result = tokio::select! {
            biased;
            changed=rx.changed()=>{
                // A partially read frame cannot be reused. Disconnect on cancellation.
                pipe=None;
                published=None;
                if changed.is_err(){break}
                continue;
            },
            result=timeout(Duration::from_secs(3),operation)=>result,
        };
        match result {
            Ok(Ok(())) => {
                if !ping {
                    status("connected");
                    next = Instant::now() + Duration::from_secs(3);
                }
                published = Some(p);
                backoff = 1;
            }
            other => {
                pipe = None;
                published = None;
                status(
                    if matches!(other,Ok(Err(ref e)) if e.kind()==ErrorKind::InvalidData) {
                        "rejected"
                    } else {
                        "waiting"
                    },
                );
                next = Instant::now() + Duration::from_secs(backoff);
                backoff = (backoff * 2).min(30);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn handshake_handles_ping_and_rejects_errors() {
        let (mut client, mut fake) = tokio::io::duplex(2048);
        let server = async {
            assert_eq!(read_frame(&mut fake).await.unwrap().0, 0);
            write_frame(&mut fake, 3, &json!({})).await.unwrap();
            assert_eq!(read_frame(&mut fake).await.unwrap().0, 4);
            write_frame(&mut fake, 1, &json!({"evt":"READY"}))
                .await
                .unwrap();
            let (_, body) = read_frame(&mut fake).await.unwrap();
            assert_eq!(body["cmd"], "SET_ACTIVITY");
            write_frame(&mut fake, 1, &json!({"evt":"ERROR"}))
                .await
                .unwrap();
        };
        let caller = async {
            exchange(&mut client, 0, json!({})).await.unwrap();
            assert!(exchange(&mut client, 1, command(Value::Null, 1))
                .await
                .is_err());
        };
        timeout(Duration::from_secs(2), async {
            tokio::join!(server, caller);
        })
        .await
        .unwrap();
    }
    #[test]
    fn private_fields_and_links_are_optional() {
        let mut p = Presence {
            client_id: "123456789012345678".into(),
            details: "Minecraft".into(),
            state: String::new(),
            loader: String::new(),
            start: None,
            buttons: false,
            english: true,
        };
        assert!(p.valid());
        let a = p.activity();
        assert!(
            a.get("buttons").is_none() && a.get("timestamps").is_none() && a.get("state").is_none()
        );
        assert!(a["assets"].get("small_image").is_none());
        p.buttons = true;
        assert_eq!(p.activity()["buttons"].as_array().unwrap().len(), 2);
        p.state = "C:\\Users\\private".into();
        assert!(!p.valid());
    }
}
