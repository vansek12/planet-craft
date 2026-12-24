// Scroll-edge rendering adapted from React Bits Gradual Blur by Ansh Dhanani
// (c) David Haz. Application distribution notice: /third-party/react-bits-LICENSE.txt.
// Each masked pass contributes the variance missing from the target Gaussian.
export const EDGE_STEPS=Object.freeze(Array.from({length:8},(_,i)=>{
 const sigma=t=>24*(2**(4*t)-1)/15,a=sigma(i/8),b=sigma((i+1)/8)
 return Object.freeze({radius:Math.sqrt(b*b-a*a),start:i*12.5,end:(i+1)*12.5})
}))
export const EDGE_WASH=Array.from({length:9},(_,i)=>{
 const t=i/8,a=t*t*t*(t*(t*6-15)+10)
 return 'rgb(0 0 0 / '+a.toFixed(3)+') '+(t*100)+'%'
}).join(', ')
// The transparent part of each cumulative mask contributes no visible
// output. Keep a conservative three-sigma sampling margin (plus two CSS
// pixels) before the first nonzero stop; its error from a Gaussian tail is
// sub-byte at ordinary contrast. Shrink the filter allocation, never the
// visible blur band, step radius, mask stops or focus hole.
export function edgeSampleGeometry(step,depth,ramp,strength){
 const a=step.start/100*ramp,b=step.end/100*ramp
 const trim=Math.max(0,Math.min(Math.floor(depth-1),Math.floor(a-3*step.radius*strength-2)))
 return {trim,start:a-trim,end:b-trim}
}
const hosts=new WeakMap()
const PAINT='data-pc-edge-paint'
function releaseHost(host){
 const count=(hosts.get(host)||1)-1
 if(count){hosts.set(host,count);return}
 hosts.delete(host);host.removeAttribute('data-pc-edge-host')
}
function create(record,host,doc){
 const portal=doc.createElement('div')
 portal.setAttribute(PAINT,'');portal.setAttribute('aria-hidden','true')
 if(!hosts.has(host)&&doc.defaultView.getComputedStyle(host).position==='static')host.setAttribute('data-pc-edge-host','')
 hosts.set(host,(hosts.get(host)||0)+1);host.append(portal)
 return record.paint={host,portal,bands:{},geometry:[]}
}
export function disposeEdgePaint(record){
 const p=record.paint;if(!p)return
 p.portal.remove();releaseHost(p.host);record.paint=null
}
function band(p,which,mode,doc){
 let entry=p.bands[which]
 if(!entry){
  const node=doc.createElement('div')
  node.dataset.pcEdgeBand=which;p.portal.append(node)
  entry=p.bands[which]={node,mode:null,values:[]}
 }
 if(entry.mode!==mode){
  entry.mode=mode;const node=entry.node
  entry.samples=[];entry.sampleGeometry=null
  node.replaceChildren()
  if(mode==='blur'){
   const fragment=doc.createDocumentFragment()
   for(const step of EDGE_STEPS){
    const sample=doc.createElement('i');sample.setAttribute('data-pc-edge-sample','')
    sample.style.setProperty('--pc-edge-sigma',step.radius.toFixed(3)+'px')
    sample.style.setProperty('--pc-edge-stop-a',step.start+'%');sample.style.setProperty('--pc-edge-stop-b',step.end+'%')
    entry.samples.push(sample);fragment.append(sample)
   }
   node.append(fragment)
  }
  node.style.setProperty('--pc-edge-wash-stops',EDGE_WASH)
 }
 return entry
}
export function edgeHostFor(el){
 // For a sticky toolbar inside a scrolling route, keep paint in the toolbar's
 // own stacking context, underneath it. For ordinary independent list panes
 // use a sibling: virtual lists, :first-child, row identity/scrollHeight and
 // Vue TransitionGroup never see or measure our element.
 if(el.hasAttribute('data-pc-immersive-scroll')){
  const f=el.closest('[data-pc-immersive-frame]')
  if(f){
   const bars=[...el.querySelectorAll('[data-pc-immersive-top],[data-pc-immersive-bottom]')].filter(n=>n.closest('[data-pc-immersive-frame]')===f)
   if(bars.length){let ancestor=bars[0].parentElement;while(ancestor!==el&&bars.some(n=>!ancestor.contains(n)))ancestor=ancestor.parentElement;return ancestor===el?el.parentElement:ancestor}
  }
 }
 return el.parentElement
}
export function paintBox(el,host,box){
 const frame=host.getBoundingClientRect(),sx=frame.width/Math.max(1,host.offsetWidth),sy=frame.height/Math.max(1,host.offsetHeight)
 if(!sx||!sy)return null
 return {x:(box.left-frame.left)/sx-host.clientLeft+host.scrollLeft,y:(box.top-frame.top)/sy-host.clientTop+host.scrollTop,
  width:(box.right-box.left)/sx,height:(box.bottom-box.top)/sy,scaleY:box.factorY/sy}
}
export function drawEdgePaint(record,mode){
 const {el,host,paintBounds:b,metrics:m}=record
 if(!host||!b||!m){disposeEdgePaint(record);return}
 if(record.paint&&(record.paint.host!==host||record.paint.portal.parentElement!==host))disposeEdgePaint(record)
 const p=record.paint||create(record,host,el.ownerDocument)
 // Coordinate relative to the port's client box; never cover its scrollbar.
 // The host-bound portal clips without adding to natural scroll overflow.
 if(p.portal.dataset.pcEdgeMaterial!==mode)p.portal.dataset.pcEdgeMaterial=mode
 const scope=m.scope||'content';if(p.portal.dataset.pcEdgeScope!==scope)p.portal.dataset.pcEdgeScope=scope
 const strengthScale=(m.strength??24)/24,strength=String(strengthScale);if(p.strength!==strength){p.portal.style.setProperty('--pc-edge-strength',strength);p.strength=strength}
 const topDepth=m.topDepth*b.scaleY,bottomDepth=m.bottomDepth*b.scaleY
 for(const [which,alpha,y] of [['top',m.top,b.y],['bottom',m.bottom,b.y+b.height-bottomDepth]]){
  if(!alpha){const old=p.bands[which];if(old&&!old.node.hidden)old.node.hidden=true;continue}
  const depth=which==='top'?topDepth:bottomDepth
  const ramp=(which==='top'?m.topFade:m.bottomFade)*b.scaleY
  const entry=band(p,which,mode,el.ownerDocument),values=[b.x+'px',y+'px',b.width+'px',depth+'px',alpha.toFixed(3),(ramp/Math.max(1,depth)).toFixed(5)]
  if(entry.node.hidden)entry.node.hidden=false
  // Only actual geometry/strength changes recalculate these bounds. A
  // saturated scroll simply composites the same cropped eight filters.
  if(mode==='blur'){
   const signature=[depth,ramp,strengthScale].map(n=>n.toFixed(5)).join('/')
   if(signature!==entry.sampleGeometry){
    entry.sampleGeometry=signature
    entry.samples.forEach((sample,i)=>{
     const g=edgeSampleGeometry(EDGE_STEPS[i],depth,ramp,strengthScale)
     sample.style.setProperty('--pc-edge-sample-trim',g.trim+'px')
     sample.style.setProperty('--pc-edge-sample-a',g.start.toFixed(4)+'px')
     sample.style.setProperty('--pc-edge-sample-b',g.end.toFixed(4)+'px')
    })
   }
  }
  const names=['left','top','width','height','--pc-edge-reveal','--pc-edge-ramp']
  const regions=record.protectionBoxes||[],view=record.box
  let cut=null
  if(regions.length&&view){
   const sx=b.width/Math.max(1,view.right-view.left),sy=b.height/Math.max(1,view.bottom-view.top)
   const clips=regions.map(rect=>({
    left:Math.max(0,(rect.left-view.left)*sx-5),right:Math.min(b.width,(rect.right-view.left)*sx+5),
    top:Math.max(0,(rect.top-view.top)*sy-(y-b.y)-5),bottom:Math.min(depth,(rect.bottom-view.top)*sy-(y-b.y)+5)
   })).filter(c=>c.right>c.left&&c.bottom>c.top)
   if(clips.length){
    const l=Math.min(...clips.map(c=>c.left)),r=Math.max(...clips.map(c=>c.right)),t=Math.min(...clips.map(c=>c.top)),bottom=Math.max(...clips.map(c=>c.bottom))
    cut=[l+'px',t+'px',(r-l)+'px',(bottom-t)+'px']
   }
  }
  if(entry.node.hasAttribute('data-pc-edge-focus')!==!!cut)entry.node.toggleAttribute('data-pc-edge-focus',!!cut)
  const cutNames=['--pc-edge-cut-x','--pc-edge-cut-y','--pc-edge-cut-w','--pc-edge-cut-h']
  if(cut)for(let i=0;i<cutNames.length;i++){if(cut[i]!==entry.cut?.[i])entry.node.style.setProperty(cutNames[i],cut[i])}
  else if(entry.cut)for(const name of cutNames)entry.node.style.removeProperty(name)
  entry.cut=cut
  values.forEach((v,i)=>{if(v!==entry.values[i])entry.node.style.setProperty(names[i],v)});entry.values=values
 }
}
