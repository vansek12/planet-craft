// Optional aggregate event counts. Never forward the full URL or arbitrary parameters.
(() => {
  const account = ''; // Optional public GoatCounter site code, never a token.
  const query = new URLSearchParams(location.search);
  const tags = new URLSearchParams();
  for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content']) {
    const value = query.get(key);
    if (value && /^[a-z0-9._-]{1,80}$/i.test(value)) tags.set(key, value.toLowerCase());
  }
  if (!tags.has('utm_source') || !tags.has('utm_campaign')) return;
  for (const link of document.querySelectorAll('.lang a[hreflang]')) {
    const dest = new URL(link.href);
    if (dest.origin !== location.origin) continue;
    dest.search = tags.toString();
    link.href = dest.href;
  }
  const track = kind => {
    const path = [kind, ...['utm_source', 'utm_medium', 'utm_campaign', 'utm_content']
      .map(k => tags.get(k) || 'none')].join('/');
    window.dispatchEvent(new CustomEvent('planet-campaign', {detail: path}));
    if (!/^[a-z0-9-]+$/.test(account) || navigator.doNotTrack === '1' ||
        navigator.globalPrivacyControl || location.protocol !== 'https:') return;
    const params = new URLSearchParams({p: path, e: 'true', r: ''});
    fetch('https://' + account + '.goatcounter.com/count?' + params, {
      mode: 'no-cors', credentials: 'omit', keepalive: true, referrerPolicy: 'no-referrer'
    }).catch(() => {});
  };
  track('visit');
  document.addEventListener('click', event => {
    const link = event.target.closest('a[data-download]');
    if (!event.isTrusted || !link || !['exe','msi'].includes(link.dataset.download)) return;
    track(link.href.includes('/releases/download/') ? link.dataset.download : 'release-page');
  });
})();
