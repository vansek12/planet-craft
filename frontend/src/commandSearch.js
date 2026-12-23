// The native catalog call cannot be aborted mid-flight. Disposing also rejects
// stale responses, keeping the visible results tied to the current input.
const searchText=value=>String(value??'').normalize('NFKC').toLocaleLowerCase().replaceAll('ё','е');
export function matchCommands(items, input, limitPerGroup = 12) {
  const words = searchText(input).trim().split(/\s+/).filter(Boolean)
  const result = [], counts = new Map()
  for (const item of items) {
    if (!words.length && !item.suggested) continue
    const hay = searchText([item.title,item.detail,item.alias].filter(Boolean).join(' '))
    const n = counts.get(item.group) || 0
    if (n >= limitPerGroup || !words.every(w => hay.includes(w))) continue
    counts.set(item.group,n+1); result.push(item)
  }
  return result
}
// Presentation labels never replace the semantic content type used by instance file routing.
export function displayCommand(item, labels) {
  return {...item, icon:item.kind==='command'?item.target:item.kind, typeLabel:labels[item.kind]}
}
export function moveSelection(current, delta, total) {
  if(!total)return 0
  if(current<0)return delta<0?total-1:0
  return ((current + delta) % total + total) % total
}
// Keep a domain identity, never an old visual index, when asynchronous rows
// reorder. A new query deliberately selects its first result.
export function preserveCommandSelection(key,keys,reset=false){
  return !reset&&key!=null&&keys.includes(key)?key:keys[0]??null
}
export function ignoreCommandKey(event){
  return !!(event?.defaultPrevented||event?.isComposing||event?.keyCode===229||event?.key==='Process')
}
// A rendered Play action must never become Stop (or the reverse) just because
// the IPC state changed before the click reached the component.
export function commandIntent(row){
  return row?JSON.stringify([row.id,row.kind,row.target||'',!!row.b?.running,row.b?.launchOperation||'']):''
}
export function resolveCommandAction(row,currentRows){
  const current=row&&currentRows.find(r=>r.id===row.id)
  return current&&!current.b?.disabled&&commandIntent(current)===commandIntent(row)?current:null
}
export function deferLookup(query, lookup, publish, delay = 275) {
  let valid = true
  const timer = setTimeout(async () => {
    try {const records=await lookup(query); if(valid) Array.isArray(records)?publish(records,''):publish([],'offline')}
    catch {if(valid) publish([],'offline')}
  },delay)
  return () => { valid=false; clearTimeout(timer) }
}
