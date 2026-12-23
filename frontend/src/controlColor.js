import {plainControlKey} from './controlFieldUtils.js'
// The model holds one local edit. Only Apply passes a canonical color to the owner.
export const clamp=(n,lo,hi)=>Math.min(hi,Math.max(lo,n))
export const normalizeHex=value=>/^#?[\da-f]{6}$/i.test(String(value).trim())?'#'+String(value).trim().replace(/^#/,'').toLowerCase():null
export function toHSV(hex,previousHue=0){
 const rgb=(normalizeHex(hex)||'#000000').slice(1).match(/../g).map(s=>parseInt(s,16)/255)
 const [r,g,b]=rgb,max=Math.max(...rgb),min=Math.min(...rgb),d=max-min
 const h=d?((max===r?(g-b)/d:max===g?(b-r)/d+2:(r-g)/d+4)*60+360)%360:previousHue
 return {h,s:max?100*d/max:0,v:100*max}
}
export function fromHSV({h,s,v}){
 const hue=((h%360)+360)%360/60,sat=clamp(s,0,100)/100,val=clamp(v,0,100)/100
 const c=sat*val,x=c*(1-Math.abs(hue%2-1)),m=val-c
 const channels=[[c,x,0],[x,c,0],[0,c,x],[0,x,c],[x,0,c],[c,0,x]][Math.floor(hue)]
 return '#'+channels.map(n=>Math.round((n+m)*255).toString(16).padStart(2,'0')).join('')
}
export function colorInk(hex){
 const bytes=(normalizeHex(hex)||'#000000').slice(1).match(/../g).map(s=>parseInt(s,16)/255)
 const lum=bytes.map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
 return .2126*lum[0]+.7152*lum[1]+.0722*lum[2]>.179?'#151517':'#fff'
}
export function planeAt(x,y,rect){
 if(rect.width<=0||rect.height<=0)return null
 return {s:clamp((x-rect.left)/rect.width*100,0,100),v:clamp((1-(y-rect.top)/rect.height)*100,0,100)}
}
// Prefer directly below or above the pipette; if neither fits, scroll only the popup.
export function positionColorPopup(anchor,box,w,h){
 const pad=8,gap=6,below=h-anchor.bottom-gap-pad,above=anchor.top-gap-pad
 const up=below<box.height&&above>below,maxHeight=Math.max(1,up?above:below)
 const left=clamp(anchor.right-box.width,pad,Math.max(pad,w-pad-box.width))
 const top=up?anchor.top-gap-Math.min(maxHeight,box.height):anchor.bottom+gap
 return {left:left+'px',top:clamp(top,pad,Math.max(pad,h-pad-Math.min(box.height,maxHeight)))+'px',maxHeight:maxHeight+'px'}
}
export function popKey(e,{cancel,first,last}){
 if(!plainControlKey(e))return
 if(e.key==='Escape'){e.preventDefault();e.stopPropagation();cancel();return}
 if(e.key!=='Tab')return
 if((e.shiftKey&&e.target===first)||(!e.shiftKey&&e.target===last)){
   e.preventDefault();(e.shiftKey?last:first)?.focus()
 }
}
