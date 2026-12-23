// Isolated browser smoke: actual renderer/tooltip entry and real components.
// No native IPC, personal profile, account, launch, or internet request.
import {createApp,h,reactive,nextTick} from 'vue';
import LaunchMotionMark from '/src/LaunchMotionMark.vue';
import TaskIndicator from '/src/TaskIndicator.vue';
const report=document.getElementById('summary');
let count=0;
function check(value,message){count++;if(!value)throw Error(message)}
const q=s=>document.querySelector(s),wait=async(fn,label,ms=2000)=>{for(let i=0;i<ms/25;i++){const value=fn();if(value)return value;await new Promise(r=>setTimeout(r,25))}throw Error(label)};
const gap=ms=>new Promise(r=>setTimeout(r,ms));
const dispatchKey=(target,key,code,flags={})=>target.dispatchEvent(new KeyboardEvent('keydown',{key,code,bubbles:true,cancelable:true,...flags}));
function mouseover(n,old=null){n.dispatchEvent(new MouseEvent('mouseover',{bubbles:true,relatedTarget:old}))}
function pointer(n,name){const r=n.getBoundingClientRect();n.dispatchEvent(new PointerEvent(name,{bubbles:true,pointerType:'mouse',clientX:r.right-1,clientY:r.bottom-1,button:0,buttons:name==='pointerdown'?1:0}))}
function artwork(n){return n.querySelector('.launch-motion-mark,.ti-glyph,.cc-category-icon')||n.querySelector('svg')}
function state(n){const s=getComputedStyle(n);return [s.transform,s.translate,s.scale,s.rotate,n.style.getPropertyValue('--pc-pointer-x'),n.style.getPropertyValue('--pc-pointer-y')]}
async function still(n,label){
 check(!!n,label+' control exists');
 const mark=artwork(n);check(!!mark,label+' artwork exists');
 const base=state(mark);pointer(n,'pointermove');pointer(n,'pointerdown');await gap(180);check(JSON.stringify(base)===JSON.stringify(state(mark)),label+' stable press/hover artwork');
 pointer(n,'pointerup');await gap(100);check(JSON.stringify(base)===JSON.stringify(state(mark)),label+' stable release artwork');
 check(!mark.getAnimations().some(a=>a.playState==='running'),label+' no decorative glyph animation');
}
try{
 const originalFetch=window.fetch.bind(window);
 window.fetch=(input,init)=>{const u=new URL(typeof input==='string'?input:input.url,location.href);return u.origin===location.origin?originalFetch(input,init):Promise.reject(new Error('Fixture: network disabled'))};
 // Browser-only fallback is an ephemeral, seeded QA instance, not user history.
 localStorage.setItem('mcl.settings',JSON.stringify({onboarded:true,lang:'en',theme:'dark',motion:'full',discordRpc:false,pcAccountV2:true,glassReduceTransparency:true}));
 localStorage.setItem('mcl.seeded','true');
 localStorage.setItem('mcl.instances',JSON.stringify([{id:'fixture',name:'My build',loader:'fabric',version:'1.21.4',created:1,lastPlayed:2,installedFiles:{}}]));
 localStorage.setItem('mcl.selected',JSON.stringify('fixture'));
 await import('/src/main.js');
 const play=await wait(()=>q('.resume-play'),'Continue Play not mounted');
 await wait(()=>document.documentElement.dataset.motion==='full','full motion not applied');
 check(!q('.resume-copy [title],.resume-copy [data-tip]'),'visible instance/loader texts do not have duplicate tooltips');
 check(play.textContent.includes('Play')&&play.getAttribute('aria-label').includes('My build'),'actual Play text and screen reader label retained');
 const old=await wait(()=>q('.cmd-head-action[data-tip]'),'useful search tooltip unavailable');
 mouseover(old);await wait(()=>q('.tooltip.show'),'useful tooltip still visible');
 check(q('.tooltip').textContent.includes('Focus search'),'unrelated useful tooltip preserved');
 mouseover(play,old);await gap(30);check(!q('.tooltip.show'),'no-tip Play immediately dismisses the previous tooltip');
 await still(play,'Continue Play');
 const tasks=q('.task-indicator');await still(tasks,'Tasks');
 await still(q('.home-friends'),'Friends');
 mouseover(tasks,play);await wait(()=>q('.tooltip.show'),'Tasks status tooltip not shown');
 check(q('.tooltip').textContent.includes('Tasks'),'genuine Tasks label/status tooltip retained');
 mouseover(play,tasks);await gap(30);check(!q('.tooltip.show'),'no Tasks tooltip over Play');
 dispatchKey(q('.cmd-head input'),'a','KeyA',{altKey:true});const action=await wait(()=>q('.cmd-actions-item:not(:disabled)'),'Action panel not shown');await still(action,'Command Action');
 dispatchKey(q('.cmd-action-find input'),'Escape','Escape');await wait(()=>!q('.cmd-action-panel'),'ActionPanel not dismissed');
 dispatchKey(q('.cmd-head input'),'b','KeyB',{ctrlKey:true});const lib=await wait(()=>q('.lib-primary'),'Library primary not mounted');await still(lib,'Library Play');
 check(lib.textContent.includes('Play')&&!lib.getAttribute('title')&&!lib.getAttribute('data-tip'),'Library Play no redundant tooltip');
 check(!q('[data-pc-magnetic],[data-pc-magnetic-core],[data-pc-pointer-motion]'),'no magnetic artwork opt-ins in mounted renderer');
 q('.lib-back').click();await wait(()=>q('.resume-play')?.getClientRects().length,'Back to Command');dispatchKey(q('.cmd-head input'),',','Comma',{ctrlKey:true});const tab=await wait(()=>q('.cc-tab'),'Settings not mounted');await still(tab,'Settings category');
 // Genuine glyph replacement and spinner are tested as actual mounted components,
 // without ever initiating a launch or faking one in the App.
 const mount=document.createElement('div');document.body.append(mount);
 const build=reactive({id:'fixture-motion',running:false,launchPhase:'idle',spawned:false}),stats=reactive({count:0,operations:0,sessions:0,issues:0,percent:null});
 const fixture=createApp({render:()=>h('div',[h(LaunchMotionMark,{build}),h(TaskIndicator,{summary:stats,lang:'en'})])});
 fixture.mount(mount);await nextTick();
 const mark=mount.querySelector('.launch-motion-mark'),task=mount.querySelector('.ti-glyph');
 check(mark.dataset.launchVisual==='idle','idle launch glyph');
 build.running=true;build.launchPhase='preparing';await nextTick();check(mark.dataset.launchVisual==='waiting'&&!!mark.querySelector('svg.spin'),'real waiting spinner retained');
 check(mark.getAnimations().length===0,'no extra launch marker morph');
 build.launchPhase='running';build.spawned=true;await nextTick();
 check(mark.dataset.launchVisual==='stop'&&!mark.querySelector('svg.spin'),'real running glyph switches to Stop');
 stats.count=1;stats.operations=1;stats.percent=50;await nextTick();
 check(task.getAnimations().length===0&&mount.querySelector('.ti-count').textContent==='1'&&mount.querySelector('.ti-pct').textContent==='50%','Tasks updates counters/progress without glyph pulse');
 fixture.unmount();mount.remove();
 report.textContent='PASS '+count+' actual browser assertions (full motion, tooltips, stable artwork, spinner/status preserved)';
 report.dataset.result='pass';
}catch(e){report.textContent='FAIL '+count+': '+String(e.stack||e);report.dataset.result='fail';throw e}
