// Original terrain/engraving field. Continuous value noise, four-octave fBm,
// and a periodic domain warp on a fixed lattice (not moving raster/particles).
export const HALFTONE_PERIOD = 48
export const HALFTONE_MAX_POINTS = 4608
export const HALFTONE_MAX_PIXELS = 262144
export const HALFTONE_MAX_SHIELDS = 8
const TAU=Math.PI*2
export const clamp=(n,lo=0,hi=1)=>Math.max(lo,Math.min(hi,n))
export const mix=(a,b,t)=>a+(b-a)*t
export const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t)}
export const approach=(a,b,dt,rate=6)=>mix(a,b,1-Math.exp(-clamp(dt,0,.12)*rate))
const fract=x=>x-Math.floor(x)
// Small modular polynomial uses exactly representable integer products in
// float32 as well as JS, so an unavailable GPU preserves the same relief.
function hash(x,y){const mod=n=>((n%2039)+2039)%2039;let v=mod(x*127+y*311+1277);v=mod(v*v+179*v+47);return mod(v*v+199*v+17)/2039}
function noise(x,y){
 const i=Math.floor(x),j=Math.floor(y),u=smooth(0,1,fract(x)),v=smooth(0,1,fract(y))
 return mix(mix(hash(i,j),hash(i+1,j),u),mix(hash(i,j+1),hash(i+1,j+1),u),v)
}
function fbm(x,y){
 let sum=0,a=.53
 for(let i=0;i<4;i++){sum+=a*noise(x,y);[x,y]=[1.68*x-1.08*y+7.13,1.08*x+1.68*y+3.79];a*=.5}
 return sum/.99375
}
function terrain(x,y,t){
 const a=TAU*t/HALFTONE_PERIOD
 const dx=.62*(fbm(.75*x+1.1*Math.cos(a),.75*y+1.3*Math.sin(a))-.5)
 const dy=.78*(fbm(.82*x+7.8+.95*Math.sin(2*a),.82*y+3.7+Math.cos(a))-.5)
 const qx=x+dx,qy=y+dy
 const broad=fbm(qx+1.1*Math.cos(a),qy+.83*Math.sin(a))
 const folds=1-Math.abs(2*noise(qx*.93+11.7,qy*1.32+Math.cos(2*a)) - 1)
 return clamp(broad*.74+folds*.26)
}
export function phaseEnergy(phase){
 // These are actual launch lifecycle phases, never a timer or inferred %.
 return ({checking:.36,preparing:.7,starting:1,stopping:.28,running:.14})[phase]??0
}
export function halftoneBudget(width,height,pixelRatio=1){
 width=Number(width);height=Number(height)
 if(!Number.isFinite(width)||!Number.isFinite(height)||width<1||height<1)return null
 const dpr=Math.min(clamp(Number(pixelRatio)||1,.25,1.5),Math.sqrt(HALFTONE_MAX_PIXELS/(width*height)),2048/Math.max(width,height))
 let pitch=Math.max(3.65,Math.sqrt(width*height/(HALFTONE_MAX_POINTS*.91)))
 let columns=Math.ceil(width/pitch),rows=Math.ceil(height/pitch)
 // Geometrically bounded even for a very narrow or extremely wide resize.
 while(columns*rows>HALFTONE_MAX_POINTS){pitch*=1.08;columns=Math.ceil(width/pitch);rows=Math.ceil(height/pitch)}
 return {width,height,dpr,pitch,columns,rows,pixelWidth:Math.max(1,Math.floor(width*dpr)),pixelHeight:Math.max(1,Math.floor(height*dpr))}
}
export function attenuation(x,y,shields=[]){
 let a=1
 for(const [l,t,r,b] of shields.slice(0,HALFTONE_MAX_SHIELDS)){
  const dx=Math.max(l-x,x-r,0),dy=Math.max(t-y,y-b,0)
  a=Math.min(a,mix(.07,1,smooth(0,13,Math.hypot(dx,dy))))
 }
 return a
}
export function sampleHalftone(x,y,budget,time=0,pointer=[0,0,0],energy=0,shields=[]){
 const {width,height,pitch}=budget
 const t=((time%HALFTONE_PERIOD)+HALFTONE_PERIOD)%HALFTONE_PERIOD
 const a=TAU*t/HALFTONE_PERIOD
 const scale=Math.max(height,72),dx=(x-pointer[0])/scale,dy=(y-pointer[1])/scale
 const influence=clamp(pointer[2])*Math.exp(-5.4*(dx*dx+dy*dy))
 const qx=x/scale*.69+influence*dx*.52+.06*clamp(energy)*Math.sin(a+y*.02)
 const qy=y/scale*1.5+influence*dy*.82
 const h=terrain(qx,qy,t),east=terrain(qx+.05,qy,t),north=terrain(qx,qy+.05,t)
 const slope=clamp((h-east)*5+(h-north)*4,-.45,.45)
 const relief=smooth(.28,.66,h+slope*.19)
 const ridge=1-smooth(.06,.19,Math.abs(fract(h*11)-.5))
 const band=smooth(.30,.64,h)*ridge
 const shade=clamp(relief*.77+band*.21+slope*.14)
 const radius=pitch*mix(.055,.40,Math.pow(shade,.91))
 const hatch=smooth(.47,.85,band)*smooth(.29,.64,relief)
 const angle=Math.atan2(h-east,north-h)
 const tint=clamp(.10+.58*smooth(.42,.82,h)+.13*energy+.08*band)
 const alpha=clamp((.045+.64*shade)*(.70+.30*relief)*attenuation(x,y,shields),0,.70)
 return {radius,hatch,angle,tint,alpha,height:h}
}
export function halftonePolicy({visible=true,intersecting=true,hidden=false,paused=false,effectsPaused=false,motion='full',reduced=false,forced=false,staticOnly=false,level='normal'}={}){
 const paint=visible&&intersecting&&!hidden&&!paused&&!forced
 return {paint,animate:paint&&!effectsPaused&&motion==='full'&&!reduced&&!staticOnly,fps:level==='max'?30:24}
}
// A single coalesced frame scheduler. setPolicy() cancels pending frame work
// on invisibility and pauses the clock; static mode draws only when invalidated.
export function createHalftoneLoop({request,cancel,draw}){
 let id=null,policy={paint:false,animate:false,fps:24},dirty=true,last=null,dead=false
 const schedule=()=>{if(!dead&&id===null&&policy.paint&&(policy.animate||dirty))id=request(frame)}
 function frame(now){
  id=null
  if(dead||!policy.paint)return
  const gap=last===null?Infinity:now-last
  if(last===null||(dirty||policy.animate)&&gap>=1000/policy.fps-.7){
   const elapsed=policy.animate&&Number.isFinite(gap)?clamp(gap/1000,0,.1):0
   last=now;dirty=false;draw(elapsed,policy.animate)
  }
  schedule()
 }
 return {
  setPolicy(next){
   const previous=policy;policy=next
   if(previous.paint!==next.paint||previous.animate!==next.animate){last=null;dirty=true}
   if(!next.paint||!next.animate&&!dirty){if(id!==null)cancel(id);id=null}
   schedule()
  },
  invalidate(){dirty=true;schedule()},
  dispose(){dead=true;if(id!==null)cancel(id);id=null},
 }
}
