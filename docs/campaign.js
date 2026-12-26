// Preserve campaign tags only on the same site's RU/EN language links.
// No external analytics provider, beacon, event stream, account or identifier.
(() => {
  const query=new URLSearchParams(location.search),tags=new URLSearchParams();
  for(const key of ['utm_source','utm_medium','utm_campaign','utm_content']){
    const value=query.get(key);if(value&&/^[a-z0-9._-]{1,80}$/i.test(value))tags.set(key,value.toLowerCase());
  }
  if(!tags.has('utm_source')||!tags.has('utm_campaign'))return;
  for(const link of document.querySelectorAll('.lang a[hreflang]')){
    const dest=new URL(link.href);
    if(dest.origin!==location.origin)continue;
    dest.search=tags.toString();link.href=dest.href;
  }
})();
