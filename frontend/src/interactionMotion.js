// Motion describes an already committed UI state. No focus, data, geometry,
// hit testing or business operation waits on a compositor callback.
import { sampleSpring, motionProfiles } from './springMotion.js'
import {measureQuickAperture,measureMorphTarget,validAperture,surfaceShape,surfacePath,surfaceProgress,apertureOpacity,apertureContentPlacement,QUICK_SURFACE_MS} from './quickAperture.js'
const active = new WeakMap()
const physical = new WeakMap()
const morphStates = new WeakMap()
const sharedPlayed = new WeakSet();const lightBursts = new WeakMap(), burstHosts = new WeakMap()
const documents = new WeakMap()
const selections = new WeakMap()
const rowLists = new WeakMap()
const fontReadiness = new WeakMap()

// FontFaceSet.ready includes font-dependent layout. Never await from route,
// focus or data handlers: commit immediately if font geometry is not ready.
export function warmMotionFonts(doc){
  const fonts=doc?.fonts
  if(!fonts?.ready)return true
  const promise=fonts.ready, old=fontReadiness.get(doc)
  if(old?.promise!==promise){
    const state={promise,ready:false};fontReadiness.set(doc,state)
    Promise.resolve(promise).then(()=>{if(fontReadiness.get(doc)===state)state.ready=true},
      ()=>{ /* A failed font load has an honest static fallback. */ })
    return false
  }
  return old.ready&&fonts.status!=='loading'
}
if(typeof document!=='undefined')queueMicrotask(()=>warmMotionFonts(document))
function fontsStable(el){return warmMotionFonts(el?.ownerDocument)}
const tag=el=>String(el?.tagName||'').toUpperCase()
function hasEditable(el){
  return !!(el?.isContentEditable||['INPUT','TEXTAREA','SELECT'].includes(tag(el))||
    el?.querySelector?.('input,textarea,select,[contenteditable="true"]'))
}
function artworkOnly(el){
  if(!el||hasEditable(el)||el.getAttribute?.('data-pc-shared-kind')==='text')return false
  if(['IMG','CANVAS'].includes(tag(el)))return true
  const kind=el.getAttribute?.('data-pc-shared-kind')
  return (tag(el)==='SVG'||kind==='image'||kind==='surface') &&
    !String(el.textContent||'').trim()&&!el.querySelector?.('button,input,textarea,select,a,svg text')
}
export function snapMotionPixel(value,dpr=1){
  const ratio=Number.isFinite(dpr)&&dpr>0?dpr:1
  return Math.round(value*ratio)/ratio
}
function snappedPosition(value,base,el){
  if(Math.abs(value-base)<.001)return 0
  return snapMotionPixel(value,el.ownerDocument?.defaultView?.devicePixelRatio)-base
}
function headingMotion(el){
  return el.getAttribute?.('data-pc-shared-kind')==='text'&&!hasEditable(el)&&
    (['H1','H2','H3','H4'].includes(tag(el))||el.getAttribute?.('role')==='heading')
}
function visualReveal(v,edge='left'){
  const n=Math.max(0,Math.min(12,v.reveal||0)).toFixed(2)
  const sides={left:'0 0 0 '+n+'px',right:'0 '+n+'px 0 0',top:n+'px 0 0 0',bottom:'0 0 '+n+'px 0'}
  return {opacity:Math.max(0,Math.min(1,v.a)),clipPath:'inset('+sides[edge]+')'}
}
const effects = Object.freeze({
  category: { token: '--pc-motion-view', duration: 200, opacity: .84, transform: 'translateY(3px)', distance: 5 },
  panel: { token: '--pc-motion-panel', duration: 220, opacity: .86, transform: 'translateX(4px)', distance: 6 },
  results: { token: '--pc-motion-menu', duration: 150, opacity: .86 },
  page: { token: '--pc-motion-view', duration: 200, opacity: .86, transform: 'translateX(8px)', distance: 8 },
  complete: { token: '--pc-motion-panel', duration: 220, opacity: .92 },
})
const easeOut = 'cubic-bezier(.2,.72,.26,1)'
const spring = 'cubic-bezier(.18,.84,.32,1)'
const reduceQuery = '(prefers-reduced-motion: reduce)'
function decorativeAllowed(el){return motionAllowed(el)&&el.ownerDocument.documentElement.dataset.effectsPaused!=='true'&&!el.ownerDocument.defaultView.matchMedia?.(contrastQuery)?.matches}
const effectAttrs=Object.freeze({aperture:'data-pc-aperture-enabled',list:'data-pc-animated-list-enabled',lightBurst:'data-pc-light-burst-enabled'})
function effectEnabled(el, kind){return el?.ownerDocument?.documentElement?.getAttribute?.(effectAttrs[kind])!=='false'}
function kindFor(id){return id?.startsWith('pc-aperture')?'aperture':id?.startsWith('pc-row-')?'list':id==='pc-light-burst'?'lightBurst':null}
const effectFactor=(el,key)=>{
 const root=el?.ownerDocument?.documentElement,cssKey=key==='pcEffectSpeed'?'--pc-effect-speed':'--pc-effect-intensity'
 return Math.max(.5,Math.min(1.5,Number(root?.dataset?.[key]||root?.style?.getPropertyValue?.(cssKey))||1))
}
const effectTime=(el,ms)=>Math.round(ms/effectFactor(el,'pcEffectSpeed'))
const effectEnergy=el=>effectFactor(el,'pcEffectIntensity')
function maxMode(el){return ['max','maximum'].includes(el?.ownerDocument?.documentElement?.dataset?.motionLevel)}
function physicalState(el){
  const animation=active.get(el)?.animation, model=animation&&physical.get(animation)
  const t=Number(animation?.currentTime)
  return model&&Number.isFinite(t)?model.sample(Math.max(0,t)):null
}
function physicalRun(el,from,to,velocity,profile,render,id,cleanup=()=>{},extra={}){
  const settings=motionProfiles[profile]||motionProfiles.state, max=maxMode(el)
  const model=sampleSpring(from,to,velocity,{...settings,duration:max?settings.duration:Math.max(170,Math.round(settings.duration*.82)),
    ...extra},render)
  const a=run(el,model.frames,{id,duration:model.duration,easing:'linear',fill:'none'},cleanup)
  if(a)physical.set(a,model)
  return a
}
const contrastQuery = '(forced-colors: active)'

export function motionAllowed(element) {
  const doc = element?.ownerDocument, view = doc?.defaultView
  const flags = doc?.documentElement?.dataset
  return !!(view && flags?.motion === 'full' && flags.paused !== 'true' && !doc.hidden
    && element.isConnected !== false && !view.matchMedia?.(reduceQuery)?.matches)
}
function cssOf(element) { return element.ownerDocument?.defaultView?.getComputedStyle?.(element) }
function milliseconds(css, token, fallback) {
  const raw = css?.getPropertyValue(token)?.trim() || ''
  const ms = raw.endsWith('ms') ? Number.parseFloat(raw) : raw.endsWith('s') ? Number.parseFloat(raw) * 1000 : NaN
  return Number.isFinite(ms) ? Math.min(250, Math.max(0, ms)) : fallback
}

// Watch only while one of our WAAPI effects is running. CSS data attributes
// alone cannot stop a WAAPI animation. Once idle, release all listeners.
function track(doc, stop) {
  let group = documents.get(doc)
  if (!group) {
    const view = doc.defaultView, stops = new Set()
    const media = view.matchMedia?.(reduceQuery), contrast = view.matchMedia?.(contrastQuery)
    const check = () => {
      if (!motionAllowed(doc.documentElement) || contrast?.matches) for (const abort of [...stops]) abort()
      else for(const abort of [...stops]){
        if((abort.decorative&&doc.documentElement.dataset.effectsPaused==='true')||
           (abort.kind&&!effectEnabled(doc.documentElement,abort.kind)))abort()
      }
    }
    const observer = view.MutationObserver ? new view.MutationObserver(check) : null
    observer?.observe(doc.documentElement,{ attributes:true, attributeFilter:['data-motion','data-paused','data-effects-paused','data-motion-level',...Object.values(effectAttrs)] })
    doc.addEventListener?.('visibilitychange',check)
    const fontLoading=()=>{for(const abort of [...stops])abort()}
    doc.fonts?.addEventListener?.('loading',fontLoading)
    media?.addEventListener?.('change',check)
    contrast?.addEventListener?.('change',check)
    group = {stops, close(){observer?.disconnect();doc.removeEventListener?.('visibilitychange',check);doc.fonts?.removeEventListener?.('loading',fontLoading);media?.removeEventListener?.('change',check);contrast?.removeEventListener?.('change',check)}}
    documents.set(doc,group)
  }
  group.stops.add(stop)
  return () => {
    group.stops.delete(stop)
    if (!group.stops.size) { group.close(); if (documents.get(doc)===group) documents.delete(doc) }
  }
}

