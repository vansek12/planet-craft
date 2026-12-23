import test from 'node:test'
import assert from 'node:assert/strict'
import {encodeControlAvatar} from './controlAvatar.js'
const file={type:'image/png',size:1024}
const fixture=({w=200,h=400,decode=async()=>{},jpeg='data:image/jpeg;base64,AA==',timeoutMs=20}={})=>{
 const drawn=[],revoked=[],img={naturalWidth:w,naturalHeight:h,src:'',decode}
 const canvas={width:0,height:0,getContext:()=>({drawImage:(...a)=>drawn.push(a.slice(1))}),toDataURL:()=>jpeg}
 return {drawn,revoked,canvas,img,p:{createURL:()=> 'blob:local',createImage:()=>img,createCanvas:()=>canvas,revokeURL:url=>revoked.push(url),timeoutMs}}
}
test('real avatar crop uses image dimensions and releases temporary resources',async()=>{
 const x=fixture();assert.equal(await encodeControlAvatar(file,x.p),'data:image/jpeg;base64,AA==')
 assert.deepEqual(x.drawn,[[0,100,200,200,0,0,128,128]])
 assert.equal(x.canvas.width,128);assert.equal(x.canvas.height,128)
 assert.deepEqual(x.revoked,['blob:local']);assert.equal(x.img.src,'')
})
test('invalid file/dimensions/decode/render/timeout produce contextual safe codes, no URL remains',async()=>{
 for(const [input,opts,code,expectedRevoked] of [
  [{type:'image/svg+xml',size:1},{},'AVATAR_TYPE',0],
  [{type:'image/png',size:13*1024*1024},{},'AVATAR_SIZE',0],
  [file,{w:20000,h:20000},'AVATAR_DIMENSIONS',1],
  [file,{decode:async()=>{throw new Error('private path')}},'AVATAR_DECODE',1],
  [file,{jpeg:'data:,invalid'},'AVATAR_RENDER',1],
  [file,{decode:()=>new Promise(()=>{}),timeoutMs:1},'AVATAR_TIMEOUT',1]
 ]){
  const x=fixture(opts);await assert.rejects(encodeControlAvatar(input,x.p),e=>e.code===code&&e.message===code);assert.equal(x.revoked.length,expectedRevoked)
 }
})
