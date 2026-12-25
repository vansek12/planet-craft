// Aggregate only genuine top-level views of these two public pages.
// No IDs, cookies, storage, UTM, location query, referrer or tracked clicks.
(() => {
  const w = window, d = document, n = navigator;
  if (w.top !== w.self || location.origin !== 'https://vansek12.github.io') return;
  const path = location.pathname;
  const language = path === '/planet-craft/' || path === '/planet-craft/index.html' ? 'ru' :
    path === '/planet-craft/en/' || path === '/planet-craft/en/index.html' ? 'en' : '';
  if (!language) return;
  let sent = false;
  function count() {
    if (sent || d.prerendering || d.visibilityState !== 'visible') return;
    if (n.globalPrivacyControl === true || [n.doNotTrack, w.doNotTrack, n.msDoNotTrack].some(v => v === '1' || v === 'yes')) return;
    sent = true;
    d.removeEventListener('visibilitychange', count);
    d.removeEventListener('prerenderingchange', count);
    const options = {method:'POST', mode:'cors', body:language, credentials:'omit', referrerPolicy:'no-referrer', redirect:'error', keepalive:true};
    // Does not block rendering or site navigation; one attempt, no retries.
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') options.signal=AbortSignal.timeout(75000);
    try { fetch('https://planet-craft.onrender.com/api/website/pageview', options).catch(() => {}); } catch {}
  }
  function ready() {
    d.addEventListener('visibilitychange', count);
    d.addEventListener('prerenderingchange', count);
    count();
  }
  if (d.readyState === 'complete') ready();
  else w.addEventListener('load', ready, {once:true});
})();
