// Exercises the real installed-content UI and only synthetic IPC data.
export async function verifyInstalledContent({d,q,all,visible,check,need,click,wait,delay,esc,input,select,text,button,modal,manage,catalogFromCurrent,records,countOf,state,files,key,setStage}){
 setStage('Installed content stability');await manage('Fixture Alpine');
 const rows=()=>all('.ict-grid tbody tr[data-motion-key]');
 const row=name=>rows().find(el=>el.querySelector('.ict-filename')?.title===name);
 await wait(()=>rows().length===36,'36 actual file rows');
 let table=q('.ict'),port=need(table.closest('.viewport'),'actual scroll owner');
 await wait(()=>q('.ict-actions .toggle').getAttribute('aria-disabled')==='false','initial metadata settled');
 let target=need(row('fixture-12.jar'),'target row'),toggle=target.querySelector('.toggle');
 port.scrollTop=target.offsetTop-170;await delay(80);
 const scroll=port.scrollTop,oldKey=target.dataset.motionKey;
 check(scroll>0,'actual list vertically scrolls');
 const toggles=countOf('toggle_content');state.listDelay=290;await click(toggle);
 await wait(()=>visible('.ict-refresh'),'explicit ongoing read state');
 check(q('.ict')===table&&row('fixture-12.jar.disabled')===target,'same table and actual DOM row retained during toggle refresh');
 check(target.dataset.motionKey===oldKey&&d.activeElement===toggle,'stable identity and keyboard focus during refresh');
 check(Math.abs(port.scrollTop-scroll)<=2,'same viewport position throughout delayed reload');
 check(visible('.inst-header .pc-chromatic-play')?.disabled&&visible('.instance-toolbar input[type=search]'),'Play conflict protected but search usable');
 await wait(()=>!q('.ict-refresh')&&toggle.getAttribute('aria-disabled')==='false','read settled');state.listDelay=0;
 check(countOf('toggle_content')===toggles+1&&Math.abs(port.scrollTop-scroll)<=2,'verified one file toggle and no list jump');
 check(d.activeElement===toggle,'keyboard focus restored after read');
 // Pointer intent must cancel if the port has moved before the click.
 const before=countOf('toggle_content');toggle.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:10,clientY:10}));port.scrollTop+=15;
 toggle.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:10,clientY:10,detail:1}));await delay(110);
 check(countOf('toggle_content')===before,'scroll gesture did not toggle file');
 port.scrollTop=0;select(q('.ict-group-select'),'type');
 await wait(()=>all('.ict-group-toggle').length===2,'archive groups');
 const zip=need(button('.ict-group-toggle','ZIP'),'ZIP group');
 await click(zip);check(!row('zip-fixture.zip')&&zip.getAttribute('aria-expanded')==='false','collapse group excludes its row');
 await click(q('.ict-grid thead input[type=checkbox]'));check(text(q('.ict-bulk-trigger'))==='Selected: 35','selection excludes collapsed content');
 await click(q('.ict-bulk-trigger'));await click(button('.ict-bulk-panel button','Clear selection'));
 check(!q('.ict-bulk-trigger'),'bulk clear actual selection');
 await click(zip);select(q('.ict-group-select'),'none');await wait(()=>rows().length===36,'ungrouped list');
 await click(row('fixture-0.jar').querySelector('.ict-select-cell input'));await click(row('fixture-1.jar').querySelector('.ict-select-cell input'));
 const readBefore=countOf('list_content'),writeBefore=countOf('toggle_content');
 await click(q('.ict-bulk-trigger'));await click(button('.ict-bulk-panel button','Disable selected'));
 await wait(()=>row('fixture-0.jar.disabled')&&row('fixture-1.jar.disabled')&&!q('.ict-refresh')&&q('.ict-actions .toggle').getAttribute('aria-disabled')==='false','bulk mutation settled');
 const writes=records('toggle_content').slice(writeBefore).map(r=>r.args.fileName);
 check(writes.length===2&&writes.includes('fixture-0.jar')&&writes.includes('fixture-1.jar'),'bulk writes exact selected names only');
 check(countOf('list_content')===readBefore+1&&row('fixture-2.jar'),'only one post-bulk read and unrelated row unchanged');
 check(q('.ict')===table,'bulk write preserves mounted table');
 await click(q('.ict-bulk-trigger'));await click(button('.ict-bulk-panel button','Enable selected'));
 await wait(()=>row('fixture-0.jar')&&row('fixture-1.jar')&&!q('.ict-refresh')&&q('.ict-actions .toggle').getAttribute('aria-disabled')==='false','bulk enable settled');
 check(rows().length===36,'bulk actions never remove files');
 const header=need(q('[aria-label="Instance actions"]'),'header menu');await click(header);await wait(()=>visible('.instance-action-pop'),'header context actions');
 check(all('.instance-action-pop button').some(x=>text(x).includes('folder')||x.getAttribute('aria-label')?.toLowerCase().includes('folder')),'folder action remains reachable');esc(q('.instance-action-pop'));await wait(()=>!visible('.instance-action-pop'),'menu escape');
 const toolbar=need(q('[aria-label="File actions"]'),'file menu');await click(toolbar);await wait(()=>visible('.instance-action-pop'),'file context actions');
 check(text(q('.instance-action-pop')).includes('From file'),'local import remains reachable');esc(q('.instance-action-pop'));await wait(()=>!visible('.instance-action-pop'),'file menu escape');
 for(const theme of ['light','dark']){
  d.documentElement.dataset.theme=theme;await delay(30);
  check(getComputedStyle(table).backgroundColor!=='rgba(0, 0, 0, 0)'&&table.scrollWidth<=table.clientWidth+1,theme+' solid fitted table');
 }
 setStage('Installed content catalog route');await catalogFromCurrent();
 const manageAction=await wait(()=>visible('.ws-card-manage'),'installed card Manage');
 check(manageAction.getAttribute('aria-label').includes('Initial Fixture Mod'),'Manage tied to known installed project');
 await click(manageAction);await wait(()=>visible('.ict-grid')&&row('initial.jar'),'returns to real installed file');
 check(rows().length===1&&q('.instance-toolbar input[type=search]')?.value==='initial.jar','Manage scopes exact installed file, other files unchanged');
 window.dispatchEvent(new MouseEvent('mouseup',{button:3,bubbles:true}));await wait(()=>visible('.cat-stage:not(.project-stage)'),'catalog return');check(visible('.ws-card-manage'),'catalog selection survives management navigation');
}

