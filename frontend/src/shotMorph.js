// Bounded, on-demand image melt for local Minecraft screenshots. Two sampled
// images only; no idle render loop, heap of full-size source textures or network.
export const SHOT_DURATION=620
export function imageBudget(w,h,dpr=1){
  if(!(w>0&&h>0&&Number.isFinite(w)&&Number.isFinite(h)))return null
  const factor=Math.min(Math.max(0.1,Number(dpr)||1),1.35,1280/Math.max(w,h),Math.sqrt(800000/(w*h)))
  return [Math.max(1,Math.floor(w*factor)),Math.max(1,Math.floor(h*factor))]
}
export function shotNeighbor(items,selected,direction){
  const n=items.length,i=items.findIndex(s=>s===selected||s.name===selected?.name)
  if(i<0||n<2||!direction)return null
  return items[(i+(direction<0?-1:1)+n)%n]
}
export function shotProgress(elapsed){const t=Math.min(1,Math.max(0,elapsed/SHOT_DURATION));return t*t*(3-2*t)}
export function canMeltShot({motion,paused,hidden,reduce,contrast}){return motion==='full'&&!paused&&!hidden&&!reduce&&!contrast}

const vs=`attribute vec2 aPos;
varying vec2 uv;
void main(){uv=(aPos+1.)*.5;gl_Position=vec4(aPos,0.,1.);}`

// A folded pair of smooth low-frequency fields makes the reveal front curl,
// rather than translating two flat images. Distortion, prism separation and
// the moving front resolve fully at both ends. Contain-fit keeps every pixel
// of the player's screenshot accessible, including its original HUD.
const fs=`precision mediump float;
varying vec2 uv;
uniform sampler2D first,second;
uniform float progress,dir,viewAspect,firstAspect,secondAspect;
vec4 fitted(sampler2D img, vec2 q, float a) {
  vec2 k=max(vec2(viewAspect/a,a/viewAspect),vec2(1.));
  vec2 t=(q-.5)*k+.5;
  float inImage=step(0.,t.x)*step(0.,t.y)*step(t.x,1.)*step(t.y,1.);
  return texture2D(img,clamp(t,0.,1.))*inImage;
}
vec4 prism(sampler2D img,vec2 q,float a,vec2 offset){
  vec4 c=fitted(img,q,a);
  if(c.a>.99){c.r=mix(c.r,fitted(img,q+offset,a).r,.30);c.b=mix(c.b,fitted(img,q-offset,a).b,.30);}
  return c;
}
void main(){
  float p=progress,crest=4.*p*(1.-p);
  float fold=sin(uv.y*8.+1.4*sin(uv.x*6.-p*2.7));
  float bend=cos(uv.x*7.+uv.y*3.+1.1*cos(uv.y*8.+p*2.));
  float x=dir>0.?uv.x:1.-uv.x;
  float field=x+.11*fold+.055*bend;
  float gate=smoothstep(field-.16,field+.16,mix(-.34,1.34,p));
  vec2 flow=vec2(dir*(.035*fold+.024*bend),.039*bend-.018*fold)*crest;
  vec2 fringe=vec2(.004*dir,.0007)*crest;
  vec4 a=prism(first,uv+flow*gate,firstAspect,fringe);
  vec4 b=prism(second,uv-flow*(1.-gate),secondAspect,-fringe);
  gl_FragColor=mix(a,b,gate);
}`

