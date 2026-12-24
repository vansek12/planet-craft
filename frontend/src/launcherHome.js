import {normalizeHomeLayout,homeVisible} from './homeLayout.js'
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
export function launcherHome(builds,settings) {
 const layout=normalizeHomeLayout(settings),sections=homeVisible(layout.homeSectionOrder,layout.homeHiddenSections)
 const all=(builds||[]).filter(b=>b&&b.id&&!b.hidden)
 const played=b=>Number.isFinite(b.lastPlayed)&&b.lastPlayed>0?b.lastPlayed:0
 const sorted=all.slice().sort((a,b)=>played(b)-played(a)||(Number(b.created)||0)-(Number(a.created)||0))
 const last=sorted.find(b=>played(b)>0)||null
 const resume=sections.includes('resume')?last:null
 // Pins are separate from favorite status. Existing favorites are shown only
 // when the user enables this section; actual favorite flags are never edited.
 const byId=new Map(all.map(b=>[b.id,b])),pins=layout.homePinnedBuilds.map(id=>byId.get(id)).filter(Boolean)
 const favorites=sections.includes('favorites')?[...pins,...sorted.filter(b=>b.favorite&&!pins.includes(b))].filter(b=>b!==resume):[]
 const favoriteIds=new Set(favorites.map(b=>b.id))
 const other=sections.includes('recent')?sorted.filter(b=>b!==resume&&!favoriteIds.has(b.id)&&(!last||played(b)>0)).slice(0,layout.homeRecentCount):[]
 return {resume,others:other,othersPlayed:other.length>0&&other.every(b=>played(b)>0),favorites,available:all.length,layout,sections}
}
