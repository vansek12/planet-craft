// App-internal animated visibility for the launcher's real keyed lists.
// Behavioural reference: React Bits AnimatedList (https://reactbits.dev/components/animated-list).
// Independent implementation; no React code, sample data, styling, or new selection model.
import {disposeMotionContainer,reconcileMotionRows,revealListRowVisibility,warmMotionFonts} from './interactionMotion.js'

const KEY='data-motion-key'
const THRESHOLD=.28
const MAX_OBSERVED=1200
const MAX_SEEN=4096
const MAX_REVEALED=8

// IntersectionObserver uses the actual viewport and ancestor clipping, including
// the outer Instance scroll view. No scroll listeners, per-frame measurements,
// hidden row placeholders, cloned nodes, or model mutation. Existing keyed
// reconciliation still owns actual order changes and the selection pill.
export function createAnimatedListMotion({
  reconcile=reconcileMotionRows, reveal=revealListRowVisibility, dispose=disposeMotionContainer,
  observe=(doc,cb,options)=>typeof doc.defaultView?.IntersectionObserver==='function'
    ?new doc.defaultView.IntersectionObserver(cb,options):null
}={}) {
  let owner=null,observer=null,rows=new Map(),nodes=new Map(),observed=new Set(),generation=0,ended=false
  const seen=new Set(),animations=new Map()
  let waitingFontSet=null,measured=false,currentClip=null,largeFallback=false

  function settle(row){
    const animation=animations.get(row)
    if(!animation)return
    animations.delete(row)
    try{animation.cancel()}catch{/* compositor may already be gone */}
  }
  function mark(key){
    seen.delete(key);seen.add(key)
    if(seen.size>MAX_SEEN)seen.delete(seen.values().next().value)
  }
  function unobserve(row){
    if(!observed.delete(row))return
    try{observer?.unobserve(row)}catch{/* disconnected */}
  }
  function settleEvent(event){
    // Input stays immediate even when a row was revealed on the same frame.
    const row=event.target?.closest?.('['+KEY+']')
    if(row&&nodes.has(row))settle(row)
  }
  function leave(){
    generation++;waitingFontSet=null;measured=false;currentClip=null;largeFallback=false
    try{observer?.disconnect()}catch{}
    observer=null;observed.clear()
    for(const row of [...animations.keys()])settle(row)
    rows.clear();nodes.clear()
    if(owner){
      owner.removeEventListener?.('focusin',settleEvent)
      owner.removeEventListener?.('pointerdown',settleEvent)
      dispose(owner)
    }
    owner=null
  }
  function delivered(entries,stamp){
    if(ended||stamp!==generation||!owner?.isConnected)return
    // A view can be the first consumer of a lazily loaded face. An initial
    // intersection during loading isn't a completed entrance. Re-observe the
    // current rows after fonts settle; don't replay stale geometry meanwhile.
    const doc=owner.ownerDocument
    if(!warmMotionFonts(doc)&&doc.fonts?.ready){
      const ready=doc.fonts.ready
      if(waitingFontSet!==ready){
        waitingFontSet=ready
        Promise.resolve(ready).then(()=>{
          if(ended||stamp!==generation||waitingFontSet!==ready||!observer)return
          waitingFontSet=null
          for(const row of observed){observer.unobserve(row);observer.observe(row)}
        },()=>{if(waitingFontSet===ready)waitingFontSet=null})
      }
      return
    }
    if(!measured){
      measured=true
      reconcile(owner,{keyAttr:KEY,structural:false,entry:false,clipRoot:currentClip||owner})
    }
    const visible=[],latest=new Map()
    // The browser may batch enter then exit for one row. Use its last report.
    for(const entry of entries)latest.set(entry.target,entry)
    for(const entry of latest.values()){
      const row=entry.target,key=nodes.get(row)
      // An async observation from a recycled/unmounted DOM node is not a new
      // item, and cannot be associated with an unrelated instance or file.
      if(key==null||rows.get(key)!==row||!observed.has(row)||!owner.contains(row)||
         row.getAttribute(KEY)!==key||!entry.isIntersecting||entry.intersectionRatio<THRESHOLD)continue
      unobserve(row)
      if(seen.has(key))continue
      mark(key)
      // Already on-screen while motion is disabled/hidden: leave it at rest.
      // Don't replay it merely because a setting or selection changes.
      if(row.closest?.('[inert],[aria-hidden=true]')||row.hasAttribute('data-pc-list-static'))continue
      visible.push({row,direction:entry.rootBounds && entry.boundingClientRect?.top < entry.rootBounds.top+entry.rootBounds.height*.45 ? -1 : 1,top:entry.boundingClientRect?.top||0,left:entry.boundingClientRect?.left||0})
    }
    visible.sort((a,b)=>a.top-b.top||a.left-b.left)
    for(const [index,{row}] of visible.slice(0,MAX_REVEALED).entries()){
      const animation=reveal(row,{index,direction:visible[index].direction})
      if(!animation)continue
      animations.set(row,animation)
      const forget=()=>{if(animations.get(row)===animation)animations.delete(row)}
      if(animation.finished?.then)animation.finished.then(forget,forget)
    }
  }
  function sync(container,{structural=false,clipRoot=container}={}){
    if(ended)return
    if(container!==owner){
      leave()
      owner=container||null
      if(owner){
        owner.addEventListener?.('focusin',settleEvent)
        owner.addEventListener?.('pointerdown',settleEvent)
      }
    }
    if(!owner)return
    currentClip=clipRoot
    const elements=owner.querySelectorAll('['+KEY+']')
    // Check the existing safety cap before scanning all rows into a second
    // motion map. Oversized lists are still fully rendered and actionable.
    if(elements.length>MAX_OBSERVED){
      if(!largeFallback){
        observer?.disconnect();observer=null;generation++;observed.clear();waitingFontSet=null;measured=false
        for(const row of [...animations.keys()])settle(row)
        rows.clear();nodes.clear();dispose(owner)
      }
      largeFallback=true
      return
    }
    largeFallback=false
    // Reuse the same DOM collection for keyed geometry and visibility.
    // If fonts were already ready, the first intersection needn't repeat
    // the initial layout baseline.
    if(reconcile(owner,{keyAttr:KEY,structural,entry:false,clipRoot,elements})===true)measured=true
    const next=new Map(),nextNodes=new Map()
    for(const row of elements){
      const key=row.getAttribute(KEY)
      if(key==null||next.has(key)||row.hasAttribute('data-pc-list-leaving')||row.hasAttribute('data-pc-list-static'))continue
      next.set(key,row);nextNodes.set(row,key)
    }
    for(const [row,key] of nodes)if(nextNodes.get(row)!==key){
      unobserve(row);settle(row)
    }
    rows=next;nodes=nextNodes
    if(!observer){
      try{
        const stamp=++generation
        observer=observe(owner.ownerDocument,entries=>delivered(entries,stamp),{root:null,threshold:[0,THRESHOLD]})
      }catch{observer=null}
    }
    if(!observer)return // supported CSS/UI with no observer: static rows.
    for(const [key,row] of rows){
      if(seen.has(key)||observed.has(row))continue
      observed.add(row)
      try{observer.observe(row)}catch{observed.delete(row)}
    }
  }
  return {
    sync,
    // Preserve seen stable IDs across a loading state or temporary settings
    // presentation, but release all DOM references and observer subscriptions.
    suspend:()=>leave(),
    settle,
    dispose(){if(ended)return;ended=true;leave();seen.clear()},
  }
}
