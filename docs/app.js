/* Planet Craft Pages. No account data, cookies or administrative capabilities. */
(() => {
  'use strict';
  const $ = (q, root = document) => root.querySelector(q);
  const $$ = (q, root = document) => Array.from(root.querySelectorAll(q));
  const html = document.documentElement;
  html.classList.add('js');
  const en = html.lang === 'en';
  const local = (ru, english) => en ? english : ru;
  const rootUrl = new URL(html.dataset.root || './', document.baseURI);
  const repo = 'vansek12/planet-craft';
  const github = 'https://github.com/' + repo;
  const releaseRoot = github + '/releases';
  const api = 'https://api.github.com/repos/' + repo + '/releases';
  const preview = new URLSearchParams(location.search).get('apanel-preview') === '1' && window.parent !== window;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const own = (obj, k) => obj != null && Object.prototype.hasOwnProperty.call(obj, k);
  const text = (value, limit=12000) => typeof value === 'string' && value.length <= limit ? value : null;
  let siteStrings = {}, siteImages = {};

  const menu = $('#menu'), nav = $('#nav');
  const toggleMenu = open => {
    nav.classList.toggle('open', open);
    menu.setAttribute('aria-expanded', String(open));
  };
  menu.addEventListener('click', () => toggleMenu(!nav.classList.contains('open')));
  document.addEventListener('click', e => {
    if (!nav.contains(e.target) && !menu.contains(e.target)) toggleMenu(false);
    if (e.target.closest?.('#nav a')) toggleMenu(false);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && nav.classList.contains('open')) { toggleMenu(false); menu.focus(); }
  });
  document.addEventListener('focusin', e => {
    if (!nav.contains(e.target) && !menu.contains(e.target)) toggleMenu(false);
  });
  function keepHash() {
    for (const link of $$('.lang a[hreflang]')) link.hash = location.hash;
  }
  keepHash(); window.addEventListener('hashchange', keepHash);

  function tabs(selector, field) {
    const buttons = $$(selector);
    if (!buttons.length) return;
    const select = i => {
      buttons.forEach((b, n) => {
        const active = i === n;
        b.tabIndex = active ? 0 : -1;
        b.setAttribute('aria-selected', String(active));
        document.getElementById(b.getAttribute('aria-controls')).hidden = !active;
      });
    };
    buttons.forEach((b, n) => {
      b.addEventListener('click', () => select(n));
      b.addEventListener('keydown', e => {
        let i;
        if (e.key === 'ArrowLeft') i = (n - 1 + buttons.length) % buttons.length;
        else if (e.key === 'ArrowRight') i = (n + 1) % buttons.length;
        else if (e.key === 'Home') i = 0;
        else if (e.key === 'End') i = buttons.length - 1;
        else return;
        e.preventDefault(); select(i); buttons[i].focus();
      });
    });
  }
  tabs('[data-demo]'); tabs('[data-theme]');

  const flow = $('#sync-flow'), play = $('#flow-play'), graphic = $('.flow-graphic', flow);
  const steps = $$('.flow-step', flow), stepDetails = $$('[data-step-detail]', flow);
  let currentStep = 0, timer = null;
  function showStep(n) {
    currentStep = n;
    graphic.dataset.step = String(n);
    steps.forEach((s,i) => s.setAttribute('aria-pressed',String(i===n)));
    stepDetails.forEach((s,i) => {s.hidden = i!==n});
  }
  function playLabel(active) {
    const label = $('[data-play-label] span', play), key = active?'sharedPause':'sharedDemo';
    label.dataset.copy=key;
    label.textContent = text(siteStrings[key]) ?? (active?local('Пауза','Pause'):local('Показать по шагам','Play walkthrough'));
    play.setAttribute('aria-pressed',String(active));
  }
  function stopFlow() { if (timer !== null) clearInterval(timer); timer = null; playLabel(false); }
  play.addEventListener('click', () => {
    if(timer !== null) { stopFlow(); return; }
    if(motion.matches) { showStep((currentStep+1)%3); return; }
    showStep(0); playLabel(true);
    timer=setInterval(() => { if(currentStep===2) stopFlow(); else showStep(currentStep+1); },2200);
  });
  steps.forEach((s,i) => s.addEventListener('click',()=>{stopFlow();showStep(i)}));
  motion.addEventListener?.('change',stopFlow);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stopFlow()});
  if('IntersectionObserver' in window){const obs=new IntersectionObserver(entries=>{if(!entries[0].isIntersecting&&timer!==null)stopFlow()});obs.observe(flow);}

  const heroButton=$('#hero-actions-toggle'), heroShot=$('.hero-actions-shot'), heroDevice=$('.hero-device'), heroZoom=$('#hero-zoom');
  heroButton.addEventListener('click',()=>{
    const active=heroButton.getAttribute('aria-pressed')!=='true';
    heroButton.setAttribute('aria-pressed',String(active));heroShot.hidden=!active;
    const label=$('[data-hero-label] span',heroButton), key=active?'heroShowHome':'heroShowActions';
    label.dataset.copy=key;label.textContent=text(siteStrings[key])??(active?local('Свернуть меню действий','Close the Actions menu'):local('Открыть меню действий','Open the Actions menu'));
    heroDevice.dataset.zoom=heroZoom.dataset.zoom=active?'actions':'hero';
  });

  const viewer = $('#viewer'), full = $('#viewer-image'), caption = $('#viewer-caption');
  let lastZoom;
  function openViewer(button) {
    const key = button.dataset.zoom;
    const original = $$('img[data-image]').find(i=>i.dataset.image===key);
    if (!original) return;
    lastZoom = button;
    full.src = original.currentSrc || original.src; full.alt=original.alt; caption.textContent=original.alt;
    if (viewer.showModal) { viewer.showModal(); $('.dialog-close', viewer).focus(); }
  }
  $$('[data-zoom]').forEach(button=>button.addEventListener('click',()=>openViewer(button)));
  viewer.addEventListener('close',()=>{full.removeAttribute('src'); lastZoom?.focus({preventScroll:true})});
  viewer.addEventListener('click',e=>{ if(e.target!==viewer)return; const b=viewer.getBoundingClientRect(); if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)viewer.close(); });

  // Only serve site-controlled, relative raster files. No protocol, URL escape,
  // dot segments, SVG, html or origin chosen by editor content.
  function mediaUrl(path) {
    if(typeof path!=='string'||path.length>300||!/^media\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-][A-Za-z0-9._-]*\.(?:png|jpe?g|webp|avif)$/i.test(path))return null;
    return new URL(path, rootUrl).href;
  }
  function stagedUrl(value) {
    if(typeof value !== 'string'||value.length>5700000)return null;
    return /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)?value:null;
  }
  function renderNews(items,strings) {
    if (!Array.isArray(items) || items.length>100) return;
    const host=$('#news-list'), frag=document.createDocumentFragment(), suffix=en?'En':'Ru';
    const rows=items.filter(item=>item&&/^[A-Za-z0-9_-]{1,100}$/.test(item.id)&&/^\d{4}-\d{2}-\d{2}$/.test(item.date)
       &&text(item['title'+suffix],1000)!==null&&text(item['body'+suffix],16000)!==null)
       .slice().sort((a,b)=>b.date.localeCompare(a.date));
    for(const n of rows) {
      const row=document.createElement('article');row.className='news-note';
      const date=document.createElement('time');date.dateTime=n.date;date.textContent=n.date;
      const title=document.createElement('h3');title.textContent=n['title'+suffix];
      const body=document.createElement('p');body.textContent=n['body'+suffix];row.append(date,title,body);frag.append(row);
    }
    if(!rows.length) { const p=document.createElement('p');p.className='empty-news';const s=document.createElement('span');s.dataset.copy='newsEmpty';s.textContent=text(strings.newsEmpty)??local('Пока нет объявлений.','No announcements yet.');p.append(s);frag.append(p); }
    host.replaceChildren(frag);
  }
  function applyContent(content,staged={}) {
    if(!content||content.schemaVersion!==1||!content.locales||!content.images||!Array.isArray(content.news))return false;
    const strings=content.locales[en?'en':'ru'];
    if(!strings||typeof strings!=='object'||Array.isArray(strings)||typeof content.images!=='object')return false;
    siteStrings=strings; siteImages=content.images;
    for(const node of $$('[data-copy]')) {
      const key=node.dataset.copy; const value=own(strings,key)?text(strings[key]):null;
      if(value!==null)node.textContent=value;
    }
    for(const node of $$('img[data-image]')) {
      const key=node.dataset.image, entry=own(siteImages,key)?siteImages[key]:null;if(!entry)continue;
      const src=(preview&&own(staged,key)?stagedUrl(staged[key]):null)||mediaUrl(entry.path);
      if(src&&node.src!==src)node.src=src;
      const alt=text(entry[en?'altEn':'altRu'],1000);if(alt!==null)node.alt=alt;
    }
    if(text(strings.seoTitle)!==null)document.title=strings.seoTitle;
    const desc=$('meta[name=description]');if(desc&&text(strings.seoDescription)!==null)desc.content=strings.seoDescription;
    renderNews(content.news,strings);return true;
  }
  if(preview) {
    html.dataset.preview='true';
    document.addEventListener('click',e=>{let a=e.target.closest?.('a');if(a&&!a.getAttribute('href')?.startsWith('#'))e.preventDefault()},true);
    function trusted(origin) {
      return ['http://tauri.localhost','https://tauri.localhost','tauri://localhost'].includes(origin)||/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(origin);
    }
    window.addEventListener('message',e=>{
      if(e.source!==window.parent||!trusted(e.origin)||!e.data||e.data.type!=='planet-craft:preview')return;
      if(applyContent(e.data.content,e.data.images||{}))window.parent.postMessage({type:'planet-craft:preview-applied'},e.origin);
    });
    // The message contains a protocol identifier only, never editor content.
    window.parent.postMessage({type:'planet-craft:preview-ready'},'*');
    return;
  }
  async function json(url,timeout) {
    const ctl=new AbortController(), tick=setTimeout(()=>ctl.abort(),timeout);
    try {
      const res=await fetch(url,{signal:ctl.signal,credentials:'omit',referrerPolicy:'no-referrer',headers:{Accept:'application/json'}});
      if(!res.ok)throw Error('Unavailable');
      return await res.json();
    } finally {clearTimeout(tick)}
  }
  // With JS disabled, or any unavailable network service, the original HTML
  // remains useful: both languages, the verified release snapshot, and links.
  if(location.protocol!=='file:')json(new URL('site-content.json',rootUrl),6500).then(c=>applyContent(c)).catch(()=>{});
  function safeRelease(r) {
    return r&&!r.draft&&!r.prerelease&&typeof r.tag_name==='string'&&r.tag_name.length<=100
      &&typeof r.html_url==='string'&&r.html_url===releaseRoot+'/tag/'+encodeURIComponent(r.tag_name)
      &&typeof r.published_at==='string'&&Number.isFinite(Date.parse(r.published_at));
  }
  function installer(assets,ext) {
    return (Array.isArray(assets)?assets:[]).find(a=>{
      if(!a||a.state!=='uploaded'||!(a.size>0)||typeof a.name!=='string'||!/(?:x64|x86_64|amd64)/i.test(a.name)||!a.name.toLowerCase().endsWith('.'+ext))return false;
      try{const u=new URL(a.browser_download_url);return u.origin==='https://github.com'&&u.pathname.startsWith('/'+repo+'/releases/download/')&&u.pathname.toLowerCase().endsWith('.'+ext)&&!u.search&&!u.hash&&!u.username&&!u.password;}catch{return false}
    });
  }
  const status=$('#release-status');
  const stableFallback=local('Если данные недоступны, установщики и полные описания всегда есть на GitHub.','Installers and full notes are available on GitHub if live data is unavailable.');
  json(api+'/latest',8500).then(r=>{
    if(!safeRelease(r))throw Error('Invalid release');
    for(const v of $$('.version'))v.textContent=r.tag_name+' · GitHub Releases';
    for(const ext of ['exe','msi']){
      const a=installer(r.assets,ext);if(a)for(const el of $$('a[data-download="'+ext+'"]'))el.href=a.browser_download_url;
    }
  }).catch(()=>{status.textContent=stableFallback});
  function excerpt(body) {
    if(typeof body!=='string'||!body.trim())return '';
    let lines=body.split(/\r?\n/).map(x=>x.trim().replace(/^[-*#>\s]+/,'').replace(/!?\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/[*_`~]/g,'').trim()).filter(Boolean);
    let s=lines.slice(0,2).join(' ');if(s.length>195)s=s.slice(0,192).replace(/\s+\S*$/,'')+'…';return s;
  }
  function showReleases(list) {
    const items=Array.isArray(list)?list.filter(safeRelease).sort((a,b)=>Date.parse(b.published_at)-Date.parse(a.published_at)).slice(0,3):[];
    if(!items.length)throw Error('No stable releases');
    const frag=document.createDocumentFragment();
    for(const r of items){
      const row=document.createElement('article');row.className='release-row';
      const day=document.createElement('time');day.dateTime=r.published_at.slice(0,10);day.textContent=day.dateTime;
      const title=document.createElement('h3'),link=document.createElement('a');link.href=r.html_url;link.textContent=r.tag_name;title.append(link);
      const note=document.createElement('p');let noteText=excerpt(r.body);
      if(en&&/[а-яё]/i.test(noteText)) {
        const known={
          'v0.6.4':['Многочисленные улучшения в интерфейсе','Interface improvements and Minecraft optimizations.'],
          'v0.6.0':['В ЭТУ ВЕРСИЮ НЕ ПРИХОДЯТ','Appearance and settings update. Automatic updates do not work in this version.'],
          'v0.5.4':['Исправление ошибок в самом лаунчере','Fixes for launcher bugs.']
        };
        const cached=own(known,r.tag_name)?known[r.tag_name]:null;
        if(cached&&r.body.includes(cached[0]))noteText=cached[1];
        else note.lang='ru';
      }
      note.textContent=noteText||local('Подробности и файлы на GitHub.','Details and files on GitHub.');
      const arrow=document.createElement('a');arrow.className='release-arrow';arrow.href=r.html_url;arrow.setAttribute('aria-label',local('Релиз ','Release ')+r.tag_name);arrow.append($('#changelog .release-arrow svg').cloneNode(true));
      row.append(day,title,note,arrow);frag.append(row);
    }
    $('#release-list').replaceChildren(frag);
  }
  let requested=false;
  function loadList(){if(requested)return;requested=true; json(api+'?per_page=20',8500).then(showReleases).catch(()=>{status.textContent=local('Список не обновился. Проверь актуальные релизы на GitHub.','The list could not be refreshed. Check the latest releases on GitHub.')});}
  if('IntersectionObserver' in window){const io=new IntersectionObserver(es=>{if(es.some(e=>e.isIntersecting)){io.disconnect();loadList()}},{rootMargin:'500px'});io.observe($('#changelog'))}else{loadList()}
})();
