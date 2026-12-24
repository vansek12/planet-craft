// Shared policy only. The optical algorithm and displacement textures are the
// unmodified published @wxperia/liquid-glass-vue 1.0.9 GlassFilter component.
import {glassOpticDefaults} from './personalization.js'
export function opticalScale(maximum,refraction=glassOpticDefaults.glassRefraction){
 const amount=Number(refraction)
 return maximum*Math.sqrt(Math.max(0,Math.min(100,Number.isFinite(amount)?amount:glassOpticDefaults.glassRefraction))/100)
}
export const glassFilterRoles=Object.freeze([
 {id:'pc-wxperia-capsule',mode:'prominent',strength:64,aberration:1.7},
 {id:'pc-wxperia-field',mode:'standard',strength:36,aberration:1},
 {id:'pc-wxperia-bead',mode:'prominent',strength:35,aberration:.8},
 {id:'pc-wxperia-floating',mode:'prominent',strength:48,aberration:.8},
].map(Object.freeze))
export function supportsGlassOptics(css=globalThis.CSS,win=globalThis){
 try{return !!css?.supports?.('filter','url("#pc-wxperia-capsule")')&&!!css?.supports?.('backdrop-filter','blur(4px) saturate(130%)')&&typeof win.SVGFEDisplacementMapElement!=='undefined'&&typeof win.SVGFEImageElement!=='undefined'}catch{return false}
}
