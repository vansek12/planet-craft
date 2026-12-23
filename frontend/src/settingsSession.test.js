import test from 'node:test'
import assert from 'node:assert/strict'
import {captureSettingsSession,restoreSettingsSession} from './settingsSession.js'
test('same DOM view keeps exact caret and offsets without retaining typed content',()=>{
 const target={isConnected:true,selectionStart:2,selectionEnd:5,selectionDirection:'backward',value:'not-captured',getClientRects:()=>[1],closest:()=>null,focus(){this.focused=true},setSelectionRange(...r){this.restored=r}}
 const body={isConnected:true,scrollTop:42,scrollLeft:8,getClientRects:()=>[1],scrollTo(p){this.scrollTop=p.top;this.scrollLeft=p.left}}
 const doc={activeElement:target},root={contains:n=>n===target,ownerDocument:doc,querySelectorAll:s=>s.includes('.viewport')?[body]:[target]}
 const snap=captureSettingsSession(root);assert.deepEqual(snap.caret,{start:2,end:5,direction:'backward'});assert(!Object.hasOwn(snap,'value'))
 body.scrollTop=0;target.selectionStart=0;assert(restoreSettingsSession(snap));assert.equal(body.scrollTop,42);assert.equal(body.scrollLeft,8);assert.deepEqual(target.restored,[2,5,'backward']);target.isConnected=false;assert.equal(restoreSettingsSession(snap),false)
})
