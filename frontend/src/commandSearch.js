// The native catalog call cannot be aborted mid-flight. Disposing also rejects
// stale responses, keeping the visible results tied to the current input.
const searchText=value=>String(value??'').normalize('NFKC').toLocaleLowerCase().replaceAll('ё','е');
// Fixed command registry aliases are independent of the current UI language.
// Never infer aliases for personal instance names, files or server addresses.
const commandTerms=Object.freeze({
 library:'library instances pack collection библиотека сборки коллекция',
 catalog:'catalog browse search content mods modrinth каталог поиск контента моды',
 create:'create instance new modpack создать сборку новая создание',
 settings:'settings preferences control center настройки параметры оформление',
 friends:'friends contacts друзья контакты',
 operations:'tasks operations downloads activity задачи операции загрузки активность',
 home:'home start command center главная главный экран',
 import:'import instance modpack импорт сборки',
 account:'game account profile игровой аккаунт учётная запись профиль',
 workspace:'workspace manage instance рабочая область управление сборкой',
 about:'about planet craft информация о программе',
 'check-update':'check updates refresh проверить обновления обновить',
 'data-folder':'open data folder directory папка данных открыть каталог',
 maximize:'maximize restore resize window развернуть восстановить размер окна'
})
export const commandAlias=id=>commandTerms[id]||''
export function commandText(item){
 const id=item.kind==='command'?item.target||item.id:''
 return searchText([item.title,item.detail,item.alias,commandAlias(id)].filter(Boolean).join(' '))
}
// Split matched literal graphemes, not HTML. Offsets map back to original
// text even for ё, ligatures, composed characters and overlapping matches.
const segmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter(undefined,{granularity:'grapheme'}):null
export function highlightCommandParts(value,input){
 const text=String(value??''),words=[...new Set(searchText(input).trim().split(/\s+/).filter(Boolean))]
 if(!text||!words.length)return [{text,match:false}]
 let normalized='',ranges=[],offset=0
 const pieces=segmenter?[...segmenter.segment(text)].map(x=>x.segment):Array.from(text)
 for(const piece of pieces){
  const n=searchText(piece)
  for(let i=0;i<n.length;i++)ranges.push([offset,offset+piece.length])
  normalized+=n;offset+=piece.length
 }
 const marks=[]
 for(const word of words){
  for(let start=normalized.indexOf(word);start>=0;start=normalized.indexOf(word,start+1)){
   marks.push([ranges[start][0],ranges[start+word.length-1][1]])
  }
 }
 if(!marks.length)return [{text,match:false}]
 marks.sort((a,b)=>a[0]-b[0])
 const merged=[]
 for(const mark of marks){const last=merged.at(-1);if(last&&mark[0]<=last[1])last[1]=Math.max(mark[1],last[1]);else merged.push(mark)}
 let at=0;const result=[]
 for(const [a,b] of merged){if(at<a)result.push({text:text.slice(at,a),match:false});result.push({text:text.slice(a,b),match:true});at=b}
 if(at<text.length)result.push({text:text.slice(at),match:false})
 return result
}
export function matchCommands(items, input, limitPerGroup = 12) {
  const words = searchText(input).trim().split(/\s+/).filter(Boolean)
  const result = [], counts = new Map()
  for (const item of items) {
    if (!words.length && !item.suggested) continue
    const hay = commandText(item)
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
