// Planet Craft scroll-edge affordance. Independently implemented for the
// existing Vue/Tauri scroll surfaces after studying the appearance/auto-hide
// behavior in React Bits Gradual Blur (https://reactbits.dev/animations/gradual-blur).
// No React component, third-party source, DOM wrapper, global mask or row clone.
export const SCROLL_EDGE_SELECTOR = [
  '.cmd-results','.lib-master','.lib-detail-scroll','.ws-master','.ws-detail:not(.ws-prompt)',
  '.cc-side-scroll','.cc-pane','.friends-list','.ts-body',
].join(',')
const EXCLUDED='[inert],[hidden],[aria-hidden="true"],.pc-quick-source,[data-pc-quick-masked]'
const ATTR='data-pc-scroll-edges',TOP='data-pc-edge-top',BOTTOM='data-pc-edge-bottom'
const PROPERTIES=['--pc-edge-depth','--pc-edge-x','--pc-edge-width','--pc-edge-top-y','--pc-edge-bottom-y','--pc-edge-top-alpha','--pc-edge-bottom-alpha']
const EDGE_EPSILON=1
const MAX_BLUR_PIXELS=180000 // combined DPR-adjusted strip area, not full-pane textures
const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v))
const finite=v=>Number.isFinite(v)?v:0
const smooth=x=>x*x*(3-2*x)
export function scrollEdgeMetrics({scrollTop=0,scrollHeight=0,clientHeight=0,clientWidth=0,scrollLeft=0,depth=24,hideTop=false,hideBottom=false}={}){
 const h=Math.max(0,finite(clientHeight)),w=Math.max(0,finite(clientWidth))
 const reach=Math.min(32,Math.max(0,finite(depth)),Math.floor(h/4))
 const max=Math.max(0,finite(scrollHeight)-h),offset=clamp(finite(scrollTop),0,max)
 if(max<=EDGE_EPSILON||reach<8||w<32)return null
 const reveal=room=>room<=EDGE_EPSILON?0:smooth(clamp((room-EDGE_EPSILON)/Math.max(1,reach-EDGE_EPSILON),0,1))
 const top=hideTop?0:reveal(offset),bottom=hideBottom?0:reveal(max-offset)
 return {depth:reach,x:Math.max(0,finite(scrollLeft)),width:w,topY:offset,bottomY:offset+h-reach,top,bottom}
}
export function scrollEdgeMode({paused=false,hidden=false,forcedColors=false,motion='full',effectsPaused=false,reduceMotion=false,reduceTransparency=false,backdrop=true}={}){
 if(paused||hidden||forcedColors)return 'off'
 return motion==='full'&&!effectsPaused&&!reduceMotion&&!reduceTransparency&&backdrop?'blur':'fade'
}
export function blurEdgeBudget(entries,dpr=1,pixelLimit=MAX_BLUR_PIXELS){
 const budget=Math.max(0,finite(pixelLimit)),scale=Math.max(1,finite(dpr))**2
 let used=0;const admitted=new Set()
 for(const entry of [...entries].sort((a,b)=>(b.priority||0)-(a.priority||0))){
  const m=entry.metrics;if(!m?.top&&!m?.bottom)continue
  const cost=m.depth*m.width*(Number(m.top>0)+Number(m.bottom>0))*scale
  if(admitted.size<2&&cost>0&&used+cost<=budget){admitted.add(entry);used+=cost}
 }
 return admitted
}
const intersects=(a,b,c,d)=>a<d&&b>c
function sameMetric(a,b){return a&&b&&Object.keys(a).every(k=>a[k]===b[k])}
function focusTarget(doc,el){
 const active=doc.activeElement
 if(!active)return null
 // Command/Settings combobox keeps physical focus in the search bar; its
 // active descendant must remain crisp even if it is near a scroll edge.
 const descendant=active.getAttribute?.('aria-activedescendant')
 if(descendant){const row=doc.getElementById(descendant);if(row&&el.contains(row))return row}
 if((active===el||el.contains(active))&&active.matches?.(':focus-visible'))return active
 return null
}
function viewportBox(el,rect){
 const factorX=rect.width/Math.max(1,el.offsetWidth),factorY=rect.height/Math.max(1,el.offsetHeight)
 const top=rect.top+(el.clientTop||0)*factorY,left=rect.left+(el.clientLeft||0)*factorX
 return {top,left,bottom:top+el.clientHeight*factorY,right:left+el.clientWidth*factorX,factorY}
}
function edgeAtPoint(box,depth,point){
 if(!box||!point||point.x<box.left||point.x>=box.right||point.y<box.top||point.y>=box.bottom)return ''
 const h=depth*box.factorY
 return point.y<box.top+h?'top':point.y>=box.bottom-h?'bottom':''
}
function clearDecoration(record){
 const el=record.el
 if(!record.applied&&!el.hasAttribute(ATTR))return
 el.removeAttribute(ATTR);el.removeAttribute(TOP);el.removeAttribute(BOTTOM)
 for(const name of PROPERTIES)el.style.removeProperty(name)
 record.applied=null
}
function publish(record,mode){
 const {el,metrics:m}=record
 if(mode==='off'||!m||(!m.top&&!m.bottom)){clearDecoration(record);return}
 const old=record.applied
 if(old?.mode===mode&&sameMetric(old.metrics,m))return
 if(old?.mode!==mode)el.setAttribute(ATTR,mode)
 el.toggleAttribute(TOP,m.top>0);el.toggleAttribute(BOTTOM,m.bottom>0)
 const values=[m.depth+'px',m.x+'px',m.width+'px',m.topY+'px',m.bottomY+'px',m.top.toFixed(3),m.bottom.toFixed(3)]
 for(let i=0;i<PROPERTIES.length;i++)if(old?.values[i]!==values[i])el.style.setProperty(PROPERTIES[i],values[i])
 record.applied={mode,metrics:m,values}
}
// One event-driven scheduler for explicitly selected app surfaces. No
// continuous animation frame/timer, no per-row elements, no page scroll mask.
export function installScrollEdges(root,{signal}={}){
 const doc=root?.ownerDocument,win=doc?.defaultView
 if(!root||!doc||!win||signal?.aborted)return ()=>{}
 const records=new Map(),dirty=new Set(),owners=new Map(),local=new win.AbortController()
 let disposed=false,frame=0,serial=0
 const media=query=>win.matchMedia?.(query)||{matches:false}
 const reduced=media('(prefers-reduced-motion: reduce)'),contrast=media('(forced-colors: active)'),transparency=media('(prefers-reduced-transparency: reduce)')
 const backdrop=!!win.CSS?.supports?.('backdrop-filter','blur(1px)')&&!!win.CSS?.supports?.('mask-image','linear-gradient(black,transparent)')
 function policy(){
  const data=doc.documentElement.dataset
  return scrollEdgeMode({paused:data.paused==='true',hidden:doc.hidden,forcedColors:contrast.matches,motion:data.motion||'off',
   effectsPaused:data.effectsPaused==='true',reduceMotion:reduced.matches,reduceTransparency:data.transparency==='off'||transparency.matches,backdrop})
 }
 function schedule(record){
  if(disposed||!record||!records.has(record.el))return
  if(doc.hidden||doc.documentElement.dataset.paused==='true'||contrast.matches||record.el.closest(EXCLUDED)){
   dirty.delete(record);record.metrics=null;record.box=null;clearDecoration(record)
   if(!dirty.size&&frame){win.cancelAnimationFrame(frame);frame=0}
   return
  }
  dirty.add(record);if(!frame)frame=win.requestAnimationFrame(flush)
 }
 function all(){for(const r of records.values())schedule(r)}
 function layout(r){r.layoutDirty=true;schedule(r)}
 function allLayout(){for(const r of records.values())layout(r)}
 function detach(record){
  if(!records.delete(record.el))return
  dirty.delete(record);record.events.abort();record.textObserver?.disconnect();intersection?.unobserve(record.el)
  for(const node of record.observed)unobserve(node,record)
  record.observed.clear();clearDecoration(record)
 }
 function watchSize(node,r){
  let set=owners.get(node)
  if(!set){set=new Set();owners.set(node,set);resize?.observe(node)}
  set.add(r);r.observed.add(node)
 }
 function unobserve(node,r){
  const set=owners.get(node);if(!set)return
  set.delete(r);if(!set.size){owners.delete(node);resize?.unobserve(node)}
 }
 function watchContent(record){
  record.layoutDirty=true
  const el=record.el
  // Fixed-row collections can be large. Scroller + a bounded representative
  // set (including the wrapper and tail) suffices for text/image/section size
  // changes; child-list/text/load signals cover insertions elsewhere.
  const children=[...el.children].filter(c=>!c.classList.contains('pc-motion-selection')&&!c.hasAttribute('data-pc-quick-masked'))
  const sample=children.length<=12?children:[...children.slice(0,6),...children.slice(-6)]
  const next=new Set([el,...sample])
  for(const node of record.observed)if(!next.has(node)){unobserve(node,record);record.observed.delete(node)}
  for(const node of next)if(!record.observed.has(node))watchSize(node,record)
 }
 function measure(r){
  const el=r.el
  r.metrics=null;r.box=null
  // Absolute paint bands cannot be allowed to keep a stale scroll extent
  // after rows disappear or a pane resizes. Remove our old geometry before
  // reading the natural layout, then repaint in the same scheduled frame.
  // Normal scrolling never writes then rereads layout.
  if(r.layoutDirty){r.layoutDirty=false;clearDecoration(r)}
  if(!el.isConnected||!root.contains(el)||r.intersecting===false||el.closest(EXCLUDED)||!el.getClientRects().length)return
  const css=win.getComputedStyle(el)
  if(!/(auto|scroll|overlay)/.test(css.overflowY)||css.visibility==='hidden'||css.direction==='rtl'||!['relative','static'].includes(css.position))return
  const rect=el.getBoundingClientRect()
  if(!rect.width||!rect.height||rect.bottom<=0||rect.top>=win.innerHeight||rect.right<=0||rect.left>=win.innerWidth)return
  const font=Number.parseFloat(win.getComputedStyle(doc.documentElement).fontSize)||16
  const depth=clamp(font*1.55,16,30)
  const base=scrollEdgeMetrics({scrollTop:el.scrollTop,scrollHeight:el.scrollHeight,clientHeight:el.clientHeight,clientWidth:el.clientWidth,scrollLeft:el.scrollLeft,depth})
  if(!base)return
  const box=viewportBox(el,rect);r.box=box;r.depth=base.depth
  const active=focusTarget(doc,el),activeBox=active?.getBoundingClientRect()
  const band=base.depth*box.factorY,hover=edgeAtPoint(box,base.depth,r.pointer)
  const hideTop=hover==='top'||!!activeBox&&intersects(activeBox.top,activeBox.bottom,box.top-2,box.top+band+2)
  const hideBottom=hover==='bottom'||!!activeBox&&intersects(activeBox.top,activeBox.bottom,box.bottom-band-2,box.bottom+2)
  r.metrics={...base,top:hideTop?0:base.top,bottom:hideBottom?0:base.bottom}
 }
 function flush(){
  frame=0;if(disposed)return
  const mode=policy()
  // Separate read and write phases; decoration cannot feed back on scroll
  // geometry (absolute pseudo-elements entirely inside the actual view).
  for(const r of [...dirty]){
   if(!r.el.isConnected||!root.contains(r.el)){detach(r);continue}
   if(mode==='off'){r.metrics=null;r.box=null}else measure(r)
  }
  dirty.clear()
  const blur=mode==='blur'?blurEdgeBudget([...records.values()],win.devicePixelRatio):new Set()
  for(const r of records.values())publish(r,mode==='off'?'off':blur.has(r)?'blur':'fade')
 }
 const resize=win.ResizeObserver?new win.ResizeObserver(entries=>{
  for(const e of entries)for(const r of owners.get(e.target)||[])layout(r)
 }):null
 const intersection=win.IntersectionObserver?new win.IntersectionObserver(entries=>{
  for(const e of entries){const r=records.get(e.target);if(r&&r.intersecting!==e.isIntersecting){r.intersecting=e.isIntersecting;schedule(r)}}
 }):null
 function mount(el){
  if(records.has(el)||!root.contains(el)||el.closest(EXCLUDED))return
  const events=new win.AbortController(),r={el,events,observed:new Set(),metrics:null,applied:null,box:null,pointer:null,depth:24,intersecting:true,priority:0,layoutDirty:true}
  records.set(el,r);watchContent(r);intersection?.observe(el)
  // Character-data observers are scoped to the few eligible scroll panes,
  // never to game-log streams or the entire launcher subtree.
  if(win.MutationObserver){r.textObserver=new win.MutationObserver(()=>layout(r));r.textObserver.observe(el,{characterData:true,subtree:true})}
  const opts={passive:true,signal:events.signal}
  el.addEventListener('scroll',()=>{r.priority=++serial;schedule(r)},opts)
  el.addEventListener('pointermove',e=>{
   if(e.pointerType==='touch')return
   const before=edgeAtPoint(r.box,r.depth,r.pointer)
   r.pointer={x:e.clientX,y:e.clientY}
   if(before!==edgeAtPoint(r.box,r.depth,r.pointer))schedule(r)
  },opts)
  el.addEventListener('pointerleave',()=>{r.pointer=null;schedule(r)},opts)
  el.addEventListener('focusin',()=>{r.priority=++serial;schedule(r)},opts)
  el.addEventListener('load',()=>layout(r),{capture:true,signal:events.signal})
  schedule(r)
 }
 function discover(node){
  if(node.nodeType!==1||node.closest(EXCLUDED))return
  if(node.matches(SCROLL_EDGE_SELECTOR))mount(node)
  for(const el of node.querySelectorAll(SCROLL_EDGE_SELECTOR))mount(el)
 }
 const Observer=win.MutationObserver
 const mutations=Observer?new Observer(changes=>{
  const contents=new Set();let checkRemoval=false,checkAll=false
  for(const change of changes){
   if(change.type==='childList'){
    for(const node of change.addedNodes)discover(node)
    if(change.removedNodes.length)checkRemoval=true
   }else if(change.type==='attributes'){
    checkAll=true
    // A real pane may have been mounted while a retained paint-only source
    // or an inaccessible overlay existed. Discover once it is interactive.
    if(change.attributeName!=='aria-activedescendant'&&!change.target.closest(EXCLUDED))discover(change.target)
   }
   const el=change.target.nodeType===1?change.target:change.target.parentElement
   const owner=el?.closest?.(SCROLL_EDGE_SELECTOR),r=owner&&records.get(owner)
   if(r){if(change.type==='childList')contents.add(r);else schedule(r)}
  }
  if(checkRemoval)for(const r of [...records.values()])if(!root.contains(r.el))detach(r)
  for(const r of contents)if(records.has(r.el)){watchContent(r);schedule(r)}
  if(checkAll)all()
 }):null
 mutations?.observe(root,{childList:true,subtree:true,attributes:true,
  attributeFilter:['aria-activedescendant','aria-hidden','inert','hidden','data-pc-quick-masked']})
 const appearance=Observer?new Observer(all):null
 appearance?.observe(doc.documentElement,{attributes:true,attributeFilter:['data-motion','data-paused','data-effects-paused','data-transparency','data-theme','data-material']})
 const opts={signal:local.signal}
 win.addEventListener('resize',allLayout,opts)
 doc.addEventListener('focusin',all,opts);doc.addEventListener('focusout',all,opts)
 doc.addEventListener('visibilitychange',()=>{
  if(doc.hidden){if(frame)win.cancelAnimationFrame(frame);frame=0;dirty.clear();for(const r of records.values()){r.metrics=null;r.box=null;clearDecoration(r)}}
  else all()
 },opts)
 for(const m of [reduced,contrast,transparency])m.addEventListener?.('change',all,opts)
 doc.fonts?.addEventListener?.('loadingdone',allLayout,opts)
 function stop(){
  if(disposed)return;disposed=true
  if(frame)win.cancelAnimationFrame(frame);frame=0
  local.abort();mutations?.disconnect();appearance?.disconnect();resize?.disconnect();intersection?.disconnect()
  for(const r of [...records.values()])detach(r)
  owners.clear();dirty.clear();signal?.removeEventListener('abort',stop)
 }
 signal?.addEventListener('abort',stop,{once:true})
 discover(root)
 return stop
}
