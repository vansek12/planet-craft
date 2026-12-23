// Same-window settings: a bounded, local image conversion with no file paths
// or raw browser errors in diagnostics. The main writer owns generation/save.
const MAX_BYTES=12*1024*1024,MAX_PIXELS=40000000,SIZE=128
const supported=/^image\/(?:png|jpeg|webp|gif|bmp|x-ms-bmp|avif)$/i
export class ControlAvatarError extends Error {
 constructor(code){super(code);this.name='ControlAvatarError';this.code=code}
}
const fail=code=>new ControlAvatarError(code)
const browser=()=>({
 createURL:file=>URL.createObjectURL(file),
 revokeURL:url=>URL.revokeObjectURL(url),
 createImage:()=>new Image(),
 createCanvas:()=>document.createElement('canvas'),
 timeoutMs:15000
})
export async function encodeControlAvatar(file,platform=browser()){
 if(!supported.test(file?.type||''))throw fail('AVATAR_TYPE')
 if(!Number.isFinite(file?.size)||file.size<=0||file.size>MAX_BYTES)throw fail('AVATAR_SIZE')
 let src,img,timer
 try{
  try {
   src=platform.createURL(file);img=platform.createImage();img.src=src
   await Promise.race([Promise.resolve(img.decode()),new Promise((_,reject)=>{timer=setTimeout(()=>reject(fail('AVATAR_TIMEOUT')),platform.timeoutMs??15000)})])
  }catch(e){if(e instanceof ControlAvatarError)throw e;throw fail('AVATAR_DECODE')}
  finally{clearTimeout(timer)}
  const w=img.naturalWidth,h=img.naturalHeight
  if(!Number.isFinite(w)||!Number.isFinite(h)||w<1||h<1||w*h>MAX_PIXELS)throw fail('AVATAR_DIMENSIONS')
  try{
   const canvas=platform.createCanvas();canvas.width=SIZE;canvas.height=SIZE
   const ctx=canvas.getContext('2d');if(!ctx)throw fail('AVATAR_RENDER')
   ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high'
   const side=Math.min(w,h)
   ctx.drawImage(img,(w-side)/2,(h-side)/2,side,side,0,0,SIZE,SIZE)
   const jpeg=canvas.toDataURL('image/jpeg',.92)
   if(jpeg.length>224000||!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(jpeg))throw fail('AVATAR_RENDER')
   return jpeg
  }catch{throw fail('AVATAR_RENDER')}
 }finally{
  if(img)try{img.src=''}catch{}
  if(src)try{platform.revokeURL(src)}catch{}
 }
}
