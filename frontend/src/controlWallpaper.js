import {savedWallpaper} from './savedWallpaper.js'
// Bounded local JPEG conversion. No disk path, remote URL, EXIF or original
// file bytes are saved. Center-crop for the launcher landscape aspect.
export async function encodeWallpaper(file){
 if(!/^image\/(?:png|jpeg|webp|gif|bmp|x-ms-bmp|avif)$/i.test(file?.type||'')||!Number.isFinite(file?.size)||file.size<=0||file.size>12*1024*1024)throw Error('IMAGE_TYPE_OR_SIZE')
 const url=URL.createObjectURL(file),img=new Image();let timer
 try{
  img.src=url;await Promise.race([img.decode(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('IMAGE_TIMEOUT')),15000)})])
  const w=img.naturalWidth,h=img.naturalHeight
  if(!w||!h||w*h>40000000)throw Error('IMAGE_DIMENSIONS')
  const cropW=Math.min(w,h*16/9),cropH=Math.min(h,w*9/16)
  const width=Math.max(1,Math.min(1920,Math.floor(cropW))),height=Math.max(1,Math.min(1080,Math.floor(width*9/16)))
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height
  const ctx=canvas.getContext('2d',{alpha:false});if(!ctx)throw Error('IMAGE_CANVAS')
  ctx.fillStyle='#141416';ctx.fillRect(0,0,width,height);ctx.imageSmoothingQuality='high';ctx.drawImage(img,(w-cropW)/2,(h-cropH)/2,cropW,cropH,0,0,width,height)
  const jpeg=canvas.toDataURL('image/jpeg',.84)
  if(jpeg.length>2*1024*1024||savedWallpaper(jpeg)!==jpeg)throw Error('IMAGE_ENCODE')
  return jpeg
 }finally{clearTimeout(timer);img.src='';URL.revokeObjectURL(url)}
}
