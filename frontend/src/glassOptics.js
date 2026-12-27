// Shared policy only. The optical algorithm and displacement textures are the
// unmodified published @wxperia/liquid-glass-vue 1.0.9 GlassFilter component.
import {glassOpticDefaults} from './personalization.js'
export function opticalScale(maximum,refraction=glassOpticDefaults.glassRefraction){
 const amount=Number(refraction)
 return maximum*Math.sqrt(Math.max(0,Math.min(100,Number.isFinite(amount)?amount:glassOpticDefaults.glassRefraction))/100)
}
export const glassFilterRoles=Object.freeze([
 {id:'pc-wxperia-capsule',mode:'prominent',strength:30,aberration:.16},
 {id:'pc-wxperia-field',mode:'prominent',strength:24,aberration:.12},
 {id:'pc-wxperia-bead',mode:'prominent',strength:12,aberration:.1},
 {id:'pc-wxperia-floating',mode:'prominent',strength:34,aberration:.14},
 {id:'pc-wxperia-sector',mode:'prominent',strength:34,aberration:.14,quadrant:true},
].map(Object.freeze))
// Upstream 1.0.9 ships two different channel layouts. The JPEG 'standard'
// map uses R/B; the 256px 'prominent' PNG uses R/G, with B=0 everywhere.
// The unadapted component reads B in both modes (even the neutral centre
// then shifts by -scale/2 vertically). Only bind the existing primitives to
// their actual published map: retain all original amplitudes, RGB combining
// and edge compositing. Do not copy the map or modify the dependency.
export function fitWxperiaOptics(svg,role){
 if(!role||!['prominent','standard'].includes(role.mode))return
 const filter=svg?.querySelector('filter'),map=filter?.querySelector('feImage')
 if(!map)return
 for(const [name,value] of [['x','0%'],['y','0%'],['width','100%'],['height','100%']])filter.setAttribute(name,value)
 // The empty warp has no unbounded foreground to preserve. Fill the exact
 // lens footprint; slice would discard the top/bottom of a square map on
 // long controls. Clip the result in CSS *after* filtering.
 map.setAttribute('preserveAspectRatio','none')
 // The lower-right menu displays only the top-left quarter of a round
 // lens. Keep the upstream map's texel coordinates but restrict its
 // compositor output to the actual quadrant, not a 4x larger hidden disk.
 if(role.quadrant){
  map.setAttribute('width','200%')
  map.setAttribute('height','200%')
 }
 for(const pass of filter.querySelectorAll('feDisplacementMap'))pass.setAttribute('yChannelSelector',role.mode==='prominent'?'G':'B')
}
export function supportsGlassOptics(css=globalThis.CSS,win=globalThis){
 try{return !!css?.supports?.('filter','url("#pc-wxperia-capsule")')&&!!css?.supports?.('backdrop-filter','blur(4px) saturate(130%)')&&typeof win.SVGFEDisplacementMapElement!=='undefined'&&typeof win.SVGFEImageElement!=='undefined'}catch{return false}
}
