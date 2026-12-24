// WebView2 can remain document-visible while its native HWND is minimized.
// One read-only, non-overlapping native probe supplements focus/resize events;
// a slow fallback poll covers taskbar minimization without either DOM event.
export function watchNativeMinimized({
 query,onState,onError=()=>{},now=Date.now,schedule=setTimeout,cancel=clearTimeout,
 pollMs=480,hiddenPollMs=750,cooldownMs=120
}){
 let disposed=false,timer=null,inFlight=false,revision=0,lastAt=-Infinity,state,reported=false
 function clear(){if(timer!==null){cancel(timer);timer=null}}
 function plan(delay){
  if(disposed||inFlight)return
  clear()
  timer=schedule(probe,Math.max(0,delay,cooldownMs-(now()-lastAt)))
 }
 async function probe(){
  timer=null;if(disposed||inFlight)return
  inFlight=true;lastAt=now();const ticket=revision
  try{
   const next=await query()
   if(disposed||ticket!==revision)return
   if(typeof next!=='boolean')throw Error('Invalid native window visibility')
   reported=false
   // Even an unchanged native result clears a stale zero-size event hint.
   state=next;onState(next)
  }catch(e){
   if(!disposed&&ticket===revision&&!reported){reported=true;onError(e)}
  }finally{
   inFlight=false
   if(!disposed)plan(ticket!==revision?0:state?hiddenPollMs:pollMs)
  }
 }
 function refresh(){if(disposed)return;++revision;plan(0)}
 function dispose(){disposed=true;++revision;clear()}
 plan(0)
 return {refresh,dispose}
}

// Unified read/event protocol for the actual HWND. A native event supersedes
// an earlier in-flight IPC reply, so a delayed minimize/restore cannot publish
// stale state. This is intentionally a *slow* repair poll when the native
// subclass works; old/mixed-version hosts use the bounded frequent fallback.
export function validNativeActivity(v){
 return !!v&&['visible','minimized','maximized','focused','presented','eventDriven'].every(k=>typeof v[k]==='boolean')
}
// Startup-only latch: the title/card can be mounted while the splash or the
// real HWND still prevents interaction. Inactive but visible is allowed (the
// effect selects static mode); minimized or not presented never is.
export function startupArtMayPaint(activity,homeReady,splashBlocking){
 return !!homeReady&&!splashBlocking&&validNativeActivity(activity)&&activity.presented&&activity.visible&&!activity.minimized
}
export function watchNativeActivity({query,onState,onError=()=>{},now=Date.now,schedule=setTimeout,cancel=clearTimeout,
 repairMs=5000,pollMs=480,hiddenPollMs=750,cooldownMs=120}){
 let disposed=false,timer=null,inFlight=false,revision=0,lastAt=-Infinity,state,reported=false,needsRefresh=false
 function clear(){if(timer!==null){cancel(timer);timer=null}}
 function interval(){return state?.eventDriven?repairMs:state&&(state.minimized||!state.visible)?hiddenPollMs:pollMs}
 function plan(delay){if(disposed||inFlight)return;clear();timer=schedule(probe,Math.max(0,delay,cooldownMs-(now()-lastAt)))}
 function publish(value){state=value;reported=false;onState(value)}
 async function probe(){
  timer=null;if(disposed||inFlight)return
  inFlight=true;needsRefresh=false;lastAt=now();const ticket=revision
  try{
   const next=await query();if(disposed||ticket!==revision)return
   if(!validNativeActivity(next))throw Error('Invalid native window activity')
   publish(next)
  }catch(e){if(!disposed&&ticket===revision&&!reported){reported=true;onError(e)}}
  finally{inFlight=false;if(!disposed)plan(needsRefresh?0:interval())}
 }
 function accept(next){if(disposed||!validNativeActivity(next))return false;++revision;needsRefresh=false;publish(next);plan(interval());return true}
 function refresh(){if(disposed)return;++revision;needsRefresh=true;plan(0)}
 function dispose(){disposed=true;++revision;clear()}
 plan(0)
 return {accept,refresh,dispose,eventDriven:()=>state?.eventDriven===true}
}