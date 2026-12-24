// Display identities are not file-operation identifiers. Keep the same key
// across a verified enable/disable or catalog version replacement, but never
// collapse two real files if both names/versions actually coexist.
export const contentStem=file=>String(file||'').replace(/\.disabled$/i,'')
export const contentKinds=Object.freeze(['none','type','state','updates'])
const increment=(map,key)=>map.set(key,(map.get(key)||0)+1)
export function stableContentRows(rows){
 const names=new Map(),slugs=new Map()
 for(const r of rows){increment(names,contentStem(r.file?.file_name).toLowerCase());if(r.slug)increment(slugs,r.slug)}
 return rows.map(r=>{
  const file=String(r.file?.file_name||''),stem=contentStem(file)
  const identity=r.slug&&slugs.get(r.slug)===1?'project:'+r.slug:names.get(stem.toLowerCase())===1?stem:file
  return {...r,identity}
 })
}
export function contentGroupKey(row,group){
 if(group==='state')return row.file?.enabled?'enabled':'disabled'
 if(group==='updates')return row.update?'updates':'current'
 if(group==='type'){
  const ext=contentStem(row.file?.file_name).toLowerCase().split('.').at(-1)
  return ['jar','zip','mrpack'].includes(ext)?ext:'other'
 }
 return 'all'
}
export function contentGroups(rows,group='none'){
 if(!contentKinds.includes(group)||group==='none')return [{key:'all',items:rows}]
 const buckets=new Map()
 for(const row of rows){const key=contentGroupKey(row,group);if(!buckets.has(key))buckets.set(key,[]);buckets.get(key).push(row)}
 const order=group==='state'?['enabled','disabled']:group==='updates'?['updates','current']:['jar','zip','mrpack','other']
 return order.filter(key=>buckets.has(key)).map(key=>({key,items:buckets.get(key)}))
}
export function visibleContentGroups(rows,group,collapsed){
 const all=contentGroups(rows,group),entries=[]
 for(const section of all){
  if(group!=='none')entries.push({key:'group:'+group+':'+section.key,heading:true,group:section.key,count:section.items.length})
  if(group==='none'||!collapsed.has(section.key))for(const item of section.items)entries.push({...item,key:'file:'+item.identity,heading:false})
 }
 return entries
}
export function selectedContent(entries,selected){
 return entries.filter(row=>!row.heading&&selected.has(row.identity))
}
export function bulkEligible(rows,action){
 return rows.filter(r=>!r.busy&&(action==='enable'?!r.file.enabled:action==='disable'?r.file.enabled:action==='update'?!!r.update:false))
}
