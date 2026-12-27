// Shared pacing for the existing streaming content downloader. This is an
// application limit, not a network driver setting; zero leaves it unlimited.
use std::sync::{atomic::{AtomicU64, Ordering}, Mutex, OnceLock};
use std::time::{Duration, Instant};

use std::future::Future;
use tokio::sync::Notify;

struct GateState { limit: usize, active: usize, waiting_essential: usize }
struct Gate { state: Mutex<GateState>, ready: Notify }
impl Gate {
    fn new(limit: usize) -> Self {
        Self { state: Mutex::new(GateState{limit,active:0,waiting_essential:0}),ready:Notify::new() }
    }
    fn state(&self) -> std::sync::MutexGuard<'_,GateState> {
        self.state.lock().unwrap_or_else(|e|e.into_inner())
    }
    fn set_limit(&self,limit:usize) {
        self.state().limit=limit.max(1);
        self.ready.notify_waiters();
    }
    async fn acquire(&self,essential:bool)->Permit<'_> {
        let mut waiting=Waiting{gate:self,registered:essential};
        if essential { self.state().waiting_essential+=1; }
        loop {
            let notified=self.ready.notified();
            tokio::pin!(notified);
            notified.as_mut().enable();
            {
                let mut state=self.state();
                if state.active<state.limit && (essential||state.waiting_essential==0) {
                    if waiting.registered {state.waiting_essential-=1;waiting.registered=false;}
                    state.active+=1;
                    return Permit(self);
                }
            }
            notified.await;
        }
    }
}
struct Waiting<'a>{gate:&'a Gate,registered:bool}
impl Drop for Waiting<'_>{
    fn drop(&mut self){
        if self.registered {
            self.gate.state().waiting_essential-=1;
            self.gate.ready.notify_waiters();
        }
    }
}
pub struct Permit<'a>(&'a Gate);
impl Drop for Permit<'_>{
    fn drop(&mut self){
        self.0.state().active-=1;
        self.0.ready.notify_waiters();
    }
}
static GATE:OnceLock<Gate>=OnceLock::new();
fn gate()->&'static Gate{GATE.get_or_init(||Gate::new(10))}
tokio::task_local!{static ESSENTIAL:bool;}
pub async fn launch_priority<F:Future>(future:F)->F::Output {ESSENTIAL.scope(true,future).await}
pub async fn acquire()->Permit<'static>{gate().acquire(ESSENTIAL.try_with(|v|*v).unwrap_or(false)).await}

// Independent global file-writer budget. A reader or a verified local hit
// occupies no network slot; active writers may finish after a limit reduction.
fn write_gate()->&'static Gate {
    static WRITERS:OnceLock<Gate>=OnceLock::new();
    WRITERS.get_or_init(||Gate::new(50))
}
pub async fn acquire_write()->Permit<'static>{
    write_gate().acquire(ESSENTIAL.try_with(|v|*v).unwrap_or(false)).await
}

const MIB: u64 = 1024 * 1024;
static LIMIT: AtomicU64 = AtomicU64::new(0);
static CLOCK: OnceLock<Mutex<RateClock>> = OnceLock::new();
#[derive(Default)]
struct RateClock {
    bytes_per_sec: u64,
    next: Option<Instant>,
}
impl RateClock {
    fn set(&mut self, rate: u64) {
        if self.bytes_per_sec != rate {
            self.bytes_per_sec = rate;
            self.next = None;
        }
    }
    fn reserve(&mut self, now: Instant, bytes: usize) -> Option<Instant> {
        if self.bytes_per_sec == 0 || bytes == 0 { return None; }
        let start = self.next.filter(|deadline| *deadline > now).unwrap_or(now);
        let nanos = ((bytes as u128 * 1_000_000_000 + u128::from(self.bytes_per_sec) - 1)
            / u128::from(self.bytes_per_sec)).min(u128::from(u64::MAX)) as u64;
        let end = start.checked_add(Duration::from_nanos(nanos))?;
        self.next = Some(end);
        Some(end)
    }
}
fn clock() -> &'static Mutex<RateClock> { CLOCK.get_or_init(|| Mutex::new(RateClock::default())) }

