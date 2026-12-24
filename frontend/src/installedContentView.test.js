import test from 'node:test'
import assert from 'node:assert/strict'
import {stableContentRows,contentGroups,visibleContentGroups,selectedContent,bulkEligible} from './installedContentView.js'
const row=(file,enabled=true,slug='',update=null)=>({file:{file_name:file,enabled},slug,update})
test('stable keys retain toggle/version identity without merging actually coexisting files',()=>{
 const a=stableContentRows([row('a.jar'),row('b-1.jar',true,'b')])
 const b=stableContentRows([row('a.jar.disabled',false),row('b-2.jar',true,'b')])
 assert.deepEqual(a.map(r=>r.identity),b.map(r=>r.identity))
 assert.equal(new Set(stableContentRows([row('a.jar'),row('a.jar.disabled',false)]).map(r=>r.identity)).size,2)
})
test('all grouping modes report actual file format, state, and update metadata; collapsed rows cannot enter bulk selection',()=>{
 const rows=stableContentRows([row('a.jar'),row('b.zip.disabled',false),row('c.mrpack',true,'',{id:'update'})])
 assert.deepEqual(contentGroups(rows,'type').map(g=>g.key),['jar','zip','mrpack'])
 assert.deepEqual(contentGroups(rows,'state').map(g=>[g.key,g.items.length]),[['enabled',2],['disabled',1]])
 assert.deepEqual(contentGroups(rows,'updates').map(g=>g.key),['updates','current'])
 const entries=visibleContentGroups(rows,'state',new Set(['disabled']))
 assert.deepEqual(selectedContent(entries,new Set(rows.map(r=>r.identity))).map(r=>r.file.file_name),['a.jar','c.mrpack'])
 assert.deepEqual(bulkEligible(rows,'enable').map(r=>r.file.file_name),['b.zip.disabled'])
 assert.deepEqual(bulkEligible(rows,'update').map(r=>r.file.file_name),['c.mrpack'])
})
