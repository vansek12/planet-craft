// Isolated App with desktop transparency unavailable. No native calls or user state.
const q=s=>document.querySelector(s),root=document.documentElement,report=q('#summary')
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
async function wait(f,msg){for(let i=0;i<200;i++){const value=f();if(value)return value;await sleep(20)}throw Error(msg)}
const snapshot=async name=>{await sleep(400);window.__pcVisual='lg-'+name;await wait(()=>window.__pcVisual==='continue','capture '+name)}
const filters=()=>document.querySelectorAll('svg[data-pc-wxperia-ready=true] filter').length
const css=(s,prop)=>getComputedStyle(q(s))[prop]
const metrics={}
try{
 if(!location.search.includes('glass-local'))await new Promise(()=>{})
 const fetchLocal=window.fetch.bind(window)
 window.fetch=(x,o)=>new URL(typeof x==='string'?x:x.url,location.href).origin===location.origin?fetchLocal(x,o):Promise.reject(Error('offline'))
 localStorage.setItem('mcl.settings',JSON.stringify({onboarded:true,theme:'dark',lang:'ru',motion:'full',glassMatte:12,glassReduceTransparency:false,discordRpc:false,pcAccountV2:true}))
 localStorage.setItem('mcl.seeded','true')
 localStorage.setItem('mcl.instances',JSON.stringify([{id:'first',name:'Моя сборка',iconUrl:'/icons/3d/globe.png',loader:'fabric',version:'26.3',lastPlayed:Date.now()-840000,installedFiles:{}},{id:'second',name:'Основная сборка',iconUrl:'/icons/3d/fox.png',loader:'fabric',version:'26.3',lastPlayed:Date.now()-3600000,installedFiles:{}}]))
 localStorage.setItem('mcl.selected','"first"')
 await import('/src/main.js')
 const home=()=>wait(()=>q('.home-resume .resume-play')&&!q('.cc-frame'),'home')
 await home();await sleep(450)
 metrics.darkFilters=filters()
 metrics.darkDisplacementNodes=document.querySelectorAll('feDisplacementMap').length
 q('[data-motion-key="c:settings"]').click();await wait(()=>q('[data-tab=appearance]'),'settings')
 q('[data-tab=appearance]').click()
 const theme=await wait(()=>q('[data-choice="liquid-glass"] input'),'Liquid Glass')
 theme.closest('details').open=true;theme.click();await sleep(300)
 const reduce=await wait(()=>q('[aria-labelledby="glass-transparency-label"]'),'reduce transparency')
 reduce.click()
 await wait(()=>root.dataset.glass==='low'&&!filters()&&root.dataset.pcInternalGlass==='false','manual disable')
 if(!q('#pc-glassRefraction')?.disabled)throw Error('refraction should be disabled')
 reduce.click()
 await wait(()=>root.dataset.glass==='full'&&filters()===5,'restore lenses')
 if(q('#pc-glassRefraction').disabled||!q('#glass-matte').disabled)throw Error('local and desktop controls')
 await snapshot('settings')
 const glow=el=>{
   const style=getComputedStyle(el,'::before')
   return style.content!=='none'&&style.display!=='none'&&Number(style.opacity)>0&&style.backgroundImage.includes('linear-gradient')
 }
 const dismiss=()=>document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true,cancelable:true}))
 q('[data-tab=home]').click()
 const toggle=await wait(()=>q('[aria-labelledby=cc-play-glow]'),'home glow control')
 if(!glow(q('.pc-glow-sample')))throw Error('preview missing')
 toggle.click();await sleep(100)
 if(root.dataset.pcPlayGlow!=='off'||glow(q('.pc-glow-sample')))throw Error('preview did not disable')
 dismiss();await home()
 if(glow(q('.home-resume .resume-play')))throw Error('Play glow did not turn off')
 q('[data-motion-key="c:settings"]').click();await wait(()=>q('[data-tab=effects]'),'effects tab')
 q('[data-tab=effects]').click()
 const restore=await wait(()=>q('#cc-effect-chromaticGlowEnabled'),'effects glow control')
 if(restore.getAttribute('aria-checked')!=='false')throw Error('effect switches out of sync')
 restore.click();await sleep(100)
 if(!glow(q('.pc-glow-sample')))throw Error('effect did not enable')
 restore.scrollIntoView({block:'center'});await snapshot('glow')
 document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true,cancelable:true}))
 await home();await sleep(1150);await snapshot('home')
 if(!glow(q('.home-resume .resume-play')))throw Error('Play glow missing under glass')
 metrics.glassFilters=filters()
 metrics.glass=root.dataset.glass
 metrics.transparency=root.dataset.transparency
 metrics.play=css('.resume-play .pc-wxperia-plane','display')
 metrics.fx=css('.resume-play .pc-wxperia-warp','filter')
 metrics.actions=css('.cmd-action-dock>.cmd-action>.pc-wxperia-plane','display')
 q('.pc-friend-count').click()
 const field=await wait(()=>q('.friends-search'),'friends');field.focus();await snapshot('friends')
 metrics.outline=getComputedStyle(field).outlineStyle
 metrics.shadow=getComputedStyle(field).boxShadow
 if(metrics.darkFilters||metrics.darkDisplacementNodes)throw Error('unused dark filters')
 if(metrics.glassFilters!==5||metrics.glass!=='full'||metrics.transparency!=='off'||root.dataset.material==='acrylic')throw Error('opaque glass')
 if(metrics.play!=='block'||metrics.actions!=='block'||!metrics.fx.includes('pc-wxperia-capsule'))throw Error('capsule optics')
 if(metrics.outline!=='none'||metrics.shadow!=='none'||css('.friends-head','boxShadow')!=='none')throw Error('duplicate search outline')
 if(!css('.friends-field .pc-wxperia-warp','filter').includes('pc-wxperia-field'))throw Error('field lens')
 q('.friends-back').focus()
 if(css('.friends-back','boxShadow')==='none'||css('.friends-back','outlineStyle')!=='none')throw Error('keyboard focus')
 report.textContent=JSON.stringify(metrics)
 report.dataset.result='pass'
}catch(e){report.textContent='FAIL '+e.message+' '+JSON.stringify(metrics);report.dataset.result='fail'}