export function cancelInteraction(element) {
  if (!element) return
  const burst=lightBursts.get(element);if(burst)cancelInteraction(burst.paint)
  const entry=active.get(element)
  if (entry) entry.stop()
}
function run(element, frames, options, cleanup=()=>{}) {
  if ((kindFor(options.id)&&!effectEnabled(element,kindFor(options.id))) || !motionAllowed(element) || (options.id!=='pc-light-burst'&&!fontsStable(element)) || typeof element.animate!=='function' || options.duration===0) {cleanup();return}
  cancelInteraction(element)
  try {
    const kind=kindFor(options.id), timing=kind==='list'?{...options,duration:effectTime(element,options.duration),delay:effectTime(element,options.delay||0)}:options
    const animation=element.animate(frames,{...timing,fill:options.fill||'none'})
    let done=false,untrack=()=>{}
    const finish=()=>{
      if(done)return
      done=true
      if(active.get(element)===entry)active.delete(element)
      untrack()
      try{cleanup()}finally{try{animation.cancel()}catch{/* compositor may be gone */}}
    }
    const entry={animation, stop:finish}
    active.set(element,entry)
    animation.onfinish=finish
    animation.oncancel=finish
    entry.stop.decorative=options.id?.startsWith('pc-aperture')||options.id==='pc-complete'||options.id==='pc-light-burst'||options.id==='pc-decorative'||options.id?.startsWith('pc-row-')
    entry.stop.kind=kindFor(options.id)
    untrack=track(element.ownerDocument,entry.stop)
    return animation
  } catch { cleanup();return undefined }
}




