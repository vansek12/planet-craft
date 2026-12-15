use serde_json::json;
use std::io::{Read, Write};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

pub const DEFAULT_DISCORD_CLIENT_ID: &str = "356875570916753438";

#[cfg(windows)]
type IpcStream = std::fs::File;

#[cfg(unix)]
type IpcStream = std::os::unix::net::UnixStream;

static DISCORD_IPC: Mutex<Option<IpcStream>> = Mutex::new(None);

#[cfg(windows)]
fn open_ipc_stream() -> Option<IpcStream> {
    use std::fs::OpenOptions;
    for i in 0..10 {
        let path = format!(r"\\.\pipe\discord-ipc-{i}");
        if let Ok(file) = OpenOptions::new().read(true).write(true).open(&path) {
            return Some(file);
        }
    }
    None
}

#[cfg(unix)]
fn open_ipc_stream() -> Option<IpcStream> {
    use std::os::unix::net::UnixStream;
    use std::time::Duration;
    let mut dirs = Vec::new();
    for var in ["XDG_RUNTIME_DIR", "TMPDIR", "TMP", "TEMP"] {
        if let Ok(v) = std::env::var(var) {
            if !v.trim().is_empty() {
                dirs.push(v);
            }
        }
    }
    dirs.push("/tmp".to_string());
    for dir in dirs {
        for i in 0..10 {
            let path = format!("{}/discord-ipc-{i}", dir.trim_end_matches('/'));
            if let Ok(stream) = UnixStream::connect(&path) {
                let _ = stream.set_read_timeout(Some(Duration::from_millis(800)));
                let _ = stream.set_write_timeout(Some(Duration::from_millis(800)));
                return Some(stream);
            }
        }
    }
    None
}

fn write_frame(stream: &mut IpcStream, opcode: u32, payload: &serde_json::Value) -> std::io::Result<()> {
    let data = serde_json::to_vec(payload)
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;
    let len = data.len() as u32;
    let mut buf = Vec::with_capacity(8 + data.len());
    buf.extend_from_slice(&opcode.to_le_bytes());
    buf.extend_from_slice(&len.to_le_bytes());
    buf.extend_from_slice(&data);
    stream.write_all(&buf)?;
    stream.flush()?;
    Ok(())
}

fn read_frame(stream: &mut IpcStream) -> std::io::Result<(u32, serde_json::Value)> {
    let mut header = [0u8; 8];
    stream.read_exact(&mut header)?;
    let opcode = u32::from_le_bytes([header[0], header[1], header[2], header[3]]);
    let len = u32::from_le_bytes([header[4], header[5], header[6], header[7]]) as usize;
    if len > 1024 * 1024 {
        return Err(std::io::Error::new(std::io::ErrorKind::InvalidData, "frame too large"));
    }
    let mut body = vec![0u8; len];
    stream.read_exact(&mut body)?;
    let val = serde_json::from_slice(&body).unwrap_or(serde_json::Value::Null);
    Ok((opcode, val))
}

fn connect_and_handshake(client_id: &str) -> Option<IpcStream> {
    let mut stream = open_ipc_stream()?;
    let handshake = json!({
        "v": 1,
        "client_id": client_id,
    });
    if write_frame(&mut stream, 0, &handshake).is_err() {
        return None;
    }
    if read_frame(&mut stream).is_err() {
        return None;
    }
    Some(stream)
}

pub fn set_presence(
    client_id: Option<&str>,
    details: &str,
    state_text: &str,
    start_ts: Option<u64>,
) {
    let cid = client_id
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(DEFAULT_DISCORD_CLIENT_ID);
    let ts = start_ts.unwrap_or_else(|| {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0)
    });

    let mut activity = json!({
        "details": details,
        "timestamps": { "start": ts },
        "assets": {
            "large_text": "Planet Craft"
        }
    });
    if !state_text.trim().is_empty() {
        activity["state"] = json!(state_text);
    }

    let payload = json!({
        "cmd": "SET_ACTIVITY",
        "args": {
            "pid": std::process::id(),
            "activity": activity,
        },
        "nonce": format!("pc-{}", ts),
    });

    let Ok(mut guard) = DISCORD_IPC.lock() else { return };
    if let Some(stream) = guard.as_mut() {
        if write_frame(stream, 1, &payload).is_ok() {
            let _ = read_frame(stream);
            return;
        }
        *guard = None;
    }

    if let Some(mut stream) = connect_and_handshake(cid) {
        if write_frame(&mut stream, 1, &payload).is_ok() {
            let _ = read_frame(&mut stream);
            *guard = Some(stream);
        }
    }
}

pub fn clear_presence() {
    let Ok(mut guard) = DISCORD_IPC.lock() else { return };
    if let Some(mut stream) = guard.take() {
        let payload = json!({
            "cmd": "SET_ACTIVITY",
            "args": {
                "pid": std::process::id(),
                "activity": serde_json::Value::Null,
            },
            "nonce": "pc-clear",
        });
        let _ = write_frame(&mut stream, 1, &payload);
        let _ = read_frame(&mut stream);
    }
}
