// Run from frontend/: node tests/animated-list-smoke.mjs --countup
// Real Chromium layout, native IntersectionObserver and actual Tasks/indicator Vue mounts.
// Isolated synthetic IPC-shaped records; no network, user profile or OS preference writes.
import {createApp,h,ref,reactive,nextTick} from 'vue';
import Count from '../src/AnimatedCount.vue';
import Tasks from '../src/TasksSurface.vue';
import Indicator from '../src/TaskIndicator.vue';
import {formatCompactCount,formatCount} from '../src/animatedCount.js';
const host=document.querySelector('#test'),report=document.querySelector('#summary'),flags=document.documentElement.dataset;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let checks=0,app,phase='init';
async function until(fn){for(let i=0;i<150;i++){const value=fn();if(value)return value;await sleep(12);}throw Error(phase+': timed out');}
function expect(x,msg){checks++;if(!x)throw Error(phase+': '+msg);}
function mount(render){app?.unmount();app=createApp({setup:()=>render});app.mount(host);}
const face=el=>el.querySelector('.pc-count-face'),spoken=el=>el.querySelector('.pc-count-readable').textContent;
try{
 Object.assign(flags,{motion:'full',paused:'false',effectsPaused:'false'});
 const n=ref(99),locale=ref('en'),v=ref('a'),compact=ref(false),paused=ref(false);
 const formatter=(x,t)=>compact.value?formatCompactCount(x,t,locale.value):formatCount(x,locale.value);
 mount(()=>h(Count,{value:n.value,roll:true,reserveDigits:3,duration:450,lang:locale.value,formatter,exactFormatter:formatCount,resetKey:v.value,disabled:paused.value}));
 const counter=host.querySelector('.pc-animated-count');
 await sleep(160);phase='99 -> 100';
 const w=counter.getBoundingClientRect().width;
 n.value=100;await nextTick();await until(()=>counter.querySelector('.pc-count-reel'));
 expect(spoken(counter)==='100','assistive target available on the first update');
 const widths=[w];let movement=false;
 for(let i=0;i<6;i++){await sleep(28);widths.push(counter.getBoundingClientRect().width);movement ||= !![...counter.querySelectorAll('.pc-count-reel b')].find(x=>getComputedStyle(x).transform!=='none'&&Math.abs(Number(x.style.transform.match(/-?[\d.]+/)[0])+1.2)>.02);}
 expect(movement,'digit columns really translate in the compositor');
 expect(Math.max(...widths)-Math.min(...widths)<.1,'99 → 100 never shifts surrounding text');
 expect(counter.querySelectorAll('.pc-count-reel b i').length<=12,'four live cells per column');
 phase='retarget and guards';n.value=321;await nextTick();expect(spoken(counter)==='321','retarget never buffers the authoritative value');
 flags.effectsPaused='true';await until(()=>!counter.querySelector('.pc-count-reel'));
 expect(face(counter).textContent==='321','running Minecraft settles all columns');
 flags.effectsPaused='false';await sleep(50);expect(!counter.querySelector('.pc-count-reel'),'reenable does not replay');
 locale.value='ru';compact.value=true;v.value='catalog-1';n.value=1234567;await nextTick();
 expect(spoken(counter)===new Intl.NumberFormat('ru-RU').format(1234567),'compact visual has the full spoken Russian number');
 expect(face(counter).textContent===formatCompactCount(1234567,1234567,'ru'),'localized compact suffix');
 n.value=2234567;await nextTick();await until(()=>counter.querySelector('.pc-count-reel'));
 expect([...counter.querySelectorAll('.pc-count-mark')].some(s=>s.textContent.includes('млн')),'suffix static while localized digits roll');
 paused.value=true;await nextTick();expect(!counter.querySelector('.pc-count-reel')&&face(counter).textContent.startsWith('2,2'),'mid-roll cancellation snaps to actual label');
 phase='source integration';
 const summary=reactive({count:1,percent:9,operations:1,sessions:0,issues:0});
 mount(()=>h(Indicator,{summary,lang:'ru'}));await sleep(100);
 const pct=host.querySelector('.ti-pct .pc-animated-count'),width=pct.getBoundingClientRect().width;
 summary.percent=100;await nextTick();await sleep(30);
 expect(pct.dataset.countExact==='100%'&&!pct.querySelector('.pc-count-reel'),'operational progress counts without reels');
 expect(Math.abs(pct.getBoundingClientRect().width-width)<.1,'compact 9→100% keeps the indicator width');
 const tasks=reactive([{id:'fixture',title:'Fixture',status:'active',bytesDone:1024,bytesTotal:4096,done:1,total:4,speedBps:2048}]);
 mount(()=>h(Tasks,{tasks,sessions:[],lang:'ru',formatBytes:n=>n+' Б',formatSpeed:n=>Math.round(n/1024)+' КБ/с'}));await nextTick();
 const task=host.querySelector('[data-task-operation]');expect(!!task,'actual transfer row mounted');
 const data=()=>[...task.querySelectorAll('[data-count-exact]')].map(e=>[e,e.dataset.countExact]);
 expect(data().some(([,x])=>x==='1 024 Б'),'true bytes remain available instead of rounded MB');
 expect(data().some(([,x])=>x==='2 048 Б/с'),'real speed exposed using localized units');
 tasks[0].bytesDone=3072;await nextTick();
 expect(data().some(([,x])=>x==='75%'),'meter uses backend receipt rather than generated progress');
 tasks[0].bytesDone=512;await nextTick();expect(data().some(([e,x])=>x==='512 Б'&&face(e).textContent==='512 Б'),'downward transfer reset immediately visible');
 app.unmount();app=null;expect(host.children.length===0,'on unmount no detached visual strips remain in DOM');
 document.body.dataset.result='pass';report.textContent=checks+' actual CountUp DOM assertions passed: odometer, width, interruption, localization, transfer receipts and compact task indicator';
}catch(e){document.body.dataset.result='fail';report.textContent=e.stack||e.message;}finally{app?.unmount();}