// The moving contour clips the ACTUAL live destination or inert departing
// view through the same SVG clip path. Clipping also excludes hidden hit targets.
// There is deliberately no filled overlay that could become a blank plate.
const quickLayers=new WeakMap(),recentQuickShapes=new WeakMap()
let quickMaskSerial=0
// Stable real content in the crop from the first small aperture; selectors
// point at actual semantic headings/controls, not empty central space.
const apertureFocals={library:['.lib-detail-head','.lib-top','.lib-item'],catalog:['.cat-searchbar','.ws-row','.ws-empty'],settings:['.cc-page-head','.cc-search'],create:['.modal-title','.create-search-wrap']}
function apertureFocal(el,key,rect){
 for(const selector of apertureFocals[key]||[]){
  const node=el.querySelector(selector),r=node?.getBoundingClientRect()
  if(r&&r.width>1&&r.height>1&&rect.height>0)return {y:Math.min(1,Math.max(0,(r.top+r.height/2-rect.top)/rect.height))}
 }
 return null
}
export function cancelQuickAperture(root){quickLayers.get(root)?.stop()}
export function playQuickAperture(root,anchor,{reverse=false,target=null}={}){
 if(!root)return false
 cancelQuickAperture(root)
 if(!effectEnabled(root,'aperture')||!decorativeAllowed(root)||!fontsStable(root)){recentQuickShapes.delete(root);return false}
 target=target||measureMorphTarget(root,root,anchor?.key)
 if(!target||!validAperture(anchor))return false
 const doc=root.ownerDocument,view=doc.defaultView,now=view.performance.now(),recent=recentQuickShapes.get(root)
 const startStage=root.getBoundingClientRect()
 const oldHome=!reverse&&root.querySelector('.cmd-surface.launcher-idle:not([inert])')
 const homeBoxes=oldHome?{home:oldHome.getBoundingClientRect(),contents:oldHome.closest('.contents')?.getBoundingClientRect()}:null
 if(!view.CSS?.supports?.('clip-path','url("#pc-shape")'))return false
 const interrupted=recent&&recent.key===anchor.key&&recent.reverse!==reverse&&now-recent.at<300?recent:null
 const current=interrupted?.shape||null
 recentQuickShapes.delete(root)
 const ns='http://www.w3.org/2000/svg',svg=doc.createElementNS(ns,'svg'),defs=doc.createElementNS(ns,'defs'),path=doc.createElementNS(ns,'path')
 svg.setAttribute('class','pc-quick-aperture')
 svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false')
 svg.setAttribute('viewBox','0 0 1000 1000');svg.setAttribute('preserveAspectRatio','none')
 svg.setAttribute('data-aperture-key',anchor.key);svg.setAttribute('data-aperture-direction',reverse?'back':'forward')
 path.setAttribute('class','pc-aperture-outline');path.setAttribute('vector-effect','non-scaling-stroke')
 const from=current||(reverse?target:anchor),initialOpen=surfaceProgress(anchor,target,from)
 const duration=Math.max(interrupted?90:0,Math.round(effectTime(root,QUICK_SURFACE_MS)*(interrupted?(reverse?initialOpen:1-initialOpen):1)))
 let shape=from,latest=reverse?anchor:target,finished=false,deadline=0,frame=0,animation=null
 path.setAttribute('d',surfacePath(shape));svg.append(defs,path)
 const children=new Set(),masks=new Set(),fades=new Set(),outside=new Set()
 const glassTheme=doc.documentElement.dataset.theme==='liquid-glass',nativeGlass=glassTheme&&doc.documentElement.dataset.transparency==='on'&&['acrylic','vibrancy'].includes(doc.documentElement.dataset.material)
 const boxPixels=(box,stage)=>({left:stage.left+box.l*stage.width/1000,top:stage.top+box.t*stage.height/1000,width:(box.r-box.l)*stage.width/1000,height:(box.b-box.t)*stage.height/1000})
 const paint=(p)=>{
  if(reverse){
   // The actual visible row may move as the native HWND shrinks. Re-measure
   // against its CURRENT client size; the final frame lands on that row.
   const measured=measureQuickAperture(root,anchor.key,false)
   if(measured)latest=measured
  }
  const stage=root.getBoundingClientRect()
  // Retain original Home pixels at their actual coordinates, even when the
  // new route introduces a titlebar or a different grid containing block.
  const saved=entry.homeRetained
  if(saved?.el.isConnected){
   const actual=saved.el.getBoundingClientRect(),x=stage.left+saved.box.left-startStage.left+(stage.width-startStage.width)/2,y=stage.top+saved.box.top-startStage.top+(stage.height-startStage.height)/2
   for(const [key,delta] of [['--pc-source-x',x-actual.left],['--pc-source-y',y-actual.top]])if(Math.abs(delta)>.1)saved.el.style.setProperty(key,(Number.parseFloat(saved.el.style.getPropertyValue(key))||0)+delta+'px')
  }
  const resized=Math.abs(stage.width-startStage.width)>1||Math.abs(stage.height-startStage.height)>1
  const physicalStart=!reverse&&!current&&resized&&entry.homeSource?measureQuickAperture(root,anchor.key,false,entry.homeSource):null
  shape=surfaceShape(physicalStart||from,latest,p)
  const d=surfacePath(shape)
  const open=surfaceProgress(reverse?latest:(physicalStart||anchor),target,shape)
  const opacity=apertureOpacity(open)
  entry.currentShape=shape;entry.open=open
  path.setAttribute('d',d);svg.dataset.apertureProgress=String(p.toFixed(3));svg.dataset.apertureOpen=String(open.toFixed(4))
  for(const record of fades)applyQuickFade(record,opacity[record.kind])
  // Native translucent pages must not see the retained Home through their
  // body. Exclude the exact same aperture from the Home layer, but leave the
  // initial real button and a true modal's underlying content intact.
  for(const record of outside){
   const rect=record.el.getBoundingClientRect();if(rect.width<=0||rect.height<=0)continue
   record.path.setAttribute('transform','matrix('+[stage.width/(rect.width*1000),0,0,stage.height/(rect.height*1000),(stage.left-rect.left)/rect.width,(stage.top-rect.top)/rect.height].join(' ')+')')
   record.path.setAttribute('d','M 0 0 H 1000 V 1000 H 0 Z '+d)
   const value=open>.025?record.url:record.old||'none';if(record.applied!==value){record.el.style.setProperty('clip-path',value);record.applied=record.el.style.getPropertyValue('clip-path')}
  }
  for(const record of [...masks]){
   let rect=record.el.getBoundingClientRect()
   if(record.material?.glass){
    const m=record.material,percent=Math.round((1-open)*100),value='color-mix(in srgb,var(--pc-glass-liquid,'+m.fallback+') '+percent+'%,var(--pc-glass-base,'+m.fallback+'))'
    if(m.applied!==value){record.el.style.setProperty(m.k,value);m.applied=record.el.style.getPropertyValue(m.k)}
   }
   if(record.placement&&rect.width>0&&rect.height>0){
    const v=record.placement,next=boxPixels(shape,stage)
    if(!v.focus)v.focus=apertureFocal(record.el,anchor.key,rect)
    if(v.focus||record.el.childElementCount){
     if(record.material&&!record.material.applied){const m=record.material;record.el.style.setProperty(m.k,m.v);m.applied=record.el.style.getPropertyValue(m.k)}
     const base={left:rect.left-v.tx,top:rect.top-v.ty,width:rect.width,height:rect.height}
     const motion=apertureContentPlacement(base,next,v.focus,open,view.devicePixelRatio||1)
     v.tx=motion.tx;v.ty=motion.ty
     // True final-layout pixels in both directions. The contour moves, not
     // the typography. Translation merely positions the focal crop.
     const value='translate('+v.tx+'px,'+v.ty+'px)'
     record.el.style.setProperty('transform',value);v.transform.applied=record.el.style.getPropertyValue('transform')
     rect=record.el.getBoundingClientRect()
    }
   }
   if(rect.width<=0||rect.height<=0)continue
   const sx=stage.width/(rect.width*1000),sy=stage.height/(rect.height*1000)
   const tx=(stage.left-rect.left)/rect.width,ty=(stage.top-rect.top)/rect.height
   record.path.setAttribute('transform','matrix('+[sx,0,0,sy,tx,ty].join(' ')+')')
   record.path.setAttribute('d',d)
  }
 }
 const tick=()=>{
  frame=0;if(finished)return
  const t=Number(animation?.currentTime),elapsed=Number.isFinite(t)?t:view.performance.now()-now
  paint(Math.min(1,Math.max(0,elapsed/duration)))
  if(!finished&&elapsed<duration)frame=view.requestAnimationFrame(tick)
 }
 const cleanup=()=>{
  if(finished)return
  if(animation?.playState==='finished')paint(1)
  finished=true
  view.clearTimeout(deadline);if(frame)view.cancelAnimationFrame(frame)
  if(quickLayers.get(root)===entry){quickLayers.delete(root);root.removeAttribute('data-pc-quick-active')}
  for(const child of [...children])child()
  children.clear();svg.remove()
 }
 const stop=()=>{
  if(animation&&!finished&&decorativeAllowed(root)&&effectEnabled(root,'aperture')){
   const time=Number(animation.currentTime);if(Number.isFinite(time))paint(Math.min(1,Math.max(0,time/duration)))
   recentQuickShapes.set(root,{key:anchor.key,reverse,at:view.performance.now(),shape,open:entry.open})
  }
  cancelInteraction(path);cleanup()
 }
 const entry={stop,children,masks,fades,outside,glassTheme,nativeGlass,defs,ns,paint,boxPixels,duration,started:now,reverse,destinations:new WeakSet(),animation:null,key:anchor.key,currentShape:from,open:initialOpen,homeSource:null,homeRetained:null,homeBoxes}
 quickLayers.set(root,entry);root.setAttribute('data-pc-quick-active','');root.appendChild(svg);paint(0)
 // Pointer and keyboard input must not force a full-page flash before the
 // route handler can reverse from the current contour. Policy cancellations
 // are still handled by the shared motion tracker.
 // Real WAAPI timeline drives the shared paint. A bounded RAF only maps the
 // same contour to the current native client and real element boxes.
 animation=run(path,[{opacity:Math.min(1,.8*effectEnergy(root)),offset:0},{opacity:Math.min(1,.6*effectEnergy(root)),offset:.60},{opacity:0,offset:1}],{id:'pc-aperture',duration,easing:'linear'},cleanup)
 entry.animation=animation
 if(!animation){cleanup();return false}
 if(!finished){frame=view.requestAnimationFrame(tick);deadline=view.setTimeout(stop,duration+130)}
 return true
}
function applyQuickFade(record,value){
 const text=String(value);if(text!==record.applied){record.el.style.setProperty('opacity',text);record.applied=record.el.style.getPropertyValue('opacity')}
 // A fully transparent layer must never catch clicks, independently of
 // the clip path and the inert status of the departing route.
 if(value<.12&&!record.pointerApplied){record.el.style.setProperty('pointer-events','none');record.pointerApplied=true}
 else if(value>=.12&&record.pointerApplied){if(record.el.style.getPropertyValue('pointer-events')==='none'){if(record.oldPointer)record.el.style.setProperty('pointer-events',record.oldPointer,record.pointerPriority);else record.el.style.removeProperty('pointer-events')}record.pointerApplied=false}
}
function fadeQuickContent(entry,el,kind){
 if(!el?.style||[...entry.fades].some(r=>r.el===el))return
 const record={el,kind,old:el.style.getPropertyValue('opacity'),priority:el.style.getPropertyPriority('opacity'),applied:null,oldPointer:el.style.getPropertyValue('pointer-events'),pointerPriority:el.style.getPropertyPriority('pointer-events'),pointerApplied:false}
 entry.fades.add(record)
 const off=()=>{entry.fades.delete(record);entry.children.delete(off);if(record.pointerApplied&&el.style.getPropertyValue('pointer-events')==='none'){if(record.oldPointer)el.style.setProperty('pointer-events',record.oldPointer,record.pointerPriority);else el.style.removeProperty('pointer-events')}if(record.applied!=null&&el.style.getPropertyValue('opacity')===record.applied){if(record.old)el.style.setProperty('opacity',record.old,record.priority);else el.style.removeProperty('opacity')}}
 entry.children.add(off)
 applyQuickFade(record,apertureOpacity(entry.open)[kind])
}
function clipQuickHomeOutside(entry,el){
 if(!entry.nativeGlass||entry.key==='create'||!el?.style||[...entry.outside].some(r=>r.el===el))return
 const doc=el.ownerDocument,clip=doc.createElementNS(entry.ns,'clipPath'),path=doc.createElementNS(entry.ns,'path'),id='pc-quick-outside-'+(++quickMaskSerial)
 clip.setAttribute('id',id);clip.setAttribute('clipPathUnits','objectBoundingBox');path.setAttribute('clip-rule','evenodd');clip.appendChild(path);entry.defs.appendChild(clip)
 const record={el,path,url:'url("#'+id+'")',old:el.style.getPropertyValue('clip-path'),priority:el.style.getPropertyPriority('clip-path'),applied:null}
 entry.outside.add(record)
 const off=()=>{entry.outside.delete(record);entry.children.delete(off);clip.remove();if(record.applied!=null&&el.style.getPropertyValue('clip-path')===record.applied){if(record.old)el.style.setProperty('clip-path',record.old,record.priority);else el.style.removeProperty('clip-path')}}
 entry.children.add(off)
}
function maskQuickContent(root,entry,el,front){
 if(!el?.isConnected||!entry||!el.style)return false
 const doc=root.ownerDocument,ns=entry.ns,id='pc-quick-clip-'+(++quickMaskSerial)
 const clip=doc.createElementNS(ns,'clipPath'),path=doc.createElementNS(ns,'path')
 clip.setAttribute('id',id);clip.setAttribute('clipPathUnits','objectBoundingBox')
 path.setAttribute('class','pc-aperture-mask-path');clip.appendChild(path);entry.defs.appendChild(clip)
 const props={'clip-path':'url("#'+id+'")'}
 const css=cssOf(el),material=measureMorphTarget(root,el,entry.key)?.paint
 const needsBody=material&&(css?.backgroundColor==='transparent'||css?.backgroundColor?.startsWith('rgba('))
 const placement=!el.classList.contains('titlebar')&&css?.transform==='none'&&(!css.scale||css.scale==='none')&&(!css.translate||css.translate==='none')?
  {focus:apertureFocal(el,entry.key,el.getBoundingClientRect()),tx:0,ty:0,transform:null}:null
 if(placement){props['transform-origin']='0 0';props.transform='translate(0px,0px)'}
 const saved=Object.entries(props).map(([k,v])=>({k,v,old:el.style.getPropertyValue(k),priority:el.style.getPropertyPriority(k)}))
 for(const item of saved){el.style.setProperty(item.k,item.v);item.applied=el.style.getPropertyValue(item.k)}
 let bodyPaint=null
 if(needsBody||entry.glassTheme){
  const k='background-color',fallback=material?'rgb('+material.join(',')+')':'var(--pc-window-solid,#101012)'
  bodyPaint={k,v:fallback,fallback,glass:entry.glassTheme,old:el.style.getPropertyValue(k),priority:el.style.getPropertyPriority(k),applied:null};saved.push(bodyPaint)
  // In Liquid Glass preserve the native compositor's real translucent
  // material, and transition from interactive tint to matte base.
  if(!entry.glassTheme){el.style.setProperty(k,bodyPaint.v);bodyPaint.applied=el.style.getPropertyValue(k)}
 }
 if(front){el.classList.add('pc-quick-masked-front');if(css?.position==='static')el.classList.add('pc-quick-masked-position')}
 el.setAttribute('data-pc-quick-masked','')
 if(placement)placement.transform=saved.find(item=>item.k==='transform')
 const record={el,path,placement,material:bodyPaint}
 const off=()=>{
  if(!entry.masks.delete(record))return
  entry.children.delete(off);clip.remove()
  for(const item of saved)if(item.applied!=null&&el.style.getPropertyValue(item.k)===item.applied){if(item.old)el.style.setProperty(item.k,item.old,item.priority);else el.style.removeProperty(item.k)}
  el.classList.remove('pc-quick-masked-front','pc-quick-masked-position');el.removeAttribute('data-pc-quick-masked')
 }
 entry.masks.add(record);entry.children.add(off)
 // The clipped page material and its internal content have separate
 // opacity tracks. This prevents either complete page bleeding through
 // the other while preserving the original real layout and button shape.
 fadeQuickContent(entry,el,'surface')
 for(const child of el.children)if(child instanceof el.ownerDocument.defaultView.HTMLElement&&!child.hasAttribute('data-pc-edge-paint'))fadeQuickContent(entry,child,'page')
 const elapsed=Number(entry.animation?.currentTime)
 entry.paint(Math.min(1,Math.max(0,(Number.isFinite(elapsed)?elapsed:0)/entry.duration)))
 return true
}
// An outgoing real Vue view is retained briefly for paint only. No cloned
// nodes, focusable duplicates or delayed logical route.
export function prepareQuickSource(el,done,{position=true,retain=false,rect:measured=null}={}){
 if(!el)return null
 const view=el.ownerDocument.defaultView,oldAria=el.getAttribute('aria-hidden'),oldInert=el.inert
 let finished=false,timer=0
 const rect=measured||el.getBoundingClientRect()
 el.inert=true;el.setAttribute('aria-hidden','true')
 if(position){
  el.classList.add('pc-quick-source');el.style.setProperty('--pc-source-w',rect.width+'px');el.style.setProperty('--pc-source-h',rect.height+'px')
  el.style.setProperty('--pc-source-x','0px');el.style.setProperty('--pc-source-y','0px')
  const placed=el.getBoundingClientRect();el.style.setProperty('--pc-source-x',(rect.left-placed.left)+'px');el.style.setProperty('--pc-source-y',(rect.top-placed.top)+'px')
 }
 const finish=()=>{
  if(finished)return;finished=true
  view.clearTimeout(timer)
  if(position){el.classList.remove('pc-quick-source');for(const name of ['--pc-source-w','--pc-source-h','--pc-source-x','--pc-source-y'])el.style.removeProperty(name)}
  if(oldAria==null)el.removeAttribute('aria-hidden');else el.setAttribute('aria-hidden',oldAria)
  // Retained Home is still logically inert while Settings owns the route;
  // a departing Vue element may be reused when the route reverses.
  if(!retain)el.inert=oldInert
  done?.()
 }
 const stop=()=>{cancelInteraction(el);finish()}
 timer=view.setTimeout(stop,effectTime(el,QUICK_SURFACE_MS)+250)
 return {el,finish,stop,done:()=>finished}
}
export function attachQuickSource(root,record){
 if(!record||record.done())return false
 const entry=quickLayers.get(root)
 if(!entry){record.stop();return false}
 const {el}=record
 if(!entry.reverse){
  const home=el.matches('.cmd-surface.launcher-idle')?el:el.querySelector('.cmd-surface.launcher-idle')
  if(home){
   entry.homeSource=home;home.classList.add('pc-quick-home-paint');el.classList.add('pc-quick-home-source')
   // Capture before the route family classes and native client geometry
   // change. Otherwise a work-stage fallback card shrinks the old row.
   const oldBox=el===home?entry.homeBoxes?.home:entry.homeBoxes?.contents
   if(oldBox?.width>0&&oldBox.height>0){
    el.style.setProperty('--pc-source-w',oldBox.width+'px');el.style.setProperty('--pc-source-h',oldBox.height+'px');entry.homeRetained={el,box:oldBox}
   }
   entry.children.add(()=>{home.classList.remove('pc-quick-home-paint');el.classList.remove('pc-quick-home-source')})
  }
 }
 const panel=entry.reverse&&el.classList.contains('modal-back')?el.querySelector('.pc-create-panel'):null
 const visual=panel||el
 if(entry.reverse&&!maskQuickContent(root,entry,visual,false)){record.stop();entry.stop();return false}
 if(panel){
  const original=cssOf(el)?.backgroundColor
  if(original){const abort=()=>cancelInteraction(el);entry.children.add(abort);run(el,[{backgroundColor:original},{backgroundColor:'transparent'}],{id:'pc-aperture-backdrop',duration:220,easing:'ease-out'},()=>entry.children.delete(abort))}
 }
 const stop=()=>{cancelInteraction(visual);record.stop()}
 entry.children.add(stop)
 if(!entry.reverse){fadeQuickContent(entry,visual,'home');clipQuickHomeOutside(entry,visual)}
 // The same timeline owns the retained paint and its cleanup. On reverse
 // the old content is already clipped and faded by maskQuickContent.
 return true
}
export function observeQuickDestination(root,container,old){
 const entry=quickLayers.get(root),view=root?.ownerDocument?.defaultView
 if(!entry||!container||!view?.MutationObserver)return
 const check=()=>{
  if(quickLayers.get(root)!==entry)return
  for(const el of container.children)if(el!==old&&!el.inert&&!el.classList.contains('pc-quick-source'))revealQuickDestination(root,el)
 }
 const observer=new view.MutationObserver(check)
 observer.observe(container,{childList:true});entry.children.add(()=>observer.disconnect())
 queueMicrotask(check)
}
export function revealQuickDestination(root,el,{backdrop=false}={}){
 const entry=quickLayers.get(root)
 if(!entry||!el?.isConnected||typeof el.animate!=='function')return false
 if(entry.destinations.has(el))return true
 entry.destinations.add(el)
 if(!entry.reverse){
  if(!maskQuickContent(root,entry,el,true)){entry.stop();return false}
 }
 // Return to actual Home outside the shrinking clip, using the same phase.
 // A create sheet is not a full-page route, so its underlying Home stays put.
 if(entry.reverse&&entry.key!=='create'&&el.matches('.cmd-surface.launcher-idle')){fadeQuickContent(entry,el,'home');clipQuickHomeOutside(entry,el)}
 if(backdrop&&el.parentElement?.classList.contains('modal-back')){
  const back=el.parentElement,original=cssOf(back)?.backgroundColor
  if(original){const abort=()=>cancelInteraction(back);entry.children.add(abort);run(back,[{backgroundColor:'transparent'},{backgroundColor:original}],{id:'pc-aperture-backdrop',duration:230,easing:'ease-out'},()=>entry.children.delete(abort))}
 }
 return true
}

