import test from 'node:test'
import assert from 'node:assert/strict'
import {liveEndpoint,liveIdentity,sameLiveIdentity,sameFriendsCacheOwner,liveLinkMatch,validLivePack,parseLegacyShare,legacyTarget,legacyPlan,liveFailureCode,liveAutoPaused,liveCanResume,validLivePackId,secureFriendsEndpoint,accountEndpointBinding,boundLiveIdentity,hasBoundLiveAccount,validFriendsState,liveQuotaPaused,mergeLiveFailure} from './liveSession.js'
const id='a'.repeat(32)
test('https/wss aliases remain secure and normalized; socket path still identifies peer',()=>{
  const secure=liveEndpoint('https://Example.test/friends/'), ws=liveEndpoint('wss://example.test/friends/')
  assert.deepEqual(secure,ws);assert.equal(secure.endpoint,'https://example.test');
  assert.equal(secure.socket,'wss://example.test/friends/');
  assert.equal(liveEndpoint('http://127.0.0.1:8787').secure,true);
  assert.equal(liveEndpoint('ws://example.test').secure,false);
  assert.throws(()=>liveEndpoint('https://user:pass@example.test'),/LIVE_ENDPOINT_INVALID/);
  const a=liveIdentity('wss://example.test/friends/','@Owner','fixture-a')
  assert.ok(!sameLiveIdentity(a,liveIdentity('wss://example.test/friends/','owner','fixture-b')));
  assert.ok(!sameLiveIdentity(a,liveIdentity('wss://example.test/other/','owner','fixture-a')));
  assert.ok(sameLiveIdentity(a,liveIdentity('https://example.test/friends/','owner','fixture-a')));
});
test('legacy secure endpoint alias only, not other host/login or insecure downgrade',()=>{
 const a=liveIdentity('https://example.test','owner','fixture')
 const link={id,login:'Owner',endpoint:'http://example.test'}
 assert.equal(liveLinkMatch(link,a),'legacy-secure');
 assert.equal(liveLinkMatch({...link,endpoint:'https://example.test'},a),'exact');
 assert.equal(liveLinkMatch({...link,endpoint:'http://other.test'},a),null);
 assert.equal(liveLinkMatch({...link,login:'different'},a),null);
 assert.equal(liveLinkMatch({...link,endpoint:'https://example.test'},liveIdentity('ws://example.test','owner','fixture')),null);
 assert.equal(liveLinkMatch({...link,id:'not-an-id'},a),null);
});
test('pack response must have actual valid ID/revision/role before binding',()=>{
 const pack={id,revision:0,version:'1.21.4',loader:'fabric',role:'owner',name:'local fixture'};
 assert.equal(validLivePack(pack,id),true);
 assert.equal(validLivePack(pack,'b'.repeat(32)),false);
 assert.equal(validLivePack({...pack,revision:'1'},id),false);
 assert.equal(validLivePack({...pack,role:'admin'},id),false);
});
test('legacy payload validation, owner identity and profile merge guard',()=>{
 const encode=v=>'MCL1:'+Buffer.from(JSON.stringify(v)).toString('base64');
 const data={v:1,n:'Local fixture',g:'1.21.4',l:'fabric',sid:'id-1',m:['new-mod','new-mod'],types:{'new-mod':'mod','unknown':'shader'}};
 const parsed=parseLegacyShare(encode(data));
 assert.deepEqual(parsed.m,['new-mod']);assert.equal(parsed.types['new-mod'],'mod');assert.equal(parsed.types.unknown,undefined);
 assert.throws(()=>parseLegacyShare(encode({...data,m:['__proto__']})),/LIVE_LEGACY_CODE_INVALID/);
 assert.throws(()=>parseLegacyShare(encode({...data,l:'unknown'})),/LIVE_LEGACY_CODE_INVALID/);
 const local={version:data.g,loader:data.l,syncFrom:{sid:data.sid,owner:'alpha'},installedFiles:{'old-mod':'old.jar'}};
 assert.equal(legacyTarget(local,'ALPHA',data.sid),true);assert.equal(legacyTarget(local,'bravo',data.sid),false);assert.equal(legacyTarget(local,'',data.sid),false);
 const plan=legacyPlan(local,parsed);assert.deepEqual(plan.add,['new-mod']);assert.deepEqual(plan.remove,['old-mod']);
 assert.throws(()=>legacyPlan({...local,loader:'forge'},parsed),/LIVE_LEGACY_PROFILE_MISMATCH/);
});

