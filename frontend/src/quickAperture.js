// An independent, click-driven shared-surface implementation inspired by
// Animata Aperture Reveal (https://animata.design/docs/scroll/aperture-reveal).
// Measured native-client geometry; no copied React code, photos, or scaling text.
export const quickApertureTargets=Object.freeze({library:'library',catalog:'browse',create:'create',settings:'settings'})
export const QUICK_SURFACE_MS=390
const GRID=1000
const clamp=(v,min,max)=>Math.min(max,Math.max(min,v))
const finite=v=>Number.isFinite(v)
const tween=(a,b,t)=>a+(b-a)*t
// Symmetric, zero-velocity endpoints: the reference opens and closes
// the same aperture, rather than a fast resize followed by a long tail.
export const apertureEase=t=>{t=clamp(t,0,1);return t*t*t*(t*(t*6-15)+10)}
const ease=apertureEase
// The same geometrical opening fraction drives content in both directions.
// Translate the full-size page under the aperture; never scale its glyphs.
export function apertureContentPlacement(base,box,focus,open,dpr=1){
 const weight=1-clamp(open,0,1), focal=(Number.isFinite(focus?.y)?clamp(focus.y,0,1):.2)*base.height
 const align=(size,lo,span,desired)=>{const end=lo+span-size;return end<=lo?clamp(desired,end,lo):lo+(span-size)/2}
 const x=align(base.width,box.left,box.width,box.left+(box.width-base.width)/2)
 const y=align(base.height,box.top,box.height,box.top+box.height/2-focal)
 const px=v=>Math.round(v*Math.max(.1,dpr))/Math.max(.1,dpr)
 return {scale:1,tx:px((x-base.left)*weight),ty:px((y-base.top)*weight)}
}
// Geometry-based phase, independent of direction or elapsed time. The
// reversed transition starts at the same physical aperture and content pose.
export function surfaceProgress(anchor,target,shape){
 let dot=0,norm=0
 for(const k of ['l','t','r','b']){const d=target[k]-anchor[k];dot+=(shape[k]-anchor[k])*d;norm+=d*d}
 return norm>1e-8?clamp(dot/norm,0,1):1
}
const ramp=(x,start,end)=>{const p=clamp((x-start)/(end-start),0,1);return p*p*(3-2*p)}
export const apertureOpacity=open=>({home:1-ramp(open,.10,.86),surface:ramp(open,0,.035),page:ramp(open,0,.22)})
export function normalizeAperture(row,stage,radius=0,key=''){
 if(!Object.hasOwn(quickApertureTargets,key)||![row?.left,row?.top,row?.right,row?.bottom,stage?.left,stage?.top,stage?.width,stage?.height,radius].every(finite)||stage.width<=0||stage.height<=0)return null
 const l=clamp((row.left-stage.left)/stage.width*GRID,0,GRID)
 const r=clamp((row.right-stage.left)/stage.width*GRID,0,GRID)
 const t=clamp((row.top-stage.top)/stage.height*GRID,0,GRID)
 const b=clamp((row.bottom-stage.top)/stage.height*GRID,0,GRID)
 if(r-l<1||b-t<1)return null
 return {key,l,t,r,b,rx:clamp(radius/stage.width*GRID,0,(r-l)/2),ry:clamp(radius/stage.height*GRID,0,(b-t)/2)}
}
function validShape(a){
 return !!a&&[a.l,a.t,a.r,a.b,a.rx,a.ry].every(finite)&&a.l>=0&&a.t>=0&&a.r<=GRID&&a.b<=GRID&&a.r>a.l&&a.b>a.t&&a.rx>=0&&a.ry>=0&&a.rx<=(a.r-a.l)/2+.001&&a.ry<=(a.b-a.t)/2+.001
}
export function validAperture(a,key=a?.key){
 return validShape(a)&&a.key===key&&Object.hasOwn(quickApertureTargets,key)
}
function solidPaint(stage,node,selected=false){
 const doc=stage.ownerDocument,view=doc.defaultView,base=view.getComputedStyle(stage),ink=view.getComputedStyle(node)
 // Composite the actual theme's base and the selected-row/panel paint into a
 // single opaque colour. Only one pixel of owned CSS colour, never a capture.
 try{
  const c=doc.createElement('canvas');c.width=c.height=1
  const ctx=c.getContext('2d',{willReadFrequently:true});if(!ctx)return null
  ctx.fillStyle=base.getPropertyValue('--pc-window-solid').trim()||base.getPropertyValue('--pc-solid-base').trim()||'#101012';ctx.fillRect(0,0,1,1)
  const paint=ink.backgroundColor
  ctx.fillStyle=paint;ctx.fillRect(0,0,1,1)
  if(selected&&(paint==='rgba(0, 0, 0, 0)'||paint==='transparent')){
   ctx.fillStyle=ink.getPropertyValue('--pc-command-active').trim()||base.getPropertyValue('--pc-fill-selected').trim()||'rgba(255,255,255,.07)'
   ctx.fillRect(0,0,1,1)
  }
  return [...ctx.getImageData(0,0,1,1).data].slice(0,3)
 }catch{return null}
}
export function measureQuickAperture(stage,key,withPaint=true,retainedHome=null){
 if(!stage?.isConnected||!Object.hasOwn(quickApertureTargets,key))return null
 const node=retainedHome?.querySelector('.home-quick[data-motion-key="c:'+key+'"]')||(!retainedHome&&stage.querySelector('.cmd-surface.launcher-idle:not([inert]) .home-quick[data-motion-key="c:'+key+'"]'))
 if(!node?.isConnected||(!retainedHome&&node.closest('[inert]'))||!node.getClientRects().length)return null
 const rect=node.getBoundingClientRect(),bounds=stage.getBoundingClientRect()
 const visible=node.closest('.cmd-results')?.getBoundingClientRect()
 if(!visible||rect.top<visible.top-1||rect.bottom>visible.bottom+1||rect.left<visible.left-1||rect.right>visible.right+1)return null
 const style=node.ownerDocument.defaultView.getComputedStyle(node)
 const a=normalizeAperture(rect,bounds,Number.parseFloat(style.borderTopLeftRadius)||0,key)
 return a?{...a,paint:withPaint?solidPaint(stage,node,true):null}:null
}
const full={l:0,t:0,r:GRID,b:GRID,rx:0,ry:0}
export function measureMorphTarget(stage,node,key){
 if(!stage?.isConnected||!Object.hasOwn(quickApertureTargets,key))return null
 if(!node||node===stage){const rect=stage.getBoundingClientRect(),radius=Number.parseFloat(stage.ownerDocument.defaultView.getComputedStyle(stage).borderTopLeftRadius)||0;return {...(normalizeAperture(rect,rect,radius,key)||{...full,key}),paint:solidPaint(stage,stage)}}
 const style=node.ownerDocument.defaultView.getComputedStyle(node)
 const a=normalizeAperture(node.getBoundingClientRect(),stage.getBoundingClientRect(),Number.parseFloat(style.borderTopLeftRadius)||0,key)
 return a?{...a,paint:solidPaint(stage,node)}:null
}
const fmt=n=>Number(n.toFixed(3))
export function surfacePath(b){
 const {l,t,r,b:bottom,rx,ry}=b
 return ['M',fmt(l+rx),fmt(t),'H',fmt(r-rx),'Q',fmt(r),fmt(t),fmt(r),fmt(t+ry),'V',fmt(bottom-ry),'Q',fmt(r),fmt(bottom),fmt(r-rx),fmt(bottom),'H',fmt(l+rx),'Q',fmt(l),fmt(bottom),fmt(l),fmt(bottom-ry),'V',fmt(t+ry),'Q',fmt(l),fmt(t),fmt(l+rx),fmt(t),'Z'].join(' ')
}
export function surfaceShape(from,to,p){
 const e=ease(p)
 const s=Object.fromEntries(Object.keys(full).map(k=>[k,tween(from[k],to[k],e)]))
 const a=from.paint,b=to.paint
 if(a?.length===3&&b?.length===3)s.paint=a.map((v,i)=>Math.round(tween(v,b[i],e)))
 else s.paint=(e<.5?a:b)||a||b||null
 return s
}
export function apertureFrames(anchor,reverse=false,target={...full},current=null){
 if(!validAperture(anchor)||!validShape(target))return []
 const from=validShape(current)?current:(reverse?target:anchor),to=reverse?anchor:target
 const frames=[]
 for(let i=0;i<=24;i++){
  const p=i/24,shape=surfaceShape(from,to,p)
  // Pure shape samples for tests; actual live masks never paint a fill.
  const opacity=p<.90?1:clamp((1-p)/.10,0,1)
  const frame={offset:p,d:'path("'+surfacePath(shape)+'")',opacity}
  frames.push(frame)
 }
 return frames
}