export function createShotRenderer(canvas){
  let gl
  try{gl=canvas.getContext('webgl',{alpha:true,antialias:false,depth:false,stencil:false,powerPreference:'low-power',preserveDrawingBuffer:false,premultipliedAlpha:true})}catch{return null}
  if(!gl)return null
  const shaders=[],textures=new Set()
  let pg,buf,pair=null,gone=false
  const release=(entry)=>{if(entry&&textures.delete(entry.t))gl.deleteTexture(entry.t)}
  function reset(){if(pair){release(pair.left);release(pair.right);pair=null}}
  function dispose(){if(gone)return;gone=true;reset();for(const t of textures)gl.deleteTexture(t);textures.clear();if(buf)gl.deleteBuffer(buf);if(pg)gl.deleteProgram(pg);for(const s of shaders)gl.deleteShader(s)}
  try{
    function shader(type,src){const s=gl.createShader(type);if(!s)throw Error('shader');shaders.push(s);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error('compile');return s}
    pg=gl.createProgram();if(!pg)throw Error('program')
    gl.attachShader(pg,shader(gl.VERTEX_SHADER,vs));gl.attachShader(pg,shader(gl.FRAGMENT_SHADER,fs));gl.linkProgram(pg)
    if(!gl.getProgramParameter(pg,gl.LINK_STATUS))throw Error('link')
    gl.useProgram(pg);buf=gl.createBuffer();if(!buf)throw Error('buffer')
    gl.bindBuffer(gl.ARRAY_BUFFER,buf);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW)
    const pos=gl.getAttribLocation(pg,'aPos');gl.enableVertexAttribArray(pos);gl.vertexAttribPointer(pos,2,gl.FLOAT,false,0,0)
    const u=Object.fromEntries(['first','second','progress','dir','viewAspect','firstAspect','secondAspect'].map(name=>[name,gl.getUniformLocation(pg,name)]))
    gl.uniform1i(u.first,0);gl.uniform1i(u.second,1)
    function binding(){
      const t=gl.createTexture();if(!t)throw Error('texture')
      textures.add(t);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,t)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)
      return t
    }
    function upload(img){
      const size=imageBudget(img.naturalWidth,img.naturalHeight,1);if(!size)throw Error('empty')
      let source=img
      if(size[0]!==img.naturalWidth||size[1]!==img.naturalHeight){
        source=document.createElement('canvas');source.width=size[0];source.height=size[1]
        const c=source.getContext('2d');if(!c)throw Error('resample');c.drawImage(img,0,0,...size)
      }
      const t=binding();gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true)
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source)
      if(source!==img){source.width=1;source.height=1}
      if(gl.getError()!==gl.NO_ERROR)throw Error('texture upload')
      return {t,a:img.naturalWidth/img.naturalHeight}
    }
    function draw(p){
      if(gone||!pair||gl.isContextLost())return false
      pair.p=p
      for(const [unit,entry] of [pair.left,pair.right].entries()){gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,entry.t)}
      gl.uniform1f(u.progress,p);gl.uniform1f(u.dir,pair.dir);gl.uniform1f(u.viewAspect,canvas.width/canvas.height)
      gl.uniform1f(u.firstAspect,pair.left.a);gl.uniform1f(u.secondAspect,pair.right.a);gl.drawArrays(gl.TRIANGLES,0,3);return true
    }
    function begin(oldImg,newImg,w,h,dpr,direction){
      if(gone||gl.isContextLost())return false
      const size=imageBudget(w,h,dpr);if(!size)return false
      let left
      // Retarget from the last presented composite. Redraw it immediately in
      // this task because WebGL is allowed to discard a presented backbuffer.
      if(pair){
        draw(pair.p);const t=binding();gl.copyTexImage2D(gl.TEXTURE_2D,0,gl.RGBA,0,0,canvas.width,canvas.height,0)
        if(gl.getError()!==gl.NO_ERROR)throw Error('retarget')
        left={t,a:canvas.width/canvas.height};reset()
      }else left=upload(oldImg)
      if(canvas.width!==size[0])canvas.width=size[0]
      if(canvas.height!==size[1])canvas.height=size[1]
      gl.viewport(0,0,...size)
      pair={left,right:upload(newImg),dir:direction<0?-1:1,p:0}
      return draw(0)
    }
    return {begin,draw,reset,dispose}
  }catch{dispose();return null}
}
