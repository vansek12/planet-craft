import test from 'node:test'
import assert from 'node:assert/strict'
import {materialQueue,compactGeometry,restoreGeometry} from './desktopWindow.js'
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
test('a failed geometry query after unmaximizing restores the window',async()=>{
 const seen=[];await assert.rejects(compactGeometry({isMaximized:async()=>true,unmaximize:async()=>seen.push('unmax'),outerPosition:async()=>{throw Error('display changed')},maximize:async()=>seen.push('max')},class {}));assert.deepEqual(seen,['unmax','max'])
})
test('restore switches monitor first, then its logical size, then the original maximized state',async()=>{
 const seen=[];const Point=class {constructor(x,y){this.xy=[x,y]}};await restoreGeometry({isMaximized:async()=>false,outerPosition:async()=>({x:1,y:2}),setPosition:async v=>seen.push(['position',...v.xy]),setSize:async v=>seen.push(['size',...v.xy]),maximize:async()=>seen.push(['max'])},Point,Point,{x:10,y:15,width:1200,height:800,maximized:true})
 assert.deepEqual(seen,[['position',10,15],['size',1200,800],['max']])
})