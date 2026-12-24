// User mappings for the launcher's existing keyboard routes. Physical codes
// keep bindings stable across the Russian/English keyboard layouts.
export const HOTKEY_DEFS=Object.freeze([
 ['palette','Control+KeyK','Поиск и команды','Search and commands'],
 ['library','Control+KeyB','Библиотека','Library'],
 ['catalog','Control+KeyF','Поиск контента / поля поиска','Content / field search'],
 ['create','Control+KeyN','Создать сборку','Create instance'],
 ['settings','Control+Comma','Настройки','Settings'],
 ['actions','Alt+KeyA','Действия главного окна','Command Center actions'],
 ['workspaceActions','Control+Period','Действия библиотеки и друзей','Library and friends actions'],
 ['manage','Control+KeyE','Управление сборкой (главное окно)','Manage instance (Command Center)'],
 ['favorite','Control+KeyD','Избранное','Favorite'],
 ['folder','Control+KeyO','Открыть папку сборки','Open instance folder'],
 ['libraryManage','Control+KeyO','Управление сборкой (библиотека)','Manage instance (Library)'],
 ['import','Control+KeyI','Импорт сборки','Import instance'],
])
export const DEFAULT_HOTKEYS=Object.freeze(Object.fromEntries(HOTKEY_DEFS.map(([id,chord])=>[id,chord])))
// Ctrl+O is intentionally local to two different menus; no other duplicates.
// Adding two chords in intersecting contexts always produces a visible error.
const separate=(a,b)=>a==='folder'&&b==='libraryManage'||a==='libraryManage'&&b==='folder'
const modifiers=['Control','Alt','Shift']
const allowedCode=/^(?:Key[A-Z]|Digit[0-9]|Comma|Period|Slash|Semicolon|Quote|BracketLeft|BracketRight|Backquote|Backslash|Minus|Equal)$/
const reserved=new Set(['Control+KeyA','Control+KeyC','Control+KeyV','Control+KeyX','Control+KeyZ','Control+KeyY','Control+KeyR','Control+KeyW','Control+KeyT','Control+KeyL','Control+Shift+KeyZ','Control+Shift+KeyN','Control+Shift+KeyT','Control+Alt+KeyL','Alt+KeyF','Alt+KeyD','Alt+KeyE'])
export function validChord(value){
 if(typeof value!=='string')return false
 const pieces=value.split('+'),code=pieces.pop()
 return allowedCode.test(code)&&pieces.length>0&&pieces.some(m=>m==='Control'||m==='Alt')&&pieces.every((v,i)=>modifiers.includes(v)&&(!i||modifiers.indexOf(pieces[i-1])<modifiers.indexOf(v)))&&!reserved.has(value)
}
export function hotkeyConflict(map,id,chord){
 return HOTKEY_DEFS.find(([other])=>other!==id&&!separate(other,id)&&map[other]===chord)?.[0]||null
}
export function validHotkeys(value){
 return !!value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===HOTKEY_DEFS.length
  &&HOTKEY_DEFS.every(([id])=>validChord(value[id])&&!hotkeyConflict(value,id,value[id]))
}
export function normalizeHotkeys(value){
 if(!value||typeof value!=='object'||Array.isArray(value))return {...DEFAULT_HOTKEYS}
 const result={...DEFAULT_HOTKEYS,...Object.fromEntries(HOTKEY_DEFS.filter(([id])=>validChord(value[id])).map(([id])=>[id,value[id]]))}
 return validHotkeys(result)?result:{...DEFAULT_HOTKEYS}
}
export const hotkeyContext=Symbol('PlanetCraft hotkey bindings')
export const chordFor=(map,id)=>map?.[id]||DEFAULT_HOTKEYS[id]
export function isWindowsChord(e){
 if(!e)return false
 const windows=typeof navigator==='undefined'||!(/Mac|iPhone|iPad/.test(navigator.platform||''))
 return windows&&!!e.metaKey||e.altKey&&['Tab','F4','Escape','Space'].includes(e.code||e.key)||e.ctrlKey&&e.altKey&&e.code==='Delete'||e.ctrlKey&&e.shiftKey&&e.key==='Escape'
}
export function chordFromEvent(e){
 if(!e||isWindowsChord(e)||e.altGraphKey||e.getModifierState?.('AltGraph')||e.metaKey&&e.ctrlKey||e.isComposing||e.key==='Process'||e.keyCode===229)return ''
 const prefix=[e.ctrlKey||e.metaKey?'Control':'',e.altKey?'Alt':'',e.shiftKey?'Shift':''].filter(Boolean)
 // Older WebViews/test events may only supply key. Native events use code.
 const k=e.key||'',code=e.code||(/^[a-zA-Z]$/.test(k)?'Key'+k.toUpperCase():/^[0-9]$/.test(k)?'Digit'+k:{',':'Comma','.':'Period','/':'Slash'}[k])
 const value=[...prefix,code].join('+')
 return validChord(value)?value:''
}
export function matchesHotkey(e,map,id){return !e?.defaultPrevented&&!!chordFor(map,id)&&chordFromEvent(e)===chordFor(map,id)}
export function hotkeyLabels(chord){
 const keys={Control:'Ctrl',Alt:'Alt',Shift:'Shift',Comma:',',Period:'.',Slash:'/',Semicolon:';',Quote:"'",BracketLeft:'[',BracketRight:']',Backquote:'`',Backslash:'\\',Minus:'-',Equal:'='}
 return (chord||'').split('+').filter(Boolean).map(k=>keys[k]||k.replace(/^(Key|Digit)/,''))
}
