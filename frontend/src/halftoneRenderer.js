/*! Vue/Planet Craft integration of React Bits Dither (David Haz 2026).
 * MIT + Commons Clause: /third-party/react-bits-LICENSE.txt */
import {VERTEX,WAVE_FRAGMENT,DITHER_FRAGMENT} from './ditherShaders.js'
import {attenuation,ditherWave,ditherAlpha,cardInk,cardIntensity,ditherAmplitude} from './halftoneField.js'
const linear=v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4
function program(gl,fragment){
 const shaders=[],p=gl.createProgram()
 if(!p)throw Error('Dither: program unavailable')
 try{
  for(const [type,src] of [[gl.VERTEX_SHADER,VERTEX],[gl.FRAGMENT_SHADER,fragment]]){
   const shader=gl.createShader(type);if(!shader)throw Error('Dither: shader unavailable')
   shaders.push(shader);gl.shaderSource(shader,src);gl.compileShader(shader)
   if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader)||'Dither: compile failed')
   gl.attachShader(p,shader)
  }
  gl.bindAttribLocation(p,0,'aPosition');gl.linkProgram(p)
  if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p)||'Dither: link failed')
  const u={};for(let i=0;i<gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);i++){
   const name=gl.getActiveUniform(p,i).name;u[name.replace('[0]','')]=gl.getUniformLocation(p,name)
  }
  return {p,u}
 }catch(e){gl.deleteProgram(p);throw e}finally{for(const s of shaders)gl.deleteShader(s)}
}
export function createGLHalftone(canvas){
 const gl=canvas?.getContext('webgl2',{alpha:true,antialias:false,premultipliedAlpha:true,depth:false,stencil:false,
  powerPreference:'low-power',preserveDrawingBuffer:false})
 if(!gl)return null
 let wave,dither,vbo,vao,field,fbo,size
 const copyBuffer=new Float32Array(32),inkBuffer=new Float32Array(3)
 let previousAmplitude=NaN,previousIntro=NaN,previousTrailCount=-1,previousRippleCount=-1,previousIntensity=NaN,previousInk,previousCopyCount=-1
 function suspend(){
  if(!size)return
  // The program stays warm, but neither a hidden default framebuffer nor the
  // intermediate field needs full-card backing while no animation is painted.
  if(!gl.isContextLost()){
   gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,field)
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
  }
  if(canvas.width!==1)canvas.width=1;if(canvas.height!==1)canvas.height=1
  size=null
 }
 function dispose(){
  suspend()
  if(!gl.isContextLost()){
   if(wave)gl.deleteProgram(wave.p);if(dither)gl.deleteProgram(dither.p)
   if(vbo)gl.deleteBuffer(vbo);if(vao)gl.deleteVertexArray(vao);if(field)gl.deleteTexture(field);if(fbo)gl.deleteFramebuffer(fbo)
  }
  wave=dither=vbo=vao=field=fbo=size=null
 }
 try{
  wave=program(gl,WAVE_FRAGMENT);dither=program(gl,DITHER_FRAGMENT)
  vbo=gl.createBuffer();vao=gl.createVertexArray();field=gl.createTexture();fbo=gl.createFramebuffer()
  if(!vbo||!vao||!field||!fbo)throw Error('Dither: GPU resource unavailable')
  gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,vbo)
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0)
  gl.bindTexture(gl.TEXTURE_2D,field)
  for(const p of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,p,gl.NEAREST)
  for(const p of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,p,gl.CLAMP_TO_EDGE)
  // Canvas compositing receives premultiplied pixels; do not blend the
  // fullscreen pass again. Disable hardware dithering of the packed field.
  gl.disable(gl.BLEND);gl.disable(gl.DITHER)
  gl.useProgram(wave.p);const w=wave.u
  for(const [name,value] of Object.entries({uWaveSpeed:.05,uWaveFrequency:3,uWaveAmplitude:.3,uScale:1,uContrast:1,uBrightness:0,uRadius:.3,uStrength:1}))gl.uniform1f(w[name],value)
  gl.uniform1i(w.uEffect,0)
  gl.useProgram(dither.p);const d=dither.u
  gl.uniform1i(d.uField,0);gl.uniform1i(d.uMode,0);gl.uniform1f(d.uColorNum,4);gl.uniform1f(d.uTransparent,1);gl.uniform1i(d.uPaletteCount,0)
  return {
   draw(b,s){
    if(gl.isContextLost()||!wave)return false
    const {pixelWidth:width,pixelHeight:height,cell,columns,rows}=b
    const resized=b!==size
    if(resized){
     if(canvas.width!==width)canvas.width=width;if(canvas.height!==height)canvas.height=height
     gl.bindTexture(gl.TEXTURE_2D,field);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,columns,rows,0,gl.RGBA,gl.UNSIGNED_BYTE,null)
     gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,field,0)
     if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Dither: incomplete field target')
     size=b
    }
    gl.bindVertexArray(vao);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,null)
    gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);gl.viewport(0,0,columns,rows);gl.useProgram(wave.p)
    if(resized){gl.uniform2f(w.uResolution,width,height);gl.uniform1f(w.uCell,cell);gl.uniform1f(w.uReach,.5*Math.hypot(width/height,1)+.45)}
    gl.uniform1f(w.uTime,s.time)
    const amplitude=ditherAmplitude(s.intensity)
    if(amplitude!==previousAmplitude){gl.uniform1f(w.uWaveAmplitude,amplitude);previousAmplitude=amplitude}
    if(s.intro!==previousIntro){gl.uniform1f(w.uIntro,s.intro);previousIntro=s.intro}
    if(s.trailCount!==previousTrailCount){gl.uniform1i(w.uTrailCount,s.trailCount);previousTrailCount=s.trailCount}
    if(s.trailCount)gl.uniform3fv(w.uTrail,s.trail)
    if(s.rippleCount!==previousRippleCount){gl.uniform1i(w.uRippleCount,s.rippleCount);previousRippleCount=s.rippleCount}
    if(s.rippleCount)gl.uniform4fv(w.uRipples,s.ripples)
    gl.drawArrays(gl.TRIANGLES,0,3)
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,width,height);gl.useProgram(dither.p)
    gl.bindTexture(gl.TEXTURE_2D,field)
    if(resized){gl.uniform2i(d.uFieldSize,columns,rows);gl.uniform1f(d.uCellDevice,cell);gl.uniform2f(d.uCssPerDevice,b.width/width,b.height/height);gl.uniform1f(d.uHeight,b.height)}
    const ink=cardInk(s),intensity=cardIntensity(s.light,s.intensity)
    if(!previousInk||ink.some((v,i)=>v!==previousInk[i])){
     for(let i=0;i<3;i++)inkBuffer[i]=linear(ink[i])
     gl.uniform3fv(d.uWave,inkBuffer);previousInk=ink
    }
    if(intensity!==previousIntensity){gl.uniform1f(d.uIntensity,intensity);previousIntensity=intensity}
    const count=Math.min(s.shields.length,copyBuffer.length/4)
    let changed=count!==previousCopyCount
    for(let i=0;i<count;i++)for(let j=0;j<4;j++){
     const at=i*4+j,value=Math.fround(s.shields[i][j])
     if(copyBuffer[at]!==value){copyBuffer[at]=value;changed=true}
    }
    if(changed){
     if(count)gl.uniform4fv(d.uCopy,copyBuffer)
     if(count!==previousCopyCount){gl.uniform1i(d.uCopyCount,count);previousCopyCount=count}
    }
    gl.drawArrays(gl.TRIANGLES,0,3);return true
   },suspend,dispose
  }
 }catch(e){dispose();throw e}
}
// Static 2D mirrors the same field, Bayer ordering, four levels and cell size.
// Only rerasterize expensive noise if geometry or time actually changes.
export function createStaticHalftone(canvas){
 const ctx=canvas?.getContext('2d',{alpha:true});if(!ctx)return null
 let current=null,time=-1,amplitude=-1,levels,frame=null,paint=null
 return {
  draw(b,s){
   const {pixelWidth:w,pixelHeight:h,columns,rows,cell}=b
   const nextAmplitude=ditherAmplitude(s.intensity)
   const fieldChanged=current!==b||s.time!==time||amplitude!==nextAmplitude
   if(fieldChanged){
    levels=new Float32Array(columns*rows)
    for(let j=0;j<rows;j++)for(let i=0;i<columns;i++){
     const x=(i*cell-w*.5)/h,y=j*cell/h-.5
     levels[j*columns+i]=ditherAlpha(ditherWave(x,y,s.time,nextAmplitude),i,j)
    }
    current=b;time=s.time;amplitude=nextAmplitude
   }
   const resized=canvas.width!==w||canvas.height!==h
   const ink=cardInk(s).map(v=>Math.round(v*255)),intensity=cardIntensity(s.light,s.intensity)*255
   const samePaint=paint&&paint.intensity===intensity&&ink.every((v,i)=>v===paint.ink[i])&&paint.shields.length===s.shields.length&&s.shields.every((box,i)=>box.every((v,j)=>v===paint.shields[i][j]))
   if(!fieldChanged&&!resized&&samePaint)return true
   if(canvas.width!==w)canvas.width=w;if(canvas.height!==h)canvas.height=h
   if(!frame||frame.width!==w||frame.height!==h)frame=ctx.createImageData(w,h)
   const pixels=frame.data;pixels.fill(0)
   for(let j=0;j<rows;j++)for(let i=0;i<columns;i++){
    const a=levels[j*columns+i];if(a<=0)continue
    const left=i*cell,bottom=h-j*cell
    const px=(left+cell/2)*b.width/w,py=(bottom-cell/2)*b.height/h
    const alpha=Math.round(a*intensity*attenuation(px,py,s.shields))
    for(let y=Math.max(0,bottom-cell);y<bottom;y++)for(let x=left;x<Math.min(w,left+cell);x++){
     const k=(y*w+x)*4;pixels[k]=ink[0];pixels[k+1]=ink[1];pixels[k+2]=ink[2];pixels[k+3]=alpha
    }
   }
   ctx.putImageData(frame,0,0);paint={ink,intensity,shields:s.shields.map(box=>box.slice())};return true
  },dispose({preserveCanvas=false}={}){if(!preserveCanvas)canvas.width=canvas.height=1;levels=frame=paint=current=null}
 }
}
