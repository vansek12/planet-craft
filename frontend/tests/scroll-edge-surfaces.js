// In-memory fixture of the actual Vue components, not recreated bars.
import {createApp,h,nextTick,ref} from 'vue'
import Command from '../src/CommandSurface.vue'
import Tasks from '../src/TasksSurface.vue'
import {installScrollEdges} from '../src/scrollEdges.js'
import '../src/style.css'
import '../src/designTokens.css'
import '../src/compactChrome.css'
import '../src/desktopMaterial.css'
import '../src/commandRefinement.css'
import '../src/scrollEdges.css'
const root=document.querySelector('#app'),result=document.querySelector('#surface-result'),d=document.documentElement.dataset
const checks=[],ok=(v,k)=>{if(!v)throw Error(k);checks.push(k)}
const tick=async()=>{await nextTick();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r))))}
const hunt=(sel)=>root.querySelector(sel)
Object.assign(d,{motion:'full',paused:'false',effectsPaused:'false',theme:'dark',transparency:'on'})
const which=ref('cmd'),size=ref(620),cmds=['library','catalog','create','settings',...Array.from({length:28},(_,i)=>'more'+i)].map(id=>({id,title:'Command '+id})),tasks=Array.from({length:22},(_,i)=>({id:i,title:'Loading '+i,status:'active',onCancel:true}))
const app=createApp({setup(){
 return ()=>h('section',{class:'pc-shell shell '+(which.value==='cmd'?'in-command':'in-utility'),style:'width:800px;height:'+size.value+'px;position:relative;display:grid;grid-template-rows:minmax(0,1fr)'},which.value==='cmd'?[h(Command,{commands:cmds,logo:'/logo.png',lookup:async()=>[],fitReady:true,style:'width:100%;height:100%;margin:0'})]:[h(Tasks,{tasks,sessions:[],lang:'en',formatBytes:String,formatSpeed:String})])
}})
const ctl=new AbortController()
try{
 app.mount(root);installScrollEdges(root,{signal:ctl.signal});await tick()
 let sc=hunt('.cmd-results'),bar=hunt('.cmd-head'),dock=hunt('.cmd-footer')
 ok(!sc.hasAttribute('data-pc-real-overflow')&&sc.scrollHeight===sc.clientHeight,'fitting Command keeps original list area')
 ok(sc.getBoundingClientRect().top>=bar.getBoundingClientRect().bottom-1&&sc.getBoundingClientRect().bottom<=dock.getBoundingClientRect().top+1,'sparse Command does not rearrange its chrome')
 // Make the actual compact Command scroll. Keep home actions + empty state, no mock CSS to drive overflow.
 size.value=205;await tick()
 ok(sc.scrollHeight>sc.clientHeight&&sc.hasAttribute('data-pc-real-overflow'),'dense Command opts into scroll-under')
 const r=sc.getBoundingClientRect(),hr=bar.getBoundingClientRect(),dr=dock.getBoundingClientRect()
 ok(r.top<hr.bottom-8&&r.bottom>dr.top+8,'real search and real action dock float over scrolling content')
 const groups=sc.querySelectorAll('.cmd-group,.cmd-notice,.cmd-row')
 ok(groups[0].getBoundingClientRect().top>=hr.bottom-1,'first Command entry clears search at rest '+JSON.stringify({first:groups[0].getBoundingClientRect().top,header:hr.bottom,scroll:sc.scrollTop,padding:getComputedStyle(sc).paddingTop}))
 sc.scrollTop=sc.scrollHeight;await tick()
 ok(groups[groups.length-1].getBoundingClientRect().bottom<=dr.top+2,'last Command entry clears dock at end')
 ok(document.elementFromPoint(hr.left+hr.width/2,hr.top+hr.height/2)?.closest('.cmd-head')===bar,'search remains hit-testable above effect')
 d.pcNavigationMode='fixed';await tick()
 ok(sc.getBoundingClientRect().top>=bar.getBoundingClientRect().bottom-1&&sc.getBoundingClientRect().bottom<=dock.getBoundingClientRect().top+1,'fixed Command reserves chrome tracks without covering results')
 d.pcNavigationMode='floating';await tick()
 ok(sc.getBoundingClientRect().top<bar.getBoundingClientRect().bottom-8,'floating Command restores actual overlap')
 d.pcNavigationMode='auto';await tick()
 size.value=620;await tick()
 ok(!sc.hasAttribute('data-pc-real-overflow')&&!root.querySelector('[data-pc-edge-paint]'),'unexpanded Home restores sparse layout without residual paint')
 which.value='tasks';size.value=270;await tick()
 sc=hunt('.ts-body');bar=hunt('.ts-head')
 ok(sc.scrollHeight>sc.clientHeight&&sc.getBoundingClientRect().top<bar.getBoundingClientRect().bottom-12,'real task rows scroll under floating header')
 ok(sc.querySelector('h2').getBoundingClientRect().top>=bar.getBoundingClientRect().bottom-1,'first task label clears floating controls')
 bar.querySelector('h1')?.blur();sc.scrollTop=150;await tick()
 ok(hunt('.ts-summary').hasAttribute('data-pc-immersive-muted')&&!bar.querySelector('button').hasAttribute('data-pc-immersive-muted'),'only secondary task summary hides')
 sc.scrollTop=135;await tick();ok(!hunt('.ts-summary').hasAttribute('data-pc-immersive-muted'),'reverse scrolling restores summary')
 sc.scrollTop=190;await tick();bar.querySelector('button').focus();await tick()
 ok(!hunt('.ts-summary').hasAttribute('data-pc-immersive-muted')&&bar.contains(document.activeElement),'keyboard focus restores header '+JSON.stringify({active:document.activeElement?.outerHTML?.slice(0,200),muted:hunt('.ts-summary').hasAttribute('data-pc-immersive-muted'),focused:document.hasFocus(),disabled:bar.querySelector('button').disabled}))
 d.pcNavigationMode='fixed';bar.querySelector('button').blur();await tick()
 ok(sc.getBoundingClientRect().top>=bar.getBoundingClientRect().bottom-1,'fixed Tasks reserves header row')
 sc.scrollTop=230;await tick()
 ok(!hunt('.ts-summary').hasAttribute('data-pc-immersive-muted'),'fixed navigation does not auto-hide')
 d.pcNavigationMode='floating';await tick()
 sc.scrollTop=295;await tick()
 ok(sc.getBoundingClientRect().top<bar.getBoundingClientRect().bottom-8&&!hunt('.ts-summary').hasAttribute('data-pc-immersive-muted'),'floating navigation overlays but remains present')
 ok(sc.querySelectorAll('[data-task-operation]').length===22&&!sc.querySelector('[data-pc-edge-paint]'),'task identity untouched')
 result.dataset.result='pass';result.textContent=JSON.stringify(checks)
}catch(e){result.dataset.result='fail';result.textContent=String(e.stack||e)}
finally{ctl.abort();app.unmount()}
