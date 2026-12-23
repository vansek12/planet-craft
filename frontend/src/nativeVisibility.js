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
