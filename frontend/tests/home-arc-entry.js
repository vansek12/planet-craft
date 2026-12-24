// Actual CommandSurface + real ArcActionMenu and classic CommandActions.
// All actions here hit a synthetic sink, never Minecraft/auth/updater IPC.
import {createApp,h,ref,reactive,nextTick} from 'vue'
import CommandSurface from '../src/CommandSurface.vue'
import TaskIndicator from '../src/TaskIndicator.vue'
import {normalizeHomeLayout} from '../src/homeLayout.js'
import '../src/designTokens.css'
import '../src/commandRefinement.css'
import '../src/chromaticPlay.css'
const checks=[],ok=(name,yes)=>{if(!yes)throw Error(name);checks.push(name)}
const q=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)]
const box=e=>e.getBoundingClientRect(),same=(a,b)=>['left','top','width','height'].every(k=>Math.abs(a[k]-b[k])<.3)
const overlap=(a,b)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top
const delay=t=>new Promise(r=>setTimeout(r,t));const settle=async()=>{await nextTick();await delay(60)}
async function wait(f,label){for(let i=0;i<180;i++){const value=f();if(value)return value;await delay(20)}throw Error(label)}
const root=document.documentElement;root.dataset.theme='dark';root.dataset.motion='full';root.dataset.pcDither='off';root.dataset.pcStaggeredMenuEnabled='true';root.dataset.effectsPaused='false'
const host=q('#app');host.className='pc-shell shell in-command';host.style.cssText='position:relative;width:840px;height:530px'
const settings=reactive(normalizeHomeLayout({})),events=[],builds=reactive([{id:'arc-instance',name:'Arc instance fixture',meta:'Fabric',relative:'5 min',lastPlayed:120,launchPhase:'idle',running:false}])
const commands=['library','catalog','create','settings','friends','operations'].map(id=>({id,title:id}))
const items=commands.map(c=>({id:'c:'+c.id,target:c.id,kind:'command',title:c.title,group:'Commands',suggested:true}))
const activity=reactive({count:3,operations:2,sessions:1,issues:1,percent:null})
const account={key:'fixture-account',name:'Synthetic account',avatar:''},update={phase:'available',version:'9.0.0'}
const logoOpen=ref(false)
const app=createApp({render:()=>h(CommandSurface,{fitReady:true,builds,commands,items,activity,account,update,logoMenuOpen:logoOpen.value,resizeLabel:'Resize',homeSettings:settings,lookup:async()=>[],onCommand:id=>events.push(['command',id]),onPlay:id=>events.push(['play',id]),onStop:id=>events.push(['stop',id]),onInspect:id=>events.push(['inspect',id]),onFavorite:id=>events.push(['favorite',id]),onFolder:id=>events.push(['folder',id]),onLogoMenu:()=>{logoOpen.value=true;events.push(['logo'])}},{tasks:()=>h(TaskIndicator,{summary:activity,lang:'en'})})})
const actions=()=>q('#app .cmd-footer-right .cmd-action'),search=()=>q('#app .cmd-head input')
const arc=()=>q('#app .pc-arc-menu[data-arc-open=true][data-arc-settled=true]'),arcRoot=()=>q('#app .pc-arc-menu')
const arcItem=id=>q('#app .pc-arc-menu[data-arc-open=true] .pc-arc-action[data-menu-action="'+id+'"]')
const classic=()=>q('#app .cmd-action-panel')
const event=(el,key,code,mods={})=>el.dispatchEvent(new KeyboardEvent('keydown',{key,code,bubbles:true,cancelable:true,...mods}))
const closeArc=()=>wait(()=>!arcRoot(),'arc fully gathered')
async function openArc(){actions().click();return wait(arc,'arc settled')}
async function run(){
 app.mount(host);await settle()
 const geometry=()=>[box(host),box(search()),box(q('#app .home-resume')),box(q('#app .home-account-trigger')),box(q('#app .home-update-pill')),box(actions())]
 const baseline=geometry()
 const unchanged=()=>geometry().every((value,i)=>same(value,baseline[i]))
 ok('new default one real Actions button, no duplicate footer Friends or Tasks',settings.homeActionMenuMode==='arc'&&all('#app .cmd-footer-right button').length===1&&!q('#app .home-friends,[data-open-tasks]'))
 ok('actual task summary lives on Arc trigger',!!actions().querySelector('.home-actions-activity')&&actions().getAttribute('aria-label').includes('Tasks: 3'))
 await openArc()
 ok('actual Arc has no scrim, panel, opacity blanket or full-window filter',!q('#app .cmd-action-away,.cmd-action-panel')&&getComputedStyle(arc()).backgroundColor==='rgba(0, 0, 0, 0)'&&getComputedStyle(arc()).pointerEvents==='none'&&getComputedStyle(arc()).backdropFilter==='none')
 const buttons=all('#app .pc-arc-action'),ar=box(actions()),rb=box(q('#app .home-resume')),pb=box(q('#app .resume-play')),stage=box(q('#app .cmd-surface'))
 ok('safe separate circles inside real window, clear of Continue and Play',buttons.length>=2&&buttons.every(b=>{const r=box(b);return !overlap(r,rb)&&!overlap(r,pb)&&r.left>=stage.left&&r.right<=stage.right&&r.top>=stage.top&&r.bottom<=stage.bottom&&(r.top+r.bottom)/2<=(ar.top+ar.bottom)/2+1&&!overlap(r,ar)}))
 ok('Arc opens without changing approved geometry or footer height',unchanged())
 ok('friends and task routes remain actual prioritized options',!!arcItem('friends')&&!!arcItem('operations'))
 ok('Task detail uses actual live operation/session/error summary',arcItem('operations').getAttribute('aria-label').includes('Operations: 2')&&arcItem('operations').getAttribute('aria-label').includes('Sessions: 1'))
 arcItem('friends').click();await closeArc()
 ok('Arc Friends uses original command handler',events.at(-1)?.join(',')==='command,friends')
 search().focus({preventScroll:true});event(search(),'a','KeyA',{altKey:true});await wait(arc,'configured Alt+A')
 const first=document.activeElement;event(first,'ArrowRight','ArrowRight')
 ok('actual roving keyboard focus moves through separate visible controls',document.activeElement!==first&&document.activeElement.classList.contains('pc-arc-action'))
 event(document.activeElement,'Escape','Escape');await closeArc()
 ok('Escape gathers and restores exact keyboard opener',document.activeElement===search())
 await openArc();arcItem('operations').click();await closeArc()
 ok('Arc Tasks uses original real action',events.at(-1)?.join(',')==='command,operations')
 // The rapidly repeated anchor must reverse instead of hitting a flying item.
 actions().click();await wait(()=>arcRoot(),'arc begins')
 const b=box(actions()),hit=document.elementFromPoint(b.left+b.width/2,b.top+b.height/2)
 ok('actual Actions remains clickable above emerging circles',hit?.closest('.cmd-action')===actions())
 const eventCount=events.length;actions().click();await closeArc()
 ok('rapid reversal cannot execute unintended action',events.length===eventCount&&unchanged())
 await openArc()
 const primary=arcItem('primary'),visibleIntent=primary?.getAttribute('aria-label')
 ok('selected actual build has primary Arc action',!!primary&&/Launch|Play/i.test(visibleIntent||''))
 // Mutate operation between rendering and dispatch: a stale Play must not
 // become Stop. Real handler safety verifies commandIntent.
 const count=events.length;builds[0].running=true;builds[0].spawned=true;builds[0].launchPhase='running'
 primary.click();await settle();if(arcRoot()?.dataset.arcOpen==='true')event(actions(),'Escape','Escape');await closeArc()
 ok('stale selected Play never executes changed Stop',events.length===count)
 builds[0].running=false;builds[0].spawned=false;builds[0].launchPhase='idle';await settle()
 await openArc();arcItem('primary').click();await closeArc()
 ok('valid Arc primary still calls original synthetic launch handler',events.at(-1)?.join(',')==='play,arc-instance')
 await openArc();search().dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true}));await closeArc()
 ok('outside click closes without a screen-blocking layer',!arcRoot()&&!q('#app .cmd-action-away')&&unchanged())
 settings.homeArcOrder=['operations','friends','primary','manage','fav','folder','library','settings','size']
 settings.homeArcHidden=['fav'];settings.homeHiddenFooter=['friends'];settings.homeArcLabels='always';await settle()
 await openArc()
 ok('personalized arc respects actual order/hidden footer and labels',all('#app .pc-arc-action')[0].dataset.menuAction==='operations'&&!arcItem('friends')&&!arcItem('fav')&&arc().dataset.arcLabels==='always')
 ok('complete classic route available for hidden/overflow',!!arcItem('__all-actions__'))
 arcItem('__all-actions__').click();await wait(classic,'explicit classic fallback')
 ok('fallback uses original complete searchable action panel and retires Arc',!arcRoot()&&all('#app .cmd-actions-item').some(el=>el.textContent.includes('Friends')))
 event(classic().querySelector('input'),'Escape','Escape');await wait(()=>!classic(),'classic close')
 settings.homeHiddenFooter=['actions'];await settle()
 ok('hidden Actions has no empty dock; account/update preserved',!actions()&&!!q('#app .home-account-trigger')&&!!q('#app .home-update-pill'))
 search().focus({preventScroll:true});event(search(),'a','KeyA',{altKey:true});await wait(classic,'Alt+A recovery without physical anchor')
 ok('hidden anchor recovery uses actual complete classic menu',!!classic()&&!arcRoot())
 event(classic().querySelector('input'),'Escape','Escape');await wait(()=>!classic(),'close recovery')
 settings.homeHiddenFooter=[];settings.homeActionMenuMode='classic';await settle()
 ok('classic mode restores original friends/tasks/actions composition',all('#app .cmd-footer-right button').length===3&&!!q('#app .home-friends')&&!!q('#app [data-open-tasks]'))
 actions().click();await wait(classic,'classic mode open')
 ok('classic mode retains original action menu',!arcRoot()&&!!classic())
 event(classic().querySelector('input'),'Escape','Escape');await wait(()=>!classic(),'close classic')
 await reducedCheck()
 app.unmount();return checks
}
async function reducedCheck(){
 settings.homeActionMenuMode='arc';settings.homeArcHidden=[];settings.homeArcLabels='off';settings.homeHiddenFooter=['tasks'];root.dataset.motion='off';await settle()
 await openArc()
 const state={labels:arc().dataset.arcLabels,tasks:!!arcItem('operations'),dot:!!actions().querySelector('.home-actions-activity'),animations:arc().getAnimations({subtree:true}).map(a=>({type:a.constructor.name,playState:a.playState,property:a.transitionProperty,name:a.animationName}))}
 ok('reduced/no motion Arc is static and hidden task status/action stay hidden '+JSON.stringify(state),state.labels==='off'&&!state.tasks&&!state.dot&&state.animations.length===0)
 q('#app .cmd-logo-trigger').click();await closeArc()
 ok('logo menu activation closes existing Arc before external menu',logoOpen.value&&events.at(-1)?.[0]==='logo'&&!arcRoot())
}
async function runReduced(){app.mount(host);await settle();await reducedCheck();app.unmount();return checks}
(location.hash==='#arc-reduced-only'?runReduced():run()).then(result=>fetch('/result',{method:'POST',body:JSON.stringify({result})})).catch(e=>fetch('/result',{method:'POST',body:JSON.stringify({error:e.stack})}))