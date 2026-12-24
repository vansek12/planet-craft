// Existing TasksSurface itself, synthetic records only. Verify that UI makes
// no promise to cancel a noncancellable operation and reports only real progress.
import {createApp,h,reactive,nextTick} from 'vue'
import TasksSurface from '/src/TasksSurface.vue'
import '/src/style.css'
import '/src/designTokens.css'
const host=document.querySelector('#test'),report=document.querySelector('#summary')
let app,n=0,events=[]
const check=(v,m)=>{++n;if(!v)throw Error(m)}
const records=reactive([
 {id:'backup',title:'Fixture backup',subtitle:'Backing up worlds',status:'active',done:0,total:0},
 {id:'download',title:'Fixture download',subtitle:'Downloading content',status:'active',done:3,total:10,transfer:true},
 {id:'pending',title:'Fixture pending',subtitle:'Cancelling transfer',status:'active',done:0,total:0,transfer:true,pending:true},
 {id:'failed',title:'Fixture failed',status:'error',error:'Operation failed',errorDetail:'{"id":"fixture-code","code":"error"}'}
])
try{
 app=createApp({render:()=>h('div',{class:'pc-shell shell'},[h(TasksSurface,{tasks:records,sessions:[],lang:'en',formatBytes:n=>String(n),formatSpeed:n=>String(n),onTransfer:(task,action)=>events.push([task.id,action]),onCopyDetail:d=>events.push(['copy',d])})])})
 app.mount(host);await nextTick()
 const row=id=>host.querySelector('[data-motion-key="task:'+id+'"]')
 const backup=row('backup'),download=row('download'),pending=row('pending')
 check(backup.textContent.includes('Backing up worlds')&&backup.querySelector('[role=progressbar]')&&!backup.querySelector('[role=progressbar]').hasAttribute('aria-valuenow'),'unknown duration shows real operation, not a fictional percentage')
 check(!backup.querySelector('button'),'noncancellable backup offers no false cancel')
 check(download.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow')==='30','known progress exposes actual percentage')
 const cancel=download.querySelector('[aria-label^="Cancel:"]');cancel.click()
 check(events[0]?.join()==='download,cancelled','safe transfer cancel delegates actual domain action')
 check([...pending.querySelectorAll('button')].every(x=>x.disabled),'pending cancel blocks duplicate submission')
 const history=host.querySelector('.ts-history');history.open=true
 const d=row('failed').querySelector('.pc-technical-details');d.open=true
 d.querySelector('button').click()
 check(events.some(x=>x[0]==='copy'&&x[1].includes('fixture-code')),'copy uses actual supplied diagnostic metadata')
 records[1].done=8;await nextTick()
 check(download.querySelector('[role=progressbar]').getAttribute('aria-valuenow')==='80','live task progress updates the existing UI')
 report.textContent='PASS '+n+' real task operation assertions';document.body.dataset.result='pass'
}catch(e){report.textContent='FAIL '+n+' '+(e.stack||e);document.body.dataset.result='fail'}finally{app?.unmount()}
