import {HALFTONE_MAX_SHIELDS,mix,sampleHalftone,clamp} from './halftoneField.js'

// Independent original solver. Evaluate relief once per lattice point on GPU,
// not a full-screen fBm per pixel. The fragment program only engraves marks.
export const vertexSource=`
attribute vec2 a_point;
uniform vec2 u_size;
uniform float u_pitch,u_dpr,u_time,u_energy;
uniform vec3 u_pointer,u_neutral,u_accent;
uniform float u_light;
uniform vec4 u_shields[8];
uniform int u_shieldCount;
varying mediump vec3 v_color;
varying mediump vec4 v_mark;
varying mediump float v_angle;
float hash(vec2 p){float v=mod(dot(p,vec2(127.,311.))+1277.,2039.);v=mod(v*v+179.*v+47.,2039.);return mod(v*v+199.*v+17.,2039.)/2039.;}
float noise(vec2 p){
 vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
 return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.)),f.x),f.y);
}
float fbm(vec2 p){
 float sum=0.,a=.53;
 for(int i=0;i<4;i++){sum+=a*noise(p);p=mat2(1.68,1.08,-1.08,1.68)*p+vec2(7.13,3.79);a*=.5;}
 return sum/.99375;
}
float terrain(vec2 p,float a){
 vec2 d=vec2(.62*(fbm(p*.75+vec2(1.1*cos(a),1.3*sin(a)))-.5),
 .78*(fbm(p*.82+vec2(7.8+.95*sin(2.*a),3.7+cos(a)))-.5));
 vec2 q=p+d;
 float broad=fbm(q+vec2(1.1*cos(a),.83*sin(a)));
 float folds=1.-abs(2.*noise(q*vec2(.93,1.32)+vec2(11.7,cos(2.*a)))-1.);
 return clamp(broad*.74+folds*.26,0.,1.);
}
void main(){
 float a=6.28318530718*u_time/48.;
 float scale=max(u_size.y,72.);
 vec2 d=(a_point-u_pointer.xy)/scale;
 float force=u_pointer.z*exp(-5.4*dot(d,d));
 vec2 q=a_point/scale*vec2(.69,1.5)+force*d*vec2(.52,.82)+vec2(.06*u_energy*sin(a+a_point.y*.02),0.);
 float h=terrain(q,a),e=terrain(q+vec2(.05,0.),a),n=terrain(q+vec2(0.,.05),a);
 float slope=clamp((h-e)*5.+(h-n)*4.,-.45,.45);
 float relief=smoothstep(.28,.66,h+slope*.19);
 float ridge=1.-smoothstep(.06,.19,abs(fract(h*11.)-.5));
 float band=smoothstep(.30,.64,h)*ridge;
 float shade=clamp(relief*.77+band*.21+slope*.14,0.,1.);
 float radius=mix(.055,.40,pow(shade,.91));
 float hatch=smoothstep(.47,.85,band)*smoothstep(.29,.64,relief);
 float attenuation=1.;
 for(int i=0;i<8;i++){
  if(i<u_shieldCount){
   vec4 r=u_shields[i];
   vec2 delta=max(max(r.xy-a_point,a_point-r.zw),vec2(0.));
   attenuation=min(attenuation,mix(.07,1.,smoothstep(0.,13.,length(delta))));
  }
 }
 float tint=clamp(.10+.58*smoothstep(.42,.82,h)+.13*u_energy+.08*band,0.,1.);
 v_color=mix(u_neutral,u_accent,tint);
 float alpha=(.045+.64*shade)*(.70+.30*relief)*attenuation*mix(1.,.85,u_light);
 v_mark=vec4(radius,hatch,alpha,u_pitch*u_dpr);
 v_angle=atan(h-e,n-h+1e-6);
 gl_Position=vec4(a_point/u_size*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
 gl_PointSize=ceil(u_pitch*u_dpr*1.22);
}
`
export const fragmentSource=`
precision mediump float;
varying mediump vec3 v_color;
varying mediump vec4 v_mark;
varying mediump float v_angle;
void main(){
 // A round dot becomes a tapered contour dash only in the narrow ridge band.
 vec2 p=(gl_PointCoord-.5)*ceil(v_mark.w*1.22)/v_mark.w;
 float c=cos(v_angle),s=sin(v_angle);
 p=mat2(c,s,-s,c)*p;
 float hatch=v_mark.y,r=v_mark.x;
 p*=vec2(1.-.24*hatch,1.+1.8*hatch);
 float feather=.57/max(v_mark.w,1.);
 float mask=1.-smoothstep(max(0.,r-feather),r+feather,length(p));
 gl_FragColor=vec4(v_color,v_mark.z*mask);
}
`
function compile(gl,type,source){
 const shader=gl.createShader(type)
 if(!shader)throw Error('halftone shader unavailable')
 gl.shaderSource(shader,source);gl.compileShader(shader)
 if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)){const error=gl.getShaderInfoLog(shader);gl.deleteShader(shader);throw Error(error||'halftone shader failed')}
 return shader
}
function lattice(b){
 const result=new Float32Array(b.columns*b.rows*2)
 let i=0
 for(let y=0;y<b.rows;y++)for(let x=0;x<b.columns;x++){result[i++]=(x+.5)*b.pitch;result[i++]=(y+.5)*b.pitch}
 return result
}
export function createGLHalftone(canvas){
 let gl,program,vertex,fragment,buffer
 const destroy=()=>{
  if(!gl||gl.isContextLost())return
  if(buffer)gl.deleteBuffer(buffer)
  if(program)gl.deleteProgram(program)
  if(vertex)gl.deleteShader(vertex)
  if(fragment)gl.deleteShader(fragment)
  buffer=program=vertex=fragment=null
 }
 try{
  gl=canvas.getContext('webgl',{alpha:true,antialias:false,premultipliedAlpha:false,depth:false,stencil:false,
   preserveDrawingBuffer:false,powerPreference:'low-power',failIfMajorPerformanceCaveat:true})
  if(!gl)return null
  vertex=compile(gl,gl.VERTEX_SHADER,vertexSource);fragment=compile(gl,gl.FRAGMENT_SHADER,fragmentSource)
  program=gl.createProgram();if(!program)throw Error('halftone program unavailable')
  gl.attachShader(program,vertex);gl.attachShader(program,fragment);gl.linkProgram(program)
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program)||'halftone program failed')
  gl.deleteShader(vertex);gl.deleteShader(fragment);vertex=fragment=null
  buffer=gl.createBuffer();if(!buffer)throw Error('halftone grid unavailable')
  const locations=Object.fromEntries(['size','pitch','dpr','time','energy','pointer','neutral','accent','light','shieldCount'].map(s=>[s,gl.getUniformLocation(program,'u_'+s)]))
  locations.shields=gl.getUniformLocation(program,'u_shields[0]')
  const position=gl.getAttribLocation(program,'a_point')
  let count=0,current=null
  const shieldData=new Float32Array(HALFTONE_MAX_SHIELDS*4)
  // The actual point-size limit is hardware-specific; use CPU fallback if a
  // rare renderer cannot support these tiny marks at the bounded scale.
  const maxPoint=gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1]
  function resize(b){
   if(b===current)return true
   if(Math.ceil(b.pitch*b.dpr*1.22)>maxPoint)return false
   current=b;canvas.width=b.pixelWidth;canvas.height=b.pixelHeight
   gl.viewport(0,0,canvas.width,canvas.height);gl.useProgram(program)
   gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
   const points=lattice(b);count=points.length/2
   gl.bufferData(gl.ARRAY_BUFFER,points,gl.STATIC_DRAW)
   gl.enableVertexAttribArray(position);gl.vertexAttribPointer(position,2,gl.FLOAT,false,0,0)
   return true
  }
  return {
   draw(b,state){
    if(gl.isContextLost()||!resize(b))return false
    const l=locations;gl.useProgram(program)
    gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT)
    gl.uniform2f(l.size,b.width,b.height);gl.uniform1f(l.pitch,b.pitch);gl.uniform1f(l.dpr,b.dpr)
    gl.uniform1f(l.time,state.time);gl.uniform1f(l.energy,state.energy)
    gl.uniform3fv(l.pointer,state.pointer);gl.uniform3fv(l.neutral,state.neutral);gl.uniform3fv(l.accent,state.accent)
    gl.uniform1f(l.light,state.light)
    shieldData.fill(0);state.shields.slice(0,HALFTONE_MAX_SHIELDS).forEach((r,i)=>shieldData.set(r,i*4))
    gl.uniform4fv(l.shields,shieldData);gl.uniform1i(l.shieldCount,Math.min(state.shields.length,HALFTONE_MAX_SHIELDS))
    gl.drawArrays(gl.POINTS,0,count)
    return true
   },dispose:destroy,
  }
 }catch{destroy();return null}
}

