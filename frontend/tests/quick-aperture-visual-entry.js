// Optional isolated visual check of the actual shared aperture, not a mock.
const q=s=>document.querySelector(s),delay=ms=>new Promise(r=>setTimeout(r,ms)),glass=new URLSearchParams(location.search).has('glass');
async function wait(fn){for(let i=0;i<200;i++){const value=fn();if(value)return value;await delay(15)}throw Error('visual fixture timeout')}
async function frame(name,animation,p,verify){animation.pause();animation.currentTime=animation.effect.getTiming().duration*p;await delay(45);verify?.();window.__pcVisual=name;await wait(()=>window.__pcVisual==='continue');}
try{
 const oldFetch=window.fetch.bind(window);window.fetch=(input,init)=>new URL(typeof input==='string'?input:input.url,location.href).origin===location.origin?oldFetch(input,init):Promise.reject(Error('Fixture network disabled'));
 localStorage.setItem('mcl.settings',JSON.stringify({onboarded:true,lang:'ru',theme:glass?'liquid-glass':'dark',motion:'full',discordRpc:false,pcAccountV2:true,glassReduceTransparency:!glass,effectSpeed:glass?.5:1}));localStorage.setItem('mcl.seeded','true');localStorage.setItem('mcl.instances',JSON.stringify([{id:'fixture',name:'QA instance',loader:'fabric',version:'1.21.4',created:1,lastPlayed:2,installedFiles:{}}]));localStorage.setItem('mcl.selected',JSON.stringify('fixture'));
 await import('/src/main.js');await wait(()=>q('.home-quick[data-motion-key="c:settings"]'));await document.fonts.ready;await delay(120);
 // The browser cannot provide actual desktop Acrylic. Inject only the
 // native-confirmed CSS flag in this isolated fixture to verify layering.
 if(glass){const root=document.documentElement;root.dataset.material='acrylic';root.dataset.transparency='on';root.dataset.glass='full';await delay(50);for(const role of ['base','surface','liquid','floating'])if(!getComputedStyle(root).getPropertyValue('--pc-glass-'+role).trim())throw Error('Missing glass role '+role)}
 q('.home-quick[data-motion-key="c:settings"]').click();const open=await wait(()=>q('.pc-aperture-outline')?.getAnimations().find(x=>x.id==='pc-aperture'));
 await frame('open-early',open,.30);await frame('open-mid',open,.53,()=>{
 if(glass){const pane=q('.cc-frame'),home=q('.pc-quick-home-source');if(!pane?.style.backgroundColor.includes('--pc-glass-liquid')||!home?.style.clipPath.includes('pc-quick-outside-')||!pane.style.clipPath.includes('pc-quick-clip-'))throw Error('Glass opening did not preserve clips/material '+JSON.stringify({theme:document.documentElement.dataset.theme,material:document.documentElement.dataset.material,transparency:document.documentElement.dataset.transparency,background:pane?.style.backgroundColor,home:home?.style.clipPath,pane:pane?.style.clipPath}));if(Math.abs(new DOMMatrix(getComputedStyle(pane).transform).a-1)>.001)throw Error('Glass content scaled')}});
 open.finish();await wait(()=>!q('.pc-quick-aperture'));
 q('.cc-history button:first-child').click();const close=await wait(()=>q('.pc-aperture-outline')?.getAnimations().find(x=>x.id==='pc-aperture'));
 await frame('close-mid',close,.47,()=>{
 if(glass){const pane=q('.cc-frame'),home=q('.cmd-surface.launcher-idle');if(!pane?.style.backgroundColor.includes('--pc-glass-liquid')||!home?.style.clipPath.includes('pc-quick-outside-'))throw Error('Glass return did not use complementary clips/material '+JSON.stringify({background:pane?.style.backgroundColor,home:home?.style.clipPath,material:document.documentElement.dataset.material}))}});
 await frame('close-late',close,.70);close.finish();await wait(()=>!q('.pc-quick-aperture'));
 if(q('[data-pc-quick-masked]')||q('.pc-quick-source')||q('.cmd-surface.launcher-idle')?.style.clipPath)throw Error('Retained visual state after completion');
 q('#summary').textContent='PASS visual fixture'+(glass?' (native material CSS contract simulated only)':'');q('#summary').dataset.result='pass';
}catch(e){q('#summary').textContent=String(e.stack||e);q('#summary').dataset.result='fail'}
