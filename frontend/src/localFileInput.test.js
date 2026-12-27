import test from 'node:test'
import assert from 'node:assert/strict'
import {uploadLocalFile} from './localFileInput.js'

const CHUNK=512 * 1024
const makeId=()=>'fixture-upload'
function fixture(name,bytes){const blob=new Blob([bytes]);return {name,size:blob.size,slice:(...args)=>blob.slice(...args)}}

test('current local pack and loose file import use the same chunked IPC and keep its receipt', async()=>{
  const bytes=new Uint8Array(CHUNK+3);bytes[0]=11;bytes[CHUNK]=93;bytes[CHUNK+2]=211
  for(const [name,folder,receipt] of [['pack.mrpack',undefined,{name:'Fixture Pack'}],['mod.jar','mods',null]]){
    const calls=[],chunks=[]
    const result=await uploadLocalFile(async(command,payload,options)=>{
      calls.push(command)
      if(command==='begin_local_input')assert.deepEqual(payload,{id:makeId(),meta:{instanceId:'fixture',folder,name,size:bytes.length}})
      if(command==='append_local_input'){
        assert.equal(options.headers['x-pc-input'],makeId());assert.equal(options.headers['x-pc-offset'],String(chunks.length*CHUNK))
        chunks.push(Buffer.from(payload))
      }
      if(command==='finish_local_input'){assert.deepEqual(payload,{id:makeId()});return receipt}
    },fixture(name,bytes),{instanceId:'fixture',folder},false,makeId)
    assert.deepEqual(calls,['begin_local_input','append_local_input','append_local_input','finish_local_input'])
    assert.deepEqual(chunks.map(x=>x.length),[CHUNK,3]);assert.deepEqual(Buffer.concat(chunks),Buffer.from(bytes));assert.equal(result,receipt)
  }
})

test('failed chunk cancels the existing upload, never retries via a whole-file command', async()=>{
  const calls=[],failure=new Error('fixture write failed')
  await assert.rejects(uploadLocalFile(async(command)=>{calls.push(command);if(command==='append_local_input')throw failure},fixture('mod.jar',new Uint8Array(4)),{instanceId:'fixture',folder:'mods'},false,makeId),e=>e===failure)
  assert.deepEqual(calls,['begin_local_input','append_local_input','cancel_local_input'])
})
