// Bounded, on-demand image melt for local Minecraft screenshots. Two sampled
// images only; no idle render loop, heap of full-size source textures or network.
export const SHOT_DURATION=1100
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
export function shotProgress(elapsed){const t=Math.min(1,Math.max(0,elapsed/SHOT_DURATION));return t<.5?4*t*t*t:1-Math.pow(2-2*t,3)/2}
export function canMeltShot({motion,paused,hidden,reduce,contrast}){return motion==='full'&&!paused&&!hidden&&!reduce&&!contrast}

const vs=`attribute vec2 aPos;
varying vec2 uv;
void main(){uv=(aPos+1.)*.5;gl_Position=vec4(aPos,0.,1.);}`

// Adapted for Planet Craft from the supplied React Bits MorphSlider melt,
// © David Haz 2026, MIT + Commons Clause; see public/react-bits-LICENSE.txt.
// The original two five-octave fBm fields, displacements and RGB channels are
// preserved. The envelope brings drift to rest before handing off to native
// resolution images. Gallery uses contain instead of cropping Minecraft HUDs.
const fs=`precision highp float;
varying vec2 uv;
uniform sampler2D first,second;
uniform float progress,time,cover,viewAspect,firstAspect,secondAspect;
float hash21(vec2 p) {vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p *= 2.0;
    a *= 0.5;
  }
  return v;
}
vec4 sampleFit(sampler2D img, vec2 q, float a, float ca) {
  vec2 ratio=vec2(viewAspect/a,a/viewAspect);
  vec2 k=cover>0.5?min(ratio,vec2(1.)):max(ratio,vec2(1.));
  vec2 t=(q-.5)*k+.5;
  float inImage=cover>0.5?1.:step(0.,t.x)*step(0.,t.y)*step(t.x,1.)*step(t.y,1.);
  vec4 c=texture2D(img,t);
  c.r=texture2D(img,t+vec2(ca,0.)).r;
  c.b=texture2D(img,t-vec2(ca,0.)).b;
  return vec4(min(c.rgb,vec3(c.a)),c.a)*inImage;
}
void main() {
  float p=clamp(progress,0.,1.);
  if(p<=0.){gl_FragColor=sampleFit(first,uv,firstAspect,0.);return;}
  if(p>=1.){gl_FragColor=sampleFit(second,uv,secondAspect,0.);return;}
  float env=sin(p*3.14159265359);
  vec2 q=uv+vec2(sin(time*.25+uv.y*4.),cos(time*.22+uv.x*4.))*.4*.008*env;
  q=(q-.5)*(1.-.4*.02*sin(time*.4)*env)+.5;
  float nn=fbm(q*2.4+time*.03);
  float warp=fbm(q*2.4*1.7-time*.02);
  vec2 g=vec2(nn,warp)-.5;
  vec2 from=q+g*.55*.5*p, to=q-g*.55*.5*(1.-p);
  float mask=smoothstep(nn-.15,nn+.15,p);
  // Very low/high field values can overlap an endpoint. Pin just that tail.
  mask=mix(0.,mask,smoothstep(0.,.04,p));
  mask=mix(mask,1.,smoothstep(.96,1.,p));
  float ca=.35*env*.03;
  gl_FragColor=mix(sampleFit(first,from,firstAspect,ca),sampleFit(second,to,secondAspect,ca),mask);
}`

export function createShotRenderer(canvas){
  let gl
  try{gl=canvas.getContext('webgl',{alpha:true,antialias:false,depth:false,stencil:false,powerPreference:'low-power',preserveDrawingBuffer:false,premultipliedAlpha:true})}catch{return null}
  if(!gl)return null
  const shaders=[],textures=new Set()
  let pg,buf,pair=null,gone=false
  const release=(entry)=>{if(entry&&textures.delete(entry.t))gl.deleteTexture(entry.t)}
  function reset(releaseBacking=true){
    if(pair){release(pair.left);release(pair.right);pair=null}
    // In the settled UI the original <img> owns all visible pixels. The
    // hidden melt canvas need not retain its previous megapixel buffer.
    if(releaseBacking){if(canvas.width!==1)canvas.width=1;if(canvas.height!==1)canvas.height=1}
  }
  function dispose(){if(gone)return;gone=true;reset();for(const t of textures)gl.deleteTexture(t);textures.clear();if(buf)gl.deleteBuffer(buf);if(pg)gl.deleteProgram(pg);for(const s of shaders)gl.deleteShader(s)}
  try{
    function shader(type,src){const s=gl.createShader(type);if(!s)throw Error('shader');shaders.push(s);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error('compile');return s}
    pg=gl.createProgram();if(!pg)throw Error('program')
    gl.attachShader(pg,shader(gl.VERTEX_SHADER,vs));gl.attachShader(pg,shader(gl.FRAGMENT_SHADER,fs));gl.linkProgram(pg)
    if(!gl.getProgramParameter(pg,gl.LINK_STATUS))throw Error('link')
    gl.useProgram(pg);buf=gl.createBuffer();if(!buf)throw Error('buffer')
    gl.bindBuffer(gl.ARRAY_BUFFER,buf);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW)
    const pos=gl.getAttribLocation(pg,'aPos');gl.enableVertexAttribArray(pos);gl.vertexAttribPointer(pos,2,gl.FLOAT,false,0,0)
    const u=Object.fromEntries(['first','second','progress','time','cover','viewAspect','firstAspect','secondAspect'].map(name=>[name,gl.getUniformLocation(pg,name)]))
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
      try{gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source)}
      finally{if(source!==img){source.width=1;source.height=1}}
      if(gl.getError()!==gl.NO_ERROR)throw Error('texture upload')
      return {t,a:img.naturalWidth/img.naturalHeight}
    }
    function draw(p,time=performance.now()/1000){
      if(gone||!pair||gl.isContextLost())return false
      pair.p=p;pair.time=time
      for(const [unit,entry] of [pair.left,pair.right].entries()){gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,entry.t)}
      gl.uniform1f(u.progress,p);gl.uniform1f(u.time,time);gl.uniform1f(u.cover,pair.cover);gl.uniform1f(u.viewAspect,canvas.width/canvas.height)
      gl.uniform1f(u.firstAspect,pair.left.a);gl.uniform1f(u.secondAspect,pair.right.a);gl.drawArrays(gl.TRIANGLES,0,3);return true
    }
    function begin(oldImg,newImg,w,h,dpr,fit='contain'){
      if(gone||gl.isContextLost())return false
      const size=imageBudget(w,h,dpr);if(!size)return false
      let left
      // Retarget from the last presented composite. Redraw it immediately in
      // this task because WebGL is allowed to discard a presented backbuffer.
      if(pair){
        draw(pair.p,pair.time);const t=binding();gl.copyTexImage2D(gl.TEXTURE_2D,0,gl.RGBA,0,0,canvas.width,canvas.height,0)
        if(gl.getError()!==gl.NO_ERROR)throw Error('retarget')
        left={t,a:canvas.width/canvas.height};reset(false)
      }else left=upload(oldImg)
      if(canvas.width!==size[0])canvas.width=size[0]
      if(canvas.height!==size[1])canvas.height=size[1]
      gl.viewport(0,0,...size)
      pair={left,right:upload(newImg),cover:fit==='cover'?1:0,p:0}
      return draw(0)
    }
    return {begin,draw,reset,dispose}
  }catch{dispose();return null}
}