test('cached friends cannot follow a different account/server; token rotation is not ownership change',()=>{
 const a=liveIdentity('wss://example.test/a','owner','fixture-first');
 assert.ok(sameFriendsCacheOwner(a,liveIdentity('https://example.test/a','owner','fixture-rotated')));
 assert.ok(!sameFriendsCacheOwner(a,liveIdentity('wss://example.test/b','owner','fixture-first')));
 assert.ok(!sameFriendsCacheOwner(a,liveIdentity('wss://example.test/a','other','fixture-first')));
 assert.ok(!sameFriendsCacheOwner(null,a));
});
test('terminal shared-pack failures only resume after exact authenticated metadata recovers',()=>{
 const link={id,revision:7,dirty:2,role:'editor'};
 const failure={code:liveFailureCode('Shared pack not found'),packId:id};
 const pack={id,revision:7,name:'fixture',version:'1.21.4',loader:'fabric',role:'owner',snapshotAvailable:true};
 assert.equal(failure.code,'LIVE_PACK_MISSING');assert.equal(liveAutoPaused(failure,link),true);
 assert.equal(liveAutoPaused({...failure,packId:'b'.repeat(32)},link),false);
 assert.equal(liveAutoPaused({...failure,code:'LIVE_TRANSFER_NETWORK'},link),false);
 assert.equal(liveCanResume(failure,link,pack),true);
 assert.equal(liveCanResume(failure,link,{...pack,id:'b'.repeat(32)}),false);
 assert.equal(liveCanResume(failure,link,{...pack,revision:8}),false);
 assert.equal(liveCanResume(failure,link,{...pack,role:'viewer'}),false);
 assert.equal(liveCanResume(failure,link,{...pack,snapshotAvailable:false}),false);
 assert.equal(liveCanResume({...failure,code:'LIVE_SNAPSHOT_MISSING'},link,{...pack,snapshotAvailable:undefined}),false);
 assert.equal(liveCanResume({...failure,code:'LIVE_SNAPSHOT_MISSING'},link,pack),true);
 assert.equal(liveCanResume({...failure,code:'LIVE_INVALID_ID'},link,pack),false);
 assert.equal(validLivePackId('not-an-id'),false);
});

test('legacy credentials bind to the original secure configured socket and never follow another destination',()=>{
 const original={friendsServer:'https://example.test/a',pcLogin:'Owner',pcToken:'a'.repeat(48)}
 const normalized={...original,pcAccountEndpoint:accountEndpointBinding(original)}
 assert.equal(normalized.pcAccountEndpoint,'wss://example.test/a')
 assert.equal(boundLiveIdentity(normalized).login,'owner')
 assert.equal(hasBoundLiveAccount({...normalized,friendsServer:'wss://example.test/a'}),true)
 assert.throws(()=>boundLiveIdentity({...normalized,friendsServer:'https://another.test/a'}),/LIVE_ACCOUNT_MISMATCH/)
 assert.throws(()=>boundLiveIdentity({...normalized,friendsServer:'https://example.test/b'}),/LIVE_ACCOUNT_MISMATCH/)
 assert.throws(()=>secureFriendsEndpoint('ws://example.test'),/LIVE_HTTPS_REQUIRED/)
 assert.equal(secureFriendsEndpoint('http://127.0.0.1:8787').secure,true)
 assert.equal(accountEndpointBinding({...original,friendsServer:'ws://example.test'}),'unverified')
 assert.equal(accountEndpointBinding({...normalized,friendsServer:'https://another.test'}),normalized.pcAccountEndpoint)
 assert.equal(hasBoundLiveAccount({...normalized,pcToken:'invalid'}),false)
})
test('malformed friends state cannot establish a broken UI or leak stale playing state',()=>{
 assert.equal(validFriendsState({friends:[],requests:null,inbox:[]}),null)
 const actual=validFriendsState({friends:[null,{name:'alpha',online:false,playing:'private',avatar:{},nick:1},{name:'ALPHA'},{name:'bravo',online:true,playing:'game'}],
 requests:[null,'alpha','alpha'],inbox:[null,{id:'a',from:'alpha',code:'test',modsCount:-2}]})
 assert.equal(actual.friends.length,2)
 assert.equal(actual.friends[0].playing,null)
 assert.equal(actual.friends[0].avatar,'')
 assert.equal(actual.friends[0].nick,'alpha')
 assert.equal(actual.friends[1].playing,'game')
 assert.deepEqual(actual.requests,['alpha'])
 assert.equal(actual.inbox[0].modsCount,0)
})
test('provider storage failures pause automatic writes until explicit verified writable status',()=>{
 const link={id,revision:7,dirty:2,role:'editor'}
 const failure={code:'LIVE_STORAGE_UNAVAILABLE',packId:id}
 const pack={id,revision:7,name:'fixture',version:'1.21.4',loader:'fabric',role:'owner',snapshotAvailable:true}
 assert.equal(liveAutoPaused(failure,link),true)
 assert.equal(liveCanResume(failure,link,{...pack,storageWritable:false}),false)
 assert.equal(liveCanResume(failure,link,pack),false)
 assert.equal(liveCanResume(failure,link,{...pack,storageWritable:true}),true)
})

test('server quota rejection pauses automatic upload across writable status and newer diagnostics until manual recovery',()=>{
 const link={id,revision:7,dirty:2,role:'editor'}
 const failure={code:'LIVE_SERVER_LIMIT',packId:id}
 const pack={id,revision:7,name:'fixture',version:'1.21.4',loader:'fabric',role:'owner',snapshotAvailable:true,storageWritable:true}
 assert.equal(liveQuotaPaused(failure,link),true)
 assert.equal(liveAutoPaused(failure,link),true)
 assert.equal(liveCanResume(failure,link,pack),false)
 assert.equal(liveCanResume(failure,{...link,dirty:0},pack),false)
 const transient={code:'LIVE_TRANSFER_NETWORK',packId:id}
 assert.equal(mergeLiveFailure(failure,transient,link),failure)
 const latest=mergeLiveFailure(failure,{...failure,code:'LIVE_STORAGE_UNAVAILABLE'},link)
 assert.equal(latest.quotaPaused,true)
 assert.equal(liveAutoPaused(latest,link),true)
 assert.equal(liveCanResume(latest,link,pack),false)
 assert.equal(liveAutoPaused(latest,{...link,id:'b'.repeat(32)}),false)
 assert.equal(liveAutoPaused(undefined,link),false) // explicit successful manual recovery
})
