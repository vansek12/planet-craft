/*! Planet Craft adapter for the user-supplied React Bits Dither. David Haz 2026.
 * MIT + Commons Clause; full notice: /third-party/react-bits-LICENSE.txt. */
export const HALFTONE_MAX_SHIELDS=8, DITHER_MAX_CELLS=32768, DITHER_MAX_PIXELS=262144
// Soft local foreground protection; one field is shared by GPU and static fallback.
export const DITHER_SHIELD_REACH=22, DITHER_SHIELD_MIN=.08
export const clamp=(n,lo=0,hi=1)=>Math.max(lo,Math.min(hi,n))
export const mix=(a,b,t)=>a+(b-a)*t
export const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t)}
export const approach=(a,b,dt,rate=6)=>mix(a,b,1-Math.exp(-clamp(dt,0,.12)*rate))
export function halftoneBudget(width,height,pixelRatio=1){
 if(!Number.isFinite(width)||!Number.isFinite(height)||width<1||height<1)return null
 const dpr=Math.min(clamp(Number(pixelRatio)||1,.25,1.5),Math.sqrt(DITHER_MAX_PIXELS/(width*height)),2048/Math.max(width,height))
 const pixelWidth=Math.max(1,Math.floor(width*dpr)),pixelHeight=Math.max(1,Math.floor(height*dpr))
 let cell=Math.max(1,Math.round(2*dpr))
 while(Math.ceil(pixelWidth/cell)*Math.ceil(pixelHeight/cell)>DITHER_MAX_CELLS)cell++
 return {width,height,dpr,pixelWidth,pixelHeight,cell,columns:Math.ceil(pixelWidth/cell),rows:Math.ceil(pixelHeight/cell)}
}
export function attenuation(x,y,shields){
 let a=1
 for(const [l,t,r,b] of shields){
  const dx=Math.max(l-x,x-r,0),dy=Math.max(t-y,y-b,0)
  a=Math.min(a,mix(DITHER_SHIELD_MIN,1,smooth(0,DITHER_SHIELD_REACH,Math.hypot(dx,dy))))
 }
 return a
}
// Same classic gradient noise, four absolute octaves and scalar domain warp as
// the supplied GLSL. Precomputed normalized gradients keep static paint bounded.
const mod=n=>n-289*Math.floor(n/289),perm=n=>mod(((n*34)+1)*n)
const gradients=Array.from({length:289},(_,i)=>{
 const f=i/41-Math.floor(i/41);let x=f*2-1;const y=Math.abs(x)-.5
 x-=Math.floor(x+.5);const norm=1.79284291400159-.85373472095314*(x*x+y*y)
 return [x*norm,y*norm]
})
const fade=t=>t*t*t*(t*(t*6-15)+10)
function gradient(ix,iy,fx,fy){const g=gradients[perm(perm(mod(ix))+mod(iy))];return g[0]*fx+g[1]*fy}
function cnoise(x,y){
 const ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy,u=fade(fx)
 return 2.3*mix(mix(gradient(ix,iy,fx,fy),gradient(ix+1,iy,fx-1,fy),u),
  mix(gradient(ix,iy+1,fx,fy-1),gradient(ix+1,iy+1,fx-1,fy-1),u),fade(fy))
}
function fbm(x,y,amplitude){let val=0,amp=1;for(let i=0;i<4;i++){val+=amp*Math.abs(cnoise(x,y));x*=3;y*=3;amp*=amplitude}return val}
export function ditherWave(x,y,time,amplitude=.3){const n=fbm(x-time*.05,y-time*.05,amplitude);return clamp(fbm(x+n,y+n,amplitude))}
export const BAYER8=[0,48,12,60,3,51,15,63,32,16,44,28,35,19,47,31,8,56,4,52,11,59,7,55,40,24,36,20,43,27,39,23,2,50,14,62,1,49,13,61,34,18,46,30,33,17,45,29,10,58,6,54,9,57,5,53,42,26,38,22,41,25,37,21]
export function ditherAlpha(field,col,row){
 const v=field+(BAYER8[(row&7)*8+(col&7)]/64-.25)/3
 return Math.round(clamp(v-.2*(1-smooth(.45,.8,v)))*3)/3
}
export function cardInk(state){
 // Primarily neutral, like the supplied #bcbcbc example rather than the
 // previous green topographic pattern. Theme/accent tint is deliberately slight.
 const tint=state.light?.15:.12
 return state.neutral.map((v,i)=>mix(v,state.accent[i],tint))
}
// Lower the four discrete tones together, not the Bayer detail or moving field.
// Dark cards need a quiet luminous relief; light cards need less dark ink.
export const effectScalar=value=>Number.isFinite(Number(value))&&Number(value)>0?clamp(Number(value),.5,1.5):1
export const ditherAmplitude=(intensity=1)=>.3*Math.sqrt(effectScalar(intensity))
export const cardIntensity=(light,intensity=1)=>clamp(mix(.46,.28,clamp(light))*effectScalar(intensity),0,.69)

export function halftonePolicy({enabled=true,visible=true,intersecting=true,hidden=false,paused=false,effectsPaused=false,motion='full',reduced=false,forced=false,staticOnly=false,level='normal'}={}){
 const paint=enabled&&visible&&intersecting&&!hidden&&!paused&&!forced
 return {paint,animate:paint&&!effectsPaused&&motion==='full'&&!reduced&&!staticOnly,fps:level==='max'?30:24}
}
// A single coalesced frame scheduler. setPolicy() cancels pending frame work
// on invisibility and pauses the clock; static mode draws only when invalidated.
export function createHalftoneLoop({request,cancel,draw,now,wait,clearWait}){
 let id=null,wake=null,policy={paint:false,animate:false,fps:24},dirty=true,last=null,dead=false
 const timed=typeof now==='function'&&typeof wait==='function'&&typeof clearWait==='function'
 const active=()=>!dead&&policy.paint&&(policy.animate||dirty)
 function stopPending(){
  if(id!==null)cancel(id);id=null
  if(wake!==null&&timed)clearWait(wake);wake=null
 }
 function queueFrame(){if(active()&&id===null)id=request(frame)}
 function schedule(){
  if(!active()||id!==null||wake!==null)return
  // The card paints at its established 24/30 FPS. Do not wake JS at every
  // 60/120/240 Hz vertical blank just to skip a frame. A short lead keeps
  // the *same* RAF-based presentation deadline; timers never paint.
  const gap=timed&&policy.animate&&last!==null?last+1000/policy.fps-now()-8:0
  if(gap>3)wake=wait(()=>{wake=null;queueFrame()},gap)
  else queueFrame()
 }
 function frame(stamp){
  id=null
  if(dead||!policy.paint)return
  const gap=last===null?Infinity:stamp-last
  if(last===null||!policy.animate&&dirty||policy.animate&&gap>=1000/policy.fps-.7){
   const elapsed=policy.animate&&Number.isFinite(gap)?clamp(gap/1000,0,.1):0
   last=stamp;dirty=false;draw(elapsed,policy.animate)
  }
  schedule()
 }
 return {
  setPolicy(next){
   const previous=policy;policy=next
   if(previous.paint!==next.paint||previous.animate!==next.animate){stopPending();last=null;dirty=true}
   else if(previous.fps!==next.fps)stopPending()
   if(!next.paint||!next.animate&&!dirty)stopPending()
   schedule()
  },
  invalidate(){dirty=true;schedule()},
  dispose(){dead=true;stopPending()},
 }
}
