// Real renderer with synthetic browser-local settings: no IPC or network.
import {measureQuickAperture,surfacePath} from '/src/quickAperture.js';
const q=s=>document.querySelector(s),report=q('#summary');let count=0,last='';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
function check(v,m){count++;last=m;if(!v)throw Error(m)}
async function wait(fn,label,ms=2500){for(let i=0;i<ms/20;i++){const v=fn();if(v)return v;await delay(20)}throw Error(label)}
const visible=n=>!!n?.getClientRects().length&&!n.closest('[inert]');
function key(el,k,code,flags={}){el.dispatchEvent(new KeyboardEvent('keydown',{key:k,code,bubbles:true,cancelable:true,...flags}))}
const row=id=>q('.cmd-surface.launcher-idle .home-quick[data-motion-key="c:'+id+'"]')
const home=()=>wait(()=>visible(q('.cmd-surface.launcher-idle'))&&!visible(q('.cc-frame'))&&!visible(q('.pc-create-panel')),'Home ready');
const layers=()=>[...document.querySelectorAll('.pc-quick-aperture')];
const stage=()=>q('.pc-shell');
const targets={library:'.lib-surface',catalog:'.cat-stage',settings:'.cc-frame',create:'.pc-create-panel'};
const keys={library:['b','KeyB'],catalog:['f','KeyF'],create:['n','KeyN'],settings:[',','Comma']};
async function motion(id,dir='forward',interrupted=false){
 const svg=await wait(()=>q('.pc-quick-aperture[data-aperture-key="'+id+'"][data-aperture-direction="'+dir+'"]'),id+' '+dir+' aperture');
 check(layers().length===1,id+' owns one aperture layer');
 check(getComputedStyle(svg).pointerEvents==='none'&&svg.getAttribute('aria-hidden')==='true',id+' decoration has no hit/ARIA target');
 const p=svg.querySelector('.pc-aperture-outline'),anim=p.getAnimations().find(x=>x.id==='pc-aperture');
 check(!!anim&&(interrupted?anim.effect.getTiming().duration>=90&&anim.effect.getTiming().duration<=390:anim.effect.getTiming().duration===390),id+' bounded 390ms contour timeline');
 check(getComputedStyle(p).fill==='none',id+' outline never paints a blank plate');
 anim.pause();anim.currentTime=0;await delay(35)
 const initial=p.getAttribute('d');
 check((initial.match(/\bM\s/g)||[]).length===1,id+' positive rounded contour');
 const rect=p.getBBox();
 anim.currentTime=anim.effect.getTiming().duration*.30;await delay(35)
 const mid=p.getBBox();check(p.getAttribute('d')!==initial,id+' moving rounded contour');
 check(dir==='forward'?mid.height>rect.height:mid.height<rect.height,id+' '+dir+' grows/shrinks contour height');
 return {svg,anim,initial,rect};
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
 check(m.initial===surfacePath(src),id+' starts at exact measured button contour');
 await wait(()=>visible(q(targets[id])),id+' real destination mounted during animation');
 const e=q(targets[id]),r=e.getBoundingClientRect();
 const masked=await wait(()=>e.closest('[data-pc-quick-masked]'),id+' actual committed destination masked');
 check(getComputedStyle(masked).clipPath.includes('pc-quick-clip-'),id+' actual DOM and hit area clipped');
 check(Number(getComputedStyle(masked).opacity)>.95&&[...masked.children].some(child=>Number(getComputedStyle(child).opacity)<1),id+' container is opaque while internal content fades independently');
 const live=new DOMMatrix(getComputedStyle(masked).transform);check(Math.abs(live.a-1)<.001&&Math.abs(live.d-1)<.001,id+' live text never scales');
 if(id!=='create'){const old=q('.pc-quick-home-paint');check(!!old&&old.closest('[inert]')&&Number(getComputedStyle(old.closest('.pc-quick-source')||old).opacity)<1,id+' original Home fades smoothly behind growing aperture');}
 const maskId=masked.style.clipPath.match(/#(pc-quick-clip-\d+)/)?.[1];
 check(document.getElementById(maskId)?.querySelector('path').getAttribute('d')===m.svg.querySelector('.pc-aperture-outline').getAttribute('d'),id+' same live content contour');
 const hit=document.elementFromPoint(Math.max(1,r.left+10),Math.max(1,r.top+10));
 check(!hit?.closest('.pc-quick-aperture'),id+' actual destination hit testing not intercepted');
 await settle(m);
}
async function back(id,expect=true){
 if(id==='library')q('.lib-back').click();
 else if(id==='catalog')q('.titlebar button[aria-label=Back]').click();
 else if(id==='settings'){const button=()=>q('.cc-history button:first-child')||q('[data-settings-back]')||q('.cc-embedded-close');for(let i=0;i<8&&button()&&button().getAttribute('aria-label')==='Previous category';i++){button().click();await delay(0)}button().click();}
 else key(q('.pc-create-panel button'),'Escape','Escape');
 if(expect){const m=await motion(id,'back');const source=await wait(()=>[...document.querySelectorAll('[data-pc-quick-masked]')].find(x=>x.closest('[inert]')),id+' actual inert outgoing content');check(getComputedStyle(source).clipPath.includes('pc-quick-clip-')&&Number(getComputedStyle(source).opacity)>.6,id+' closing window contains visible old UI');const mx=new DOMMatrix(getComputedStyle(source).transform);check(Math.abs(mx.a-1)<.001&&Math.abs(mx.d-1)<.001,id+' closing page content remains at unit scale');await home();m.anim.currentTime=m.anim.effect.getTiming().duration*.999;await delay(35);const end=measureQuickAperture(stage(),id);check(m.svg.querySelector('.pc-aperture-outline').getAttribute('d')===surfacePath(end),id+' closing contour reaches exact source row: '+m.svg.dataset.apertureProgress+' got '+m.svg.querySelector('.pc-aperture-outline').getAttribute('d')+' expected '+surfacePath(end));await settle(m)}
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
 const beforeReverse=first.svg.querySelector('.pc-aperture-outline').getAttribute('d');q('.lib-back').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerType:'mouse'}));check(first.svg.isConnected,'real pointer press does not snap to completed page');q('.lib-back').click();const second=await motion('library','back',true);
 check(second.initial===beforeReverse,'immediate reversal begins at the exact painted geometry');
 check(!first.svg.isConnected,'reverse invalidates forward decoration');await home();
 const beforeReopen=second.svg.querySelector('.pc-aperture-outline').getAttribute('d');row('library').click();const reopened=await motion('library','forward',true);check(reopened.initial===beforeReopen,'reverse-to-forward retargets from the actual contour');await settle(reopened);
 q('.lib-back').click();const secondBack=await motion('library','back');await home();
 key(q('.cmd-head input'),'f','KeyF',{ctrlKey:true});const third=await motion('catalog');
 check(!secondBack.svg.isConnected&&layers().length===1,'new command invalidates reverse decoration');third.anim.play();
 document.documentElement.dataset.effectsPaused='true';await wait(()=>!third.svg.isConnected,'game effect policy cancels aperture');
 document.documentElement.dataset.effectsPaused='false';
 await wait(()=>visible(q('.cat-stage')),'catalog still mounted');
 q('.titlebar button[aria-label=Back]').click();const ret=await motion('catalog','back');await settle(ret);await home();
 // Independent aperture control: leave motion full and disable this
 // effect alone during a real shared-surface transition.
 row('library').click();const toggled=await motion('library')
 toggled.anim.play();document.documentElement.dataset.pcApertureEnabled='false'
 await wait(()=>!toggled.svg.isConnected,'independent toggle cleans in-flight overlay')
 check(!q('[data-pc-quick-masked]')&&!q('.pc-quick-source')&&!q('.lib-surface').closest('[inert]'),'independent disabling cleans actual retained UI')
 await back('library',false)
 for(const id of Object.keys(targets)){
  row(id).click();await wait(()=>visible(q(targets[id])),id+' independent off performs action')
  check(!layers().length,id+' independently disabled aperture absent')
  await back(id,false)
 }
 check(document.documentElement.dataset.motion==='full','individual toggle leaves global motion active')
 document.documentElement.dataset.pcApertureEnabled='true'
 row('library').click();const restored=await motion('library');await settle(restored);await back('library')
 // Actual preference change, reduced motion simply performs existing actions.
 row('settings').click();const settings=await motion('settings');await settle(settings);
 q('.cc-tab[data-tab=effects]').click();await wait(()=>visible(q('#cc-motion')),'motion selector');
 q('#cc-motion').click();await wait(()=>visible(q('#cc-motion-opt-2')),'reduced option');q('#cc-motion-opt-2').click();
 await wait(()=>document.documentElement.dataset.motion==='reduced','actual reduced mode');
 await back('settings',false);
 for(const id of Object.keys(targets)){
  key(q('.cmd-head input'),...keys[id],{ctrlKey:true});
  await wait(()=>visible(q(targets[id])),id+' reduced action still works');check(!layers().length,id+' reduced forward has no overlay');
  await back(id,false);
 }
 check(!layers().length,'no orphaned layer after routes/close/reduced');
 report.textContent='PASS '+count+' actual Chromium assertions: four measured click/keyboard apertures, reverse, actual live DOM clips, separated surface/content, no filled plate, immediate hit testing, interruption and reduced mode';
 report.dataset.result='pass';
}catch(e){report.textContent='FAIL '+count+' after '+last+': '+String(e.stack||e);report.dataset.result='fail';throw e}
