// Real boot with a persisted synthetic preference. No native IPC, local
// profile or public network, and navigation stays on the normal route stack.
const report=document.getElementById('summary'),q=s=>document.querySelector(s)
const delay=ms=>new Promise(r=>setTimeout(r,ms))
async function wait(fn,label){for(let i=0;i<320;i++){if(fn())return;await delay(15)}throw Error(label)}
try{
 const original=window.fetch.bind(window)
 window.fetch=(input,init)=>new URL(typeof input==='string'?input:input.url,location.href).origin===location.origin?original(input,init):Promise.reject(Error('Fixture: network disabled'))
 localStorage.setItem('mcl.settings',JSON.stringify({onboarded:true,lang:'en',theme:'dark',motion:'full',discordRpc:false,pcAccountV2:true,startScreen:'library',hotkeys:{},rememberWindowGeometry:false,glassReduceTransparency:true}))
 localStorage.setItem('mcl.seeded','true')
 localStorage.setItem('mcl.instances',JSON.stringify([{id:'fixture',name:'QA instance',loader:'fabric',version:'1.21.4',created:1,lastPlayed:2,installedFiles:{}}]))
 localStorage.setItem('mcl.selected',JSON.stringify('fixture'))
 await import('/src/main.js')
 await wait(()=>!!q('.lib-surface')&&!q('.lib-surface').closest('[inert]'),'hydrated launcher opens Library instead of Command Center')
 await wait(()=>!q('.pc-quick-aperture')&&q('.lib-back'),'startup route not painted as orphaned transition')
 q('.lib-back').click()
 await wait(()=>!!q('.cmd-surface.launcher-idle')&&!q('.cmd-surface.launcher-idle').closest('[inert]'),'existing route history returns to Command Center')
 report.textContent='PASS hydrated startup screen + functional history';report.dataset.result='pass'
}catch(e){report.textContent='FAIL '+(e.stack||e);report.dataset.result='fail'}
