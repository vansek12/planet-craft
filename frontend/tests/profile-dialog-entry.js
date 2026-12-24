// Real App renderer and local disposable fixture; no Tauri IPC or account.
// Tests the user's actual settings, action menu, error notification, and nested
// create/icon sheet entry points. Clipboard is in-memory (never system data).
const q=s=>document.querySelector(s),report=q('#summary');let checks=0,stage='boot',copied=''
const delay=ms=>new Promise(r=>setTimeout(r,ms))
const expect=(v,l)=>{++checks;if(!v)throw Error(stage+': '+l)}
async function wait(fn,label,ms=5500){for(let i=0;i<ms/20;i++){const v=fn();if(v)return v;await delay(20)}throw Error(stage+': '+label)}
const clickText=(container,text)=>{const b=[...container.querySelectorAll('button')].find(x=>x.textContent.trim()===text);if(!b)throw Error(stage+': missing '+text);b.focus();b.click();return b}
function input(node,value){node.value=value;node.dispatchEvent(new Event('input',{bubbles:true}))}
const row=id=>q('.cmd-surface.launcher-idle .home-quick[data-motion-key="c:'+id+'"]')
const key=(node,key,code,mods={})=>node.dispatchEvent(new KeyboardEvent('keydown',{key,code,...mods,bubbles:true,cancelable:true}))
function drop(text,name='fixture.json'){
 const tray=new DataTransfer();tray.items.add(new File([text],name,{type:'application/json'}))
 q('.pc-profile-drop').dispatchEvent(new DragEvent('drop',{dataTransfer:tray,bubbles:true,cancelable:true}))
}
try{
 const original=window.fetch.bind(window)
 window.fetch=(req,init)=>new URL(typeof req==='string'?req:req.url,location.href).origin===location.origin?original(req,init):Promise.reject(Error('Fixture: network disabled'))
 Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{copied=text}},configurable:true})
 localStorage.setItem('mcl.settings',JSON.stringify({onboarded:true,lang:'en',theme:'dark',motion:'off',discordRpc:false,pcAccountV2:true,glassReduceTransparency:true,accentColor:'#1bd96a',customBg:''}))
 localStorage.setItem('mcl.seeded','true')
 localStorage.setItem('mcl.instances',JSON.stringify([{id:'fixture',name:'QA instance',loader:'fabric',version:'1.21.4',created:1,lastPlayed:2,installedFiles:{}}]))
 localStorage.setItem('mcl.selected',JSON.stringify('fixture'))
 await import('/src/main.js')
 await wait(()=>row('settings'),'Command Center ready')
 if(!new URLSearchParams(location.search).has('notifications')){
 stage='profiles'
 row('settings').click();await wait(()=>q('#cc-tab-profiles'),'settings ready');q('#cc-tab-profiles').click()
 const field=await wait(()=>q('#pc-profile-create-name'),'real profile controls')
 input(field,'Fixture');await delay(30);clickText(q('.cc-frame'),'Save new')
 await wait(()=>q('.pc-profile-card'),'saved profile appears')
 expect(q('.pc-profile-card .cc-theme-thumb')&&q('.pc-profile-active')&&!q('.pc-profile-pending'),'real thumbnail and active label')
 clickText(q('.cc-frame'),'Copy profile JSON');await wait(()=>copied.startsWith('{'),'actual export clipboard')
 const portable=JSON.parse(copied)
 expect(portable.name==='Fixture'&&portable.values.theme==='dark'&&!Object.hasOwn(portable.values,'pcToken')&&!Object.hasOwn(portable,'wallpaper'),'export includes approved visual values only')
 let bad={name:'Unsafe',values:{...portable.values,pcToken:'not-a-real-secret'}}
 drop(JSON.stringify(bad));await wait(()=>q('.cc-frame').textContent.includes('Invalid appearance settings'),'invalid file rejected')
 expect(!q('.pc-profile-pending')&&document.documentElement.dataset.theme==='dark'&&document.querySelectorAll('.pc-profile-card').length===1,'invalid import has no side effect')
 const incoming={name:'Imported',values:{...portable.values,theme:'light',accentColor:'#4f9cff'}}
 drop(JSON.stringify(incoming));await wait(()=>q('.pc-profile-pending'),'valid file preview')
 expect(q('.pc-profile-pending .cc-theme-thumb')&&q('.pc-profile-pending').textContent.includes('#4f9cff')&&document.documentElement.dataset.theme==='dark'&&document.querySelectorAll('.pc-profile-card').length===1,'file preview displays theme/accent before apply')
 clickText(q('.pc-profile-pending'),'Save and apply');await wait(()=>document.documentElement.dataset.theme==='light','applied file through UI')
 expect(document.querySelectorAll('.pc-profile-card').length===2&&q('.pc-profile-active')?.closest('.pc-profile-card').textContent.includes('Imported'),'import saved and active')
 clickText(q('.cc-frame'),'Undo application');await wait(()=>document.documentElement.dataset.theme==='dark','undo restores previous real appearance')
 expect(q('.pc-profile-active')?.closest('.pc-profile-card').textContent.includes('Fixture'),'original active profile restored')
 stage='dialogs'
 // The previous-category arrow now intentionally travels category history.
 // Escape is the app's actual "close Settings" keyboard path from any tab.
 key(document.activeElement,'Escape','Escape');await wait(()=>row('create')&&!q('.cc-frame'),'Escape returns to launcher from profile settings')
 row('create').click();const create=await wait(()=>q('.pc-create-panel'),'create sheet')
 const custom=create.querySelector('.create-opt');custom.click()
 const decorator=await wait(()=>[...create.querySelectorAll('button')].find(x=>x.textContent.trim()==='Decorate'),'create custom icon button')
 decorator.focus();decorator.click()
 const editor=await wait(()=>q('.icon-editor-preview')?.closest('.modal-back'),'actual icon editor sheet')
 const covered=create.closest('.modal-back')
 await wait(()=>covered.hasAttribute('data-pc-modal-covered'),'lower sheet covered by coordinator')
 expect(covered.getAttribute('aria-hidden')==='true'&&getComputedStyle(covered).visibility==='hidden'&&getComputedStyle(covered).backgroundColor==='rgba(0, 0, 0, 0)','old form and scrim no longer painted')
 expect(getComputedStyle(editor).visibility==='visible'&&editor.contains(document.activeElement),'true higher-z dialog handles focus')
 key(document.activeElement,'Escape','Escape');await wait(()=>!editor.isConnected,'Escape closes top sheet only')
 await wait(()=>!covered.hasAttribute('data-pc-modal-covered')&&getComputedStyle(covered).visibility==='visible','prior sheet restored')
 expect(create.isConnected&&create.contains(document.activeElement),'focus returned into underlying form')
 key(document.activeElement,'Escape','Escape');await wait(()=>!q('.pc-create-panel'),'Escape closes prior sheet')
 }
 stage='action menu and notification'
 const nativeErrors=()=>[...document.querySelectorAll('.toast.error')].filter(el=>el.querySelector('.pc-notification-copy')?.textContent.trim()==='Error: Tauri API unavailable (run via tauri dev)')
 async function openFolder(){
  const build=await wait(()=>q('.cmd-row[data-motion-key="b:fixture"]'),'real fixture build')
  build.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))
  const panel=await wait(()=>q('.cmd-action-panel'),'actual action menu')
  expect(panel.querySelectorAll('.pc-action-group').length>=2&&panel.querySelector('.pc-action-group-title'),'grouped real instance commands')
  const folder=[...panel.querySelectorAll('.pc-action-label')].find(x=>x.textContent.trim()==='Open folder')?.closest('button')
  if(!folder)throw Error('real folder action missing')
  folder.focus();folder.click();await wait(()=>!q('.cmd-action-panel'),'action executes/dismisses')
  await wait(()=>nativeErrors().find(el=>el.querySelector('.pc-technical-details')),'actual unavailable native command generates diagnostic details')
 }
 await openFolder();const error=nativeErrors()[0],firstDetail=error.querySelector('pre').textContent
 await openFolder()
 await wait(()=>error.querySelector('pre')?.textContent!==firstDetail,'second actual diagnostic arrives')
 expect(nativeErrors().length===1&&nativeErrors()[0]===error,'duplicate identical failure updates one existing notification')
 error.querySelector('summary').click();expect(error.querySelector('details').open,'technical details expandable')
 clickText(error,'Copy diagnostics')
 await wait(()=>copied.includes('"code"')&&copied.includes('"operation"'),'copy actual safe diagnostic metadata')
 const detail=JSON.parse(copied);expect(!!detail.id&&!!detail.code&&!Object.hasOwn(detail,'stack')&&!Object.hasOwn(detail,'message'),'copied record is genuine allowlisted diagnostic')
 error.querySelector('button[aria-label="Dismiss"]').click()
 await wait(()=>!error.isConnected,'error dismissed')
 report.textContent='PASS '+checks+' live profile/import/undo, modal focus and diagnostic/action assertions';report.dataset.result='pass'
}catch(e){report.textContent='FAIL '+checks+' '+(e.stack||e)+'; notifications='+JSON.stringify([...document.querySelectorAll('.toast.error')].map(el=>[el.querySelector('.pc-notification-copy')?.textContent,el.querySelector('pre')?.textContent]));report.dataset.result='fail'}
