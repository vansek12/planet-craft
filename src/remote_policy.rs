//! Optional remote policy and explicitly consented launcher-start reporting.
//! Never join telemetry to the social account, configured server, or game.
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use serde_json::{json, Value};
use tauri::State;

const FLAGS_URL: &str = "https://planet-craft.onrender.com/api/features";
const TELEMETRY_URL: &str = "https://planet-craft.onrender.com/api/telemetry/launcher-start";
static START_ATTEMPTED: AtomicBool = AtomicBool::new(false);

fn client(timeout: Duration) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(8))
        .timeout(timeout)
        // Do not follow a redirect to any different host or forward a request.
        .redirect(reqwest::redirect::Policy::none())
        .user_agent("PlanetCraft-remote-policy/1")
        .build().map_err(|_| "REMOTE_POLICY_UNAVAILABLE".into())
}

#[tauri::command]
pub async fn get_remote_features() -> Result<Value, String> {
    let mut res = client(Duration::from_secs(18))?.get(FLAGS_URL).send().await
        .map_err(|_| "REMOTE_POLICY_UNAVAILABLE".to_string())?;
    if !res.status().is_success() || res.content_length().is_some_and(|n| n>4096) {
        return Err("REMOTE_POLICY_UNAVAILABLE".into());
    }
    let mut bytes=Vec::new();
    while let Some(chunk)=res.chunk().await.map_err(|_| "REMOTE_POLICY_UNAVAILABLE".to_string())? {
        if chunk.len()>4096usize.saturating_sub(bytes.len()) {return Err("REMOTE_POLICY_UNAVAILABLE".into())}
        bytes.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&bytes).map_err(|_| "REMOTE_POLICY_UNAVAILABLE".into())
}

fn explicitly_consented(raw:&str)->bool {
    serde_json::from_str::<Value>(raw).ok()
        .and_then(|v|v.get("settings")?.get("telemetryLauncherStarts")?.as_bool())
        .unwrap_or(false)
}
fn claim_attempt(flag:&AtomicBool)->bool {
    flag.compare_exchange(false,true,Ordering::AcqRel,Ordering::Acquire).is_ok()
}

// Re-read only the authoritative, successfully hydrated launcher snapshot;
// stale browser state and malformed/missing disk preferences cannot opt in.
// One best-effort attempt per native process. Never retry an uncertain receipt.
#[tauri::command]
pub async fn report_launcher_start(state: State<'_,crate::AppState>) -> Result<bool, String> {
    if state.root_unavailable || START_ATTEMPTED.load(Ordering::Acquire) { return Ok(false); }
    let base=state.base_dir.clone();
    let revision=state.settings_revision.clone();
    let consented=tokio::task::spawn_blocking(move||{
        let Ok(current)=revision.lock() else { return false; };
        let Ok(raw)=crate::storage::read(&base) else { return false; };
        *current==Some(crate::storage::revision(&raw)) && explicitly_consented(&raw)
    }).await.unwrap_or(false);
    if !consented || !claim_attempt(&START_ATTEMPTED) {return Ok(false);}
    let Ok(http)=client(Duration::from_secs(25)) else {return Ok(false)};
    let result=http.post(TELEMETRY_URL).json(&json!({"version":env!("CARGO_PKG_VERSION")})).send().await;
    Ok(result.is_ok_and(|r| r.status().is_success()))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_exact_explicit_consent_from_current_settings_counts() {
        for raw in ["", "{}", r#"{"settings":{}}"#, r#"{"settings":{"telemetryLauncherStarts":false}}"#,
            r#"{"settings":{"telemetryLauncherStarts":"true"}}"#, r#"{"settings":{"telemetryLauncherStarts":1}}"#,
            "not json"] {assert!(!explicitly_consented(raw));}
        assert!(explicitly_consented(r#"{"settings":{"telemetryLauncherStarts":true}}"#));
    }
    #[test]
    fn only_one_attempt_even_when_called_concurrently() {
        let gate=AtomicBool::new(false);
        std::thread::scope(|s| {
            let joins=(0..8).map(|_|s.spawn(||claim_attempt(&gate))).collect::<Vec<_>>();
            assert_eq!(joins.into_iter().map(|j|j.join().unwrap() as usize).sum::<usize>(),1);
        });
    }
}