// Light Burst is a one-shot optical acknowledgment of real, confirmed work.
// It does not move the Play icon, label, progress bar or any hit target.
export function playLightBurst(element){
 if(!element||!effectEnabled(element,'lightBurst')||!decorativeAllowed(element))return
 const host=element.closest?.('.ts-mark,.toast,button')||element
 const doc=host.ownerDocument
 if(!doc||host.namespaceURI!=='http://www.w3.org/1999/xhtml'||!host.getClientRects().length)return
 const old=burstHosts.get(host);if(old)cancelInteraction(old.paint)
 const paint=doc.createElement('span');paint.className='pc-light-burst-paint';paint.setAttribute('aria-hidden','true')
 const positioned=cssOf(host)?.position==='static'
 if(positioned)host.setAttribute('data-pc-light-burst-host','')
 const entry={paint};lightBursts.set(element,entry);burstHosts.set(host,entry)
 host.appendChild(paint)
 const cleanup=()=>{
  paint.remove()
  if(lightBursts.get(element)===entry)lightBursts.delete(element)
  if(burstHosts.get(host)===entry){burstHosts.delete(host);if(positioned)host.removeAttribute('data-pc-light-burst-host')}
 }
 const intensity=Math.min(.48,.32*effectEnergy(host))
 const animation=run(paint,[{opacity:0,transform:'scale(.64)'},{opacity:intensity,transform:'scale(.9)',offset:.28},{opacity:0,transform:'scale(1.05)'}],
  {id:'pc-light-burst',duration:effectTime(host,220),easing:easeOut},cleanup);animation?.finished?.then(()=>cancelInteraction(paint),()=>cancelInteraction(paint));return animation
}
export function revealInteraction(element, kind='category', variant) {
  if (!element || !Object.hasOwn(effects,kind)) return
  cancelInteraction(element)
  if (!motionAllowed(element) || (kind==='complete'&&!decorativeAllowed(element))) return; if(kind==='complete')return playLightBurst(element); if(!fontsStable(element))return
  const effect=effects[kind], direction=typeof variant==='number'?variant:variant?.direction
  try {
    const css=cssOf(element), from={opacity:effect.opacity}, to={opacity:1}
    const duration=milliseconds(css,effect.token,effect.duration)
    if(duration===0)return
    // Authored route profiles: preserve the same final layout, vary only
    // short-lived visual geometry. Non-max mode uses quieter distances.
    const view=variant?.view
    /* Completion is handled by the dedicated light-burst layer above. */
    if(kind==='page'||kind==='category'||kind==='panel'){
      const profiles={home:[6,'top',.92],library:[10,'left',.92],catalog:[8,'bottom',.93],friends:[7,'top',.92],tasks:[8,'bottom',.91],instance:[9,'left',.93]}
      const [n,preferred,a]=profiles[view]||[effect.distance||5,kind==='category'&&direction!==1&&direction!==-1?'top':'left',.92]
      const edge=direction===-1?({left:'right',right:'left',top:'bottom',bottom:'top'})[preferred]:preferred
      // An active editor keeps its caret and glyph geometry. Ordinary
      // content has a directional shallow mask, never an animated transform.
      const editor=element.ownerDocument.activeElement, editorInside=editor&&element.contains?.(editor)&&hasEditable(editor)
      const timing=maxMode(element)?{}:{duration}
      if(editorInside)return physicalRun(element,{a:.94},{a:1},{},'page',v=>({opacity:Math.min(1,v.a)}),'pc-'+kind,()=>{},timing)
      return physicalRun(element,{a,reveal:n*(maxMode(element)?1:.60)},{a:1,reveal:0},{},
        kind==='panel'?'inspector':'page',v=>visualReveal(v,edge),'pc-'+kind,()=>{},timing)
    }
    const delay=kind==='results'&&maxMode(element)&&decorativeAllowed(element)?Math.min(24,Math.max(0,Number(variant?.stagger)||0)*8):0
    return run(element,[from,to],{id:'pc-'+kind,duration:milliseconds(css,effect.token,effect.duration),delay,fill:delay?'backwards':'none',
      easing:css?.getPropertyValue('--pc-motion-ease')?.trim()||easeOut})
  } catch { return undefined }
}