export function createStaticHalftone(canvas){
 const ctx=canvas.getContext('2d',{alpha:true})
 if(!ctx)return null
 return {
  draw(b,s){
   canvas.width=b.pixelWidth;canvas.height=b.pixelHeight
   ctx.setTransform(b.pixelWidth/b.width,0,0,b.pixelHeight/b.height,0,0)
   const paths=new Map()
   for(let j=0;j<b.rows;j++)for(let i=0;i<b.columns;i++){
    const x=(i+.5)*b.pitch,y=(j+.5)*b.pitch
    const mark=sampleHalftone(x,y,b,s.time,[0,0,0],s.energy,s.shields)
    const alpha=Math.round(mark.alpha*mix(1,.85,s.light)*24)/24
    if(alpha<.019)continue
    const tint=Math.round(mark.tint*7)/7
    const key=alpha+':'+tint
    let bucket=paths.get(key)
    if(!bucket){bucket={alpha,tint,path:new Path2D()};paths.set(key,bucket)}
    const rx=mark.radius/(1-.24*mark.hatch),ry=mark.radius/(1+1.8*mark.hatch)
    bucket.path.moveTo(x+Math.cos(mark.angle)*rx,y+Math.sin(mark.angle)*rx)
    bucket.path.ellipse(x,y,rx,ry,mark.angle,0,Math.PI*2)
   }
   for(const {alpha,tint,path} of paths.values()){
    const color=s.neutral.map((v,i)=>Math.round(mix(v,s.accent[i],tint)*255))
    ctx.fillStyle='rgba('+color.join(',')+','+clamp(alpha)+')';ctx.fill(path)
   }
   return true
  },dispose(){canvas.width=1;canvas.height=1},
 }
}
