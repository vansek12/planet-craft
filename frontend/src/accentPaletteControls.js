import {normalizeHex} from './controlColor.js'
export const ACCENT_RECENT_LIMIT=8,ACCENT_FAVORITE_LIMIT=12
export function normalizeAccentCollection(value,limit){
 if(!Array.isArray(value))return []
 return [...new Set(value.filter(v=>typeof v==='string').map(normalizeHex).filter(Boolean))].slice(0,limit)
}
export function validAccentCollection(value,limit){
 return Array.isArray(value)&&value.length<=limit&&value.every(v=>typeof v==='string'&&/^#[a-f0-9]{6}$/i.test(v))&&new Set(value.map(v=>v.toLowerCase())).size===value.length
}
export function rememberAccent(value,color){
 return normalizeAccentCollection([color,...normalizeAccentCollection(value,ACCENT_RECENT_LIMIT)],ACCENT_RECENT_LIMIT)
}
export function toggleFavoriteAccent(value,color){
 const c=normalizeHex(color),list=normalizeAccentCollection(value,ACCENT_FAVORITE_LIMIT)
 if(!c)return list
 return list.includes(c)?list.filter(v=>v!==c):normalizeAccentCollection([c,...list],ACCENT_FAVORITE_LIMIT)
}
export function parseRgb(value){
 const match=String(value).trim().match(/^(?:rgb\(\s*)?(\d{1,3})\s*[,]\s*(\d{1,3})\s*[,]\s*(\d{1,3})\s*\)?$/i)
 if(!match||/^rgb\(/i.test(String(value).trim())!==String(value).trim().endsWith(')'))return null
 const channels=match.slice(1).map(Number)
 return channels.every(v=>v>=0&&v<=255)?'#'+channels.map(v=>v.toString(16).padStart(2,'0')).join(''):null
}
export const formatRgb=hex=>(normalizeHex(hex)||'#000000').slice(1).match(/../g).map(v=>parseInt(v,16)).join(', ')
// Bounded sample of real pixels. Ignore near-black/white pixels, weight color
// rather than isolated highlights, and select the mean of a populated bin.
export function dominantAccent(rgba){
 const bins=new Map()
 for(let i=0;i+3<rgba.length;i+=4){
  const r=rgba[i],g=rgba[i+1],b=rgba[i+2]
  if(rgba[i+3]<128)continue
  const mx=Math.max(r,g,b),mn=Math.min(r,g,b),s=mx? (mx-mn)/mx:0
  if(mx<40||mn>229)continue
  const key=(r>>5)*64+(g>>5)*8+(b>>5),weight=.35+.65*s
  const bin=bins.get(key)||[0,0,0,0,0]
  bin[0]+=weight;bin[1]+=r*weight;bin[2]+=g*weight;bin[3]+=b*weight;bin[4]++
  bins.set(key,bin)
 }
 const best=[...bins.values()].sort((a,b)=>b[0]-a[0])[0]
 return best?'#'+best.slice(1,4).map(n=>Math.round(n/best[0]).toString(16).padStart(2,'0')).join(''):null
}
export async function accentFromWallpaper(data){
 const image=new Image();let timer
 try{
  image.src=data
  await Promise.race([image.decode(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('IMAGE_TIMEOUT')),8000)})])
  const canvas=document.createElement('canvas');canvas.width=48;canvas.height=27
  const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw Error('IMAGE_CANVAS')
  ctx.drawImage(image,0,0,48,27)
  return dominantAccent(ctx.getImageData(0,0,48,27).data)
 }finally{clearTimeout(timer);image.src=''}
}
