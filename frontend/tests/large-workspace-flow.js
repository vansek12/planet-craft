import {nextTick} from 'vue';
// Real App at 840x530, synthetic installed files and backend metadata only.
// Use wall-clock performance.now() under CDP, not --dump-dom virtual time.
export async function verifyLargeWorkspace({d,q,all,check,wait,delay,input,manage,countOf,setStage}){
 setStage('Large workspace performance');
 const size=600,rows=()=>all('.ict-grid tbody tr[data-motion-key]');
 const start=performance.now();await manage('Fixture Alpine');
 await wait(()=>rows().length===size,'all 600 rows',20000);
 await wait(()=>q('.ict-actions .toggle')?.getAttribute('aria-disabled')==='false','initial files settled',20000);
 // Wait for the last project metadata requested by the real bounded batch queue.
 await wait(()=>rows().at(-1)?.querySelector('.ict-file-link')?.textContent.includes('benchmark-project-0599'),'last real title',30000);
 const table=q('.ict'),port=table.closest('.viewport'),field=q('.instance-toolbar input[type=search]');
 await nextTick();table.getBoundingClientRect();const mount=Math.round(performance.now()-start);
 const unchanged=[],shrink=[],restore=[];
 const measure=async(value,count)=>{
  const began=performance.now();input(field,value);await nextTick();
  table.getBoundingClientRect();
  const elapsed=performance.now()-began;
  check(rows().length===count,'query '+value+' yields '+count+' actual rows');
  check(q('.ict')===table&&d.activeElement===field,'table/focus retained during query');
  return Math.round(elapsed*10)/10;
 };
 const before=countOf('list_content');
 const row=rows()[0];
 for(let i=0;i<3;i++){
  unchanged.push(await measure(i%2?'BENCHMARK':'benchmark',size));
  shrink.push(await measure('benchmark-0000',1));
  restore.push(await measure('',size));
  await delay(50);
 }
 check(countOf('list_content')===before,'local filtering no native file reads');
 check(rows()[0]===row,'first key survives repeated filters');
 check(port.scrollWidth<=port.clientWidth+1,'real scrollport remains fitted');
 d.body.dataset.performanceStats=JSON.stringify({fixture:{rows:size,viewport:[innerWidth,innerHeight],mode:'motion-off'},initialMountMs:mount,filterAllMs:unchanged,filterOneMs:shrink,restoreAllMs:restore,listReads:countOf('list_content')});
}
