// Before the picker was retired it wrote a resized 1920×1080-bounded JPEG
// data URL. Reset stored ''. No filename, URI, built-in theme, or network
// image is an implicit opt-in. Leave unsupported values untouched on disk.
const marker='data:image/jpeg;base64,'
export function savedWallpaper(value){
  if(typeof value!=='string'||value.length>6*1024*1024||!value.startsWith(marker+'/9j/'))return ''
  const data=value.slice(marker.length,marker.length+16384)
  let bytes
  try{bytes=atob(data)}catch{return ''}
  const u8=i=>bytes.charCodeAt(i),u16=i=>(u8(i)<<8)|u8(i+1)
  for(let i=2;i+4<bytes.length;){
    if(u8(i++)!==255)return ''
    while(u8(i)===255)i++
    const tag=u8(i++),len=u16(i)
    if(len<2||i+len>bytes.length)break
    if(tag===192||tag===194){
      if(len<8)return ''
      const w=u16(i+5),h=u16(i+3)
      return w>0&&h>0&&w<=1920&&h<=1080?value:''
    }
    if(tag===217||tag===218)break
    i+=len
  }
  return ''
}
export function wallpaperGrade(blur,dim){
 const bound=(v,max,fallback)=>v!=null&&v!==''&&Number.isFinite(Number(v))?Math.max(0,Math.min(max,Number(v))):fallback
 return {blur:bound(blur,24,0),dim:bound(dim,85,35)/100}
}
