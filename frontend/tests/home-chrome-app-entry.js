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
 const original=window.fetch.bind(window)
 window.fetch=(req,init)=>new URL(typeof req==='string'?req:req.url,location.href).origin===location.origin?original(req,init):Promise.reject(Error('Fixture: network disabled'))
 const c=document.createElement('canvas');c.width=c.height=64;const ctx=c.getContext('2d');ctx.fillStyle='#386bd0';ctx.fillRect(0,0,64,64);ctx.fillStyle='#eedd99';ctx.fillRect(12,12,40,40);const avatar=c.toDataURL('image/jpeg')
 localStorage.setItem('mcl.settings',JSON.stringify({onboarded:true,lang:'en',theme:'dark',motion:'full',discordRpc:false,pcAccountV2:true,glassReduceTransparency:true,username:'FixtureUser',customAvatar:avatar,accountType:'offline'}))
 localStorage.setItem('mcl.seeded','true')
 localStorage.setItem('mcl.instances',JSON.stringify([{id:'fixture',name:'QA instance',loader:'fabric',version:'1.21.4',created:1,lastPlayed:2,installedFiles:{}}]))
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
 expect(actions(menu).map(x=>x.dataset.menuAction).join()==='about,update,data,minimize,quit','all five previous app actions preserved')
 expect(action(menu,'about')===document.activeElement&&actions(menu).slice(1).every(x=>x.disabled),'first enabled focus and real native-only action gates')
 expect(Math.abs(q('.cmd-head input').getBoundingClientRect().x-search.x)<.5&&Math.abs(q('.cmd-head input').getBoundingClientRect().width-search.width)<.5,'no search position or width shift')
 key(document.activeElement,'Escape','Escape');await wait(()=>!openNode('#pc-main-nav'),'Escape closes logo')
 await wait(()=>document.activeElement===logo,'focus restored to the upper logo')
 stage='account popup'
 avatarButton.click();menu=await activeMenu('#pc-account-menu')
 await wait(()=>menu.getBoundingClientRect().bottom<=avatarButton.getBoundingClientRect().top+1,'account menu placed above footer avatar')
 expect(menu.textContent.includes('FixtureUser')&&menu.textContent.includes('Local account')&&actions(menu).map(x=>x.dataset.menuAction).join()==='profile,switch,auth','truthful identity and existing choices')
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
 const accountSheet=await wait(()=>[...document.querySelectorAll('.modal-back:not([inert])')].find(x=>x.textContent.includes('Offline')&&x.textContent.includes('Ely.by')),'real game account chooser')
 expect(!openNode('#pc-account-menu')&&accountSheet.querySelector('.pill-group'),'switch opens existing account modes')
 const pills=[...accountSheet.querySelectorAll('.pill')],ely=pills.find(x=>x.textContent.includes('Ely.by')),offline=pills.find(x=>x.textContent.includes('Offline'))
 ely.click();await wait(()=>accountSheet.querySelector('input[type=password]'),'existing Ely.by login form (not submitted)')
 offline.click();const nick=await wait(()=>accountSheet.querySelector('input[maxlength="16"]'),'existing offline nickname field')
 change(nick,'RenamedFixture');await delay(35)
 accountSheet.querySelector('button[aria-label="Dismiss"]').click();await home()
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
 stage='non-home preserved menu'
 const library=q('[data-motion-key="c:library"]');library.click()
 await wait(()=>q('.lib-surface')&&q('.titlebar .pc-nav-trigger'),'non-home titlebar still owns its existing logo')
 const workspaceLogo=q('.titlebar .pc-nav-trigger');workspaceLogo.focus();workspaceLogo.click()
 menu=await activeMenu('#pc-main-nav');expect(actions(menu).length===5,'same shared app menu in Library')
 key(document.activeElement,'Escape','Escape');await wait(()=>!openNode('#pc-main-nav'),'Library menu Escape')
 expect(document.activeElement===workspaceLogo,'non-home focus restoration')
 report.textContent='PASS '+checks+' live Home logo/avatar and existing account/navigation checks';report.dataset.result='pass'
}catch(e){report.textContent='FAIL '+checks+' '+(e.stack||e);report.dataset.result='fail'}
