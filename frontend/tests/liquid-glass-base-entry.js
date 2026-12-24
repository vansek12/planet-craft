// Real renderer in a disposable browser profile. Supply only the compositor
// result, not a fake desktop. The native integration test owns OS paint.
const q=s=>document.querySelector(s),root=document.documentElement,d=root.dataset,report=q('#summary')
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
async function wait(f,msg){for(let i=0;i<200;i++){const value=f();if(value)return value;await sleep(20)}throw Error(msg)}
let n=0
function ok(x,msg){n++;if(!x)throw Error(msg)}
const cv=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
function rgba(color){cv.clearRect(0,0,1,1);cv.fillStyle=color;cv.fillRect(0,0,1,1);return [...cv.getImageData(0,0,1,1).data]}
const bg=el=>rgba(getComputedStyle(el).backgroundColor)
const roleEl=document.createElement('span');roleEl.style.cssText='position:fixed;pointer-events:none;visibility:hidden'
const levels=['base','surface','liquid','floating']
function role(key){roleEl.style.backgroundColor='var(--pc-glass-'+key+')';return bg(roleEl)}
const tick=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
const row=id=>q('.cmd-surface.launcher-idle .home-quick[data-motion-key="c:'+id+'"]')
async function checkPage(id,sel,back){
 (await wait(()=>row(id),id+' source')).click()
 const pane=await wait(()=>q(sel),id+' destination');await wait(()=>!q('.pc-quick-aperture'),id+' finished')
 d.material='acrylic';await tick()
 const shell=q('.pc-shell')
 ok(bg(shell)[3]===role('base')[3],id+' host did not use base tint: '+[bg(shell),role('base')])
 ok(bg(pane)[3]===0,id+' painted a second full-page material: '+bg(pane))
 ok(getComputedStyle(pane).filter==='none',id+' filtered actual text')
 q(back).click();await wait(()=>row(id),'return from '+id);await tick()
}
try{
 // The runner installs OS media overrides before navigating to the actual case.
 if(location.search!=='?glass-base=ready')await new Promise(()=>{})
 const oldFetch=window.fetch.bind(window);window.fetch=(x,o)=>new URL(typeof x==='string'?x:x.url,location.href).origin===location.origin?oldFetch(x,o):Promise.reject(Error('Fixture network disabled'))
 const wallpaper=document.createElement('canvas');wallpaper.width=32;wallpaper.height=24;const wp=wallpaper.getContext('2d');wp.fillStyle='#ff3300';wp.fillRect(0,0,32,24);const jpg=wallpaper.toDataURL('image/jpeg');
 localStorage.setItem('mcl.settings',JSON.stringify({customBg:jpg,onboarded:true,theme:'liquid-glass',lang:'en',motion:'off',glassMatte:12,glassReduceTransparency:false,discordRpc:false,pcAccountV2:true}))
 localStorage.setItem('mcl.seeded','true')
 await import('/src/main.js');await wait(()=>row('settings'),'actual Command Center');document.body.append(roleEl)
 ok(d.theme==='liquid-glass','stored theme');ok(!q('.pc-saved-wallpaper'),'selected wallpaper does not cover requested live desktop');ok(JSON.parse(localStorage.getItem('mcl.settings')).customBg===jpg,'saved wallpaper preference retained')
 for(const mode of ['opaque','mica','acrylic']){
  d.transparency='on';d.material=mode;await tick()
  const colors=levels.map(role),alpha=colors.map(x=>x[3])
  ok(new Set(colors.map(String)).size===4,mode+' material hierarchy')
  ok(mode==='acrylic'?alpha.every(a=>a<255):(alpha[0]===255&&alpha[1]===255&&alpha[2]<255&&alpha[3]<255),mode+' alpha guard: only in-app materials transmit without native '+alpha)
  ok(bg(q('.pc-shell'))[3]===alpha[0],mode+' Command uses base '+bg(q('.pc-shell')))
  ok(getComputedStyle(q('.pc-shell')).backgroundImage==='none',mode+' static window uses no image')
 }
 const soft=role('base')[3];ok(soft<Math.round(255*.5),'native tint no longer hides majority of OS material') ;root.style.setProperty('--glass-matte','1');ok(role('base')[3]===255&&soft<255,'live matte')
 root.style.setProperty('--glass-matte','.12');d.transparency='off';ok(levels.every(k=>role(k)[3]===255),'explicit opaque')
 d.transparency='on';ok(getComputedStyle(q('.cmd-head input')).filter==='none','sharp Command input'); ok(getComputedStyle(q('.cmd-head'),'::after').boxShadow==='none','search has no duplicate outline')
 await checkPage('library','.lib-surface','.lib-back')
 await checkPage('catalog','.cat-stage>.cat-surface','.titlebar button[aria-label=Back]')
 await checkPage('settings','.cc-frame','.cc-history button:first-child')
 row('settings').click();await wait(()=>q('[data-choice="dark"] input[name="cc-theme"]'),'theme selector')
 q('[data-choice="dark"] input[name="cc-theme"]').click()
 await wait(()=>q('.pc-saved-wallpaper'),'retained wallpaper restored in Dark theme')
 ok(JSON.parse(localStorage.getItem('mcl.settings')).customBg===jpg,'wallpaper value never rewritten')
 report.textContent='PASS actual Liquid Glass base routes, '+n+' checks; 4 material levels, backing guard, matte and no double paint.';report.dataset.result='pass'
}catch(e){report.textContent=String(e.stack||e);report.dataset.result='fail'}
