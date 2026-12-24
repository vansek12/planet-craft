import test from 'node:test'
import assert from 'node:assert/strict'
import {materialQueue} from './desktopWindow.js'
test('concrete dark variants are distinct and only latest acknowledged material is published',async()=>{
 const writes=[],resolved=[],seen=[]
 const queue=materialQueue((enabled,dark,theme)=>new Promise(r=>{writes.push({enabled,dark,theme});resolved.push(r)}),mode=>seen.push(mode))
 const done=queue(true,true,'dark');void queue(true,true,'liquid-glass');void queue(false,true,'oled');void queue(false,true,'seasonal')
 assert.deepEqual(writes,[{enabled:true,dark:true,theme:'dark'}]);assert(seen.every(x=>x==='opaque'))
 resolved.shift()('acrylic');await Promise.resolve()
 assert.deepEqual(writes.at(-1),{enabled:false,dark:true,theme:'seasonal'});resolved.shift()('opaque');await done
 assert(seen.every(x=>x==='opaque'))
})

test('Liquid Glass accepts an actual Acrylic backdrop, not wallpaper-only Mica or an arbitrary truthy reply',async()=>{
 for(const [theme,result,expected] of [
  ['liquid-glass','acrylic','acrylic'],['liquid-glass','mica','opaque'],['liquid-glass','unknown','opaque'],
  ['dark','mica','mica'],['light','acrylic','acrylic']
 ]){
  let mode;const queue=materialQueue(async()=>result,v=>mode=v);await queue(true,true,theme);assert.equal(mode,expected)
 }
})
