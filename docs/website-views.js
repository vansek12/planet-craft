// First-party aggregates. A view needs no storage. Optional interactions use
// explicitly allowed, non-identifying tab-local flags; never send URL, referrer,
// account/session identifiers, queries, arbitrary text, timestamps or raw IPs.
(() => {
  'use strict';
  const w=window,d=document,n=navigator;
  if(w.top!==w.self||location.origin!=='https://vansek12.github.io')return;
  const path=location.pathname;
  const lang=path==='/planet-craft/'||path==='/planet-craft/index.html'?'ru':
    path==='/planet-craft/en/'||path==='/planet-craft/en/index.html'?'en':'';
  if(!lang)return;
  const guard=Symbol.for('planetcraft.website.analytics.v2');
  if(w[guard])return;w[guard]=true;
  const PRIVACY=()=>n.globalPrivacyControl===true||[n.doNotTrack,w.doNotTrack,n.msDoNotTrack].some(v=>v==='1'||v==='yes');
  const visible=()=>!d.prerendering&&d.visibilityState==='visible';
  const PREF='pc:site:stats:allow:v2',STATE='pc:site:stats:tab:v2',IDLE=30*60*1000;
  let viewSent=false,unavailable=false,readyOnce=false,consentBox=null,loaded=d.readyState==='complete';
  function post(body){
    if(PRIVACY())return Promise.resolve(false);
    const options={method:'POST',mode:'cors',body,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',keepalive:true};
    if(typeof AbortSignal!=='undefined'&&typeof AbortSignal.timeout==='function')options.signal=AbortSignal.timeout(75000);
    try{return fetch('https://planet-craft.onrender.com/api/website/pageview',options).then(r=>r.status===204,()=>false);}catch{return Promise.resolve(false);}
  }
  // Old public two-byte wire is kept exactly; one view per visible document,
  // not per tab-session, visitor or page restore from bf-cache.
  function view(){
    if(!loaded||viewSent||!visible()||PRIVACY())return;
    viewSent=true;void post(lang);
  }
  function ui(){
    if(!consentBox)return;
    const disabled=PRIVACY()||unavailable;
    consentBox.disabled=disabled;
    let enabled=false;
    if(!disabled){
      try{enabled=w.sessionStorage.getItem(PREF)==='1';}
      catch{unavailable=true;consentBox.disabled=true;}
    }
    consentBox.checked=enabled;
    for(const hint of d.querySelectorAll('[data-analytics-unavailable]'))hint.hidden=!consentBox.disabled;
  }
  function consent(){
    if(!consentBox||!visible()||PRIVACY()||unavailable)return false;
    try{return w.sessionStorage.getItem(PREF)==='1';}catch{unavailable=true;ui();return false;}
  }
  function loadState(){
    try{
      const data=w.sessionStorage.getItem(STATE);
      if(!data)return null;
      const v=JSON.parse(data);
      return v&&Number.isSafeInteger(v.born)&&v.born>0&&Number.isSafeInteger(v.last)&&v.last>=v.born&&
        ['pending','ok','unknown'].includes(v.admitted)&&typeof v.converted==='boolean'?v:null;
    }catch{return null;}
  }
  function saveState(v){
    try{w.sessionStorage.setItem(STATE,JSON.stringify(v));return true;}catch{unavailable=true;ui();return false;}
  }
  let inFlightStart=null,queuedClicks=0;
  function session(){
    if(!consent())return null;
    const now=Date.now();let s=loadState();
    if(!s||now<s.last||now-s.last>=IDLE||Math.floor(now/86400000)!==Math.floor(s.born/86400000)){
      // Reserve before doing asynchronous work. No replay if an ack is lost.
      s={born:now,last:now,admitted:'pending',converted:false};
      if(!saveState(s))return null;
      const birth=now;
      const flight={born:birth};inFlightStart=flight;
      flight.done=post('v2|'+lang+'|session_start').then(ok=>{
        if(PRIVACY()||unavailable)return;
        try{
          if(w.sessionStorage.getItem(PREF)!=='1')return;
          const live=loadState();
          if(live?.born===birth&&live.admitted==='pending'){live.admitted=ok?'ok':'unknown';saveState(live);}
        }catch{}
      }).finally(()=>{if(inFlightStart===flight)inFlightStart=null;});
    }else if(now!==s.last){s.last=now;if(!saveState(s))return null;}
    return s;
  }
  function event(name){if(session())void post('v2|'+lang+'|'+name);}
  function choose(e){
    if(!e.isTrusted||PRIVACY()||unavailable){ui();return;}
    try{
      if(consentBox.checked){w.sessionStorage.setItem(PREF,'1');session();}
      else{w.sessionStorage.removeItem(PREF);w.sessionStorage.removeItem(STATE);}
    }catch{unavailable=true;}
    ui();
  }
  const locations=['header','hero','release','footer','final','other'];
  function download(anchor){
    const extension=anchor.dataset.download;
    if(extension!=='exe'&&extension!=='msi')return;
    let u;try{u=new URL(anchor.href);}catch{return;}
    if(u.origin!=='https://github.com'||u.username||u.password||!/^\/vansek12\/planet-craft\/releases(?:\/|$)/.test(u.pathname))return;
    const s=session();if(!s)return;
    // Never use free-form UI text or arbitrary link parts as labels.
    const direct=u.pathname.match(/^\/vansek12\/planet-craft\/releases\/download\/(v(?:0|[1-9]\d{0,2})\.(?:0|[1-9]\d{0,2})\.(?:0|[1-9]\d{0,2}))\/[^/]+\.(exe|msi)$/i);
    const ver=direct&&direct[2].toLowerCase()===extension?direct[1].toLowerCase():'unknown';
    const explicit=anchor.dataset.ctaLocation;
    const pos=locations.includes(explicit)?explicit:anchor.closest('header')?'header':anchor.closest('.hero')?'hero':
      anchor.closest('#changelog')?'release':anchor.closest('footer')?'footer':anchor.closest('#install')?'final':'other';
    // Only enroll the first download for an acknowledged start. A counter 429,
    // a network loss or closing the tab before receipt can UNDERcount; it must
    // never produce extra conversions or cause an automatic ambiguous retry.
    const wire='v2|'+lang+'|download_click|'+pos+'|'+ver+'|';
    let sent=false,queued=false;
    function transmit(){
      if(sent)return;sent=true;
      if(queued){queuedClicks--;w.removeEventListener('pagehide',transmit);d.removeEventListener('visibilitychange',leaving);}
      if(PRIVACY()||unavailable)return;
      try{if(w.sessionStorage.getItem(PREF)!=='1')return;}catch{return;}
      const live=loadState();if(!live||live.born!==s.born)return; // revoked/re-enrolled
      const first=live.admitted==='ok'&&!live.converted&&Math.floor(Date.now()/86400000)===Math.floor(live.born/86400000);
      if(first){live.converted=true;if(!saveState(live))return;}
      void post(wire+(first?'1':'0'));
    }
    function leaving(){if(d.visibilityState==='hidden')transmit();}
    if(s.admitted==='pending'&&inFlightStart?.born===s.born&&queuedClicks<4){
      // A cold Render wake must not routinely lose a first click. Wait only
      // for analytics, NEVER for actual navigation. If the document is leaving
      // first, send the raw click without claiming an unconfirmed conversion.
      queued=true;queuedClicks++;w.addEventListener('pagehide',transmit,{once:true});
      d.addEventListener('visibilitychange',leaving);inFlightStart.done.then(transmit);
    }else transmit();
  }
  function click(e){
    if(!e.isTrusted||e.defaultPrevented||!consent()||(e.type==='auxclick'?e.button!==1:e.button!==0))return;
    const node=e.target?.closest?.('a,summary');if(!node)return;
    if(node.matches('summary')){
      if(e.type==='auxclick')return;
      const details=node.closest('#faq details');
      if(details&&!details.open)setTimeout(()=>{if(details.open)event('faq_open');},0);
      return;
    }
    if(node.matches('a[data-download]')){download(node);return;}
    if(node.getAttribute('href')==='#features'){event('features_click');return;}
    const target=node.getAttribute('hreflang');
    if((target==='ru'||target==='en')&&target!==lang){
      let url;try{url=new URL(node.href);}catch{return;}
      const targetPath=target==='ru'?'/planet-craft/':'/planet-craft/en/';
      if(url.origin===location.origin&&(url.pathname===targetPath||url.pathname===targetPath+'index.html'))event('language_change');
    }
  }
  const errors=new Set(); // Not persisted; no transfer success/failure detection.
  w.addEventListener('planet:download-resolution-error',e=>{
    if(!['metadata_unavailable','installer_missing'].includes(e.detail)||errors.has(e.detail)||!consent())return;
    errors.add(e.detail);event('download_error|'+e.detail);
  });
  function ready(){
    if(readyOnce)return;readyOnce=true;
    consentBox=d.querySelector?.('[data-analytics-consent]')??null;
    if(consentBox){
      const controls=consentBox.closest('[data-analytics-controls]');if(controls)controls.hidden=false;
      ui();consentBox.addEventListener('change',choose);
    }
    function visibleNow(){if(visible()){ui();view();session();}}
    d.addEventListener('visibilitychange',visibleNow);d.addEventListener('prerenderingchange',visibleNow);
    // Keep an active consenting tab alive locally. Never read which key,
    // coordinate, field or gesture it was. Idle bookkeeping is coarse and
    // never leaves sessionStorage; it does not itself generate action events.
    let lastTouch=-Infinity;
    d.addEventListener('pointerdown',touch,{passive:true});d.addEventListener('keydown',touch,{passive:true});
    function touch(e){if(e.target?.closest?.('[data-analytics-controls]'))return;const t=Date.now();if(e.isTrusted&&t-lastTouch>=15000&&consent()){lastTouch=t;session();}}
    d.addEventListener('click',click);d.addEventListener('auxclick',click);
    visibleNow();
  }
  // The consent control can work before unrelated screenshots finish loading.
  // Historic pageviews still count only fully loaded visible documents.
  if(d.readyState==='loading')d.addEventListener('DOMContentLoaded',ready,{once:true});else ready();
  if(!loaded)w.addEventListener('load',()=>{loaded=true;ready();view();},{once:true});
})();