// Keep prior rows mounted but inert only while the newest search is pending.
export async function verifyCatalogPendingSearch({d,q,all,visible,check,need,click,wait,delay,esc,input,text,records,countOf,state,setStage}){
 setStage('Catalogue pending search');
 const rows=()=>all('.ws-gallery-grid .ws-row');
 await wait(()=>rows().length===3&&!q('.ws-gallery').getAttribute('aria-busy').includes('true'),'catalog ready');
 const original=rows()[0],oldKeys=rows().map(e=>e.dataset.motionKey);
 const before=countOf('search_mods'),versions=countOf('get_project_versions');
 check(!!visible('.ux-query .cat-query'),'catalog query is visible without opening a popover');
 const field=await wait(()=>visible('.ux-query .cat-query'),'actual catalog query field');
 state.searchDelay=420;input(field,'b');input(field,'be');input(field,'ben');
 await wait(()=>countOf('search_mods')>before,'debounced search invoked');
 check(countOf('search_mods')===before+1,'rapid typing issues only one provider read');
 check(rows()[0]===original&&q('.ws-split').inert&&text(q('.ws-alert')).includes('Updating'),'prior keyed rows stay mounted but inert with explicit loading state');
 // Form repeat with identical parameters joins the current pending request.
 field.closest('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
 await delay(50);check(countOf('search_mods')===before+1,'identical pending query shares one provider read');
 await wait(()=>q('.ws-gallery').getAttribute('aria-busy')==='false','current search settled');
 check(rows()[0]===original&&rows().map(e=>e.dataset.motionKey).join()===oldKeys.join(),'same projects retain actual mounted cards');
 check(countOf('get_project_versions')===versions,'refresh does not replay inspector version request');
 state.searchByQuery=true;state.searchDelay={'exact':750,'modal':60};
 input(field,'exact');await wait(()=>records('search_mods').at(-1)?.args.query==='exact','first query in flight');
 input(field,'modal');await wait(()=>rows().length===1&&text(rows()[0]).includes('Modal Fixture')&&!q('.ws-split')?.inert,'new query wins');
 await delay(800);check(rows().length===1&&text(rows()[0]).includes('Modal Fixture'),'late previous result cannot replace current results');
 state.searchByQuery=false;state.searchDelay=80;state.searchOffline=true;input(field,'offline');
 await wait(()=>visible('.ws-error'),'search failure after results');
 check(!rows().length&&!visible('.ws-row-main'),'failed query not misrepresented as stale active result');
 state.searchOffline=false;state.searchDelay=0;
}
