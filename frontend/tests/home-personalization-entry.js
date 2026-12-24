import {createApp,h,reactive,nextTick} from 'vue'
import CommandSurface from '../src/CommandSurface.vue'
import ControlHome from '../src/ControlHome.vue'
import TaskIndicator from '../src/TaskIndicator.vue'
import {normalizeHomeLayout} from '../src/homeLayout.js'
import '../src/designTokens.css'
import '../src/commandRefinement.css'
import '../src/ControlCenter.css'
import '../src/controlForm.css'
import '../src/chromaticPlay.css'
const checks=[],ok=(name,yes)=>{if(!yes)throw Error(name);checks.push(name)}
const delay=t=>new Promise(r=>setTimeout(r,t));const settle=async()=>{await nextTick();await delay(60)}
const q=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)]
const event=(el,key,code,mods={})=>el.dispatchEvent(new KeyboardEvent('keydown',{key,code,bubbles:true,cancelable:true,...mods}))
const change=(el,value)=>{el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}))}
const dataKey=(name,id)=>'.ch-items[data-setting-key="'+name+'"] [data-home-id="'+id+'"]'
const clicks=[];const settings=reactive(normalizeHomeLayout({homeActionMenuMode:'classic'}))
const builds=[{id:'a',name:'Most recent',meta:'Fabric',relative:'5 min',lastPlayed:120,favorite:false,launchPhase:'idle'},{id:'b',name:'Favorite',meta:'Forge',relative:'10 min',lastPlayed:100,favorite:true,launchPhase:'idle'},{id:'c',name:'Unplayed pinned',meta:'Vanilla',created:50,favorite:false,launchPhase:'idle'}]
const commands=['library','catalog','create','settings','friends','operations','home','about','check-update','data-folder'].map(id=>({id,title:id[0].toUpperCase()+id.slice(1)}))
const items=commands.map(c=>({id:'c:'+c.id,target:c.id,kind:'command',title:c.title,group:'Commands',suggested:true}))
const rows=()=>all('#app .cmd-row').map(el=>el.dataset.motionKey)
const footer=()=>all('#app .cmd-footer-right button').map(el=>el.classList.contains('home-friends')?'friends':el.classList.contains('task-indicator')?'tasks':'actions')
const root=document.documentElement;root.dataset.theme='dark';root.dataset.motion='off';root.dataset.pcDither='off'
const host=q('#app');host.className='pc-shell shell in-command';host.style.cssText='position:relative;width:840px;height:530px'
const panel=document.createElement('main');panel.id='settings';panel.className='cc-frame';panel.style.cssText='width:620px;display:block';document.body.append(panel)
const homeApp=createApp({render:()=>h(CommandSurface,{fitReady:true,builds,commands,items,homeSettings:settings,lookup:async()=>[],onCommand:id=>clicks.push(id),onChoose:r=>clicks.push(r?.target),onPlay:id=>clicks.push('play:'+id)},{tasks:()=>h(TaskIndicator,{summary:{operations:0,sessions:0,count:0,issues:0,percent:null},lang:'en',onOpen:()=>clicks.push('operations')})})})
const panelApp=createApp({render:()=>h(ControlHome,{settings,lang:'en',builds,commands})})
async function run(){
 homeApp.mount(host);panelApp.mount(panel);await settle()
 ok('real safe preview mounted',!!q('#settings .cmd-preview[inert]')&&all('#settings .cmd-preview .cmd-row').map(el=>el.dataset.motionKey).join(',')===rows().join(','))
 ok('unchanged Home defaults including all footer controls',JSON.stringify(rows())===JSON.stringify(['b:a','b:b','c:library','c:catalog','c:create','c:settings'])&&footer().join(',')==='friends,tasks,actions')
 // Keyboard-style up/down controls modify persistent order, not DOM placement only.
 q(dataKey('homeSectionOrder','quick')+' button[aria-label^="Move up"]').click();await settle()
 q(dataKey('homeSectionOrder','quick')+' button[aria-label^="Move up"]').click();await settle()
 q(dataKey('homeSectionOrder','quick')+' button[aria-label^="Move up"]').click();await settle()
 ok('up/down reorder actually moves live Home section',settings.homeSectionOrder[0]==='quick'&&rows()[0]==='c:library')
 const source=q(dataKey('homeSectionOrder','quick')+' .ch-grip'),target=q(dataKey('homeSectionOrder','favorites')),dt=new DataTransfer()
 source.dispatchEvent(new DragEvent('dragstart',{dataTransfer:dt,bubbles:true,cancelable:true}))
 const dropY=target.getBoundingClientRect().bottom-1
 target.dispatchEvent(new DragEvent('dragover',{dataTransfer:dt,clientY:dropY,bubbles:true,cancelable:true}))
 await settle();ok('exact bottom-edge insertion line visible',target.classList.contains('ch-drop-after'))
 target.dispatchEvent(new DragEvent('drop',{dataTransfer:dt,clientY:dropY,bubbles:true,cancelable:true}))
 await settle()
 ok('native drag events reorder real stable section ID',settings.homeSectionOrder.at(-1)==='quick'&&rows()[0]==='b:a')
 q(dataKey('homeSectionOrder','resume')+' button[role=switch]').click();await settle()
 ok('hiding resume removes decorative card but keeps last build in recent',!q('#app .home-resume')&&rows().includes('b:a'))
 const range=q('#cc-home-recent');range.value='1';range.dispatchEvent(new Event('input',{bubbles:true}));await settle()
 ok('real recent build limit',rows().filter(x=>x.startsWith('b:')).length===1)
 q('#cc-home-pin-build').closest('details').open=true
 q('#cc-home-pin-build').value='Unplayed';q('#cc-home-pin-build').dispatchEvent(new Event('input',{bubbles:true}));await settle();q('[data-pin-id="c"]').click();await settle()
 ok('pin real unplayed build without changing favorite or forging launch history',settings.homePinnedBuilds[0]==='c'&&rows().includes('b:c')&&builds[2].favorite===false&&!q('#app .home-resume'))
 q('#cc-home-pin-command').closest('details').open=true
 q('#cc-home-pin-command').value='обновления';q('#cc-home-pin-command').dispatchEvent(new Event('input',{bubbles:true}));await settle();q('[data-pin-id="check-update"]').click();await settle()
 ok('pin actual command to live Home, no invented command',rows().includes('c:check-update'))
 q('#app [data-motion-key="c:check-update"]').click();ok('pinned real command executes original command handler',clicks.includes('check-update'))
 q(dataKey('homeQuickOrder','library')+' button[role=switch]').click();await settle()
 ok('hidden quick command removed without removing its shortcut',!rows().includes('c:library'))
 event(q('#app input[role=combobox]'),'b','KeyB',{ctrlKey:true});ok('Library shortcut still invokes after hiding row',clicks.includes('library'))
 q(dataKey('homeFooterOrder','tasks')+' button[aria-label^="Move up"]').click();await settle()
 ok('actual footer reorder',footer().join(',')==='tasks,friends,actions')
 q('#cc-home-shortcuts').click();await settle()
 ok('shortcut hints hidden independently and preview follows',!q('#app .home-key')&&!q('#settings .cmd-preview .home-key')&&!q('#app .cmd-head-action'))
 q('#cc-home-shortcuts').click();await settle()

 q(dataKey('homeFooterOrder','actions')+' button[role=switch]').click();await settle()
 ok('hide action dock does not leave a placeholder control',!q('#app .cmd-action'))
 const search=q('#app input[role=combobox]');search.focus();event(search,'a','KeyA',{altKey:true});await settle()
 ok('Alt+A still opens the actual context menu even with Action hidden',!!q('#app .cmd-action-panel'));event(search,'Escape','Escape');await settle()
 // Global search remains the recovery path even when every section is hidden.
 settings.homeHiddenSections=['resume','recent','favorites','quick'];settings.homeHiddenFooter=['friends','tasks','actions'];await settle()
 ok('fully hidden layout keeps search, no fake no-instances message',rows().length===0&&!!q('#app input[role=combobox]')&&!q('#app .home-empty-hint'))
 search.value='Settings';search.dispatchEvent(new Event('input',{bubbles:true}));await settle()
 ok('hidden Home still searches Settings from the original registry',rows().includes('c:settings'))
 search.value='';search.dispatchEvent(new Event('input',{bubbles:true}));await settle()
 q('.ch-reset').click();await settle()
 ok('reset restores exact Home defaults and no loss of real favorite flags',JSON.stringify(rows())===JSON.stringify(['b:a','b:b','c:library','c:catalog','c:create','c:settings'])&&footer().join(',')==='actions'&&settings.homeActionMenuMode==='arc'&&builds[1].favorite===true)
 q('#cc-start-screen').click();await settle();q('#cc-start-screen-opt-1').click();await settle()
 ok('start screen stored through the original ControlSelect',settings.startScreen==='library')
 homeApp.unmount();panelApp.unmount();return checks
}
run().then(result=>fetch('/result',{method:'POST',body:JSON.stringify({result})})).catch(e=>fetch('/result',{method:'POST',body:JSON.stringify({error:e.stack})}))
