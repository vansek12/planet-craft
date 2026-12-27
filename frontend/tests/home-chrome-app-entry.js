// Real App UI and disposable browser profile. No Tauri/update backend,
// real account, external network or Minecraft process is accessed.
const q=s=>document.querySelector(s),report=q('#summary');let checks=0,stage='boot'
const delay=ms=>new Promise(r=>setTimeout(r,ms))
const expect=(v,l)=>{++checks;if(!v)throw Error(stage+': '+l)}
async function wait(fn,label,ms=5000){for(let i=0;i<ms/20;i++){const v=fn();if(v)return v;await delay(20)}throw Error(stage+': '+label)}
const key=(node,key,code,mods={})=>node.dispatchEvent(new KeyboardEvent('keydown',{key,code,...mods,bubbles:true,cancelable:true}))
const openNode=s=>{const el=q(s);return el?.isConnected&&!el.inert&&el.getClientRects().length?el:null}
const actions=m=>[...m.querySelectorAll('[data-menu-action]')]
const activeMenu=s=>wait(()=>openNode(s),'live '+s)
const action=(m,id)=>m.querySelector('[data-menu-action="'+id+'"]')
const home=()=>wait(()=>openNode('.cmd-logo-trigger')&&openNode('.home-account-trigger')&&!q('.cc-frame'),'Command Center')
const change=(el,v)=>{el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}))}
try{
 const ru=location.search.includes('home-ru'),instanceName=ru?'Моя сборка':'QA instance'
 const original=window.fetch.bind(window)
 window.fetch=(req,init)=>new URL(typeof req==='string'?req:req.url,location.href).origin===location.origin?original(req,init):Promise.reject(Error('Fixture: network disabled'))
 const c=document.createElement('canvas');c.width=c.height=64;const ctx=c.getContext('2d');ctx.fillStyle='#386bd0';ctx.fillRect(0,0,64,64);ctx.fillStyle='#eedd99';ctx.fillRect(12,12,40,40);const avatar=c.toDataURL('image/jpeg')
 localStorage.setItem('mcl.settings',JSON.stringify({onboarded:true,lang:ru?'ru':'en',theme:'dark',motion:'full',discordRpc:false,pcAccountV2:true,glassReduceTransparency:true,username:'FixtureUser',customAvatar:avatar,accountType:'offline'}))
 localStorage.setItem('mcl.seeded','true')
 localStorage.setItem('mcl.instances',JSON.stringify([{id:'fixture',name:instanceName,iconUrl:'/icons/3d/globe.png',loader:'fabric',version:'1.21.4',created:1,lastPlayed:Date.now()-840000,installedFiles:{}}]))
 localStorage.setItem('mcl.selected',JSON.stringify('fixture'))
 await import('/src/main.js');await home();await document.fonts.ready
 stage='top logo'
 let logo=q('.cmd-logo-trigger'),avatarButton=q('.home-account-trigger')
 const search=q('.cmd-head input').getBoundingClientRect()
 expect(document.querySelectorAll('.cmd-logo-trigger').length===1&&!q('.titlebar .pc-nav-trigger'),'no duplicate bottom brand')
 expect(logo.getAttribute('aria-controls')==='pc-main-nav','real top trigger controls shared logo menu')
 expect(avatarButton.getAttribute('aria-label').includes('FixtureUser')&&avatarButton.querySelector('img')?.src===avatar,'actual active nickname and supplied local avatar')
 logo.focus();logo.click()
 let menu=await activeMenu('#pc-main-nav')
 await wait(()=>Number.parseFloat(menu.style.top)>20,'menu measured below actual top anchor')
 expect(menu.getBoundingClientRect().top>=logo.getBoundingClientRect().bottom-1,'logo menu opens from top')
 expect(actions(menu).map(x=>x.dataset.menuAction).join()==='about,update,data,support,minimize,quit','all previous app actions plus Telegram support')
 expect(action(menu,'about')===document.activeElement&&actions(menu).slice(1).every(x=>x.disabled),'first enabled focus and real native-only action gates')
 expect(Math.abs(q('.cmd-head input').getBoundingClientRect().x-search.x)<.5&&Math.abs(q('.cmd-head input').getBoundingClientRect().width-search.width)<.5,'no search position or width shift')
 key(document.activeElement,'Escape','Escape');await wait(()=>!openNode('#pc-main-nav'),'Escape closes logo')
 await wait(()=>document.activeElement===logo,'focus restored to the upper logo')
 stage='account popup'
 avatarButton.click();menu=await activeMenu('#pc-account-menu')
 await wait(()=>menu.getBoundingClientRect().bottom<=avatarButton.getBoundingClientRect().top+1,'account menu placed above footer avatar')
 expect(menu.textContent.includes('FixtureUser')&&menu.textContent.includes(ru?'Локальный аккаунт':'Local account')&&actions(menu).map(x=>x.dataset.menuAction).join()==='profile,switch,auth','truthful identity and existing choices')
 expect(document.activeElement===action(menu,'profile'),'profile action initially focused')
 key(document.activeElement,'ArrowDown','ArrowDown');expect(document.activeElement===action(menu,'switch'),'arrow focus')
 key(document.activeElement,'End','End');expect(document.activeElement===action(menu,'auth'),'End reaches auth action')
 key(document.activeElement,'Home','Home');expect(document.activeElement===action(menu,'profile'),'Home reaches first action')
 key(document.activeElement,'Escape','Escape');await wait(()=>!openNode('#pc-account-menu'),'account Escape closes')
 await wait(()=>document.activeElement===avatarButton,'focus restored to actual avatar')
 // Capture outside click before the new anchor; no two live menus.
 avatarButton.click();await activeMenu('#pc-account-menu')
 logo.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));logo.click()
 await activeMenu('#pc-main-nav');expect(!openNode('#pc-account-menu'),'switching anchors leaves only one interactive menu')
 q('.cmd-head input').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));await wait(()=>!openNode('#pc-main-nav'),'outside closes')
 stage='existing game account chooser'
 avatarButton.click();menu=await activeMenu('#pc-account-menu');action(menu,'switch').click()
 const accountSheet=await wait(()=>[...document.querySelectorAll('.modal-back:not([inert])')].find(x=>x.textContent.includes(ru?'Офлайн':'Offline')&&x.textContent.includes('Ely.by')),'real game account chooser')
 expect(!openNode('#pc-account-menu')&&accountSheet.querySelector('.pill-group'),'switch opens existing account modes')
 const pills=[...accountSheet.querySelectorAll('.pill')],ely=pills.find(x=>x.textContent.includes('Ely.by')),offline=pills.find(x=>x.textContent.includes(ru?'Офлайн':'Offline'))
 ely.click();await wait(()=>accountSheet.querySelector('input[type=password]'),'existing Ely.by login form (not submitted)')
 offline.click();const nick=await wait(()=>accountSheet.querySelector('input[maxlength="16"]'),'existing offline nickname field')
 change(nick,'RenamedFixture');await delay(35)
 accountSheet.querySelector('button[aria-label="Dismiss"],button[aria-label="Закрыть уведомление"]').click();await home()
 await wait(()=>q('.home-account-trigger').getAttribute('aria-label').includes('RenamedFixture'),'actual account identity updates avatar trigger')
 avatarButton=q('.home-account-trigger')
 stage='profile and authentication routes'
 avatarButton.click();menu=await activeMenu('#pc-account-menu');action(menu,'profile').click()
 await wait(()=>q('#cc-tab-profile')?.getAttribute('aria-selected')==='true','Profile action opens actual Control Center profile')
 key(document.activeElement,'Escape','Escape');await home()
 avatarButton=q('.home-account-trigger');avatarButton.click();menu=await activeMenu('#pc-account-menu');action(menu,'auth').click()
 await wait(()=>q('#cc-tab-profile')?.getAttribute('aria-selected')==='true'&&q('.cc-pane input[type=password]'),'authorization action reveals existing Planet Craft form')
 expect(!q('.modal-back:not([inert])')&&!openNode('#pc-account-menu'),'no duplicate auth modal or parallel popup')
 key(document.activeElement,'Escape','Escape');await home()
 stage='existing app menu action'
 logo=q('.cmd-logo-trigger');logo.click();menu=await activeMenu('#pc-main-nav');action(menu,'about').click()
 await wait(()=>q('.pc-about-sheet'),'preserved About action opens existing dialog')
 key(document.activeElement,'Escape','Escape');await home()
 stage='home link and friend count'
 const library=q('[data-motion-key="c:library"]');library.click()
 await wait(()=>q('.lib-surface')&&q('.titlebar .pc-nav-trigger'),'non-home titlebar still owns its existing logo')
 const workspaceLogo=q('.titlebar .pc-nav-trigger');workspaceLogo.focus();workspaceLogo.click()
 await home()
 await wait(()=>!openNode('.lib-surface'),'Library exit transition')
 expect(!openNode('#pc-main-nav'),'Library logo returns straight to Home')
 const counter=await wait(()=>openNode('.home-footer-left .pc-friend-count'),'friends beside avatar')
 expect(counter.textContent.trim()==='0'&&counter.previousElementSibling.matches('.home-account-trigger'),'empty personal friend count next to account')
 counter.click()
 await wait(()=>openNode('.titlebar .pc-home-link'),'open Friends via counter')
 q('.pc-home-link').click()
 await home()
 const capture=async name=>{
   if(!location.search.includes('home-visual'))return
   await delay(400);window.__pcVisual=(ru?'home-ru-':'home-')+name
   await wait(()=>window.__pcVisual==='continue','snapshot '+name)
 }
 stage='New Year and OLED'
 const settingRow=await wait(()=>openNode('[data-motion-key="c:settings"]'),'settings')
 settingRow.click()
 const root=document.documentElement
 await wait(()=>openNode('.cc-frame'),'settings window')
 q('[data-tab="appearance"]').click()
 const chooseTheme=async name=>{
   const el=await wait(()=>q('[data-choice="'+name+'"] input[name="cc-theme"]'),name)
   el.closest('details')?.setAttribute('open','');el.click()
   await wait(()=>root.dataset.themeChoice===name,'set '+name)
 }
 await chooseTheme('light')
 await chooseTheme('seasonal')
 const lights=await wait(()=>q('.pc-shell>.pc-garland'),'lights')
 expect(root.dataset.theme==='light'&&!q('.seasonal-wallpaper')&&getComputedStyle(lights).pointerEvents==='none','holiday lights retain light palette and input')
 const select=async(id,i)=>{
   const trigger=await wait(()=>openNode('#'+id),id)
   trigger.scrollIntoView({block:'center'});await delay(60);trigger.click()
   const item=await wait(()=>openNode('#'+id+'-opt-'+i),id+' option')
   if(id==='pc-new-year'){
    await delay(550)
    const m=q('#pc-new-year-menu'),last=m.querySelectorAll('[role=option]')[2]
    await capture('lights-menu')
    const gap=Math.round(m.getBoundingClientRect().bottom-last.getBoundingClientRect().bottom)
    expect(gap>=0&&gap<=10&&m.scrollWidth<=m.clientWidth&&m.scrollHeight<=m.clientHeight,'compact options gap='+gap+' size='+m.clientWidth+'x'+m.clientHeight+' content='+m.scrollWidth+'x'+m.scrollHeight)
   }
   item.click();await delay(120)
 }
 await capture('lights')
 await select('pc-new-year',1)
 expect(lights.querySelector('i').style.getPropertyValue('--light')==='#ffd17a','warm bulb variant applied')
 await select('pc-winter',2)
 expect(!q('.pc-frost')&&!!q('.pc-garland'),'lights only')
 await select('pc-winter',1)
 expect(q('.pc-shell[data-winter=frost]>.pc-frost'),'frost only')
 await select('pc-winter',0)
 expect(getComputedStyle(q('.pc-frost')).pointerEvents==='none','decorations pass through input')
 await capture('seasonal-settings')
 key(document.activeElement,'Escape','Escape');await home()
 expect(getComputedStyle(q('.pc-shell.in-command .cmd-surface'),'::before').backgroundImage.includes('url('),'snow backdrop')
 const snow=()=>getComputedStyle(q('.pc-shell.in-command .cmd-surface'),'::before').animationName
 const activeSnow=root.dataset.motion==='full'&&innerHeight>=380&&matchMedia('(prefers-reduced-motion:no-preference)').matches
 expect(snow()===(activeSnow?'pc-snowfall':'none'),'one snow animation only at full motion and sufficient height')
 if(activeSnow){
  const style=getComputedStyle(q('.pc-shell.in-command .cmd-surface'),'::before')
  const travel=-parseFloat(style.top),seconds=parseFloat(style.animationDuration)
  expect(travel===320&&travel/seconds>12&&travel/seconds<15,'seamless snow drift')
 }
 const rim=getComputedStyle(q('.home-resume .resume-play'),'::before')
 expect(rim.display!=='none'&&rim.content!=='none'&&rim.backgroundImage.includes('linear-gradient'),'seasonal play rim')
 for(const flag of ['pcInactive','paused','effectsPaused','pcGameActive']){
  const previous=root.dataset[flag]
  root.dataset[flag]='true'
  expect(snow()==='none','snow stopped with '+flag)
  if(previous===undefined)delete root.dataset[flag];else root.dataset[flag]=previous
 }
 await capture('seasonal')
 q('[data-motion-key="c:settings"]').click();await wait(()=>openNode('.cc-frame'),'dark holiday')
 q('[data-tab="appearance"]').click()
 await chooseTheme('dark');await chooseTheme('seasonal')
 key(document.activeElement,'Escape','Escape');await home()
 await capture('winter-dark')
 q('[data-motion-key="c:settings"]').click();await wait(()=>openNode('.cc-frame'),'appearance')
 q('[data-tab="appearance"]').click()
 await chooseTheme('oled')
 expect(!q('.pc-frost')&&!q('.pc-shell>.pc-garland')&&!q('.pc-shell>.pc-saved-wallpaper')&&getComputedStyle(root).getPropertyValue('--pc-solid-base').trim()==='#000','black canvas without holiday or wallpaper')
 await capture('oled-settings')
 key(document.activeElement,'Escape','Escape');await home();await capture('oled-default')
 q('[data-motion-key="c:settings"]').click();await wait(()=>openNode('.cc-frame'),'Home settings')
 stage='Home card and Play'
 q('[data-tab="home"]').click()
 await wait(()=>openNode('#cc-card-mode'),'card controls')
 q('.cc-pane').scrollTop=0;await capture('home-controls')
 expect(q('.cc-page-home').scrollWidth<=q('.cc-pane').clientWidth+1,'Home page fits the viewport')
 await select('cc-card-mode',1)
 await wait(()=>q('.pc-card-sample [data-halftone-mode="static"]'),'still art')
 await select('cc-card-mode',3)
 expect(!q('.pc-card-sample .pc-dynamic-halftone')&&root.dataset.pcDither==='off','card off synchronized with effects')
 await select('cc-card-mode',2)
 expect(!!q('.pc-card-sample .pc-resume-wash')&&root.dataset.pcDither==='on','tinted art enabled')
 const faded=q('#cc-homeCardOpacity');change(faded,'45');await delay(40)
 expect(q('.pc-card-sample .pc-resume-wash').style.opacity==='0.45','opacity applies')
 await select('cc-homePlayStyle',4)
 const custom=await wait(()=>openNode('.cc-page-home .pc-scheme-color input'),'custom Play color')
 change(custom,'#27ae83');key(custom,'Enter','Enter');custom.blur();await delay(100)
 expect(getComputedStyle(q('.pc-card-sample .resume-play')).backgroundColor==='rgb(39, 174, 131)','independent Play color')
 await select('cc-homePlayStyle',1);await select('cc-homePlayShape',2)
 await select('cc-homePlayContent',2);await select('cc-homePlaySize',2)
 await select('cc-friends-count',2)
 key(document.activeElement,'Escape','Escape');await home()
 const play=await wait(()=>openNode('.home-resume .resume-play'),'custom play')
 const style=getComputedStyle(play)
 expect(style.borderRadius==='5px'&&play.offsetWidth===46&&style.backgroundColor!=='rgb(250, 250, 250)','play shape, size, color '+[style.borderRadius,play.offsetWidth,style.backgroundColor])
 expect(getComputedStyle(play.querySelector('.launch-action-copy>span:last-child')).display==='none'&&play.getAttribute('aria-label').includes(instanceName),'accessible icon-only play')
 expect(!q('.pc-friend-count')&&q('.home-resume .pc-resume-wash'),'Home reflects preferences')
 await capture('oled')
 report.textContent='PASS '+checks+' live Home logo/avatar and existing account/navigation checks';report.dataset.result='pass'
}catch(e){report.textContent='FAIL '+checks+' '+(e.stack||e);report.dataset.result='fail'}
