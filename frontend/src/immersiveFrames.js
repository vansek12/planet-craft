// Frame chrome is measured, not re-created. Existing actions, tab order and
// native hit targets survive decluttering. Nothing runs between input/layout events.
export function installImmersiveFrames(root,{signal}={}){
 const doc=root?.ownerDocument,win=doc?.defaultView
 if(!win||signal?.aborted)return ()=>{}
 const MENU='[aria-modal=true],[role=menu],[role=dialog],[data-lib-pop]'
 const F='[data-pc-immersive-frame]',S='[data-pc-immersive-scroll]',T='[data-pc-immersive-top]',B='[data-pc-immersive-bottom]',A='[data-pc-immersive-secondary]',P='[data-pc-edge-paint]'
 const records=new Map(), targets=new Map(), pending=new Set(),events=new win.AbortController()
 const own=(frame,sel)=>[...frame.querySelectorAll(sel)].filter(n=>n.closest(F)===frame)
 const opts={passive:true,capture:true,signal:events.signal}
 let raf=0,stopped=false
 const pixels=n=>Math.max(0,Math.ceil(n||0))+'px'
 function compact(r,value,force=false){
  if(r.compact===value&&!force)return
  if(r.compact!==value){r.compact=value;r.frame.toggleAttribute('data-pc-immersive-compact',value)}
  for(const a of r.accessories)if(a.hasAttribute('data-pc-immersive-muted')!==value)a.toggleAttribute('data-pc-immersive-muted',value)
 }
 function show(r){compact(r,false);r.distance=0}
 function guard(r){
  const active=doc.activeElement
  if(active&&r.frame.contains(active)&&(active.isContentEditable||active.matches('input:not([type=button]),textarea,select')||r.bars.some(n=>n.contains(active))))return true
  if(r.menuDirty){
   r.menuDirty=false
   r.menuGuard=r.bars.some(n=>n.querySelector('[aria-expanded=true]:not([role=combobox])'))||[...r.frame.querySelectorAll(MENU)].some(n=>n.getClientRects().length&&!n.closest('[inert],[hidden]'))
  }
  return !!r.menuGuard
 }
 function size(r){
  if(!r.frame.isConnected)return
  const metrics=r.bars.map(n=>[n,n.offsetHeight,n.getBoundingClientRect()])
  // Keep the content's safe area independent of opacity/hit state and of
  // temporary window transforms. offsetHeight is in local logical pixels.
  for(const [selector,style] of [[T,'--pc-immersive-top-size'],[B,'--pc-immersive-bottom-size']]){
   const value=pixels(Math.max(0,...metrics.filter(([n])=>n.matches(selector)).map(([,h])=>h)))
   if(r.frame.style.getPropertyValue(style)!==value)r.frame.style.setProperty(style,value)
  }
  r.bounds=metrics.map(([,h,rect])=>h>0?rect:null).filter(Boolean)
 }
 function flush(){
  raf=0
  for(const r of pending){size(r);if(r.compact&&guard(r))show(r)}
  pending.clear()
 }
 function schedule(r){if(stopped)return;pending.add(r);if(!raf)raf=win.requestAnimationFrame(flush)}
 const resize=win.ResizeObserver?new win.ResizeObserver(entries=>{for(const e of entries){const r=targets.get(e.target);if(r)schedule(r)}}):null
 function refresh(frame){
  let r=records.get(frame)
  if(!r){r={frame,menuDirty:true,menuGuard:false,bars:[],accessories:[],bounds:[],distance:0,compact:false,near:false,origin:null,byScroll:new WeakMap()};records.set(frame,r);resize?.observe(frame);targets.set(frame,r)}
  const bars=own(frame,T+','+B)
  for(const n of r.bars)if(!bars.includes(n)){resize?.unobserve(n);targets.delete(n)}
  for(const n of bars)if(!r.bars.includes(n)){resize?.observe(n);targets.set(n,r)}
  r.bars=bars;r.accessories=own(frame,A);r.menuDirty=true;compact(r,r.compact,true)
  for(const n of own(frame,S))if(!r.byScroll.has(n))r.byScroll.set(n,n.scrollTop)
  schedule(r)
 }
 function remove(r){
  for(const n of [r.frame,...r.bars]){resize?.unobserve(n);targets.delete(n)}
  compact(r,false,true)
  for(const key of ['--pc-immersive-top-size','--pc-immersive-bottom-size'])r.frame.style.removeProperty(key)
  records.delete(r.frame);pending.delete(r)
 }
 function onScroll(e){
  const el=e.target
  if(!el?.matches?.(S))return
  const r=records.get(el.closest(F));if(!r)return
  const now=el.scrollTop,previous=r.byScroll.get(el)??now
  r.byScroll.set(el,now)
  if(r.origin!==el){r.origin=el;r.distance=0}
  const dy=now-previous
  if(!dy)return
  const mode=doc.documentElement.dataset.pcNavigationMode||'auto'
  if((mode!=='auto'&&mode!=='floating')||now<12||r.near||guard(r)){show(r);return}
  if(Math.sign(dy)!==Math.sign(r.distance))r.distance=0
  r.distance+=dy
  const level=doc.documentElement.dataset.pcNavigationHideSensitivity
  // Floating keeps secondary controls present longer than Automatic, and
  // reveals them sooner on reversal. Primary actions never leave the bar.
  const [down,minY,up]=mode==='floating'
   ? level==='low'?[96,112,6]:level==='high'?[32,44,2]:[56,64,4]
   : level==='low'?[64,84,12]:level==='high'?[20,32,5]:[36,48,8]
  if(r.distance>=down&&now>=minY)compact(r,true)
  else if(r.distance<=-up)show(r)
 }
 function nearest(e){return records.get(e.target?.closest?.(F))}
 root.addEventListener('scroll',onScroll,opts)
 root.addEventListener('pointermove',e=>{
  if(e.pointerType==='touch')return
  const r=nearest(e);if(!r)return
  const was=r.near
  r.near=r.bounds.some(b=>e.clientY>=b.top-14&&e.clientY<=b.bottom+14&&e.clientX>=b.left-4&&e.clientX<=b.right+4)
  if(r.near&&!was)show(r)
 },opts)
 root.addEventListener('pointerout',e=>{const r=nearest(e);if(r&&!r.frame.contains(e.relatedTarget))r.near=false},opts)
 root.addEventListener('focusin',e=>{const r=nearest(e);if(r)show(r)},opts);win.addEventListener('focus',()=>{for(const r of records.values())if(r.compact&&guard(r))show(r)},{signal:events.signal})
 root.addEventListener('pointerdown',e=>{const r=nearest(e);if(r&&r.bars.some(n=>n.contains(e.target)))show(r)},opts)
 function discover(node,frames){
  if(node.nodeType!==1||node.closest(P))return
  if(node.matches(F))frames.add(node)
  for(const f of node.querySelectorAll(F))frames.add(f)
 }
 const observer=new win.MutationObserver(changes=>{
  const frames=new Set();let check=false
  for(const c of changes){
   if(c.target.closest?.(P+',.pc-count-face,.pc-count-readable'))continue
   if(c.type==='attributes'){
    if(c.attributeName?.startsWith('data-pc-immersive-')){
     if(c.attributeName==='data-pc-immersive-frame'){const stale=records.get(c.target);if(stale&&!c.target.matches(F))remove(stale)}
     const near=c.target.closest(F);if(near)frames.add(near)
    }
    const f=c.target.closest(F),r=records.get(f)
    if(r){r.menuDirty=true;if(r.compact&&guard(r))show(r)}
    continue
   }
   for(const n of c.addedNodes)discover(n,frames)
   const f=c.target.closest?.(F),r=records.get(f)
   for(const n of [...c.removedNodes,...c.addedNodes]){
    if(n.nodeType!==1||n.matches(P))continue
    if(n.matches(F)||n.querySelector(F))check=true
    if(r&&(n.matches(MENU)||n.querySelector(MENU)))r.menuDirty=true
    if(f&&(n.matches([T,B,A,S].join(','))||n.querySelector([T,B,A,S].join(','))))frames.add(f)
   }
   if(r?.menuDirty&&r.compact&&guard(r))show(r)
  }
  if(check)for(const r of records.values())if(!root.contains(r.frame))remove(r)
  for(const f of frames)if(root.contains(f))refresh(f)
 })
 observer.observe(root,{childList:true,subtree:true,attributes:true,attributeFilter:['aria-expanded','aria-modal','hidden','inert','aria-hidden','data-pc-immersive-frame','data-pc-immersive-scroll','data-pc-immersive-secondary','data-pc-immersive-top','data-pc-immersive-bottom']})
 const appearance=new win.MutationObserver(()=>{for(const r of records.values()){show(r);schedule(r)}})
 appearance.observe(doc.documentElement,{attributes:true,attributeFilter:['data-pc-navigation-mode','data-pc-navigation-hide-sensitivity']})
 const start=new Set();discover(root,start);for(const f of start)refresh(f)
 function stop(){if(stopped)return;stopped=true;events.abort();observer.disconnect();appearance.disconnect();resize?.disconnect();if(raf)win.cancelAnimationFrame(raf);for(const r of records.values())remove(r);pending.clear();signal?.removeEventListener('abort',stop)}
 signal?.addEventListener('abort',stop,{once:true})
 return stop
}