function motionReference(container){
  const c=container.getBoundingClientRect()
  return {rect:c,x:c.left+(container.clientLeft||0)-(container.scrollLeft||0),
    y:c.top+(container.clientTop||0)-(container.scrollTop||0)}
}
function relativeRect(reference,r){
  return {x:r.left-reference.x,y:r.top-reference.y,w:r.width,h:r.height}
}
function rectIn(container,element){return relativeRect(motionReference(container),element.getBoundingClientRect())}
const usable = r => r && [r.x,r.y,r.w,r.h].every(Number.isFinite) && r.w>0 && r.h>0
const equal = (a,b) => usable(a)&&usable(b)&&['x','y','w','h'].every(k=>Math.abs(a[k]-b[k])<.75)
const clamp=(v,n)=>Math.max(-n,Math.min(n,v))
function inView(c,r){return r.bottom>c.top && r.top<c.bottom && r.right>c.left && r.left<c.right}
function liveMotion(element){ return motionAllowed(element) && !element.ownerDocument.defaultView.matchMedia?.(contrastQuery)?.matches }

// Move the decoration, not the selection or the focus. The snapshot never
// contains a duplicate item. Only while sliding is a single aria-hidden,
// pointer-transparent chip present. Interruption starts at its painted rect.
export function slideSelection(container, selectedElement, key) {
  if(!container)return
  let state=selections.get(container)
  if(!state){state={key:null,rect:null,element:null,overlay:null};selections.set(container,state)}
  if(!selectedElement || key==null || !container.contains(selectedElement)) {
    if(state.overlay)cancelInteraction(state.overlay)
    selections.delete(container)
    return
  }
  try {
    const next=rectIn(container,selectedElement), previous=state.element
    if (!usable(next) || !liveMotion(container)) {
      if(state.overlay)cancelInteraction(state.overlay)
      Object.assign(state,{key,rect:usable(next)?next:null,element:selectedElement})
      return
    }
    if (state.key===key && state.element===selectedElement && equal(state.rect,next)) return
    const from=state.overlay ? rectIn(container,state.overlay) : state.rect
    const velocity=state.overlay?physicalState(state.overlay)?.velocity||{}:{}
    if(state.overlay)cancelInteraction(state.overlay)
    const priorKey=state.key
    Object.assign(state,{key,rect:next,element:selectedElement})
    // Never carry a pill across a different list/hero size, or jump through
    // many rows after a search. Large discontinuities use normal CSS state.
    if(priorKey==null || priorKey===key || !usable(from) || equal(from,next)
      || Math.abs(from.h-next.h)>Math.max(10,next.h*.35)
      || Math.abs(from.w-next.w)>Math.max(20,next.w*.24)
      || Math.hypot(from.x-next.x,from.y-next.y)>Math.min(240,next.h*5)
      || !inView(container.getBoundingClientRect(),selectedElement.getBoundingClientRect())
      || active.get(selectedElement)?.animation?.id==='pc-row-move')return
    const doc=container.ownerDocument, css=cssOf(container)
    if(css?.position==='static')return
    const overlay=doc.createElement('span')
    overlay.className='pc-motion-selection'
    // Carry only the same empty optical seat used at rest, never a copy of
    // the row, its text, icon or handlers. If optics are opted out, normal
    // selection still works; the stylesheet hides the seat.
    if(doc.documentElement?.dataset.theme==='liquid-glass'&&selectedElement.matches?.('.cc-tab,.auth-seg-btn,.tab')){
      const plane=selectedElement.querySelector(':scope > .pc-wxperia-plane')
      if(plane){overlay.classList.add('pc-optic-selection');overlay.appendChild(plane.cloneNode(true))}
    }
    overlay.setAttribute('aria-hidden','true')
    overlay.setAttribute('role','presentation')
    const rowCss=cssOf(selectedElement)
    const color=css?.getPropertyValue('--pc-selection-color')?.trim()||rowCss?.backgroundColor
    if(!color || color==='transparent' || color==='rgba(0, 0, 0, 0)')return
    Object.assign(overlay.style,{left:next.x+'px',top:next.y+'px',width:next.w+'px',height:next.h+'px',
      background:color,borderRadius:rowCss?.borderRadius||'6px'})
    const affected=[...new Set([previous,selectedElement].filter(el=>el&&container.contains(el)))]
    // Callers opt in the actual background-bearing rows; no global overrides.
    if(!selectedElement.hasAttribute('data-pc-selection-target'))return
    container.setAttribute('data-pc-motion-selection','')
    for(const el of affected)el.setAttribute('data-pc-selection-transient','')
    container.appendChild(overlay)
    state.overlay=overlay
    let disposed=false
    const cancel=()=>cancelInteraction(overlay)
    const cleanup=()=>{
      if(disposed)return
      disposed=true
      overlay.remove()
      for(const el of affected)el.removeAttribute('data-pc-selection-transient')
      // Restore resting fill while the transient no-transition rule still
      // applies; otherwise removing the decoration starts a second fade.
      void cssOf(selectedElement)?.backgroundColor
      container.removeAttribute('data-pc-motion-selection')
      if(state.overlay===overlay)state.overlay=null
      container.removeEventListener?.('scroll',cancel)
      doc.defaultView.removeEventListener?.('resize',cancel)
    }
    const animation=physicalRun(overlay,from,next,velocity,'selection',
      v=>({transform:'translate('+(v.x-next.x)+'px,'+(v.y-next.y)+'px) scale('+v.w/next.w+','+v.h/next.h+')'}),
      'pc-selection',cleanup)
    if(animation){container.addEventListener?.('scroll',cancel,{passive:true});doc.defaultView.addEventListener?.('resize',cancel,{passive:true})}
    return animation
  } catch {
    // Committed native selected background stays authoritative on failure.
    if(state.overlay){const overlay=state.overlay;cancelInteraction(overlay);overlay.remove();state.overlay=null}
    container.removeAttribute('data-pc-motion-selection')
    container.querySelectorAll?.('[data-pc-selection-transient]').forEach(el=>el.removeAttribute('data-pc-selection-transient'))
    return undefined
  }
}

