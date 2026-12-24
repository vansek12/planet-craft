import test from 'node:test'
import assert from 'node:assert/strict'
import {matchCommands,highlightCommandParts,moveSelection,deferLookup,preserveCommandSelection,ignoreCommandKey,resolveCommandAction} from './commandSearch.js'
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
test('local catalog is searchable bilingually and caps each group independently',()=>{
 const rows=[{title:'Память',group:'a',alias:'RAM memory'},{title:'RAM copy',group:'a'},{title:'RAM build',group:'b',suggested:true}]
 assert.deepEqual(matchCommands(rows,'ram',1),[rows[0],rows[2]])
 assert.deepEqual(matchCommands(rows,'памЯТь ram'),[rows[0]])
 assert.deepEqual(matchCommands(rows,' '),[rows[2]])
 // The local Control index normalizes ё; global command search must use
 // the same normalization on both the query and title/description.
 const description={title:'Настройка',group:'settings',alias:'увеличение объема'};
 assert.deepEqual(matchCommands([description],'объёма'),[description]);
})
test('keyboard wraps safely even with empty results',()=>{
 assert.equal(moveSelection(0,-1,0),0);assert.equal(moveSelection(0,-1,3),2);assert.equal(moveSelection(2,1,3),0)
})
test('closing or changing a query does not publish an in-flight response',async()=>{
 let finish, seen=[]
 const cancel=deferLookup('abc',()=>new Promise(resolve=>{finish=resolve}),(...a)=>seen.push(a),0)
 await sleep(12);cancel();finish(['old']);await sleep(2);assert.deepEqual(seen,[])
})
test('early cleanup stops unused work and catalog failures keep local search usable',async()=>{
 let called=false,err
 deferLookup('abc',()=>{called=true},()=>{},5)()
 deferLookup('abc',()=>Promise.reject(Error('offline')),(_,state)=>{err=state},0)
 await sleep(18);assert.equal(called,false);assert.equal(err,'offline')
})

test('selection follows identity through async reorder, query reset or removed rows',()=>{
 assert.equal(preserveCommandSelection('B',['C','B','A']),'B')
 assert.equal(preserveCommandSelection('B',['C','B','A'],true),'C')
 assert.equal(preserveCommandSelection('B',['C','A']),'C')
 assert.equal(preserveCommandSelection('B',[]),null)
 assert.equal(moveSelection(-1,1,3),0);assert.equal(moveSelection(-1,-1,3),2)
})
test('IME composition including legacy 229 must not execute a launcher shortcut',()=>{
 for(const event of [{isComposing:true,key:'Enter'},{isComposing:true,key:'Escape'},{keyCode:229},{key:'Process'},{defaultPrevented:true}])assert.equal(ignoreCommandKey(event),true)
 assert.equal(ignoreCommandKey({key:'Enter'}),false)
})
test('a stale row cannot launch a different build or reverse Play into Stop',()=>{
 const A={id:'A',kind:'instance',target:'A',b:{id:'A',running:false}}
 const B={id:'B',kind:'instance',target:'B',b:{id:'B',running:false}}
 assert.equal(resolveCommandAction(A,[B,A]),A)
 assert.equal(resolveCommandAction(A,[B]),null)
 assert.equal(resolveCommandAction(A,[{...A,b:{...A.b,disabled:true}}]),null)
 assert.equal(resolveCommandAction(A,[{...A,b:{...A.b,running:true,launchOperation:'new'}}]),null)
 const running={...A,b:{...A.b,running:true,launchOperation:'one'}}
 assert.equal(resolveCommandAction(running,[{...running,b:{...running.b,launchOperation:'two'}}]),null)
})
test('malformed remote results preserve local search instead of throwing on spread',async()=>{
 const seen=[]
 deferLookup('abc',async()=>null,(...a)=>seen.push(a),0)
 await sleep(12);assert.deepEqual(seen,[[[],'offline']])
})

test('real command aliases are bilingual, without matching personal names by invented semantics',()=>{
 const settings={id:'c:settings',kind:'command',target:'settings',title:'Настройки',group:'Commands'}
 const library={id:'c:library',kind:'command',target:'library',title:'Library',group:'Commands'}
 const personal={id:'i:settings',kind:'instance',target:'settings',title:'Island Adventure',group:'Instances'}
 assert.deepEqual(matchCommands([settings,library,personal],'preferences'),[settings])
 assert.deepEqual(matchCommands([settings,library,personal],'библиотека'),[library])
 assert.deepEqual(matchCommands([settings,library,personal],'настро'),[settings])
})
test('actual literal matching preserves original Unicode graphemes and escapes markup through text nodes',()=>{
 const parts=highlightCommandParts('Ёлка <b> Fabric','елка fab')
 assert.deepEqual(parts,[{text:'Ёлка',match:true},{text:' <b> ',match:false},{text:'Fab',match:true},{text:'ric',match:false}])
 assert.deepEqual(highlightCommandParts('aﬃx','ffi'),[{text:'a',match:false},{text:'ﬃ',match:true},{text:'x',match:false}])
 assert.deepEqual(highlightCommandParts('Settings','настройки'),[{text:'Settings',match:false}])
 assert.equal(highlightCommandParts('Test <b>','<b>')[1].text,'<b>')
})
