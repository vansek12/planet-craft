import {createApp,h,ref} from 'vue'
import Friends from '../src/FriendsSurface.vue'
import Tasks from '../src/TasksSurface.vue'
import {MESSAGES} from '../src/language.js'
import {installScrollEdges} from '../src/scrollEdges.js'
// Isolated 840×530 exercise of the existing App; no native backend.
export async function verifyCompactLayout({d,q,all,shown,visible,check,need,click,wait,delay,home,esc,setStage,snapshot}){
 if(new URLSearchParams(location.search).has('effectsPreview'))return verifyEffectsPreview({d,q,all,shown,visible,check,need,click,wait,delay,home,esc,setStage,snapshot})
 const box=n=>n.getBoundingClientRect(),scroll=async (n,top)=>{n.scrollTo({top,behavior:'instant'});await delay(100)}
 const doc=d.documentElement
 function dimensions(n){return n?[n.clientWidth,n.clientHeight,n.scrollWidth,n.scrollHeight]:[]}
 function geometry(name,n,port=n){
  need(n&&port,name+' present')
  const b=box(port),marg=2
  check(port.scrollWidth<=port.clientWidth+2,name+' no horizontal overflow '+dimensions(port).join('/'))
  const violations=all('button,input,select,textarea,[role=switch],[role=tab]',n).filter(el=>{
    if(!shown(el)||el.closest('[role=dialog],.pc-aperture-reveal,.pc-quick-source,[data-pc-edge-paint]'))return false
    const r=box(el);return r.width>0&&r.height>0&&(r.left<b.left-marg||r.right>b.right+marg)
  }).map(e=>(e.getAttribute('aria-label')||e.title||e.textContent).trim().slice(0,40)+' '+Math.round(box(e).right)+'>'+Math.round(b.right))
  check(!violations.length,name+' controls fit horizontally: '+violations.join(', '))
 }
 const interior=(n,port,min,max)=>n&&box(n).top>=(min??box(port).top)-2&&box(n).bottom<=(max??box(port).bottom)+2
 const selectHome=async id=>{await home();await click(await wait(()=>visible('[data-motion-key="c:'+id+'"]'),'home command '+id))}
 const focusClear=()=>d.activeElement?.blur()
 const routeTab=async i=>{await click(all('.instance-page .tabs .tab')[i]);await delay(130)}
 const edgeCheck=(port,label)=>{const m=port.getAttribute('data-pc-scroll-edges');if(m==='blur')check(all('[data-pc-edge-sample]').filter(shown).length>=8,label+' true multilayer blur')}
 const metrics=()=>({window:[innerWidth,innerHeight],prefs:snapshot.settings.uiScale,effective:getComputedStyle(doc).fontSize})
 check(innerWidth===840&&innerHeight===530,'exact app client size '+JSON.stringify(metrics()))
 setStage('Control Center')
 await selectHome('settings');await wait(()=>visible('.cc-frame'),'settings');await delay(130)
 const frame=q('.cc-frame'),tabs=all('.cc-tab',frame),pane=q('.cc-pane',frame),side=q('.cc-side-scroll',frame)
 geometry('settings side',side);check(tabs.length===12&&['appearance','home','workspace','navigation','effects','hotkeys','profiles','behavior','language','profile','java','resources'].every(id=>tabs.some(n=>n.dataset.tab===id)),'all existing and new settings categories')
 for(const tab of tabs){
  await click(tab);await delay(100);geometry('settings '+tab.dataset.tab,pane)
  focusClear();await scroll(pane,pane.scrollHeight)
  check(pane.scrollTop>=Math.max(0,pane.scrollHeight-pane.clientHeight)-2,'settings '+tab.dataset.tab+' last scroll boundary')
 }
 setStage('Effects settings');
 await click(q('[data-tab="effects"]',frame));await delay(100)
 const preset=q('#cc-effects-preset',frame),lang=snapshot.settings.lang;
 const choosePreset=async i=>{preset.scrollIntoView({block:'center',behavior:'instant'});await delay(60);await click(preset);const n=await wait(()=>visible('#cc-effects-preset-opt-'+i),'actual preset option');await click(n);await delay(80)}
 await choosePreset(3)
 check(doc.dataset.motion==='off'&&doc.dataset.pcGradualBlurEnabled==='false'&&doc.dataset.pcDither==='off','No effects switches off real opt-in renderers')
 await choosePreset(2)
 check(doc.dataset.pcGradualBlurEnabled==='true'&&doc.dataset.pcDither==='on'&&doc.dataset.pcEffectSpeed==='0.8'&&doc.dataset.pcEffectIntensity==='1.25','Cinematic applies actual flags/speed/intensity')
 const speed=q('#cc-effect-speed',frame);speed.value='1.1';speed.dispatchEvent(new Event('input',{bubbles:true}));await delay(100)
 check(doc.dataset.pcEffectSpeed==='1.1'&&preset.textContent.includes(lang==='ru'?'Пользовательский':'Custom'),'direct edit updates live speed and Custom preset')
 const detail=q('.pc-effects-advanced',frame);detail.open=true;await delay(50)
 const depth=q('#cc-immersive-blur-depth',frame);depth.value='95';depth.dispatchEvent(new Event('input',{bubbles:true}));await delay(80)
 check(doc.dataset.pcImmersiveBlurDepth==='95','actual advanced blur depth applied')
 await click(q('[data-setting-key=gradualBlurEnabled]',frame));await delay(100)
 check(doc.dataset.pcGradualBlurEnabled==='false','dedicated Gradual Blur toggle root policy')
 await choosePreset(1)
 check(doc.dataset.pcGradualBlurEnabled==='true'&&doc.dataset.pcImmersiveBlurDepth==='80'&&doc.dataset.pcEffectSpeed==='1','Balanced restores baseline effect defaults')
 // The rest of the geometry fixture intentionally uses static motion.
 q('#cc-motion',frame).scrollIntoView({block:'center',behavior:'instant'});await delay(60);await click(q('#cc-motion',frame));const offMotion=await wait(()=>visible('#cc-motion-menu [role=option]:not(:has(~ [role=option]))'),'motion mode options');await click(offMotion);await delay(90)
 check(box(frame).right<=innerWidth+2&&box(frame).bottom<=innerHeight+2,'embedded settings stays within window')
 esc();await wait(()=>!visible('.cc-frame'),'settings closed');if(new URLSearchParams(location.search).has('effectsOnly'))return metrics()
 setStage('Friends')
 await home();await click(await wait(()=>visible('.home-friends'),'Friends button'));await wait(()=>visible('.friends-stage'),'friends');await delay(100)
 const friendStage=q('.friends-stage');geometry('friends',friendStage);check(interior(q('.friends-head input'),friendStage)&&interior(q('.friends-foot'),friendStage),'friends search and footer both reachable')
 setStage('Tasks')
 await click(q('.friends-back'));await home();await click(await wait(()=>visible('[data-open-tasks]'),'tasks button'));await wait(()=>visible('.task-stage'),'tasks');await delay(100)
 const tasks=q('.task-stage');geometry('tasks',tasks);check(interior(q('.ts-head .ts-back'),tasks),'tasks back remains accessible')
 setStage('Library')
 await click(q('.ts-back'));await selectHome('library');await wait(()=>visible('.lib-frame'),'library');await delay(180)
 const library=q('.lib-surface'),lm=q('.lib-master'),lh=q('.lib-top'),lf=q('.lib-foot'),ld=q('.lib-detail-scroll'),rows=all('.lib-item')
 need(rows.length>20,'populated real library');geometry('library frame',library);geometry('library master',lm);geometry('library inspector',ld)
 await scroll(lm,0);check(box(rows[0]).top>=box(lh).bottom-2,'first instance is below search '+Math.round(box(rows[0]).top)+' vs '+Math.round(box(lh).bottom))
 await scroll(lm,Math.round(lm.scrollHeight*.4));edgeCheck(lm,'library')
 await scroll(lm,lm.scrollHeight);check(box(rows.at(-1)).bottom<=box(lf).top+2,'last instance above action dock '+Math.round(box(rows.at(-1)).bottom)+' vs '+Math.round(box(lf).top))
 check(interior(q('.lib-foot .lib-actions-toggle'),library),'library actions remain accessible')
 await scroll(lm,0);await click(q('[data-lib-row="fixture-a"]'));await click(q('.lib-manage'));await wait(()=>visible('.instance-page'),'instance');await wait(()=>visible('.ict-file'),'installed files')
 setStage('Instance');await delay(150)
 const viewport=q('.viewport'),bar=q('.instance-float-nav'),files=all('.ict-file'),toolbar=q('.instance-file-float')
 geometry('instance viewport',viewport);need(files.length>20,'populated real installed content')
 focusClear();await scroll(viewport,0)
 const inset=Math.max(box(bar).bottom,toolbar?box(toolbar).bottom:0)
 check(box(files[0]).top>=inset-2,'first installed file clear of controls '+Math.round(box(files[0]).top)+' vs '+Math.round(inset))
 await scroll(viewport,Math.round(viewport.scrollHeight*.4));check(interior(bar,viewport),'instance navigation stays within viewport')
 edgeCheck(viewport,'instance')
 await scroll(viewport,viewport.scrollHeight);check(interior(files.at(-1),viewport),'last installed file reachable')
 for(const i of [1,2,3,4]){
   await routeTab(i);geometry('instance tab '+i,viewport);await scroll(viewport,viewport.scrollHeight);check(interior(bar,viewport),'primary navigation accessible on tab '+i)
 }
 await routeTab(0);await wait(()=>visible('.instance-file-float'),'content tools')
 setStage('Project')
 await selectHome('catalog');await wait(()=>visible('.cat-stage:not(.project-stage)'),'catalog')
 const row=await wait(()=>all('.ws-row-main').find(n=>shown(n)&&n.textContent.includes('Exact Fixture')),'fixture result')
 await click(row);await wait(()=>visible('.ws-project-link'),'open project')
 await click(q('.ws-project-link'));await wait(()=>visible('.project-prose'),'long project');await delay(180)
 const head=q('.project-toolbar'),foot=q('.project-foot'),install=q('.project-foot .cat-action')
 need(head&&foot&&install,'project primary controls')
 for(const pos of [0,Math.round(viewport.scrollHeight*.48),viewport.scrollHeight]){
  focusClear();await scroll(viewport,pos)
  geometry('project',viewport)
  check(interior(head,viewport),'project search/nav visible at '+pos)
  check(interior(install,viewport),'project install visible at '+pos+' '+JSON.stringify({button:[Math.round(box(install).top),Math.round(box(install).bottom)],port:[Math.round(box(viewport).top),Math.round(box(viewport).bottom)]}))
 }
 // Exercise populated utility states separately with the actual components:
 // never connect to the friends server or launch an operation/Minecraft.
 const appRoot=q('#app'),fixture=d.createElement('div'),view=ref('friends'),draft=ref(''),locale=snapshot.settings.lang;
 const oldDisplay=appRoot.style.display;appRoot.style.display='none'
 fixture.style.cssText='position:fixed;inset:0;display:grid;grid-template-rows:minmax(0,1fr)';d.body.append(fixture)
 const friends=Array.from({length:26},(_,i)=>({name:'fixture_friend_'+i+'_'+('long'.repeat(7)),online:i%2===0,playing:i%2===0?'Fixture long collection '.repeat(5):''}))
 const state={friends,requests:['fixture_request_long_login_'+('a'.repeat(22))],inbox:[{id:'fixture-inbox',instName:'Shared instance '+('long '.repeat(20)),from:friends[0].name,loader:'fabric',mcVersion:'1.21.4'}]},longTitle=locale==='ru'?'Подготовка длительной загрузки '.repeat(8):'Preparing a long download '.repeat(8)
 const t=(key,args={})=>Object.entries(args).reduce((s,[k,v])=>s.replace('{'+k+'}',v),MESSAGES[locale]?.[key]||key),chosen=[],sent=[]
 const operation=Array.from({length:20},(_,i)=>({id:i,title:longTitle+i,status:'active',transfer:true,done:51200,total:1000000,speedBps:1000000}))
 const sessions=[{id:'fixture-session',name:longTitle,detail:longTitle,canControl:true,stopping:false}]
 const fixtureApp=createApp({setup(){return ()=>h('section',{class:'pc-shell shell in-utility',style:'display:grid;grid-template-rows:minmax(0,1fr);grid-template-columns:minmax(0,1fr);height:100%;width:100%;position:relative'},[view.value==='friends'?h(Friends,{state,status:'online',lang:locale,t,draft:draft.value,username:friends[0].name,handle:friends[1].name,displayName:f=>f?.name||f,avatar:()=>'',elySkin:()=>'',relative:()=>'',loaderName:x=>x,'onUpdate:draft':v=>draft.value=v,onProfile:v=>chosen.push(v),onAdd:()=>sent.push(draft.value)}):h(Tasks,{tasks:operation,sessions,lang:locale,formatBytes:String,formatSpeed:String,onTransfer:(task,action)=>sent.push([task.id,action]),onStop:id=>sent.push(id)})])}})
 const controller=new AbortController()
 try{
  fixtureApp.mount(fixture);installScrollEdges(fixture,{signal:controller.signal});await delay(140)
  setStage('Populated Friends')
  let port=q('.friends-list',fixture),section=q('.friends-stage',fixture),friendRows=all('[data-friend-row]',fixture)
  geometry('friends populated',section);geometry('friends list',port)
  check(friendRows.length===26,'all fixture friends')
  await scroll(port,0);check(interior(q('.friends-incoming,.friends-item',port),port),'first incoming request readable')
  await click(q('.friends-add',fixture));await delay(100);geometry('add-friend form',q('.friends-add-form',fixture),section)
  const add=q('.friends-add-form input',fixture);check(interior(add,section),'add friend input in viewport and reachable')
  add.value='fixture_local';add.dispatchEvent(new Event('input',{bubbles:true}));await delay(50);await click(q('.friends-add-form button[type=submit]',fixture))
  check(sent.includes('fixture_local'),'real add handler called')
  await click(q('.friends-add',fixture));await scroll(port,port.scrollHeight);check(interior(friendRows.at(-1),port),'last friend reachable')
  await click(friendRows.at(-1));check(chosen.at(-1)===friendRows.at(-1).dataset.friendRow,'actual last friend handler')
  setStage('Populated Tasks')
  view.value='tasks';await delay(150);port=q('.ts-body',fixture);section=q('.task-stage',fixture)
  geometry('active task operations',port);await scroll(port,0);check(box(q('[data-task-operation]',fixture)).top>=box(q('.ts-head',fixture)).bottom-2,'first task below floating title')
  await click(q('[data-task-operation] .ts-actions button',fixture));check(sent.some(v=>Array.isArray(v)&&v[0]===0),'real task transfer action')
  focusClear();await scroll(port,port.scrollHeight)
  const stop=q('[data-task-session] .ts-actions .ts-icon',fixture);check(interior(stop,port),'last game Stop action inside viewport')
  await click(stop);check(sent.at(-1)==='fixture-session','stop handler exact id')
 }finally{controller.abort();fixtureApp.unmount();fixture.remove();appRoot.style.display=oldDisplay}
 return metrics()
}

