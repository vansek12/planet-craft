// An explicit save is a persistence barrier: it resolves only after a
// snapshot at or newer than that request has actually reached storage.
// Coalesce callers waiting for the same next snapshot, not the native writes.
export function createSnapshotWrites({capture,write,onError=()=>{}}){
 let last='',waiting=[],running=false
 function remember(json){last=typeof json==='string'?json:''}
 async function drain(){
  while(waiting.length){
   // Any requests arriving during this asynchronous write remain in the
   // following batch and must wait for a fresh capture. Never time out writes.
   const batch=waiting;waiting=[]
   let ok=false
   try{
    const snapshot=capture()
    if(snapshot.json!==last){await write(snapshot);last=snapshot.json}
    ok=true
   }catch(error){try{onError(error)}catch{/* Every caller still observes the failed acknowledgement. */}}
   for(const resolve of batch)resolve(ok)
  }
  running=false
 }
 function request(){
  const promise=new Promise(resolve=>waiting.push(resolve))
  if(!running){running=true;queueMicrotask(drain)}
  return promise
 }
 return {request,remember}
}
