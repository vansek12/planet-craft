// Accessible launcher surface integration for the supplied Gradual Blur effect.
import {drawEdgePaint,disposeEdgePaint,edgeHostFor,paintBox} from './scrollEdgeLayers.js'
import {installImmersiveFrames} from './immersiveFrames.js'
export const SCROLL_EDGE_SELECTOR = [
  '[data-pc-immersive-scroll]','.cmd-results','.lib-master','.lib-detail-scroll','.ws-master','.ws-detail:not(.ws-prompt)',
  '.cc-side-scroll','.cc-pane','.friends-list','.ts-body',
].join(',')
const EXCLUDED='[inert],[hidden],[aria-hidden="true"],.pc-quick-source,[data-pc-quick-masked]'
const ATTR='data-pc-scroll-edges',TOP='data-pc-edge-top',BOTTOM='data-pc-edge-bottom'
const EDGE_EXEMPT='[data-pc-edge-exempt],.cmd-action-panel,[data-lib-pop],.cat-gallery-pop,.cat-gallery-search,.cc-select-menu,.cc-color-pop,[role=tooltip]'
const PROPERTIES=['--pc-edge-depth'];const FALLBACK='data-pc-edge-fallback'
const EDGE_EPSILON=1
const MAX_BLUR_PIXELS=24000000 // physical pixel-passes, for at most two scrollports, eight filters per band
const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v))
const finite=v=>Number.isFinite(v)?v:0
// The toolbar overlap and the visible 64-100px continuation into the content
// are independent. Using only one fixed-depth band leaves the entire effect
// buried behind a 100px toolbar. Short viewports proportionately clamp both
// bands to keep an unobscured, clickable center.
export function scrollEdgeMetrics({scrollTop=0,scrollHeight=0,clientHeight=0,clientWidth=0,scrollLeft=0,depth=24,topOverlap=0,bottomOverlap=0,hideTop=false,hideBottom=false}={}){
 const h=Math.max(0,finite(clientHeight)),w=Math.max(0,finite(clientWidth))
 const reach=Math.min(128,Math.max(0,finite(depth)),Math.floor(h/4))
 const max=Math.max(0,finite(scrollHeight)-h),offset=clamp(finite(scrollTop),0,max)
 if(max<=EDGE_EPSILON||reach<8||w<32)return null
 const topSize=Math.min(h*.6,Math.max(0,topOverlap)+reach),bottomSize=Math.min(h*.6,Math.max(0,bottomOverlap)+reach)
 const factor=Math.min(1,Math.max(h*.82,h-64)/(topSize+bottomSize))
 const topDepth=topSize*factor,bottomDepth=bottomSize*factor
 const topFade=Math.min(topDepth,reach+Math.max(0,topOverlap)*.35),bottomFade=Math.min(bottomDepth,reach+Math.max(0,bottomOverlap)*.35)
 // Continuous slope at both true boundaries avoids tiny scroll jitter
 // creating a visibly different filter across consecutive frames.
 const reveal=room=>{const t=clamp((room-EDGE_EPSILON)/Math.max(1,reach-EDGE_EPSILON),0,1);return t*t*(3-2*t)}
 const top=hideTop?0:reveal(offset),bottom=hideBottom?0:reveal(max-offset)
 return {depth:reach,x:Math.max(0,finite(scrollLeft)),width:w,topY:offset,bottomY:offset+h-bottomDepth,top,bottom,
  topDepth,bottomDepth,topFade,bottomFade,topOverlap,bottomOverlap}
}
export function scrollEdgeMode({paused=false,hidden=false,forcedColors=false,effectsPaused=false,enabled=true,backdrop=true}={}){
 if(paused||hidden||forcedColors||!enabled)return 'off'
 // Internal filters are not a transparent native window. A reduced-motion
 // preference is about motion, not static optical treatment of content.
 return !effectsPaused&&backdrop?'blur':'fade'
}
export function blurEdgeBudget(entries,dpr=1,pixelLimit=MAX_BLUR_PIXELS){
 const budget=Math.max(0,finite(pixelLimit)),scale=Math.max(1,finite(dpr))**2
 let used=0,normal=0,previews=0;const admitted=new Set()
 for(const entry of [...entries].sort((a,b)=>Number(!!a.preview)-Number(!!b.preview)||(b.priority||0)-(a.priority||0))){
  const m=entry.metrics;if(m?.strength===0||!m?.top&&!m?.bottom)continue
  const cost=m.width*((m.top>0?m.topDepth:0)+(m.bottom>0?m.bottomDepth:0))*scale*8
  if(cost>0&&used+cost<=budget&&(entry.preview?previews<1&&cost<=2e6:normal<2)){admitted.add(entry);used+=cost;if(entry.preview)previews++;else normal++}
 }
 return admitted
}
const intersects=(a,b,c,d)=>a<d&&b>c
// Existing settings support independent intensities on three functional
// surfaces. Missing stored fields inherit the legacy content strength.
export function scrollEdgeStrength(scope,data={}){
 const content=clamp(Number(data.pcImmersiveBlurStrength)||28,24,32)
 const raw=scope==='sidebar'?data.pcImmersiveBlurSidebarStrength:scope==='settings'?data.pcImmersiveBlurSettingsStrength:null
 return raw!=null&&raw!==''&&Number.isFinite(Number(raw))?clamp(Number(raw),0,32):content
}
// Navigation rows are much smaller than content cards. Keep their true optical
// edge within one row and scale the legacy 0–32 control to 0–8px sigma.
// This also applies to the dedicated sidebar preview. Stored values remain intact.
// A 530px settings window has only ~476px of scrollable detail. The
// full-size 80px/28px edge obscures whole input rows at that size. Smoothly
// restore the configured optics as the actual detail viewport grows; scale
// against typography so accessibility zoom still leaves usable content.
export function scrollEdgeSizeFactor(scope,height=Infinity,font=16){
 if(scope==='sidebar')return .16
 if(scope!=='settings')return 1
 return clamp(.40+(height*16/Math.max(1,font)-500)*.60/200,.40,1)
}
export function scrollEdgeRadius(scope,strength,height=Infinity,font=16){return strength*scrollEdgeSizeFactor(scope,height,font)}
export function scrollEdgeDepth(scope,data={},font=16,height=Infinity){
 const depth=clamp(Number(data.pcImmersiveBlurDepth)||80,64,100)*font/16
 return depth*scrollEdgeSizeFactor(scope,height,font)
}
function focusTarget(doc,el,keyboard){
 const active=doc.activeElement
 if(!active)return null
 // Typed inputs and open controls remain sharp even if focused by pointer.
 if(active!==el&&el.contains(active)&&(active.isContentEditable||active.matches?.('input:not([type=button]),textarea,select,[role=combobox][aria-expanded=true]')))return active
 // Settings' active controls must stay legible even when a pointer,
 // rather than Tab, focused them. This is a local optical cut, never a
 // scroll jump or a global unblurred band on content/library rows.
 if(el.matches?.('.cc-pane,.cc-side-scroll')&&active!==el&&el.contains(active)&&
    active.matches?.('button:not(:disabled):not([aria-disabled=true]),summary,[role=button]:not([aria-disabled=true]),[role=switch]:not([aria-disabled=true])'))return active
 if(!keyboard)return null
 // Command/Settings combobox keeps physical focus in the search bar.
 const descendant=active.getAttribute?.('aria-activedescendant')
 if(descendant){const row=doc.getElementById(descendant);if(row&&el.contains(row))return row}
 if(active!==el&&el.contains(active)&&active.matches?.(':focus-visible'))return active
 return null
}
function protectedPopovers(nodes,box){
 // Portal menus at body level already paint over this local edge plane.
 // Explicit embedded panels and tooltips are protected geometrically even
 // when their containing scrollport forms its own stacking context.
 return nodes.filter(n=>!n.closest(EXCLUDED)&&n.getClientRects().length&&n.ownerDocument.defaultView.getComputedStyle(n).visibility!=='hidden')
  .map(n=>n.getBoundingClientRect()).filter(r=>r.width>0&&r.height>0&&intersects(r.left,r.right,box.left,box.right)&&intersects(r.top,r.bottom,box.top,box.bottom)).slice(0,6)
}
function viewportBox(el,rect){
 const factorX=rect.width/Math.max(1,el.offsetWidth),factorY=rect.height/Math.max(1,el.offsetHeight)
 const top=rect.top+(el.clientTop||0)*factorY,left=rect.left+(el.clientLeft||0)*factorX
 return {top,left,bottom:top+el.clientHeight*factorY,right:left+el.clientWidth*factorX,factorY}
}
const FRAME='[data-pc-immersive-frame]',CHROME='[data-pc-immersive-top],[data-pc-immersive-bottom]'
function chromeOverlaps(bars,box){
 let top=0,bottom=0
 for(const bar of bars){
  if(!bar.isConnected||!bar.getClientRects().length)continue
  const rect=bar.getBoundingClientRect()
  if(!intersects(box.left,box.right,rect.left,rect.right))continue
  if(bar.hasAttribute('data-pc-immersive-top')&&rect.top<=box.top+24){
   top=Math.max(top,Math.max(0,rect.bottom-box.top)/box.factorY)
  }
  if(bar.hasAttribute('data-pc-immersive-bottom')&&rect.bottom>=box.bottom-24){
   bottom=Math.max(bottom,Math.max(0,box.bottom-rect.top)/box.factorY)
  }
 }
 return [Math.min(top,(box.bottom-box.top)/box.factorY),Math.min(bottom,(box.bottom-box.top)/box.factorY)]
}
function clearDecoration(record){
 const el=record.el
 disposeEdgePaint(record)
 if(!record.applied&&!el.hasAttribute(ATTR))return
 el.removeAttribute(ATTR);el.removeAttribute(TOP);el.removeAttribute(BOTTOM);el.removeAttribute(FALLBACK)
 for(const name of PROPERTIES)el.style.removeProperty(name)
 record.applied=null
}
function publish(record,mode,reason=''){
 const {el,metrics:m}=record
 if(mode==='off'||!m||m.strength===0||(!m.top&&!m.bottom)){clearDecoration(record);return}
 const old=record.applied
 if(old?.mode!==mode)el.setAttribute(ATTR,mode)
 if(reason!==old?.reason){if(reason)el.setAttribute(FALLBACK,reason);else el.removeAttribute(FALLBACK)}
 if(el.hasAttribute(TOP)!==(m.top>0))el.toggleAttribute(TOP,m.top>0)
 if(el.hasAttribute(BOTTOM)!==(m.bottom>0))el.toggleAttribute(BOTTOM,m.bottom>0)
 if(old?.metrics?.depth!==m.depth)el.style.setProperty('--pc-edge-depth',m.depth+'px')
 drawEdgePaint(record,mode)
 record.applied={mode,reason,metrics:m}
}
// One event-driven scheduler for explicitly selected app surfaces. No
// continuous animation frame/timer, no per-row elements, no page scroll mask.
export function installScrollEdges(root,{signal}={}){
 const doc=root?.ownerDocument,win=doc?.defaultView
 if(!root||!doc||!win||signal?.aborted)return ()=>{}
 const stopImmersive=installImmersiveFrames(root,{signal})
 const records=new Map(),dirty=new Set(),owners=new Map(),local=new win.AbortController()
 let disposed=false,frame=0,serial=0,keyboardFocus=true,keyboardNavigation=false
 const media=query=>win.matchMedia?.(query)||{matches:false}
 const contrast=media('(forced-colors: active)')
 const cutout=!!win.CSS?.supports?.('mask-composite','subtract')
 const backdrop=!!win.CSS?.supports?.('backdrop-filter','blur(1px)')&&!!win.CSS?.supports?.('mask-image','linear-gradient(black,transparent)')
 function policy(){
  const data=doc.documentElement.dataset
  return scrollEdgeMode({paused:data.paused==='true',hidden:doc.hidden,forcedColors:contrast.matches,motion:data.motion||'off',
   effectsPaused:data.effectsPaused==='true',enabled:data.pcGradualBlurEnabled!=='false',backdrop})
 }
 function schedule(record){
  if(disposed||!record||!records.has(record.el))return
  if(doc.hidden||doc.documentElement.dataset.paused==='true'||record.el.closest(EXCLUDED)){
   dirty.delete(record);record.metrics=null;record.box=null;record.cache=null;clearDecoration(record)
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
  dirty.delete(record);record.el.removeAttribute('data-pc-real-overflow');record.events.abort();record.textObserver?.disconnect();intersection?.unobserve(record.el)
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
  const children=[...el.children].filter(c=>!c.hasAttribute('data-pc-edge-paint')&&!c.classList.contains('pc-motion-selection')&&!c.hasAttribute('data-pc-quick-masked'))
  const sample=children.length<=12?children:[...children.slice(0,6),...children.slice(-6)]
  const ownFrame=el.closest(FRAME)
  const bars=ownFrame?[...ownFrame.querySelectorAll(CHROME)].filter(n=>n.closest(FRAME)===ownFrame):[]
  const host=edgeHostFor(el)
  const next=new Set([el,...sample,...bars,...(host?[host]:[])])
  for(const node of record.observed)if(!next.has(node)){unobserve(node,record);record.observed.delete(node)}
  for(const node of next)if(!record.observed.has(node))watchSize(node,record)
 }
 // The steady scroll path never rescans a whole pane or re-reads style
 // when its scrollport, external chrome and local paint plane are unchanged.
 // Sticky chrome nested inside the scrollport must still be measured live.
 function measure(r,mode){
  const el=r.el
  r.metrics=null;r.box=null
  if(!el.isConnected||!root.contains(el)||r.intersecting===false||el.closest(EXCLUDED)){r.cache=null;return}
  const h=el.clientHeight,w=el.clientWidth,immersive=el.hasAttribute('data-pc-immersive-scroll')
  if(!h||!w){r.cache=null;return}
  const data=doc.documentElement.dataset
  const scope=el.dataset.pcEdgeScope||(el.matches('.cc-side-scroll')?'sidebar':el.matches('.cc-pane')?'settings':'content')
  const rawStrength=scrollEdgeStrength(scope,data)
  r.strength=rawStrength
  const enabled=mode!=='off'&&rawStrength>0
  const inlineFont=Number.parseFloat(doc.documentElement.style.fontSize)
  if(!enabled){
   // Overflow belongs to layout, independent of decorative preferences.
   if(immersive){
    const base=scrollEdgeMetrics({scrollTop:el.scrollTop,scrollHeight:el.scrollHeight,clientHeight:h,clientWidth:w,depth:scrollEdgeDepth(scope,data,inlineFont||r.cache?.font||16,h)})
    if(el.hasAttribute('data-pc-real-overflow')!==!!base)el.toggleAttribute('data-pc-real-overflow',!!base)
   }
   r.focusRequest=false;r.cache=null;return
  }
  let cache=r.cache
  const reflow=r.layoutDirty||!r.host?.isConnected||!cache||cache.h!==h||cache.w!==w||
    (inlineFont>0&&cache.font!==inlineFont)||(r.host&&(cache?.hostScrollLeft!==r.host.scrollLeft||cache?.hostScrollTop!==r.host.scrollTop))
  if(reflow){
   r.layoutDirty=false;r.host=edgeHostFor(el)
   if(!r.host){r.cache=null;return}
   const css=win.getComputedStyle(el)
   if(!/(auto|scroll|overlay)/.test(css.overflowY)||css.visibility==='hidden'||css.direction==='rtl'){r.cache=null;return}
   const rect=el.getBoundingClientRect()
   if(!rect.width||!rect.height||rect.bottom<=0||rect.top>=win.innerHeight||rect.right<=0||rect.left>=win.innerWidth){r.cache=null;return}
   const font=inlineFont||Number.parseFloat(win.getComputedStyle(doc.documentElement).fontSize)||16
   const frame=immersive?el.closest(FRAME):null
   const bars=frame?[...frame.querySelectorAll(CHROME)].filter(n=>n.closest(FRAME)===frame):[]
   const box=viewportBox(el,rect),overlaps=chromeOverlaps(bars,box)
   const bounds=paintBox(el,r.host,box)
   cache=r.cache={h,w,font,bars,box,bounds,overlaps,rigid:r.host===el.parentElement&&!bars.some(n=>el.contains(n)),popovers:[...r.host.querySelectorAll(EDGE_EXEMPT)],hostScrollLeft:r.host.scrollLeft,hostScrollTop:r.host.scrollTop}
  }
  const depth=scrollEdgeDepth(scope,data,cache.font,h)
  const strength=scrollEdgeRadius(scope,rawStrength,h,cache.font)
  const active=focusTarget(doc,el,keyboardFocus)
  // Focused editors and actual embedded menus still use CURRENT client
  // rectangles, as do scrollers containing sticky chrome.
  let box=cache.box,bounds=cache.bounds,overlaps=cache.overlaps
  if(!cache.rigid||active||cache.popovers.length){
   const rect=el.getBoundingClientRect()
   if(!rect.width||!rect.height){r.cache=null;return}
   box=viewportBox(el,rect);bounds=paintBox(el,r.host,box)
   if(!cache.rigid)overlaps=chromeOverlaps(cache.bars,box)
  }
  const [topOverlap,bottomOverlap]=overlaps
  const metrics=()=>scrollEdgeMetrics({scrollTop:el.scrollTop,scrollHeight:el.scrollHeight,clientHeight:h,clientWidth:w,scrollLeft:el.scrollLeft,depth,topOverlap,bottomOverlap})
  let base=metrics()
  if(immersive&&el.hasAttribute('data-pc-real-overflow')!==!!base)el.toggleAttribute('data-pc-real-overflow',!!base)
  if(!base)return
  r.box=box;r.paintBounds=bounds;r.focusBox=null;r.protectionBoxes=[]
  let activeBox=active?.getBoundingClientRect()
  if(activeBox&&r.focusRequest&&mode==='blur'){
   const safeTop=box.top+(base.top>0?base.topDepth:topOverlap)*box.factorY+3
   const safeBottom=box.bottom-(base.bottom>0?base.bottomDepth:bottomOverlap)*box.factorY-3
   if(activeBox.height<=safeBottom-safeTop&&r.el.clientHeight>0){
    const shift=activeBox.top<safeTop?activeBox.top-safeTop:activeBox.bottom>safeBottom?activeBox.bottom-safeBottom:0
    const to=clamp(el.scrollTop+shift/box.factorY,0,Math.max(0,el.scrollHeight-el.clientHeight))
    if(Math.abs(to-el.scrollTop)>1){el.scrollTo({top:to,behavior:'instant'});base=metrics()||base;activeBox=active.getBoundingClientRect()}
   }
  }
  r.focusRequest=false
  r.edgeGeometry=base;r.depth=base.depth
  const regions=[...(activeBox?[activeBox]:[]),...(cache.popovers.length?protectedPopovers(cache.popovers,box):[])]
  const nearTop=regions.some(b=>intersects(b.top,b.bottom,box.top-2,box.top+base.topDepth*box.factorY+2))
  const nearBottom=regions.some(b=>intersects(b.top,b.bottom,box.bottom-base.bottomDepth*box.factorY-2,box.bottom+2))
  // Keep the real eight-pass material. Only the exact active editor or
  // popup rectangle is cut from a band. Unsupported compositing may
  // temporarily clear the affected edge rather than blur controls.
  if(cutout&&(nearTop||nearBottom)){r.focusBox=activeBox;r.protectionBoxes=regions}
  r.metrics={...base,strength,scope,top:!cutout&&nearTop?0:base.top,bottom:!cutout&&nearBottom?0:base.bottom}

 }
 function flush(){
  frame=0;if(disposed)return
  const mode=policy()
  // Separate read and write phases; decoration cannot feed back on scroll
  // geometry (absolute pseudo-elements entirely inside the actual view).
  for(const r of [...dirty]){
   if(!r.el.isConnected||!root.contains(r.el)){detach(r);continue}
   measure(r,mode) // Overflow geometry belongs to layout, even with blur turned off.
  }
  dirty.clear()
  const blur=mode==='blur'?blurEdgeBudget([...records.values()],win.devicePixelRatio):new Set()
  for(const r of records.values()){
   const actual=mode==='off'?'off':blur.has(r)?'blur':'fade'
   publish(r,actual,actual==='fade'?(mode==='blur'?'budget':backdrop?'game-active':'unsupported'):'')
  }
 }
 const resize=win.ResizeObserver?new win.ResizeObserver(entries=>{
  for(const e of entries)for(const r of owners.get(e.target)||[])layout(r)
 }):null
 const intersection=win.IntersectionObserver?new win.IntersectionObserver(entries=>{
  for(const e of entries){const r=records.get(e.target);if(r&&r.intersecting!==e.isIntersecting){r.intersecting=e.isIntersecting;layout(r)}}
 }):null
 function mount(el){
  if(records.has(el)||!root.contains(el)||el.closest(EXCLUDED))return
  const events=new win.AbortController(),r={el,preview:el.hasAttribute('data-pc-edge-preview'),events,observed:new Set(),metrics:null,applied:null,box:null,depth:24,intersecting:true,priority:0,layoutDirty:true}
  records.set(el,r);watchContent(r);intersection?.observe(el)
  // Character-data observers are scoped to the few eligible scroll panes,
  // never to game-log streams or the entire launcher subtree.
  if(win.MutationObserver){r.textObserver=new win.MutationObserver(changes=>{if(changes.some(c=>!c.target.parentElement?.closest('.pc-count-face,.pc-count-readable')))layout(r)});r.textObserver.observe(el,{characterData:true,subtree:true})}
  const opts={passive:true,signal:events.signal}
  el.addEventListener('scroll',()=>{if(doc.documentElement.dataset.pcGradualBlurEnabled==='false'||contrast.matches||r.strength===0)return;r.priority=++serial;schedule(r)},opts)
  el.addEventListener('focusin',()=>{r.priority=++serial;r.focusRequest=keyboardFocus&&keyboardNavigation;schedule(r)},opts)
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
  const contents=new Set();let checkRemoval=false,checkAll=false,checkGeometry=false
  for(const change of changes){
   if(change.target.closest?.('[data-pc-edge-paint],.pc-count-face,.pc-count-readable'))continue
   if(change.type==='childList'&&[...change.addedNodes,...change.removedNodes].every(n=>n.nodeType===1&&n.hasAttribute('data-pc-edge-paint')))continue
   if(change.type==='childList'){
    for(const node of change.addedNodes)discover(node)
    if([...change.addedNodes,...change.removedNodes].some(n=>n.nodeType===1&&(n.matches?.(EDGE_EXEMPT)||n.querySelector?.(EDGE_EXEMPT))))checkGeometry=true
    if(change.removedNodes.length)checkRemoval=true
   }else if(change.type==='attributes'){
    checkAll=true
    if(change.attributeName!=='aria-activedescendant')checkGeometry=true
    if(change.attributeName==='aria-activedescendant'&&keyboardFocus&&keyboardNavigation)for(const r of records.values())r.focusRequest=true
    if(change.attributeName==='data-pc-immersive-scroll'){
     const stale=records.get(change.target)
     if(stale&&!change.target.matches(SCROLL_EDGE_SELECTOR))detach(stale)
     else if(stale)layout(stale)
    }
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
  if(checkGeometry)allLayout();else if(checkAll)all()
 }):null
 mutations?.observe(root,{childList:true,subtree:true,attributes:true,
  attributeFilter:['data-pc-immersive-scroll','data-pc-edge-exempt','data-pc-edge-scope','aria-activedescendant','aria-hidden','aria-expanded','inert','hidden','data-pc-quick-masked','open']})
 const appearance=Observer?new Observer(allLayout):null
 appearance?.observe(doc.documentElement,{attributes:true,attributeFilter:['data-motion','data-paused','data-effects-paused','data-pc-gradual-blur-enabled','data-pc-immersive-blur-depth','data-pc-immersive-blur-strength','data-pc-immersive-blur-sidebar-strength','data-pc-immersive-blur-settings-strength','data-theme','data-material','data-pc-navigation-mode','data-pc-density']})
 const opts={signal:local.signal}
 win.addEventListener('resize',allLayout,opts)
 function requestKeyboardFocus(){keyboardFocus=true;keyboardNavigation=true;for(const r of records.values())r.focusRequest=true;all()}
 function pointerFocus(){keyboardNavigation=false;if(!keyboardFocus)return;keyboardFocus=false;for(const r of records.values())r.focusRequest=false;all()}
 doc.addEventListener('keydown',e=>{if(['Tab','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','PageUp','PageDown','Home','End'].includes(e.key))requestKeyboardFocus()},{capture:true,...opts})
 doc.addEventListener('pointerdown',pointerFocus,{capture:true,passive:true,...opts})
 doc.addEventListener('wheel',pointerFocus,{capture:true,passive:true,...opts})
 doc.addEventListener('focusin',()=>{if(keyboardFocus&&keyboardNavigation)requestKeyboardFocus();else all()},opts);doc.addEventListener('focusout',all,opts)
 doc.addEventListener('visibilitychange',()=>{
  if(doc.hidden){if(frame)win.cancelAnimationFrame(frame);frame=0;dirty.clear();for(const r of records.values()){r.metrics=null;r.box=null;r.cache=null;clearDecoration(r)}}
  else allLayout()
 },opts)
 contrast.addEventListener?.('change',all,opts)
 doc.fonts?.addEventListener?.('loadingdone',allLayout,opts)
 function stop(){
  if(disposed)return;disposed=true
  if(frame)win.cancelAnimationFrame(frame);frame=0
  stopImmersive();local.abort();mutations?.disconnect();appearance?.disconnect();resize?.disconnect();intersection?.disconnect()
  for(const r of [...records.values()])detach(r)
  owners.clear();dirty.clear();signal?.removeEventListener('abort',stop)
 }
 signal?.addEventListener('abort',stop,{once:true})
 discover(root)
 return stop
}
