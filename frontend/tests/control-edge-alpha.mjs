// Actual native-transparent WebView composition fixture. Do not compare
// only CSS strings: multiple functional backdrop passes can still destroy
// the OS alpha channel. Verify pixels, real blur, geometry and boundaries.
export async function checkEdgeAlpha({evaluate,capture,request}){
 await request('Emulation.setDefaultBackgroundColorOverride',{color:{r:0,g:0,b:0,a:0}})
 const geometry=await evaluate('window.__materialProbe.configureEdges()')
 const on=await capture()
 await evaluate('window.__materialProbe.setBlur(false)')
 const off=await capture()
 const assert=(ok,m)=>{if(!ok)throw Error(m)}
 assert(on.bpp===4&&off.bpp===4,'Acrylic fixture must retain alpha channel')
 assert(geometry.pane.mode==='blur'&&geometry.nav.mode==='blur'&&geometry.bands.length===4,'Both real scrollports use genuine optical bands')
 const pix=(image,x,y)=>{
  const at=(Math.round(y)*image.w+Math.round(x))*image.bpp
  return [...image.out.subarray(at,at+image.bpp)]
 }
 const lum=(image,x,y)=>{
  const [r,g,b,a]=pix(image,x,y);return (r+g+b)/3*a/255+146*(1-a/255)
 }
 let summary=[]
 for(const band of geometry.bands){
  const r=band.rect,side=band.scope==='sidebar',x=r.right-(side?3:7)
  const rows=[.02,.16,.35,.55,.75,.98].map(t=>{
   const y=r.top+t*r.height
   return {x,y,on:pix(on,x,y),off:pix(off,x,y)}
  })
  assert(band.passes===8,'All eight original progressive passes retained')
  assert(rows.every((p,i)=>side?Math.abs(p.on[3]-p.off[3])<=2:
   // Card pixels legitimately scatter at the strongest outermost edge;
   // there must not be a full-width opaque plane over the blank gutter.
   Math.abs(p.on[3]-p.off[3])<=((band.side==='top'?i===0:i===5)?55:12)),
   'Unexpected repeated native tint '+JSON.stringify({scope:band.scope,side:band.side,rows}))
  let changed=0,energyOn=0,energyOff=0
  for(let y=Math.ceil(r.top+1);y<r.bottom-2;y++){
   for(let x=Math.ceil(r.left+15);x<r.right-15;x++){
    const a=lum(on,x,y),b=lum(off,x,y)
    if(Math.abs(a-b)>5)changed++
    energyOn+=Math.abs(a-lum(on,x+1,y))
    energyOff+=Math.abs(b-lum(off,x+1,y))
   }
  }
  summary.push({scope:band.scope,side:band.side,passes:band.passes,alphaMaxDelta:Math.max(...rows.map(p=>Math.abs(p.on[3]-p.off[3]))),changed,energyOn:+energyOn.toFixed(1),energyOff:+energyOff.toFixed(1)})
 }
 assert(summary.some(x=>x.scope==='settings'&&x.changed>100&&x.energyOn<x.energyOff*.98),'Content must truly blur, not just remove a dark overlay')
 assert(summary.some(x=>x.scope==='sidebar'&&x.changed>15&&x.energyOn<x.energyOff*.98),'Sidebar must still have a real gentle blur')
 const head=Math.floor(Math.min(geometry.detail.top,geometry.sidebar.top))
 let topChanged=0
 for(let y=1;y<head-3;y++)for(let x=10;x<on.w-10;x++)if(Math.abs(lum(on,x,y)-lum(off,x,y))>2)topChanged++
 assert(topChanged<20,'Search/titlebar must not be included in the sampling root')
 await evaluate('window.__materialProbe.setBlur(true)')
 const bounds=await evaluate(`(async()=>{
  const views=[...document.querySelectorAll('.cc-pane,.cc-side-scroll')],wait=()=>new Promise(r=>setTimeout(r,140))
  const before=views.map(e=>({h:e.scrollHeight,c:e.clientHeight}))
  for(const v of views)v.scrollTop=0;await wait()
  const top=views.every(e=>!e.hasAttribute('data-pc-edge-top'))
  for(const v of views)v.scrollTop=v.scrollHeight;await wait()
  const bottom=views.every(e=>!e.hasAttribute('data-pc-edge-bottom')&&Math.abs(e.scrollTop-(e.scrollHeight-e.clientHeight))<1)
  return {top,bottom,stable:views.every((v,i)=>v.scrollHeight===before[i].h&&v.clientHeight===before[i].c&&!v.querySelector('[data-pc-edge-paint]'))}
 })()`)
 assert(bounds.top&&bounds.bottom&&bounds.stable,'First/last elements or scroll geometry changed '+JSON.stringify(bounds))
 console.log('PASS actual Acrylic scroll-edge alpha and optical content '+JSON.stringify({summary,bounds,topChanged}))
}
