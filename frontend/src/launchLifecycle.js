import {boundedRead} from './postWriteReads.js'
// Read-only preflight is independently cancellable/bounded; never apply this
// deadline to launch_instance or any other write/process operation.
export async function readLaunchDependencies(launch,read,timeout,duration=45000){
 let stop
 const cancelled=new Promise(resolve=>{stop=resolve;launch.stopChecking=resolve})
 try{
  return await boundedRead(Promise.race([
   Promise.resolve().then(()=>launch.stopped?undefined:read()),cancelled
  ]),timeout,duration)
 }finally{if(launch.stopChecking===stop)delete launch.stopChecking}
}
export function beginStop(launch){
 if(!launch||launch.stopped)return false
 launch.beforeStopPhase=launch.phase;launch.stopped=true;launch.phase='stopping'
 return true
}
export function stopAttempt(launch){
 return launch.stopRequest=(launch.stopRequest||0)+1
}
export function restoreStopFailure(launch,ticket){
 if(launch.stopRequest!==ticket||!launch.stopped||launch.phase!=='stopping')return false
 launch.stopped=false
 launch.phase=launch.beforeStopPhase|| (launch.spawned?'running':'preparing')
 delete launch.beforeStopPhase
 return true
}
