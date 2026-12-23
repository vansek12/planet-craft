// Original bounded displacement-map generator for the existing GlassLens.
// Conceptual reference: https://kube.io/blog/liquid-glass-css-svg/
// No desktop capture, injected hook, Windhawk code, or external image asset.
export const MAX_GLASS_MAP_PIXELS=32768
export const MAX_GLASS_MAP_DIM=256
export function displacementMap(width,height,{radius=24,bezel=20,horizontal=1}={}){
 width=Number(width);height=Number(height)
 if(!Number.isFinite(width)||!Number.isFinite(height)||width<1||height<1)return null
 const sampling=Math.min(1,Math.sqrt(MAX_GLASS_MAP_PIXELS/(width*height)),MAX_GLASS_MAP_DIM/Math.max(width,height))
 if(!Number.isFinite(sampling)||sampling<=0)return null
 const columns=Math.max(1,Math.floor(width*sampling)),rows=Math.max(1,Math.floor(height*sampling))
 const pixels=new Uint8ClampedArray(columns*rows*4)
 const halfWidth=width/2,halfHeight=height/2
 const cornerRadius=Math.max(0,Math.min(Number(radius)||0,halfWidth,halfHeight))
 const rim=Math.max(.5,Math.min(Number(bezel)||.5,Math.max(halfWidth,halfHeight)))
 const xStrength=Math.max(0,Math.min(1,Number(horizontal)||0))
 for(let y=0,index=0;y<rows;y++){
  for(let x=0;x<columns;x++,index+=4){
   const px=(x+.5)*width/columns-halfWidth,py=(y+.5)*height/rows-halfHeight
   const dx=Math.abs(px)-halfWidth+cornerRadius,dy=Math.abs(py)-halfHeight+cornerRadius
   const cornerX=Math.max(dx,0),cornerY=Math.max(dy,0),cornerLength=Math.hypot(cornerX,cornerY)
   const distance=cornerRadius-cornerLength-Math.min(Math.max(dx,dy),0)
   const amount=Math.max(0,1-Math.max(distance,0)/rim)**2*124
   const nx=cornerLength?cornerX/cornerLength:Number(dx>=dy),ny=cornerLength?cornerY/cornerLength:Number(dy>dx)
   pixels[index]=128-Math.sign(px)*nx*amount*xStrength
   pixels[index+1]=128-Math.sign(py)*ny*amount
   pixels[index+2]=128;pixels[index+3]=255
  }
 }
 return {columns,rows,pixels}
}
// Syntax/DOM availability is not a claim that the compositor can refract DWM.
export function supportsGlassOptics(css=globalThis.CSS,win=globalThis){
 try{return !!css?.supports?.('backdrop-filter','url("#pc-glass-surface")')&&typeof win.SVGFEDisplacementMapElement!=='undefined'&&typeof win.SVGFEImageElement!=='undefined'}catch{return false}
}
export function makeGlassMapURL(document,width,height,options){
 try{
  const map=displacementMap(width,height,options)
  if(!map)return null
  const canvas=document.createElement('canvas');canvas.width=map.columns;canvas.height=map.rows
  const ctx=canvas.getContext('2d');if(!ctx)return null
  const data=ctx.createImageData(map.columns,map.rows);data.data.set(map.pixels);ctx.putImageData(data,0,0)
  return canvas.toDataURL('image/png')
 }catch{return null}
}
// One small immutable set per WebView/document, shared across theme toggles.
// Bound cache to one document's three fixed maps; no per-row/per-frame work.
let cacheDocument,cacheMaps
export function sharedGlassMaps(document){
 if(cacheDocument===document&&cacheMaps)return cacheMaps
 const specs=[
  {id:'pc-glass-surface',strength:.12,width:180,height:90,options:{radius:15,bezel:23,horizontal:.42}},
  {id:'pc-glass-card',strength:.12,width:150,height:128,options:{radius:16,bezel:21}},
  {id:'pc-glass-panel',strength:.075,width:150,height:150,options:{radius:10,bezel:11}},
 ]
 const maps=specs.map(({id,strength,width,height,options})=>({id,strength,url:makeGlassMapURL(document,width,height,options)}))
 cacheDocument=document;cacheMaps=maps.every(p=>p.url)?Object.freeze(maps.map(Object.freeze)):Object.freeze([])
 return cacheMaps
}