// Opt-in IntersectionObserver entry uses the same cancellable WAAPI engine as
// list reorder and motion settings. The helper doesn't mutate the row geometry.
export function revealListRowVisibility(element,{index=0,direction=1}={}) {
  if(!element||!effectEnabled(element,'list')||!decorativeAllowed(element)||!fontsStable(element)||active.has(element)||element.closest?.('[inert],[aria-hidden=true]'))return undefined
  const focused=element.ownerDocument.activeElement
  if(focused&&(element===focused||element.contains?.(focused)||element.id&&focused.getAttribute?.('aria-activedescendant')===element.id))return undefined
  // The original top/bottom spring and stagger; never scale the launcher’s glyphs.
  if(element.matches?.('[aria-disabled=true],:disabled,[aria-selected=true],[aria-pressed=true]')||element.querySelector?.('[aria-pressed=true],[aria-selected=true]'))return undefined
  const max=maxMode(element),css=cssOf(element),duration=milliseconds(css,'--pc-motion-results',170)
  const delay=Math.min(max?90:48,Math.max(0,Number(index)||0)*(max?16:9))
  const dy=direction*(max?12:7)
  return run(element,travelFrames(element,0,dy,.2,max),{id:'pc-row-visibility',duration:Math.round(duration*(max?1.8:1.35)),delay,fill:delay?'backwards':'none'})
}
// Sample an underdamped spring onto physical pixels. Stepped interpolation keeps text
// at native font size on the pixel grid, including at a fractional Windows scale.
function travelFrames(el,dx,dy,opacity,expressive=true){
  const view=el.ownerDocument?.defaultView
  const zoom=(el.offsetWidth && el.getBoundingClientRect?.().width/el.offsetWidth)||1
  const scale=(view?.devicePixelRatio||1)*zoom,energy=effectEnergy(el)
  const n=expressive?23:14
  return Array.from({length:n+1},(_,i)=>{
    const t=i/n,r=i===n?0:Math.exp(-(expressive?6.6:8)*t)*(Math.cos((expressive?6.5:3.5)*t)+Math.sin((expressive?6.5:3.5)*t))
    const x=snapMotionPixel(dx*r*energy,scale),y=snapMotionPixel(dy*r*energy,scale)
    return {offset:t,translate:x+'px '+y+'px',opacity:1-(1-opacity)*(1-t)**3,easing:'steps(1,end)'}
  })
}
const departing=new WeakMap()
export function leaveAnimatedRow(el,done){
  const parent=el.parentElement
  if(!parent||!el.hasAttribute('data-motion-key')||el.hasAttribute('data-pc-list-static')||
    !effectEnabled(el,'list')||!decorativeAllowed(el)||!fontsStable(el)||el.contains(el.ownerDocument.activeElement)||
    el.closest('[inert],[hidden]')||(departing.get(parent)||0)>=6){done();return}
  const viewport=el.closest('[data-pc-immersive-scroll],.cmd-results,.ws-master,.lib-master,.viewport')||parent
  if(!inView(viewport.getBoundingClientRect(),el.getBoundingClientRect())){done();return}
  const box={left:el.offsetLeft,top:el.offsetTop,width:el.offsetWidth,height:el.offsetHeight}
  if(!box.width||!box.height){done();return}
  const cells=el.tagName==='TR'?[...el.cells].map(c=>[c,c.offsetWidth,c.style.width]):[]
  const style=el.getAttribute('style'),wasInert=el.inert,aria=el.getAttribute('aria-hidden')
  const id=el.getAttribute('id'),selected=el.getAttribute('aria-selected')
  if(id)el.removeAttribute('id') // a surviving option may already own this keyboard index
  if(selected!=null)el.removeAttribute('aria-selected')
  departing.set(parent,(departing.get(parent)||0)+1)
  el.inert=true;el.setAttribute('aria-hidden','true');el.setAttribute('data-pc-list-leaving','')
  Object.assign(el.style,{position:'absolute',margin:'0',left:box.left+'px',top:box.top+'px',width:box.width+'px',height:box.height+'px',pointerEvents:'none',zIndex:'1'})
  if(cells.length){el.style.display='table';el.style.tableLayout='fixed';for(const [cell,width] of cells)if(width)cell.style.width=width+'px'}
  run(el,[{opacity:.9,clipPath:'inset(0 0 0 0 round 5px)'},{opacity:0,clipPath:'inset(0 0 22% 0 round 5px)'}],
    {id:'pc-row-leave',duration:maxMode(el)?150:105,easing:easeOut},()=>{
      departing.set(parent,Math.max(0,(departing.get(parent)||1)-1))
      el.removeAttribute('data-pc-list-leaving');el.inert=wasInert
      if(id)el.setAttribute('id',id);if(selected!=null)el.setAttribute('aria-selected',selected)
      aria==null?el.removeAttribute('aria-hidden'):el.setAttribute('aria-hidden',aria)
      style==null?el.removeAttribute('style'):el.setAttribute('style',style)
      for(const [cell,,width] of cells)cell.style.width=width
      done()
    })
}
// Post-render keyed reconciliation. Unchanged identities stay at rest; an
// opt-in scroll observer owns entries separately from genuine order changes.
export function reconcileMotionRows(container,{keyAttr='data-motion-key',structural=false,entry=true,clipRoot=container,elements=null}={}) {
  if(!container || !/^data-[\w-]+$/.test(keyAttr))return
  const prior=rowLists.get(container),allowed=liveMotion(container),game=container.ownerDocument?.documentElement?.dataset?.effectsPaused==='true'
  const enabled=allowed&&!game&&effectEnabled(container,'list')
  const nodes=elements||container.querySelectorAll('['+keyAttr+']')
  const next=new Map()
  // Bound layout work: very long lists use ordinary CSS, not hundreds of effects.
  // While only this visual effect is disabled, keep the bounded geometry
  // baseline current at structural commits. Otherwise the first reorder after
  // re-enabling has no old positions and loses its movement.
  const canMeasure=allowed&&!game&&fontsStable(container)&&nodes.length<=120
  const reference=canMeasure?motionReference(container):null
  const viewportRect=reference?(!clipRoot||clipRoot===container?reference.rect:clipRoot.getBoundingClientRect()):null
  for(const el of nodes){
    const key=el.getAttribute(keyAttr)
    if(key==null || next.has(key)||el.hasAttribute?.('data-pc-list-leaving')||(!entry&&el.hasAttribute?.('data-pc-list-static')))continue
    const painted=reference?el.getBoundingClientRect():null
    const rect=painted?relativeRect(reference,painted):null
    // Unlike offsetTop, visual rects include an in-flight translation; keep layout
    // and painted displacement separately to retarget from the current frame.
    const running=active.get(el)?.animation?.id
    const paint=rect&&running?.startsWith('pc-row-') ? String(cssOf(el)?.translate||'').split(' ').map(x=>Number.parseFloat(x)||0) : []
    if(rect){rect.x-=paint[0]||0;rect.y-=paint[1]||0}
    next.set(key,{el,rect,paint,visible:!!painted&&inView(viewportRect,painted)})
  }
  rowLists.set(container,next)
  if(!prior)return canMeasure
  for(const [key,old] of prior)if((!next.has(key)||next.get(key).el!==old.el||!enabled)&&!old.el.hasAttribute?.('data-pc-list-leaving'))cancelInteraction(old.el)
  if(!enabled||!canMeasure)return canMeasure
  const keys=[...next.keys()],previousKeys=[...prior.keys()]
  const sameSet=prior.size===next.size && keys.every(k=>prior.has(k))
  const reordered=(sameSet && keys.some((key,i)=>key!==previousKeys[i]))||(!sameSet&&(structural||keys.some(k=>prior.has(k))))
  if(!reordered&&!entry)return canMeasure
  let budget=12
  for(const [key,row] of next) {
    if(!budget || !usable(row.rect) || !row.visible)continue
    const old=prior.get(key)
    if(!old) {
      if(!entry)continue
      budget--
      const delay=maxMode(container)?Math.min(60,(11-budget)*8):0
      run(row.el,[{opacity:.80},{opacity:1}],
        {id:'pc-row-enter',duration:milliseconds(cssOf(row.el),'--pc-motion-results',130),delay,easing:easeOut,fill:delay?'backwards':'none'})
    } else if(reordered && old.el===row.el&&usable(old.rect)&&!equal(old.rect,row.rect)&&(!active.has(row.el)||active.get(row.el)?.animation?.id?.startsWith('pc-row-'))) {
      if(!decorativeAllowed(row.el)||row.el.contains?.(row.el.ownerDocument.activeElement))continue
      const dx=clamp(old.rect.x-row.rect.x+(row.paint[0]||0),96),dy=clamp(old.rect.y-row.rect.y+(row.paint[1]||0),96)
      if(Math.hypot(dx,dy)<1)continue
      budget--
      run(row.el,travelFrames(row.el,dx,dy,.9,maxMode(row.el)),{id:'pc-row-move',duration:milliseconds(cssOf(row.el),'--pc-motion-panel',200)})
    }
  }
  return canMeasure
}
export function disposeMotionContainer(container) {
  if(!container)return
  const selection=selections.get(container)
  if(selection?.overlay)cancelInteraction(selection.overlay)
  selections.delete(container)
  for(const row of rowLists.get(container)?.values()||[])cancelInteraction(row.el)
  rowLists.delete(container)
}


