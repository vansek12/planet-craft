// Native writes must finish normally. Subsequent read-only reconciliation has its own lifecycle.
export function createPostWriteReads() {
  const versions = new WeakMap();
  const version = obj => versions.get(obj) || 0;
  function guard(obj) { const issued = version(obj); return () => version(obj) === issued; }
  async function run(obj, write, release, refresh, onError) {
    versions.set(obj, version(obj) + 1);
    const current = guard(obj);
    let result;
    try { result = await write(); } finally { release(); }
    void Promise.resolve().then(() => current() && refresh(current)).catch(e => { if (current()) onError(e); });
    return result;
  }
  return {run,guard};
}

// Only for read-only metadata. This discards late results; it never times out an actual file write.
export async function boundedRead(call, message, duration = 90000) {
  let timer;
  try {
    return await Promise.race([call, new Promise((_,reject) => {
      timer=setTimeout(()=>reject(new Error(message)),duration);
    })]);
  } finally { clearTimeout(timer); }
}
