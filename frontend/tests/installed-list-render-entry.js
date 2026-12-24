// Real, nonvirtualized installed-file table. All records and operations are
// synthetic, with no Tauri IPC, network data, native game or profile access.
import {createApp,h,nextTick,reactive} from 'vue'
import Files from '/src/InstanceContentTable.vue'
import '/src/style.css'
import '/src/designTokens.css'
import '/src/workspaceImmersive.css'

const doc=document,host=doc.getElementById('app'),size=600
Object.assign(doc.documentElement.dataset,{motion:'off',motionLevel:'off',paused:'true',effectsPaused:'true'})
doc.body.style.margin='0'
const keys=Array.from({length:size},(_,i)=>'fixture-'+String(i).padStart(4,'0')+'.jar')
const state=reactive({items:keys.map((file_name,i)=>({file_name,size:1024*(i+1),enabled:true})),
 updates:[{old_file:keys[0],title:'Fixture first',old_version_number:'1',new_version_number:'2'},{old_file:keys[8],title:'Fixture version',old_version_number:'1',new_version_number:'2'}],
 incompatible:[{file_name:keys[9],title:'Fixture conflict'}],lang:'en',version:'1.21.4',viewKey:'fixture:one',group:'none',updating:[keys[0]],mutating:[],locked:false,bulkBusy:false})
const progress=reactive({[keys[0]]:0}),counts={t:0,size:0,diff:0,pct:0},checks=[]
let emitted=null
const words={disable:['Disable','Отключить'],enable:['Enable','Включить'],updateBtn:['Update','Обновить'],delete:['Delete','Удалить'],whatsNew:['What changed','Что нового'],openModPageHint:['Open project','Открыть проект'],incompatibleBadge:['Incompatible','Несовместимо']}
const labels=()=>state.lang==='ru'?1:0
const t=(key,vars)=>{counts.t++;return (words[key]?.[labels()]||key)+(vars?.ver?' '+vars.ver:'')}
const sizeLabel=n=>{counts.size++;return n/1024+' '+(state.lang==='ru'?'КБ':'KB')}
const diffLabel=(u,version)=>{counts.diff++;return u.old_version_number+' → '+u.new_version_number+' · '+version}
const pctFor=file=>{counts.pct++;return progress[file]||0}
const slugFor=file=>file.replace(/\.jar(?:\.disabled)?$/,'')
const stableProps={t,sizeLabel,diffLabel,pctFor,slugFor,titleForFile:slugFor,iconFor:()=>'',onToggle:(file,key)=>emitted=[file.file_name,key]}
const app=createApp({render:()=>h('main',{class:'viewport',style:{height:'525px',width:'820px',overflow:'auto'}},[h(Files,{...state,...stableProps})])})
const errors=[];app.config.errorHandler=(error,_,info)=>errors.push(String(error?.stack||error)+' '+info)
const expect=(v,m)=>{if(!v)throw Error(m);checks.push(m)}
const row=()=>[...host.querySelectorAll('tr[data-motion-key]')],port=()=>host.querySelector('.viewport')
const box=()=>host.querySelector('.ict-grid').getBoundingClientRect()
const sample=async fn=>{for(const k of Object.keys(counts))counts[k]=0;const start=performance.now();fn();await nextTick();box();return {ms:Math.round((performance.now()-start)*100)/100,...counts}}
const finish=async payload=>fetch('/result',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)})
try{
 app.mount(host);await nextTick();await doc.fonts.ready;box()
 expect(row().length===size,'all 600 real DOM rows mounted; got '+row().length+'; '+JSON.stringify(errors)+'; '+host.textContent.slice(0,600))
 expect(row()[9].querySelector('.ict-status').textContent.includes('Incompatible 1.21.4'),'incompatible row rendered without exception')
 const first=row()[0],kept=row()[12],checkbox=kept.querySelector('input[type=checkbox]')
 port().scrollTop=450;checkbox.focus({preventScroll:true});const scroll=port().scrollTop
 const selection=[]
 for(let i=0;i<6;i++){selection.push(await sample(()=>checkbox.click()));expect(kept.querySelector('input').checked===(i%2===0),'selection '+i);expect(doc.activeElement===checkbox&&row()[0]===first&&row()[12]===kept&&port().scrollTop===scroll,'focus, row identity and scroll '+i)}
 const loading=[]
 for(let i=1;i<=6;i++){loading.push(await sample(()=>progress[keys[0]]=i*10));expect(first.querySelector('.ict-update').textContent.includes(i*10+'%'),'live progress '+i);expect(row()[0]===first,'progress retains row '+i)}
 state.lang='ru';await nextTick();expect(first.querySelector('.ict-size').textContent.includes('КБ')&&kept.querySelector('.toggle').title==='Отключить','language and localized formatting update')
 state.version='1.20.1';await nextTick();expect(row()[8].querySelector('.ict-update').title.includes('1.20.1'),'version label updates')
 state.updates[1].new_version_number='3';await nextTick();expect(row()[8].querySelector('.ict-version').textContent.includes('1 → 3'),'in-place update version updates')
 state.items[12].enabled=false;state.items[12].size=99*1024;await nextTick();expect(kept.querySelector('.toggle').getAttribute('aria-checked')==='false'&&kept.querySelector('.ict-size').textContent.includes('99'),'in-place file enabled/size updates')
 state.locked=true;await nextTick();expect(kept.querySelector('.toggle').getAttribute('aria-disabled')==='true','lock disables actual row action')
 state.locked=false;state.bulkBusy=true;await nextTick();expect(kept.querySelector('.toggle').getAttribute('aria-disabled')==='true','bulk lock applies')
 state.bulkBusy=false;state.viewKey='fixture:two';await nextTick();expect(kept.getAttribute('data-motion-key').includes('fixture:two')&&kept.querySelector('.toggle').getAttribute('aria-disabled')==='false','view and unlock update')
 kept.querySelector('.toggle').click();await nextTick();expect(emitted?.[0]===keys[12]&&emitted?.[1]==='fixture:two','action targets current file and view')
 state.group='type';await nextTick();expect(row().length===size&&host.querySelector('.ict-group-toggle'),'group preserves complete list')
 const group=host.querySelector('.ict-group-toggle');group.click();await nextTick();expect(row().length===0&&group.getAttribute('aria-expanded')==='false','collapse preserves group semantics')
 group.click();await nextTick();expect(row().length===size&&group.getAttribute('aria-expanded')==='true','expand restores all rows')
 expect(!errors.length,'no Vue render exceptions')
 await finish({checks:checks.length,selection,loading})
}catch(error){await finish({error:String(error?.stack||error),checks})}finally{app.unmount()}
