// Actual App entry -> Control Center -> live Arc preview & settings -> save and
// remount from synthetic launcher snapshot. All preview actions are inert.
export async function verifyArcSettings({d,q,all,visible,button,check,wait,delay,click,home,homeCommand,esc,input,countOf,errors,unknown,blockedNet,getSnapshot,remount}) {
 const liveDock=()=>q('.viewport-home .cmd-surface:not(.cmd-preview) .cmd-footer-right');
 const dockCount=root=>root?.querySelectorAll('button').length;
 const stage=()=>q('.ch-arc-preview-stage');
 const previewMenu=()=>visible('.ch-arc-preview-stage .pc-arc-menu[data-arc-open=true]');
 const previewButton=key=>q('.ch-arc-preview-stage [data-menu-action="'+key+'"]');
 const liveMenu=()=>visible('.viewport-home .pc-arc-menu[data-arc-open=true]');
 const ids=menu=>menu?[...menu.querySelectorAll('button[data-menu-action]')].map(e=>e.dataset.menuAction):[];
 const detail=()=>q('.ch-arc-settings');
 const controls=()=>q('.cc-frame .cc-pane');
 const dragItem=id=>q('[data-setting-key=homeArcOrder] [data-home-id="'+id+'"]');
 const updateRange=async(id,value)=>{const range=q('#'+id);range.value=String(value);range.dispatchEvent(new Event('input',{bubbles:true}));await delay(60)};
 const chooseOption=async(id,n)=>{await click(q('#'+id));await wait(()=>visible('#'+id+'-menu'),'setting selector opens');await click(q('#'+id+'-opt-'+n));await delay(55)};
 check(dockCount(liveDock())===1&&!!liveDock()?.querySelector('.home-arc-trigger'),'new default Arc uses exactly one right Actions trigger');
 await homeCommand('Settings');await wait(()=>visible('[data-tab=home]'),'actual Control Center');await click(q('[data-tab=home]'));await wait(detail,'real Home settings');
 check(!detail().open,'Arc settings initially collapsed');
 const find=q('#cc-find');input(find,'Opening radius');await wait(()=>q('#cc-match-0'),'bilingual setting search result');await click(q('#cc-match-0'));
 await wait(()=>detail().open&&q('#cc-home-arc-radius')?.hasAttribute('data-pc-setting-found'),'search reveals collapsed radius control');
 check(detail().open&&d.activeElement===q('#cc-home-arc-radius'),'search focuses actual range');
 await chooseOption('cc-home-arc-mode',1);
 check(dockCount(q('.cc-frame .cmd-preview .cmd-footer-right'))===3,'Classic mode immediately restores original right group in real Home preview');
 stage().scrollIntoView({block:'center'});await delay(80);await click(q('.ch-arc-preview-trigger'));await wait(()=>visible('.ch-arc-preview-stage .cmd-action-panel'),'actual Classic menu preview');
 check(!!q('.ch-arc-preview-stage .cmd-action-panel')&&!q('.ch-arc-preview-stage .pc-arc-menu'),'Classic preview uses existing CommandActions');
 esc();await wait(()=>!visible('.ch-arc-preview-stage .cmd-action-panel'),'Escape closes Classic preview');
 await chooseOption('cc-home-arc-mode',0);check(dockCount(q('.cc-frame .cmd-preview .cmd-footer-right'))===1,'Arc mode immediately changes actual Home preview');
 stage().scrollIntoView({block:'center'});await delay(100);await click(q('.ch-arc-preview-trigger'));
 await wait(()=>previewMenu()&&ids(previewMenu()).length>1,'actual Arc menu sample geometry',3500);
 const initial={width:getComputedStyle(previewMenu()).getPropertyValue('--arc-size').trim(),ids:ids(previewMenu())};
 await updateRange('cc-home-arc-radius',161);await updateRange('cc-home-arc-size',42);await updateRange('cc-home-arc-gap',10);await updateRange('cc-home-arc-opacity',68);
 await wait(()=>previewMenu()?.style.getPropertyValue('--arc-size')==='42px'&&previewMenu().style.getPropertyValue('--arc-opacity')==='68%','live preview consumes size + opacity');
 check(initial.width==='46px'&&previewMenu().style.getPropertyValue('--arc-size')==='42px','button diameter visibly updated without remounting settings');
 check(previewMenu().style.getPropertyValue('--arc-opacity')==='68%'&&q('#cc-home-arc-radius').value==='161'&&q('#cc-home-arc-gap').value==='10','real opacity/radius/gap range inputs');
 await chooseOption('cc-home-arc-labels',2);await wait(()=>previewMenu()?.dataset.arcLabels==='off','live label policy changed');check(!previewMenu().querySelector('.pc-arc-label'),'off hides decorative captions');
 check(previewMenu().querySelector('button').getAttribute('aria-label'),'off mode preserves accessible action labels');
 await chooseOption('cc-home-arc-labels',1);await wait(()=>previewMenu()?.dataset.arcLabels==='always','always captions reflected');
 check(!!previewMenu()?.querySelector('.pc-arc-label'),'live actual label elements');
 // Reorder with native accessible buttons, then actual drag-and-drop event path.
 await click(dragItem('operations').querySelector('[data-move=up]'));await delay(80);
 check(q('[data-setting-key=homeArcOrder] [data-home-id]').dataset.homeId==='operations','keyboard arrow button changes actual list order');
 const source=dragItem('library'),target=dragItem('operations'),dt=new DataTransfer();source.querySelector('.ch-arc-grip').dispatchEvent(new DragEvent('dragstart',{dataTransfer:dt,bubbles:true,cancelable:true}));
 target.dispatchEvent(new DragEvent('dragover',{dataTransfer:dt,clientY:target.getBoundingClientRect().top+1,bubbles:true,cancelable:true}));await delay(45);
 check(target.classList.contains('ch-arc-drop-before'),'exact insertion indicator');target.dispatchEvent(new DragEvent('drop',{dataTransfer:dt,clientY:target.getBoundingClientRect().top+1,bubbles:true,cancelable:true}));await delay(70);
 check(q('[data-setting-key=homeArcOrder] [data-home-id]').dataset.homeId==='library','drag reorders persistent semantic IDs');
 await click(dragItem('friends').querySelector('[role=switch]'));await delay(80);
 check(dragItem('friends').querySelector('[role=switch]').getAttribute('aria-checked')==='false','hide toggles independent visibility');
 stage().scrollIntoView({block:'center'});await delay(120);
 if(!previewMenu()){if(q('.ch-arc-preview-trigger').getAttribute('aria-expanded')==='true')await click(q('.ch-arc-preview-trigger'));await click(q('.ch-arc-preview-trigger'))}
 await wait(()=>previewMenu()&&ids(previewMenu()).includes('library'),'reordered Arc preview offers Library first');
 check(ids(previewMenu())[0]==='library'&&!ids(previewMenu()).includes('friends'),'Arc uses actual reordered/hidden descriptors');
 const before=countOf('launch_instance');await click(previewButton('library'));await wait(()=>!previewMenu(),'sample action dismissed');
 check(q('.cc-frame')&&!visible('.lib-frame')&&countOf('launch_instance')===before&&q('.ch-arc-result').textContent.includes('No action was executed'),'interactive demo never executes live action');
 await wait(()=>{const s=getSnapshot().settings;return s.homeArcRadius===161&&s.homeArcButtonSize===42&&s.homeArcGap===10&&s.homeArcOpacity===68&&s.homeArcLabels==='always'&&s.homeArcHidden.includes('friends')&&s.homeArcOrder[0]==='library'},'actual persisted snapshot writes',2500);
 check(getSnapshot().settings.homeActionMenuMode==='arc','mode durably stored');
 await remount();await home();await delay(220);check(dockCount(liveDock())===1,'restored mode and right group');
 // Select the real instance context without clicking Play. In a selected
 // Library command context Library is correctly represented by Primary.
 const resume=q('.viewport-home .home-resume');resume.dispatchEvent(new MouseEvent('mousemove',{bubbles:true}));await wait(()=>resume.getAttribute('aria-selected')==='true','same instance context selected');
 await click(liveDock().querySelector('.home-arc-trigger'));await wait(()=>liveMenu()||visible('.viewport-home .cmd-action-panel'),'restored menu opens on actual Home');
 if(!liveMenu()||!ids(liveMenu()).includes('library')){
  const box=el=>el?.getBoundingClientRect().toJSON();throw Error('Restored actual Arc not fitting: '+JSON.stringify({ids:ids(liveMenu()),classic:!!visible('.viewport-home .cmd-action-panel'),surface:box(q('.viewport-home .cmd-surface')),anchor:box(liveDock().querySelector('.home-arc-trigger')),blocked:box(q('.viewport-home .home-resume')),settings:getSnapshot().settings.homeArcOrder,visible:[innerWidth,innerHeight]}));
 }
 check(ids(liveMenu())[0]==='library'&&!ids(liveMenu()).includes('friends')&&liveMenu().style.getPropertyValue('--arc-size')==='42px'&&liveMenu().style.getPropertyValue('--arc-opacity')==='68%'&&liveMenu().dataset.arcLabels==='always','real Home consumes all restored preferences');
 esc();await wait(()=>!liveMenu(),'actual Escape closes');
 check(unknown.length===0&&blockedNet.length===0&&errors.length===0,'no unknown IPC, external contact or Vue errors');
 return {saved:{radius:getSnapshot().settings.homeArcRadius,size:getSnapshot().settings.homeArcButtonSize,gap:getSnapshot().settings.homeArcGap,opacity:getSnapshot().settings.homeArcOpacity,labels:getSnapshot().settings.homeArcLabels,first:getSnapshot().settings.homeArcOrder[0]}};
}
