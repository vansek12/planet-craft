import test from 'node:test'
import assert from 'node:assert/strict'
import {materialQueue} from './desktopWindow.js'
test('the last native material request wins, serialized; opting out paints opaque immediately',async()=>{
 const applied=[],published=[],next=[]
 const queue=materialQueue((enabled,dark)=>new Promise(resolve=>{applied.push([enabled,dark]);next.push(resolve)}),v=>published.push(v))
 const drained=queue(true,true);queue(true,false);queue(false,false)
 assert.deepEqual(applied,[[true,true]]);assert.deepEqual(published,['opaque'])
 next.shift()('acrylic');await Promise.resolve();assert.deepEqual(applied,[[true,true],[false,false]])
 next.shift()('acrylic');await drained;assert.deepEqual(published,['opaque','opaque'])
})
test('an unsupported or failed compositor is not presented as glass',async()=>{
 const modes=[];for(const result of ['opaque','unknown',null]){const queue=materialQueue(async()=>{if(result===null)throw Error('disabled');return result},x=>modes.push(x));await queue(true,false)}
 assert.deepEqual(modes,['opaque','opaque','opaque'])
})

test('latest native radius, placement retention and custom-corner preference are not lost while compositor is busy',async()=>{
 const applied=[],finish=[],published=[]
 const queue=materialQueue((...args)=>{applied.push(args);return new Promise(resolve=>finish.push(resolve))},v=>published.push(v))
 const drained=queue(false,true,'dark',20,true,true);queue(false,true,'dark',24,true,true);queue(true,true,'liquid-glass',32,false,false)
 assert.deepEqual(applied,[[false,true,'dark',20,true,true]])
 finish.shift()('opaque');await Promise.resolve()
 assert.deepEqual(applied,[[false,true,'dark',20,true,true],[true,true,'liquid-glass',32,false,false]])
 finish.shift()('opaque');await drained
 assert.equal(published.at(-1),'opaque')
})