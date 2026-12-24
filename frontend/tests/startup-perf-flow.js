// Same actual App, isolated Tauri mock, same user actions before/after.
// Only count invoked metadata operations and real UI state, not virtual-clock startup latency.
export async function startupMetadataProbe({d,countOf,stage,summary,check,wait,delay,home,homeCommand,createMenu,click,button,q,all,visible,modal,mode,errors,unknown,blockedNet}){
 const sample=()=>({tags:countOf('get_tags'),versions:countOf('get_mc_versions'),saves:countOf('save_launcher_data')})
 await delay(350)
 const startup=sample()
 await homeCommand('Search content')
 await wait(()=>visible('.cat-stage:not(.project-stage)'),'catalog opens on demand')
 await wait(()=>countOf('search_mods')>0||all('.ws-card,.ws-row,.ws-gallery-grid').length>0,'catalog content actually available')
 await delay(80)
 const catalog=sample()
 await home()
 await createMenu()
 await delay(120)
 const create=sample()
 // Creation has a real loader version request; menus remain usable while pending.
 check(!!modal()&&!!visible('.pc-create-panel'),'existing Create UI is visible')
 const fallback=button('.create-opt','From scratch')||button('.create-opt','Create manually')||button('.create-opt','Start from scratch')
 if(fallback){await click(fallback);await delay(30)}
 // Return and enter Catalog again. Successful tag responses are reused.
 if(modal()){const close=all('.pc-create-panel button').find(el=>el.getAttribute('aria-label')==='Dismiss'||el.getAttribute('aria-label')==='Close');if(close)await click(close);else d.activeElement?.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await delay(100)}
 await home()
 await homeCommand('Search content');await wait(()=>visible('.cat-stage:not(.project-stage)'),'catalog revisit');await delay(80)
 const revisit=sample()
 if(mode!=='baseline'){
  check(startup.tags===0&&startup.versions===0,'Home startup does not fetch unused SDK metadata')
  check(catalog.tags===3&&catalog.versions===0,'real catalog entry loads only necessary tags')
  check(create.tags===3&&create.versions===1,'Create loads actual selected-loader versions on demand')
  check(revisit.tags===3,'catalog revisit reuses cached metadata')
 }
 check(unknown.length===0,'no unknown IPC')
 check(blockedNet.length===0,'no external profile/network')
 check(errors.length===0,'no Vue error')
 return {startup,catalog,create,revisit}
}
