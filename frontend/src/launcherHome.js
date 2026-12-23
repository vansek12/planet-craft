// Home is a projection of actual launcher data. A selected/favourite/new instance is not play history.
export const homeKeys = Object.freeze({library:'B',catalog:'F',create:'N',settings:','})
export function launchVisual(build={}) {
 if(!build.running)return 'idle'
 if(build.launchPhase==='running'&&build.spawned)return 'stop'
 if(['failed','cancelled','exited'].includes(build.launchPhase))return 'settled'
 if(['checking','preparing','starting','stopping'].includes(build.launchPhase)||!build.spawned)return 'waiting'
 return 'stop'
}
// Keep the UI gate identical to the actual launcher. A global install or
// settings write blocks a new launch, never stopping a real in-flight one.
export function launchActionBlocked(build={},globalBlocked=false){
 return !!build.installing || (build.running ? !!build.stopped || ['stopping','failed','cancelled','exited'].includes(build.launchPhase) : !!globalBlocked)
}
export function launchActionLabel(build,ru=false,short=false){
 if(!build?.running)return ru?(short?'Играть':'Запустить'):(short?'Play':'Launch')
 if(build.launchPhase==='stopping')return ru?'Остановка…':'Stopping…'
 if(launchVisual(build)==='settled')return ru?'Завершение…':'Finishing…'
 if(launchVisual(build)==='waiting'&&!build.spawned)return ru?(short?'Отменить':'Отменить запуск'):(short?'Cancel':'Cancel launch')
 return ru?'Остановить':'Stop'
}
export function launcherHome(builds) {
 const all=(builds||[]).filter(b=>b&&b.id&&!b.hidden)
 const played=b=>Number.isFinite(b.lastPlayed)&&b.lastPlayed>0?b.lastPlayed:0
 const sorted=all.slice().sort((a,b)=>played(b)-played(a)||(Number(b.created)||0)-(Number(a.created)||0))
 const resume=sorted.find(b=>played(b)>0)||null
 // If actual history exists, Recent is history only. Never let unrelated
 // not-yet-played profiles occupy the compact quick-access area. The complete
 // collection (including unplayed) remains in Library and global search.
 const other=sorted.filter(b=>b!==resume&&(!resume||played(b)>0)).slice(0,2)
 return {resume,others:other,othersPlayed:other.length>0&&other.every(b=>played(b)>0)}
}
