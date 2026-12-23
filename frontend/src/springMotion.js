// Independent, analytic damped oscillator (unit mass). Bounded samples are
// sent once to WAAPI: no per-frame JS loop, ticker, observer of list mutation,
// or external animation runtime. Time in ms; initial speed in units/second.
export function springTrack(from,to,velocity=0,{duration=340,frequency=30,damping=.81,overshoot=.055,minTravel=1}={}){
  const limit=Math.max(Math.abs(to-from),minTravel),v0=Math.max(-limit*24,Math.min(limit*24,Number.isFinite(velocity)?velocity:0))
  const w=Math.max(8,Math.min(48,frequency)),z=Math.max(.65,Math.min(.99,damping)),wd=w*Math.sqrt(1-z*z),decay=z*w
  const a=from-to,b=(v0+decay*a)/wd
  const lower=Math.min(from,to)-limit*overshoot,upper=Math.max(from,to)+limit*overshoot
  const end=Math.max(90,Math.min(450,duration))
  return {duration:end,sample(ms){
    if(ms<=0)return {value:from,velocity:v0}
    if(ms>=end)return {value:to,velocity:0}
    const t=ms/1000,e=Math.exp(-decay*t),s=Math.sin(wd*t),c=Math.cos(wd*t),wave=a*c+b*s
    const raw=to+e*wave, speed=e*((-a*wd*s+b*wd*c)-decay*wave)
    const value=Math.max(lower,Math.min(upper,raw))
    return {value,velocity:value===raw?speed:0}
  }}
}
export function sampleSpring(from,to,velocity={},options={},render=v=>v){
  const keys=Object.keys(to),tracks=Object.fromEntries(keys.map(k=>[k,springTrack(from[k]??to[k],to[k],velocity[k]||0,options)]))
  const duration=tracks[keys[0]]?.duration||Math.min(450,Math.max(90,options.duration||340))
  const sample=ms=>{
    const value={},velocity={}
    for(const k of keys){const v=tracks[k].sample(ms);value[k]=v.value;velocity[k]=v.velocity}
    return {value,velocity}
  }
  // 120 Hz samples let the compositor interpolate between physical positions
  // on both 60 and high-refresh displays; cap avoids excessive keyframes.
  const steps=Math.min(56,Math.max(8,Math.ceil(duration/8.33)))
  const frames=Array.from({length:steps+1},(_,i)=>({...render(sample(i/steps*duration).value),offset:i/steps}))
  return {duration,frames,sample}
}
export const motionProfiles=Object.freeze({
  selection:{duration:300,frequency:35,damping:.79,overshoot:.035},
  menu:{duration:330,frequency:30,damping:.78,overshoot:.045},
  inspector:{duration:370,frequency:28,damping:.82,overshoot:.03},
  press:{duration:190,frequency:43,damping:.85,overshoot:.035},
  state:{duration:300,frequency:34,damping:.83,overshoot:.035},
  page:{duration:340,frequency:30,damping:.85,overshoot:.03},
  result:{duration:245,frequency:40,damping:.86,overshoot:.025}
})