#[tauri::command]
pub async fn set_download_bandwidth(state: tauri::State<'_, crate::AppState>, mib: u64,
    concurrency: Option<usize>, max_writes: Option<usize>, cache_gib: Option<u64>) -> Result<(), String> {
    if max_writes.is_some_and(|n| !(1..=50).contains(&n)) { return Err("Invalid concurrent writer limit".into()); }
    if cache_gib.is_some_and(|n| n>100) { return Err("Invalid download cache limit".into()); }
    if state.root_unavailable { return Err("ROOT_UNAVAILABLE".into()); }
    if mib > 500 { return Err("Invalid bandwidth limit".into()); }
    if concurrency.is_some_and(|n| !(1..=10).contains(&n)) { return Err("Invalid concurrent download limit".into()); }
    let bytes = mib * MIB;
    clock().lock().map_err(|_| "Download pacing unavailable")?.set(bytes);
    LIMIT.store(bytes, Ordering::Release);
    if let Some(n)=concurrency {gate().set_limit(n);}
    if let Some(n)=max_writes {write_gate().set_limit(n);}
    if let Some(gib)=cache_gib {
        crate::content_cache::configure(state.base_dir.clone(),gib * 1024 * MIB).await?;
    }
    Ok(())
}
pub async fn pace(bytes: usize) {
    if LIMIT.load(Ordering::Acquire) == 0 || bytes == 0 { return; }
    // Never hold the mutex during async I/O or a timer. Reservations from
    // individual downloads therefore share the same aggregate byte budget.
    let deadline = clock().lock().ok().and_then(|mut c| c.reserve(Instant::now(), bytes));
    if let Some(deadline) = deadline {
        tokio::time::sleep_until(tokio::time::Instant::from_std(deadline)).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn download_rate_aggregate_and_reset() {
        let start = Instant::now();
        let mut clock = RateClock::default();
        assert_eq!(clock.reserve(start, 1024), None);
        clock.set(MIB);
        assert_eq!(clock.reserve(start, 256*1024), Some(start + Duration::from_millis(250)));
        assert_eq!(clock.reserve(start, 512*1024), Some(start + Duration::from_millis(750)));
        assert_eq!(clock.reserve(start + Duration::from_secs(2), 256*1024), Some(start + Duration::from_millis(2250)));
        clock.set(2*MIB);
        assert_eq!(clock.reserve(start, 512*1024), Some(start + Duration::from_millis(250)));
        clock.set(0);
        assert_eq!(clock.reserve(start, 1024), None);
    }
    #[tokio::test]
    async fn disk_writer_budget_is_independent_and_reductions_allow_inflight_to_finish() {
        let network=Gate::new(10);let writers=Gate::new(50);
        let many:Vec<_>={
            let mut v=Vec::new();
            for _ in 0..50 {v.push(writers.acquire(false).await);}
            v
        };
        let mut waiting=Box::pin(writers.acquire(true));
        assert!(tokio::time::timeout(Duration::from_millis(5),&mut waiting).await.is_err());
        let _fetch=network.acquire(false).await;
        writers.set_limit(1);
        let mut many=many;let last=many.pop().unwrap();drop(many);
        assert!(tokio::time::timeout(Duration::from_millis(5),&mut waiting).await.is_err());
        drop(last);
        drop(tokio::time::timeout(Duration::from_millis(50),&mut waiting).await.unwrap());
        assert_eq!(writers.state().active,0);
        assert_eq!(network.state().active,1);
    }
    #[tokio::test]
    async fn download_rate_gate_priority_and_cancellation() {
        let gate=Gate::new(1);
        let occupied=gate.acquire(false).await;
        let mut background=Box::pin(gate.acquire(false));
        assert!(tokio::time::timeout(Duration::from_millis(5),&mut background).await.is_err());
        let mut launch=Box::pin(gate.acquire(true));
        assert!(tokio::time::timeout(Duration::from_millis(5),&mut launch).await.is_err());
        drop(occupied);
        assert!(tokio::time::timeout(Duration::from_millis(5),&mut background).await.is_err());
        let ready=tokio::time::timeout(Duration::from_millis(50),&mut launch).await.unwrap();
        drop(ready);
        drop(tokio::time::timeout(Duration::from_millis(50),&mut background).await.unwrap());
        let occupied=gate.acquire(false).await;
        let mut cancelled=Box::pin(gate.acquire(true));
        assert!(tokio::time::timeout(Duration::from_millis(5),&mut cancelled).await.is_err());
        drop(cancelled);
        assert_eq!(gate.state().waiting_essential,0);
        drop(occupied);
        gate.set_limit(2);
        let first=gate.acquire(false).await;
        let second=gate.acquire(false).await;
        assert_eq!(gate.state().active,2);
        drop(first);drop(second);
    }
}
