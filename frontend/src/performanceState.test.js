import test from 'node:test'
import assert from 'node:assert/strict'
import {reactive,watch,nextTick} from 'vue'
import {normalizeSettings} from './preferences.js'
import {personalizationPaint,applyPersonalizationPaint} from './personalization.js'
import {createMetadataReads} from './metadataReads.js'
import {createSnapshotWrites} from './snapshotWrites.js'
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no});return {promise,resolve,reject}}
const tick=async()=>{await Promise.resolve();await Promise.resolve()}

test('actual Vue preference paint ignores unrelated settings and touches only changed DOM tokens',async()=>{
 const settings=reactive(normalizeSettings({},{}))
 let attrs=0,styles=0,paints=0
 const dataset=new Proxy({}, {set(obj,key,value){attrs++;obj[key]=value;return true}})
 const properties={}
 const root={dataset,style:{setProperty(key,value){styles++;properties[key]=value},getPropertyValue(key){return properties[key]??''}}}
 const stop=watch(()=>personalizationPaint(settings),p=>{paints++;applyPersonalizationPaint(root,p)},{immediate:true,flush:'pre'})
 attrs=styles=paints=0
 for(let i=0;i<30;i++){
  settings.homeRecentCount=i%9;settings.controlSidebarWidth=150+i;settings.accentFavoriteColors=[i%2?'#112233':'#334455'];await nextTick()
 }
 assert.deepEqual({attrs,styles,paints},{attrs:0,styles:0,paints:0})
 settings.immersiveBlurSettingsStrength=30;await nextTick()
 assert.deepEqual({attrs,styles,paints},{attrs:1,styles:0,paints:1})
 assert.equal(dataset.pcImmersiveBlurSettingsStrength,'30')
 attrs=styles=paints=0
 Object.assign(settings,{interfaceDensity:'compact',textSize:110,effectSpeed:.8,customSchemeEnabled:true,customSurfaceColor:'#112233',animatedListEnabled:false})
 await nextTick()
 assert.equal(paints,1)
 assert.equal(dataset.pcAnimatedListEnabled,'false');assert.equal(dataset.pcDensity,'compact');assert.equal(properties['--pc-text-factor'],'1.1')
 assert.ok(attrs+styles<10)
 const before=attrs+styles;applyPersonalizationPaint(root,personalizationPaint(settings));assert.equal(attrs+styles,before)
 stop()
})
test('concurrent metadata lookups coalesce, failed/empty responses retry and cache is bounded',async()=>{
 const work=deferred();let calls=0
 const reads=createMetadataReads(key=>{calls++;return key==='fabric'?work.promise:[key]},{limit:2})
 const promises=Array.from({length:20},()=>reads.get('fabric'));await tick();assert.equal(calls,1)
 work.resolve(['1.20.1']);assert.deepEqual(await Promise.all(promises),Array.from({length:20},()=>['1.20.1']))
 assert.deepEqual(await reads.get('fabric'),['1.20.1']);assert.equal(calls,1)
 await reads.get('forge');await reads.get('quilt');await reads.get('fabric');assert.equal(calls,4)
 let tries=0
 const retry=createMetadataReads(()=>{tries++;if(tries===1)throw Error('offline');return tries===2?[]:['ok']},{cacheable:(_,rows)=>rows.length>0})
 await assert.rejects(retry.get('game_version'),/offline/);assert.deepEqual(await retry.get('game_version'),[])
 assert.deepEqual(await retry.get('game_version'),['ok']);assert.deepEqual(await retry.get('game_version'),['ok']);assert.equal(tries,3)
})
test('save barriers acknowledge only the snapshot at or newer than their request',async()=>{
 let value=1,captures=0,calls=[],gates=[]
 const writer=createSnapshotWrites({capture(){captures++;return {json:JSON.stringify(value)}},write(s){calls.push(s.json);const gate=deferred();gates.push(gate);return gate.promise}})
 const first=writer.request();await tick();assert.deepEqual(calls,['1'])
 value=2
 const pending=Array.from({length:80},()=>writer.request())
 let finished=false;Promise.all(pending).then(()=>finished=true);await tick();assert.equal(finished,false)
 value=3;gates[0].resolve();assert.equal(await first,true);await tick()
 assert.deepEqual(calls,['1','3']);assert.equal(captures,2);assert.equal(finished,false)
 gates[1].resolve();assert.ok((await Promise.all(pending)).every(Boolean));assert.equal(captures,2)
 const previous=calls.length;assert.equal(await writer.request(),true);assert.equal(calls.length,previous)
})
test('persistence remembers loaded payload, preserves failures and retries later writes',async()=>{
 let value='old',attempts=0,errors=0
 const writer=createSnapshotWrites({capture:()=>({json:value}),async write(){attempts++;if(attempts===1)throw Error('disk unavailable')},onError(){errors++}})
 writer.remember('old')
 assert.equal(await writer.request(),true);assert.equal(attempts,0)
 value='new'
 assert.deepEqual(await Promise.all([writer.request(),writer.request()]),[false,false]);assert.equal(errors,1)
 assert.equal(await writer.request(),true);assert.equal(attempts,2)
 assert.equal(await writer.request(),true);assert.equal(attempts,2)
})
