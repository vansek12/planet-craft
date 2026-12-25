'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {hashPassword,verifyPassword,createCredentialGate,createSocketGate}=require('./social-access-guard');
const {createBlobLive,INDEX,MAX_PACKS_PER_OWNER}=require('./live-packs-blob');

test('existing synthetic credentials remain readable with asynchronous engine, new records keep their format',async()=>{
 const salt='38'.repeat(16), password='local audit fixture';
 // Generated in memory using the historical Node default settings. No real data.
 const derived=await new Promise((ok,no)=>crypto.scrypt(password,salt,32,(e,b)=>e?no(e):ok(b)));
 assert.equal(await verifyPassword(password,salt+':'+derived.toString('hex')),true);
 assert.equal(await verifyPassword(password,'unavailable'),false);
 const n=await hashPassword(password);
 assert.match(n,/^[a-f0-9]{32}:[a-f0-9]{64}$/);assert.equal(await verifyPassword(password,n),true);
 assert.ok(!fs.readFileSync(path.join(__dirname,'server.js'),'utf8').includes('scryptSync'));
});
test('bounded password admission: registration leaves a login slot, and permits release exactly once',()=>{
 let now=0;const g=createCredentialGate({clock:()=>now,maxActive:2,maxRegisters:1,maxTotalPerMinute:4,maxRegsPerMinute:3,maxPerAccount:2,periodMs:1000});
 const one=g.begin('example-a','register');assert.equal(typeof one,'function');
 assert.equal(g.begin('example-b','register'),null);
 const two=g.begin('example-b','login');assert.equal(typeof two,'function');
 assert.equal(g.begin('example-c','login'),null);
 two();two();one();
 const second=g.begin('example-a','login');assert.equal(typeof second,'function');second();
 assert.equal(g.begin('example-a','login'),null);
 const last=g.begin('example-c','login');assert.equal(typeof last,'function');last();
 assert.equal(g.begin('example-d','login'),null);
 now=1000;const renewed=g.begin('example-a','login');assert.equal(typeof renewed,'function');renewed();
});
test('unsigned and total socket budgets, sign-in and close accounting are independent and idempotent',()=>{
 const g=createSocketGate({maxTotal:2,maxUnsigned:1});const one=g.open();
 assert.equal(g.canOpen(),false);one.signedIn();one.signedIn();assert.equal(g.canOpen(),true);
 const two=g.open();two.signedIn();assert.equal(g.canOpen(),false);
 one.close();one.close();assert.equal(g.canOpen(),true);two.close();
});
test('public Blob pack owner cap applies to new creations only and does not evict, rename or hide previous packs',async()=>{
 let bytes,etag=0;const id='00'.repeat(16);
 const packs={};for(let n=0;n<MAX_PACKS_PER_OWNER;n++){const key=n.toString(16).padStart(32,'0');packs[key]={id:key,invite:'ab'.repeat(24),owner:'fixture-one',name:'Included',revision:0,version:'1.21',loader:'vanilla',history:[],members:[],creation:'fixture-'+n}}
 bytes=JSON.stringify({schema:1,packs,objects:{}});
 const bucket={publicUrl:async()=>undefined,get:async key=>{assert.equal(key,INDEX);return {etag:'etag-'+etag,size:Buffer.byteLength(bytes),body:new Response(bytes).body}},put:async(key,body,opt)=>{assert.equal(key,INDEX);assert.equal(opt.ifUnchanged,'etag-'+etag);bytes=body;etag++;return {size:Buffer.byteLength(body)}}};
 const svc=createBlobLive({bucket,deliver:()=>{},authenticate:()=>null});
 const create=clientKey=>({t:'live_create',version:'1.21',name:'Included',loader:'vanilla',clientKey});
 const original=bytes;
 const same=await svc.command('fixture-one',create('fixture-0'));assert.equal(same.id,id);
 await assert.rejects(svc.command('fixture-one',create('next')),/LIVE_SERVER_LIMIT/);assert.equal(bytes,original);
 assert.equal((await svc.command('fixture-one',{t:'live_status',id})).name,'Included');
 const other=await svc.command('fixture-two',create('next'));assert.equal(other.owner,'fixture-two');
 assert.equal(Object.keys(JSON.parse(bytes).packs).length,MAX_PACKS_PER_OWNER+1);
});
