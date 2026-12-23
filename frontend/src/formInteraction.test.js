import test from 'node:test'
import assert from 'node:assert/strict'
import {versionPickerOwned,canSubmitCreateName} from './formInteraction.js'
test('the Create picker only belongs to a visible custom form, Install picker only to a new-instance form',()=>{
 assert.equal(versionPickerOwned('create',{createOpen:true,createStep:'custom'}),true)
 for(const createStep of ['menu','share','import'])assert.equal(versionPickerOwned('create',{createOpen:true,createStep}),false)
 assert.equal(versionPickerOwned('create',{createOpen:false,createStep:'custom'}),false)
 assert.equal(versionPickerOwned('install',{installMode:'new'}),true)
 assert.equal(versionPickerOwned('install',{installMode:'existing'}),false)
 assert.equal(versionPickerOwned('install',{}),false)
 assert.equal(versionPickerOwned('other',{createOpen:true,createStep:'custom',installMode:'new'}),false)
})
test('only an explicit single plain Enter may create the current form, never composing or repeated keys',()=>{
 const owner={createOpen:true,createStep:'custom'}
 assert.equal(canSubmitCreateName({key:'Enter'},owner),true)
 for(const e of [{key:'a'},{key:'Enter',isComposing:true},{key:'Enter',keyCode:229},{key:'Process'},{key:'Enter',repeat:true},{key:'Enter',defaultPrevented:true},{key:'Enter',ctrlKey:true},{key:'Enter',shiftKey:true}])assert.equal(canSubmitCreateName(e,owner),false)
 assert.equal(canSubmitCreateName({key:'Enter'},{createOpen:false,createStep:'custom'}),false)
})
