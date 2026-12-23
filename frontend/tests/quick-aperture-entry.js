// Real renderer with synthetic browser-local settings: no IPC or network.
import {measureQuickAperture,apertureFrames} from '/src/quickAperture.js';
const q=s=>document.querySelector(s),report=q('#summary');let count=0;
const delay=ms=>new Promise(r=>setTimeout(r,ms));
function check(v,m){count++;if(!v)throw Error(m)}
async function wait(fn,label,ms=2500){for(let i=0;i<ms/20;i++){const v=fn();if(v)return v;await delay(20)}throw Error(label)}
const visible=n=>!!n?.getClientRects().length&&!n.closest('[inert]');
function key(el,k,code,flags={}){el.dispatchEvent(new KeyboardEvent('keydown',{key:k,code,bubbles:true,cancelable:true,...flags}))}
const row=id=>q('.cmd-surface.launcher-idle .home-quick[data-motion-key="c:'+id+'"]')
const home=()=>wait(()=>visible(q('.cmd-surface.launcher-idle'))&&!visible(q('.cc-frame'))&&!visible(q('.pc-create-panel')),'Home ready');
const layers=()=>[...document.querySelectorAll('.pc-quick-aperture')];
const stage=()=>q('.pc-shell');
const targets={library:'.lib-surface',catalog:'.cat-stage',settings:'.cc-frame',create:'.pc-create-panel'};
const keys={library:['b','KeyB'],catalog:['f','KeyF'],create:['n','KeyN'],settings:[',','Comma']};
async function motion(id,dir='forward'){
 const svg=await wait(()=>q('.pc-quick-aperture[data-aperture-key="'+id+'"][data-aperture-direction="'+dir+'"]'),id+' '+dir+' aperture');
 check(layers().length===1,id+' owns one aperture layer');
 check(getComputedStyle(svg).pointerEvents==='none'&&svg.getAttribute('aria-hidden')==='true',id+' decoration has no hit/ARIA target');
 const p=svg.querySelector('.pc-aperture-outline'),anim=p.getAnimations().find(x=>x.id==='pc-aperture');
 check(!!anim&&anim.effect.getTiming().duration===700,id+' 700ms contour timeline');
 check(getComputedStyle(p).fill==='none',id+' outline never paints a blank plate');
 const initial=p.getAttribute('d');
 check((initial.match(/\bM\s/g)||[]).length===1,id+' positive rounded contour');
 const rect=p.getBBox();
 await wait(()=>Number(svg.dataset.apertureProgress)>.22,id+' real animation frame');
 const mid=p.getBBox();check(p.getAttribute('d')!==initial,id+' moving rounded contour');
 check(dir==='forward'?mid.height>rect.height:mid.height<rect.height,id+' '+dir+' grows/shrinks contour height');
 return {svg,anim};
}
async function settle(m){m.anim.finish();await wait(()=>!m.svg.isConnected,'surface completion cleanup');check(!q('.pc-quick-source'),'no retained outgoing view after completion')}
async function activate(id,via){
 await home();const src=measureQuickAperture(stage(),id);
 check(!!src,id+' actual visible row measured');
 if(via==='click')row(id).click();
 else if(via==='enter'){
  const input=q('.cmd-head input');
  for(let i=0;i<12&&row(id).getAttribute('aria-selected')!=='true';i++){key(input,'ArrowDown','ArrowDown');await delay(0)}
  check(row(id).getAttribute('aria-selected')==='true',id+' selected actual row by keyboard');
  key(input,'Enter','Enter');
 }else key(q('.cmd-head input'),...keys[id],{ctrlKey:true});
 const m=await motion(id);
 await wait(()=>visible(q(targets[id])),id+' real destination mounted during animation');
 const e=q(targets[id]),r=e.getBoundingClientRect();
 const masked=await wait(()=>e.closest('[data-pc-quick-masked]'),id+' actual committed destination masked');
 check(getComputedStyle(masked).maskImage.includes('pc-quick-mask-'),id+' actual DOM clipped');
 const live=new DOMMatrix(getComputedStyle(masked).transform);check(Math.abs(live.a-1)<.001&&Math.abs(live.d-1)<.001,id+' live text never scales');
 if(id!=='create'){const old=q('.pc-quick-home-paint');check(!!old&&old.closest('[inert]')&&Number(getComputedStyle(old.closest('.pc-quick-source')||old).opacity)>.9,id+' original Home remains behind growing aperture');}
 const maskId=masked.style.maskImage.match(/#(pc-quick-mask-\d+)/)?.[1];
 check(document.getElementById(maskId)?.querySelector('path').getAttribute('d')===m.svg.querySelector('.pc-aperture-outline').getAttribute('d'),id+' same live content contour');
 const hit=document.elementFromPoint(Math.max(1,r.left+10),Math.max(1,r.top+10));
 check(!hit?.closest('.pc-quick-aperture'),id+' actual destination hit testing not intercepted');
 await settle(m);
}
async function back(id,expect=true){
 if(id==='library')q('.lib-back').click();
 else if(id==='catalog')q('.titlebar button[aria-label=Back]').click();
 else if(id==='settings')(q('[data-settings-back]')||q('.cc-embedded-close')).click();
 else key(q('.pc-create-panel button'),'Escape','Escape');
 if(expect){const m=await motion(id,'back');const source=await wait(()=>[...document.querySelectorAll('[data-pc-quick-masked]')].find(x=>x.closest('[inert]')),id+' actual inert outgoing content');check(getComputedStyle(source).maskImage.includes('pc-quick-mask-')&&Number(getComputedStyle(source).opacity)>.6,id+' closing window contains visible old UI');const mx=new DOMMatrix(getComputedStyle(source).transform);check(Math.abs(mx.a-mx.d)<.001,id+' old view crop preserves true aspect ratio');await home();await settle(m)}
 else {await home();await delay(60);check(!layers().length,id+' reduced mode has no reverse overlay')}
}
try {
 const oldFetch=window.fetch.bind(window);
 window.fetch=(input,init)=>{const u=new URL(typeof input==='string'?input:input.url,location.href);return u.origin===location.origin?oldFetch(input,init):Promise.reject(new Error('Fixture: network disabled'))};
 localStorage.setItem('mcl.settings',JSON.stringify({onboarded:true,lang:'en',theme:'dark',motion:'full',discordRpc:false,pcAccountV2:true,glassReduceTransparency:true}));
 localStorage.setItem('mcl.seeded','true');
 localStorage.setItem('mcl.instances',JSON.stringify([{id:'fixture',name:'QA instance',loader:'fabric',version:'1.21.4',created:1,lastPlayed:2,installedFiles:{}}]));
 localStorage.setItem('mcl.selected',JSON.stringify('fixture'));
 await import('/src/main.js');
 await home();await document.fonts.ready;await delay(80);
 check(document.documentElement.dataset.motion==='full','motion enabled');
 for(const id of Object.keys(targets)){
  await activate(id,'click');await back(id);
  await activate(id,id==='catalog'?'enter':'shortcut');await back(id);
 }
 // Interruption must drop the old overlay, not delay the next true route.
 row('library').click();const first=await motion('library');await wait(()=>visible(q('.lib-back')),'actual Library');
 q('.lib-back').click();const second=await motion('library','back');
 check(!first.svg.isConnected,'reverse invalidates forward decoration');await home();
 key(q('.cmd-head input'),'f','KeyF',{ctrlKey:true});const third=await motion('catalog');
 check(!second.svg.isConnected&&layers().length===1,'new command invalidates reverse decoration');
 document.documentElement.dataset.effectsPaused='true';await wait(()=>!third.svg.isConnected,'game effect policy cancels aperture');
 document.documentElement.dataset.effectsPaused='false';
 await wait(()=>visible(q('.cat-stage')),'catalog still mounted');
 q('.titlebar button[aria-label=Back]').click();const ret=await motion('catalog','back');await settle(ret);await home();
 // Actual preference change, reduced motion simply performs existing actions.
 row('settings').click();const settings=await motion('settings');await settle(settings);
 await wait(()=>visible(q('#cc-motion')),'motion selector');
 q('#cc-motion').click();await wait(()=>visible(q('#cc-motion-opt-2')),'reduced option');q('#cc-motion-opt-2').click();
 await wait(()=>document.documentElement.dataset.motion==='reduced','actual reduced mode');
 await back('settings',false);
 for(const id of Object.keys(targets)){
  key(q('.cmd-head input'),...keys[id],{ctrlKey:true});
  await wait(()=>visible(q(targets[id])),id+' reduced action still works');check(!layers().length,id+' reduced forward has no overlay');
  await back(id,false);
 }
 check(!layers().length,'no orphaned layer after routes/close/reduced');
 report.textContent='PASS '+count+' actual Chromium assertions: four measured click/keyboard apertures, reverse, actual live content masks, no filled plate, immediate hit testing, interruption and reduced mode';
 report.dataset.result='pass';
}catch(e){report.textContent='FAIL '+count+': '+String(e.stack||e);report.dataset.result='fail';throw e}
