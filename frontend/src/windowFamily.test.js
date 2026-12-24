import test from 'node:test'
import assert from 'node:assert/strict'
import {familyRequests,windowFamily} from './windowFamily.js'
import {displayCommand} from './commandSearch.js'
test('same main settings family and repeated workspace navigation',async()=>{
 const modes=[],queue=familyRequests(async x=>modes.push(x));for(const route of ['home','friends','tasks','settings','library','browse','project','instance','home','tasks'])await queue(windowFamily(route))
 assert.deepEqual(modes,['settings','library','workspace','command'])
})
test('queued family navigation cannot leave a stale chrome profile active',async()=>{
 const calls=[],release=[];const queue=familyRequests(x=>new Promise(r=>{calls.push(x);release.push(r)}));const finished=queue('workspace');await Promise.resolve();queue('command');release.shift()();await Promise.resolve();release.shift()();await finished;assert.deepEqual(calls,['workspace','command'])
})
test('shader and resource-pack files keep the domain type through localized command presentation',()=>{
 for(const type of ['shader','resourcepack','mod']){const hit=displayCommand({kind:'file',type,target:'instance',file:'one.zip'},{file:'Файл'});assert.equal(hit.type,type);assert.equal(hit.typeLabel,'Файл')}
 assert.equal(displayCommand({kind:'command',target:'library'},{}).typeLabel,undefined)
})