// A shared visual anchor is deliberately opt-in geometry, not an HTML clone,
// live input snapshot or stale asynchronous business state.
export function captureMotionBox(el){
  if(!el||!el.isConnected||!liveMotion(el)||!fontsStable(el))return null
  try{
    const r=el.getBoundingClientRect(),css=cssOf(el),doc=el.ownerDocument,box={x:r.left,y:r.top,w:r.width,h:r.height}
    if(!usable(box)||css?.display==='none'||css?.visibility==='hidden')return null
    if(r.right<=0||r.bottom<=0||r.left>=(doc.defaultView.innerWidth||Infinity)||r.top>=(doc.defaultView.innerHeight||Infinity))return null
    return {...box,radius:Number.parseFloat(css?.borderTopLeftRadius||'0')||0,doc,at:Date.now(),velocity:physicalState(el)?.velocity||{}}
  }catch{return null}
}
function validBox(box,el){return usable(box)&&box.doc===el.ownerDocument&&Date.now()-box.at<2600}
function profileFor(v){return v==='control'||v==='compact'?'state':motionProfiles[v]?v:'inspector'}
export function morphInteraction(el,keyOrBox,{kind='state',profile=kind,scale=true,reverse=false}={}){
  if(!el)return
  const explicit=keyOrBox&&typeof keyOrBox==='object',old=morphStates.get(el)
  if(!explicit&&old?.box&&Object.is(old.key,keyOrBox))return
  const current=captureMotionBox(el),painted=physicalState(el),velocity=painted?.velocity||{}
  cancelInteraction(el)
  const end=captureMotionBox(el)
  if(!explicit)morphStates.set(el,{key:keyOrBox,box:end})
  if(!end)return
  // The committed element owns the resting geometry. On a reverse while in
  // flight, capture the *painted* current box before cancelling old animation.
  const source=explicit?keyOrBox:old?.box&&{...old.box,...(painted?.value||{}),velocity}
  if(explicit?!validBox(source,el):(!usable(source)||source.doc!==el.ownerDocument))return
  const start=reverse?(current||end):source, target=reverse?source:end
  if(!usable(start)||!usable(target))return
  const span=Math.hypot(start.x-target.x,start.y-target.y)
  if(span>1400 || Math.max(start.w,target.w)/Math.min(start.w,target.w)>25
    || Math.max(start.h,target.h)/Math.min(start.h,target.h)>25)return
  const same=equal(start,target)
  if(same&&(explicit||!old))return
  const durationProfile=profileFor(profile)
  const isMenu=kind==='menu'||kind==='popover'||profile==='menu'
  const from={x:start.x,y:start.y,w:scale?(same?end.w*.965:isMenu?Math.max(end.w*.38,start.w):start.w):end.w,h:scale?(same?end.h*.965:isMenu?Math.max(end.h*.38,start.h):start.h):end.h,r:start.radius||0,a:reverse?1:same?.88:isMenu?.80:1}
  const to={x:target.x,y:target.y,w:scale?(reverse&&isMenu?Math.max(end.w*.30,target.w):target.w):end.w,h:scale?(reverse&&isMenu?Math.max(end.h*.30,target.h):target.h):end.h,r:target.radius||0,a:reverse?0:1}
  // Same-node retarget must start at the painted state *before* the DOM changed.
  // Its previous animation's coordinates are absolute CSS pixels; forwarding
  // velocity preserves the physical direction through rapid toggles/reversals.
  const sampled=explicit?source.velocity||{}:velocity
  const startVelocity={...sampled,...velocity}
  if(artworkOnly(el))return physicalRun(el,from,to,startVelocity,durationProfile,v=>({
    transformOrigin:'top left',transform:'translate('+(v.x-end.x)+'px,'+(v.y-end.y)+'px) scale('+Math.max(.05,v.w/end.w)+','+Math.max(.05,v.h/end.h)+')',
    borderRadius:Math.max(0,v.r)+'px',opacity:Math.max(0,Math.min(1,v.a))
  }),'pc-morph',()=>{}, {minTravel:.1})
  // Small actual headings use relative layout paint position, not compositor
  // transforms. Sampled origins are device-pixel aligned; no parent moves.
  if(headingMotion(el)&&!reverse&&span<=440&&!same){
    const style=cssOf(el)
    if((style?.position==='static'||style?.position==='relative')&&['auto','0px','',undefined].includes(style.left)&&['auto','0px','',undefined].includes(style.top)){
      const priorAttr=el.hasAttribute('data-pc-glyph-motion')
      if(!priorAttr)el.setAttribute('data-pc-glyph-motion','')
      const x=clamp(start.x-end.x,180),y=clamp(start.y-end.y,36)
      return physicalRun(el,{x:end.x+x,y:end.y+y,a:.88},{x:end.x,y:end.y,a:1},startVelocity,durationProfile,
        v=>({left:snappedPosition(v.x,end.x,el)+'px',top:snappedPosition(v.y,end.y,el)+'px',
          opacity:Math.max(0,Math.min(1,v.a)),easing:'steps(1,end)'}),'pc-heading-morph',()=>{
            if(!priorAttr)el.removeAttribute('data-pc-glyph-motion')
          },{minTravel:.1})
    }
  }
  // Real text-bearing menu/search/button is never scaled. An independent
  // thin decorative rim carries the geometric shape/radius from the opener;
  // the actual content renders at final size and caret/focus geometry.
  const doc=el.ownerDocument
  let rim=null
  if((isMenu||kind==='launch')&&span<=440&&doc.body&&doc.createElement&&decorativeAllowed(el)){
    rim=doc.createElement('span');rim.className='pc-motion-rim'
    rim.setAttribute('aria-hidden','true');rim.setAttribute('role','presentation')
    Object.assign(rim.style,{left:end.x+'px',top:end.y+'px',width:end.w+'px',height:end.h+'px'})
    doc.body.appendChild(rim)
    physicalRun(rim,{...from,a:.48},{...to,a:0},startVelocity,durationProfile,
      v=>({transformOrigin:'top left',transform:'translate('+(v.x-end.x)+'px,'+(v.y-end.y)+'px) scale('+Math.max(.05,v.w/end.w)+','+Math.max(.05,v.h/end.h)+')',
        borderRadius:Math.max(0,v.r)+'px',opacity:Math.max(0,Math.min(.55,v.a))}),'pc-decorative',()=>rim?.remove(),{minTravel:.1})
  }
  const fadeFrom=reverse?1:(same?.88:.90)
  return physicalRun(el,{a:fadeFrom},{a:reverse?0:1},{},durationProfile,
    v=>({opacity:Math.max(0,Math.min(1,v.a))}),'pc-morph',()=>{if(rim){cancelInteraction(rim);rim.remove()}},{minTravel:.1})
}
function anchors(root){
  if(!root)return []
  return [...(root.hasAttribute?.('data-pc-shared')?[root]:[]),...(root.querySelectorAll?.('[data-pc-shared]')||[])]
    .filter(el=>!['INPUT','TEXTAREA','SELECT','VIDEO','IFRAME'].includes(el.tagName)&&!el.isContentEditable)
}
export function captureSharedMotion(root,{prefix,keys}={}){
  const found=[],seen=new Set()
  for(const el of anchors(root)){
    const key=el.getAttribute('data-pc-shared')
    if(!key||seen.has(key)||(prefix&&!key.startsWith(prefix))||(Array.isArray(keys)&&!keys.includes(key)))continue
    const box=captureMotionBox(el);if(!box)continue
    seen.add(key);found.push({key,box})
    if(found.length===8)break
  }
  return {anchors:found,document:root?.ownerDocument,capturedAt:Date.now()}
}
export function playSharedMotion(snapshot,destinationRoot){
  if(!snapshot||!destinationRoot||snapshot.document!==destinationRoot.ownerDocument||Date.now()-snapshot.capturedAt>2600||sharedPlayed.has(snapshot))return []
  sharedPlayed.add(snapshot)
  const targets=anchors(destinationRoot), result=[]
  for(const {key,box} of snapshot.anchors||[]){
    const target=targets.find(el=>el.getAttribute('data-pc-shared')===key&&captureMotionBox(el))
    if(!target)continue
    const effect=morphInteraction(target,box,{kind:'shared',profile:'inspector'});if(effect)result.push(effect)
  }
  return result
}
// Pointer feedback is limited to the optical reflection of the actual glass.
// Button/command artwork stays fixed; selection, state and shared-view motion
// continue to use their existing independent primitives.
export function installInteractiveFeedback(root){
  if(!root?.ownerDocument)return ()=>{}
  const doc=root.ownerDocument,view=doc.defaultView
  if(!view?.requestAnimationFrame)return ()=>{}
  let frame=0,last=null,glass=null,host=null,disposed=false
  const stop=()=>{
    if(frame)view.cancelAnimationFrame(frame);frame=0;last=null
    if(glass){glass.remove();glass=null;host=null}
  }
  const cursorEnabled=()=>{
    const d=doc.documentElement.dataset
    // Liquid Glass uses source-driven optics, never a cursor-following glow.
    return d.pcCursorReactionEnabled!=='false'&&d.theme!=='liquid-glass'
  }
  const eligibleGlass=()=>{
    const d=doc.documentElement.dataset
    return cursorEnabled()&&doc.documentElement.dataset.pcLiquidGlassEnabled!=='false'&&decorativeAllowed(root)&&!view.matchMedia?.('(prefers-reduced-transparency: reduce)')?.matches&&
      (['acrylic','mica'].includes(d.material)||(d.theme==='liquid-glass'&&d.glass==='full'))
  }
  function paint(){
    frame=0
    const e=last;last=null
    if(!e||!cursorEnabled()||!decorativeAllowed(root)){stop();return}
    const liquid=doc.documentElement.dataset.theme==='liquid-glass'
    // Use the nearest interactive optic, not a pointer light across the whole window.
    const candidate=e.target?.closest?.(liquid?'.pc-chromatic-play,.cmd-action-dock>.cmd-action,.cc-tab[aria-selected=true],.auth-seg-btn.active,.pc-arc-action,.pc-arc-close,[data-pc-glass-reactive]:not(.cmd-surface,.cc-sidebar)': '[data-pc-glass-reactive]'),nextHost=candidate&&root.contains(candidate)&&eligibleGlass()&&cssOf(candidate)?.position!=='static'?candidate:null
    if(host!==nextHost){
      if(glass)glass.remove()
      host=nextHost;glass=null
      if(host){
        glass=doc.createElement('span');glass.className='pc-lens-pointer-reflection';glass.setAttribute('aria-hidden','true');glass.setAttribute('role','presentation');host.appendChild(glass)
      }
    }
    if(glass){
      const r=host.getBoundingClientRect()
      if(r.width>0&&r.height>0){
        glass.style.setProperty('--pc-reflect-x',Math.max(0,Math.min(100,(e.clientX-r.left)/r.width*100))+'%')
        glass.style.setProperty('--pc-reflect-y',Math.max(0,Math.min(100,(e.clientY-r.top)/r.height*100))+'%')
      }
    }
  }
  function move(e){if(e.pointerType==='touch'||!cursorEnabled()||!decorativeAllowed(root)){stop();return}last={target:e.target,clientX:e.clientX,clientY:e.clientY};if(!frame)frame=view.requestAnimationFrame(paint)}
  const check=()=>{if(!cursorEnabled()||!decorativeAllowed(root)||(!eligibleGlass()&&glass))stop()}
  const listeners=[[root,'pointermove',move],[root,'pointerleave',stop],[root,'pointercancel',stop],[doc,'visibilitychange',check],[view,'blur',stop]]
  for(const [target,key,f] of listeners)target.addEventListener(key,f,{passive:true})
  const observer=view.MutationObserver?new view.MutationObserver(check):null
  observer?.observe(doc.documentElement,{attributes:true,attributeFilter:['data-motion','data-paused','data-effects-paused','data-motion-level','data-material','data-theme','data-glass','data-pc-cursor-reaction-enabled','data-pc-liquid-glass-enabled','data-pc-glass-animations','data-pc-glass-glints']})
  const media=[reduceQuery,contrastQuery,'(prefers-reduced-transparency: reduce)'].map(q=>view.matchMedia?.(q)).filter(Boolean)
  for(const m of media)m.addEventListener?.('change',check)
  return ()=>{if(disposed)return;disposed=true;stop();observer?.disconnect();for(const m of media)m.removeEventListener?.('change',check);for(const [target,key,f] of listeners)target.removeEventListener(key,f)}
}
export const bindPointerMotion=installInteractiveFeedback