// Targeted new MD §3/9: use the actual Settings search, sliders, menu,
// preview components and reactive appearance of the real isolated App.
async function verifyEffectsPreview({d,q,all,visible,check,need,click,wait,delay,home,esc,setStage,snapshot}){
 const doc=d.documentElement,lang=snapshot.settings.lang,ru=lang==='ru'
 const bring=async el=>{need(el,'visible test control');el.scrollIntoView({block:'center',behavior:'instant'});await delay(60);return el}
 const choose=async(id,i)=>{const control=await bring(q('#'+id));await click(control);const option=await wait(()=>visible('#'+id+'-opt-'+i),'menu '+id);await click(option);await delay(110)}
 const range=async(id,v)=>{const field=await bring(q('#'+id));field.value=String(v);field.dispatchEvent(new Event('input',{bubbles:true}));await delay(100);return field}
 const settingsMetric=()=>({window:[innerWidth,innerHeight],prefs:snapshot.settings.uiScale,effective:getComputedStyle(doc).fontSize})
 setStage('Effects preview')
 await home();await click(await wait(()=>visible('[data-motion-key="c:settings"]'),'settings command'));await wait(()=>visible('.cc-frame'),'settings');await click(await bring(q('[data-tab=effects]')))
 await choose('cc-effects-preset',1)
 const pane=q('.cc-pane'),frame=q('.cc-frame')
 const labels={liquidGlassEnabled:ru?'Стеклянный эффект':'Glass effect',gradualBlurEnabled:ru?'Прогрессивное размытие':'Progressive blur',ditherEnabled:ru?'Динамическая графика':'Dynamic graphic',lightBurstEnabled:ru?'Спектральная подсветка':'Spectral highlight',apertureEnabled:ru?'Трансформация интерфейса':'Interface transformation',animatedListEnabled:ru?'Анимации списков':'List animations',animatedCountEnabled:ru?'Анимации чисел':'Number animations',morphImageEnabled:ru?'Плавная смена изображений':'Smooth image transitions'}
 for(const [key,label] of Object.entries(labels)){
  const control=need(q('[data-setting-key='+key+']',frame),'setting '+key)
  check(q('#'+control.getAttribute('aria-labelledby')).textContent.trim()===label,'localized actual label '+key)
 }
 const detail=need(q('.pc-effects-advanced'),'advanced blur')
 await click(await bring(q('summary',detail)));await range('cc-immersive-blur-sidebar-strength',12);await range('cc-immersive-blur-settings-strength',18)
 check(doc.dataset.pcImmersiveBlurSidebarStrength==='12'&&doc.dataset.pcImmersiveBlurSettingsStrength==='18'&&doc.dataset.pcImmersiveBlurStrength==='28','actual independently painted preferences')
 check(q('#cc-effects-preset').textContent.includes(ru?'Пользовательский':'Custom'),'region adjustment changes actual preset to Custom')
 const setting=q('#cc-immersive-blur-sidebar-strength')
 await click(q('.pc-effect-reset',setting.closest('.cc-form-row')))
 check(doc.dataset.pcImmersiveBlurSidebarStrength==='28','individual reset applies immediately')
 await range('cc-immersive-blur-sidebar-strength',12)
 const preview=q('.pc-effects-preview'),summary=q('summary',preview)
 check(!q('[data-pc-effect-preview]'),'preview is opt-in and creates no graphics while closed')
 await click(await bring(summary));await wait(()=>q('[data-pc-effect-preview]'),'preview mounted')
 await choose('pc-effect-preview-mode',2)
 const port=await wait(()=>q('.pc-effect-preview-scroll'),'actual preview scroller')
 await bring(port);d.activeElement?.blur();port.scrollTop=70;await delay(160)
 const layerState=()=>{
  const host=port.parentElement,band=[...host.querySelectorAll('[data-pc-edge-band=top]')].find(n=>!n.hidden&&n.getClientRects().length)
  const layers=band?[...band.querySelectorAll('[data-pc-edge-sample]')]:[]
  return {count:layers.length,sigma:Math.hypot(...layers.map(n=>parseFloat(getComputedStyle(n).backdropFilter.slice(5)))),mode:port.dataset.pcScrollEdges,scope:port.dataset.pcEdgeScope,offset:port.scrollTop,metrics:[port.clientHeight,port.scrollHeight,port.clientWidth],rect:port.getBoundingClientRect().toJSON(),host:host.className,ancestor:port.closest('.cc-pane')?.scrollTop,flags:[doc.dataset.pcGradualBlurEnabled,doc.dataset.pcImmersiveBlurSidebarStrength],paint:[...host.querySelectorAll('[data-pc-edge-band]')].map(n=>({edge:n.dataset.pcEdgeBand,hidden:n.hidden,rect:n.getBoundingClientRect().toJSON()}))}
 }
 const first=layerState();check(first.count===8&&Math.abs(first.sigma-12)<.02,'real sidebar sample uses eight filters at selected sigma '+JSON.stringify(first))
 await range('cc-immersive-blur-sidebar-strength',0);await bring(port);port.scrollTop=70;await delay(140)
 check(!port.hasAttribute('data-pc-scroll-edges')&&layerState().count===0,'zero intensity stops only this preview surface')
 await range('cc-immersive-blur-sidebar-strength',12)
 await choose('pc-effect-preview-mode',3);const settingsPort=await wait(()=>q('.pc-effect-preview-scroll'),'settings sample');await bring(settingsPort);d.activeElement?.blur();settingsPort.scrollTop=72;await delay(140)
 const settingsBand=settingsPort.parentElement.querySelector('[data-pc-edge-band=top]:not([hidden])')
 const radii=[...(settingsBand?.querySelectorAll('[data-pc-edge-sample]')||[])].map(n=>parseFloat(getComputedStyle(n).backdropFilter.slice(5)))
 check(radii.length===8&&Math.abs(Math.hypot(...radii)-18)<.02,'settings preview uses actual separate optical sigma')
 await choose('pc-effect-preview-mode',0)
 const replay=await bring(q('.pc-effect-replay')),before=all('.pc-effect-sample-rows [data-motion-key]').map(n=>n.dataset.motionKey).join(',')
 await click(replay);await delay(120)
 check(all('.pc-effect-sample-rows [data-motion-key]').map(n=>n.dataset.motionKey).join(',')!==before,'preview reorders actual keyed list')
 check(!!q('.pc-effect-number [data-count-exact]')||!!q('.pc-effect-number .pc-animated-count'),'actual AnimatedCount used')
 await choose('pc-effect-preview-mode',4);await bring(q('.pc-effect-art-stage'));await wait(()=>q('.pc-effect-art-stage [data-pc-artwork=react-bits-dither]'),'real Dither preview')
 check(!!q('.pc-effect-art-stage canvas'),'actual artwork renderer exists only in selected mode')
 // Choose image next: no surviving extra WebGL Dither canvas.
 await choose('pc-effect-preview-mode',5);await wait(()=>q('.pc-effect-image-stage .pc-morph-image'),'real MorphImage')
 check(!q('.pc-effect-art-stage [data-pc-artwork]'),'switching preview modes disposes the artwork renderer')
 const initialImg=q('.pc-effect-image-stage img')?.src
 await click(await bring(q('.pc-effect-replay')));await wait(()=>{const n=q('.pc-effect-image-stage img');return n&&n.src!==initialImg},'real image changed',3500)
 check(!!q('.pc-effect-image-stage .pc-morph-image'),'image preview uses same real engine')
 await choose('pc-effect-preview-mode',7);await click(await bring(q('.pc-effect-replay')))
 await wait(()=>q('.pc-effect-aperture-content'),'local content opened')
 check(!!q('.pc-effect-aperture-stage .pc-effect-aperture-content'),'safe aperture sample shows local destination')
 await click(await bring(summary));await delay(120);check(!q('[data-pc-effect-preview]'),'closing preview removes all actual sample engines')
 await choose('cc-effects-preset',3)
 check(doc.dataset.motion==='off'&&doc.dataset.pcGradualBlurEnabled==='false'&&doc.dataset.pcDither==='off','No effects switches off real renderers')
 await choose('cc-effects-preset',1)
 check(doc.dataset.pcGradualBlurEnabled==='true'&&doc.dataset.pcImmersiveBlurSidebarStrength==='28'&&doc.dataset.pcImmersiveBlurSettingsStrength==='28','Balanced restores baseline including regions')
 check(pane.scrollWidth<=pane.clientWidth+2&&innerWidth===840&&innerHeight===530,'localized settings remain within 840×530')
 return settingsMetric()
}
