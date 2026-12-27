/** Stable, storage-safe IDs; no translated labels, native paths or commands in
 * preference values. The launcher's real command registry executes actions. */
export const HOME_SECTIONS=Object.freeze(['resume','recent','favorites','quick'])
export const HOME_QUICK=Object.freeze(['library','catalog','create','settings','friends','operations'])
export const HOME_FOOTER=Object.freeze(['friends','tasks','actions'])
// Semantic action IDs, independent of the selected build and translated labels.
export const HOME_ARC_ACTIONS=Object.freeze(['friends','operations','primary','manage','fav','folder','library','settings','size'])
export const HOME_ARC_MODES=Object.freeze(['arc','classic'])
export const HOME_ARC_LABELS=Object.freeze(['hover','always','off'])
export const HOME_ARC_LIMITS=Object.freeze({homeArcRadius:[100,190],homeArcButtonSize:[32,48],homeArcGap:[4,14],homeArcOpacity:[35,100]})
export const HOME_ARC_DEFAULTS=Object.freeze({homeActionMenuMode:'arc',homeArcOrder:HOME_ARC_ACTIONS,homeArcHidden:Object.freeze([]),homeArcRadius:156,homeArcButtonSize:46,homeArcGap:8,homeArcOpacity:92,homeArcLabels:'hover'})
export const HOME_COMMANDS=Object.freeze([...HOME_QUICK,'home','import','account','workspace','about','check-update','data-folder','maximize'])
export const HOME_STARTS=Object.freeze(['home','library','browse','friends','tasks'])
export const HOME_LOOK_OPTIONS=Object.freeze({
 homeCardMode:['live','still','tint'],
 homePlayStyle:['classic','accent','contrast','outline','custom'],
 homePlayShape:['pill','rounded','straight'],
 homePlaySize:['regular','compact','large'],
 homePlayContent:['both','text','icon'],
 homeFriendCount:['online','total','hidden']
})
export const HOME_LOOK_RANGES=Object.freeze({homeCardSpeed:[50,150],homeCardOpacity:[10,100]})
export const HOME_LOOK_DEFAULTS=Object.freeze({
 ...Object.fromEntries(Object.entries(HOME_LOOK_OPTIONS).map(([k,items])=>[k,items[0]])),
 homeCardSpeed:100,homeCardOpacity:100,homePlayColor:'#3975dc'
})
export function normalizeHomeLook(s={}){
 const out={...HOME_LOOK_DEFAULTS}
 if(typeof s.homePlayColor==='string'&&/^#[a-f0-9]{6}$/i.test(s.homePlayColor))out.homePlayColor=s.homePlayColor.toLowerCase()
 for(const [key,allowed] of Object.entries(HOME_LOOK_OPTIONS))if(allowed.includes(s[key]))out[key]=s[key]
 for(const [key,[lo,hi]] of Object.entries(HOME_LOOK_RANGES))if(Number.isFinite(s[key]))out[key]=Math.min(hi,Math.max(lo,Math.round(s[key])))
 return out
}
export const HOME_LAYOUT_DEFAULTS=Object.freeze({
 ...HOME_ARC_DEFAULTS,...HOME_LOOK_DEFAULTS,
 homeSectionOrder:HOME_SECTIONS,homeHiddenSections:Object.freeze(['favorites']),
 homeQuickOrder:HOME_QUICK,homeHiddenQuick:Object.freeze(['friends','operations']),
 homeFooterOrder:HOME_FOOTER,homeHiddenFooter:Object.freeze([]),
 homeRecentCount:2,homeShowShortcuts:true,homePinnedBuilds:Object.freeze([]),homePinnedCommands:Object.freeze([]),startScreen:'home'
})
function ordered(items,allowed,defaultValue=[],complete=false,max=allowed.length){
 const input=Array.isArray(items)?items:defaultValue
 const out=[...new Set(input.filter(x=>typeof x==='string'&&allowed.includes(x)))].slice(0,max)
 return complete?[...out,...allowed.filter(x=>!out.includes(x))]:out
}
export function normalizeHomeArc(settings={}){
 const s=settings||{},d=HOME_ARC_DEFAULTS
 const values={homeActionMenuMode:HOME_ARC_MODES.includes(s.homeActionMenuMode)?s.homeActionMenuMode:d.homeActionMenuMode,
  homeArcOrder:ordered(s.homeArcOrder,HOME_ARC_ACTIONS,d.homeArcOrder,true),
  homeArcHidden:ordered(s.homeArcHidden,HOME_ARC_ACTIONS,d.homeArcHidden),
  homeArcLabels:HOME_ARC_LABELS.includes(s.homeArcLabels)?s.homeArcLabels:d.homeArcLabels}
 for(const [key,[lo,hi]] of Object.entries(HOME_ARC_LIMITS))values[key]=Number.isFinite(s[key])?Math.round(Math.min(hi,Math.max(lo,s[key]))):d[key]
 return values
}
export function normalizeHomeLayout(settings={}){
 const s=settings||{},d=HOME_LAYOUT_DEFAULTS, recent=s.homeRecentCount
 return {
  ...normalizeHomeArc(s),...normalizeHomeLook(s),
  homeSectionOrder:ordered(s.homeSectionOrder,HOME_SECTIONS,d.homeSectionOrder,true),
  homeHiddenSections:ordered(s.homeHiddenSections,HOME_SECTIONS,d.homeHiddenSections),
  homeQuickOrder:ordered(s.homeQuickOrder,HOME_QUICK,d.homeQuickOrder,true),
  homeHiddenQuick:ordered(s.homeHiddenQuick,HOME_QUICK,d.homeHiddenQuick),
  homeFooterOrder:ordered(s.homeFooterOrder,HOME_FOOTER,d.homeFooterOrder,true),
  homeHiddenFooter:ordered(s.homeHiddenFooter,HOME_FOOTER,d.homeHiddenFooter),
  homeRecentCount:Number.isFinite(recent)?Math.min(8,Math.max(0,Math.round(recent))):d.homeRecentCount,
  homeShowShortcuts:typeof s.homeShowShortcuts==='boolean'?s.homeShowShortcuts:d.homeShowShortcuts,
  homePinnedBuilds:Array.isArray(s.homePinnedBuilds)?[...new Set(s.homePinnedBuilds.filter(x=>typeof x==='string'&&/^[a-z0-9_-]{1,64}$/i.test(x)))].slice(0,16):[],
  homePinnedCommands:ordered(s.homePinnedCommands,HOME_COMMANDS,[],false,16),
  startScreen:HOME_STARTS.includes(s.startScreen)?s.startScreen:d.startScreen
 }
}
export const homeVisible=(order,hidden)=>order.filter(id=>!hidden.includes(id))
// Arc placement never invents or runs commands. The existing per-context
// descriptors are the authority. Classic fallback keeps the complete set.
export function homeArcActionOrder(layout,actions){
 const d=normalizeHomeLayout(layout),hidden=new Set(d.homeArcHidden)
 if(d.homeHiddenFooter.includes('friends'))hidden.add('friends')
 if(d.homeHiddenFooter.includes('tasks'))hidden.add('operations')
 const byId=new Map((actions||[]).filter(a=>a&&HOME_ARC_ACTIONS.includes(a.key)).map(a=>[a.key,a]))
 return d.homeArcOrder.filter(id=>!hidden.has(id)&&byId.has(id)).map(id=>byId.get(id))
}

export function moveHomeItem(list,id,to){
 const at=list.indexOf(id),end=Math.max(0,Math.min(list.length-1,Number(to)))
 if(at<0||!Number.isInteger(end)||at===end)return list.slice()
 const result=list.slice();result.splice(at,1);result.splice(end,0,id);return result
}
// Convert a top/bottom insertion edge into the final index after removing
// the dragged item. Inserting beside itself is an intentional no-op.
export function insertHomeItem(list,id,anchor,after=false){
 const at=list.indexOf(id),target=list.indexOf(anchor)
 if(at<0||target<0||at===target)return list.slice()
 const boundary=target+(after?1:0)
 return moveHomeItem(list,id,boundary-(at<boundary?1:0))
}
export function homeCommandIds(layout,commands){
 const real=new Set(commands.map(c=>c.id)),pins=layout.homePinnedCommands.filter(id=>real.has(id))
 return {pinned:pins,quick:homeVisible(layout.homeQuickOrder,layout.homeHiddenQuick).filter(id=>real.has(id)&&!pins.includes(id))}
}
