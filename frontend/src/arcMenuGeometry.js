// All geometry in local CSS pixels, independent of DPI or preview scaling.
export const ARC_MORE='__all-actions__'
export const ARC_CLOSE='__close-actions__'
const rad=Math.PI/180
const finite=(v,f)=>Number.isFinite(Number(v))?Number(v):f
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v))
const box=(x,y,w,h)=>({left:x,top:y,right:x+w,bottom:y+h})
const expand=(b,n)=>box(b.left-n,b.top-n,b.right-b.left+2*n,b.bottom-b.top+2*n)
const intersects=(a,b)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top
const inside=(a,b)=>a.left>=b.left&&a.right<=b.right&&a.top>=b.top&&a.bottom<=b.bottom
function validBox(b){return b&&[b.left,b.top,b.right,b.bottom].every(Number.isFinite)&&b.right>b.left&&b.bottom>b.top}
// Liang–Barsky segment/rectangle test against the padded prohibited card.
function crosses(x,y,p,b){
 let lo=0,hi=1
 for(const [d,q] of [[-(p.x-x),x-b.left],[p.x-x,b.right-x],[-(p.y-y),y-b.top],[p.y-y,b.bottom-y]]){
  if(Math.abs(d)<1e-8){if(q<0)return false;continue}
  const t=q/d;if(d<0)lo=Math.max(lo,t);else hi=Math.min(hi,t)
  if(lo>hi)return false
 }
 return true
}
export function arcLabelWidth(text){return clamp(Math.ceil([...String(text||'')].reduce((n,c)=>n+(c===' '?3.6:/[MWЖШЩЮ]/.test(c)?9.2:7.1),0)+20),36,146)}
function labelFor(p,width,half,bounds,avoid,placed){
 const H=23,space=half+7
 // Radially away from the origin, then the opposite horizontal/vertical side.
 const x=clamp(p.x-width/2,bounds.left,bounds.right-width),y=clamp(p.y-H/2,bounds.top,bounds.bottom-H)
 const choices=[box(p.x-space-width,y,width,H),box(p.x+space,y,width,H),box(x,p.y-space-H,width,H),box(x,p.y+space,width,H)]
 return choices.find(b=>inside(b,bounds)&&!avoid.some(o=>intersects(b,o))&&!placed.some(o=>intersects(b,expand(o,3))))||null
}
// Filled quarter arch with rounded transitions onto its two short sides.
// A real SVG path (not a rectangular hit area or a whole-window scrim).
function fanPath(c,r){
 const d=Math.min(13,r*.085),a=Math.asin(d/r),x=c.x-r*Math.cos(a),y=c.y-r*Math.cos(a)
 const n=v=>Number(v.toFixed(3))
 return `M ${n(x+d)} ${n(c.y)} Q ${n(x)} ${n(c.y)} ${n(x)} ${n(c.y-d)} A ${n(r)} ${n(r)} 0 0 1 ${n(c.x-d)} ${n(y)} Q ${n(c.x)} ${n(y)} ${n(c.x)} ${n(y+d)} L ${n(c.x)} ${n(c.y-d)} Q ${n(c.x)} ${n(c.y)} ${n(c.x-d)} ${n(c.y)} Z`
}
// The pill is the motion origin, not the geometric centre of the arc. A
// separate pivot at the guarded lower-right corner gives the first circle
// the footer baseline and the last circle the actual right edge. It avoids
// the short arc that was crowded to the left of the opener.
export function solveActionArc({bounds,anchor,blocked,items=[],completeCount=items.length,radius=156,buttonSize=46,gap=8,labels='hover',moreLabel='All actions',closeLabel='Close'}={}){
 if(!validBox(bounds)||!validBox(anchor))return null
 const filtered=items.filter((a,i)=>a?.key&&a.key!==ARC_MORE&&items.findIndex(b=>b?.key===a.key)===i)
 const count=Math.max(filtered.length,Math.floor(finite(completeCount,filtered.length))),diameter=clamp(finite(buttonSize,46),32,48),requested=clamp(finite(radius,156),100,190),spacing=clamp(finite(gap,8),4,14)
 const root=expand(bounds,-8),origin={x:(anchor.left+anchor.right)/2,y:(anchor.top+anchor.bottom)/2}
 // Reserve the entire painted hover/spring extent. The pivot itself is at
 // the safe edge, not at the centre of the much wider rectangular pill.
 const half=diameter*.5,guard=half*1.06+5
 if(!validBox(root)||!inside(box(origin.x,origin.y,.01,.01),bounds))return null
 const pivot={x:root.right-guard,y:Math.min(origin.y,root.bottom-guard)}
 if(pivot.x<root.left+guard||pivot.y<root.top+guard)return null
 const blockedBox=validBox(blocked)?expand(blocked,5):null
 const noFly=blockedBox?expand(blockedBox,guard):null
 const corner={x:root.right,y:root.bottom},rMax=Math.min(corner.x-root.left,corner.y-root.top,blockedBox?corner.y-blockedBox.bottom:Infinity)
 const closeDiameter=Math.round(clamp(diameter*.88,32,42)),closeGuard=closeDiameter*.53+5
 if(rMax<closeDiameter+12)return null
 const radii=[];for(let r=requested;r>=Math.max(58,half*2+10);r-=3)radii.push(r)
 const more={key:ARC_MORE,label:moreLabel,shortLabel:moreLabel,overflow:true},cap=Math.min(7,Math.max(1,count))
 function trySlots(entries,r,start,end){
  const step=entries.length>1?(end-start)/(entries.length-1):0
  const minStep=2*Math.asin(Math.min(.999,(diameter*1.06+spacing)/(2*r)))/rad
  if(entries.length>1&&step<minStep)return null
  const slots=entries.map((item,i)=>{const a=(start+i*step)*rad;return {item,x:pivot.x+Math.cos(a)*r,y:pivot.y+Math.sin(a)*r}})
  const circles=slots.map(p=>box(p.x-guard,p.y-guard,guard*2,guard*2))
  if(circles.some(b=>!inside(b,root)||intersects(b,expand(anchor,spacing*.5))||blockedBox&&intersects(b,blockedBox)))return null
  if(noFly&&slots.some(p=>crosses(origin.x,origin.y,p,noFly)))return null
  // The foam of the fan encloses all actual circles, but its edge must
  // never extend onto the resume card or outside the measured viewport.
  const needed=Math.max(...slots.map(p=>Math.hypot(corner.x-p.x,corner.y-p.y)+half+5))
  const fanRadius=Math.min(rMax,needed+7)
  if(needed>fanRadius+1e-6)return null
  let close=null
  const fractions=[[.36,.36],[.30,.42],[.44,.32],[.42,.42],[.24,.44],[.49,.28],[.28,.52],[.52,.40],[.46,.53],[.58,.26],[.24,.64]]
  for(const [fx,fy] of fractions){
   const x=pivot.x-r*fx,y=pivot.y-r*fy,b=box(x-closeGuard,y-closeGuard,closeGuard*2,closeGuard*2)
   if(!inside(b,root)||intersects(b,expand(anchor,spacing*.5))||circles.some(o=>intersects(b,o))||blockedBox&&intersects(b,blockedBox))continue
   if(Math.hypot(corner.x-x,corner.y-y)+closeGuard+3>fanRadius||corner.x-x<closeGuard||corner.y-y<closeGuard)continue
   if(noFly&&crosses(origin.x,origin.y,{x,y},noFly))continue
   close={x,y,diameter:closeDiameter,item:{key:ARC_CLOSE,label:closeLabel,shortLabel:closeLabel,close:true},box:b};break
  }
  if(!close)return null
  const labelBounds=expand(bounds,-5),avoid=[...circles,close.box,expand(anchor,3),...(blockedBox?[blockedBox]:[])],placed=[]
  for(const slot of slots){
   if(labels==='off')continue
   slot.labelWidth=arcLabelWidth(slot.item.shortLabel||slot.item.label)
   slot.labelBox=labelFor(slot,slot.labelWidth,guard,labelBounds,avoid,labels==='always'?placed:[])
   if(!slot.labelBox)return null
   if(labels==='always')placed.push(slot.labelBox)
  }
  if(labels!=='off'){
   close.labelWidth=arcLabelWidth(closeLabel)
   close.labelBox=labelFor(close,close.labelWidth,closeGuard,labelBounds,avoid,labels==='always'?placed:[])
  }
  return {origin,pivot,radius:r,diameter,slots,close,fan:{corner,radius:fanRadius,path:fanPath(corner,fanRadius),lensPath:fanPath({x:fanRadius,y:fanRadius},fanRadius)}}
 }
 // Angle endpoints are ordered by loss from the full 180°→270° quarter.
 // The normal compact window gets a wide, evenly spaced sweep; a constrained
 // preview may reduce radius/angle/count but never trespass on the card.
 const anglePairs=[]
 for(let loss=0;loss<=70;loss+=2)for(let from=0;from<=loss;from+=2){const start=180+from,end=270-(loss-from);if(start<=238&&end>=212&&start<end)anglePairs.push([start,end])}
 // Preserve the configured radius first, and prefer full-quarter placements
 // before resorting to a shorter mid-screen sector. A true classic fallback
 // always keeps every hidden/overflow action reachable.
 for(let visible=cap;visible>=1;visible--){
  const overflow=visible<count||filtered.length<count
  const regular=Math.min(filtered.length,visible-(overflow?1:0))
  const entries=[...filtered.slice(0,Math.max(0,regular)),...(overflow||!count?[more]:[])]
  if(!entries.length||entries.length>visible)continue
  const angles=entries.length===1?[225,232,218,240,210,248,202,256,194,264,186,270,180].map(a=>[a,a]):anglePairs
  for(const r of radii){
   const minSweep=(entries.length-1)*2*Math.asin(Math.min(.999,(diameter*1.06+spacing)/(2*r)))/rad
   if(minSweep>90)continue
   for(const [start,end] of angles){if(end-start+1e-8<minSweep)break;const result=trySlots(entries,r,start,end);if(result)return result}
  }
 }
 return null
}
