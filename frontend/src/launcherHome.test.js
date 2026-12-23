import test from 'node:test'
import assert from 'node:assert/strict'
import {launcherHome,homeKeys,launchVisual,launchActionBlocked,launchActionLabel} from './launcherHome.js'
test('home selects only an actual launch and does not repeat it below',()=>{
 const builds=[{id:'pinned',favorite:true,created:99},{id:'older',lastPlayed:50},{id:'newest',lastPlayed:100},{id:'off',hidden:true,lastPlayed:120}]
 const h=launcherHome(builds);assert.equal(h.resume.id,'newest');assert.deepEqual(h.others.map(x=>x.id),['older']);assert.equal(h.othersPlayed,true);assert.equal(builds[0].id,'pinned')
 assert.deepEqual(Object.keys(homeKeys),['library','catalog','create','settings'])
})
test('launch marker uses actual operation/child state, not generic in-flight success',()=>{
 assert.equal(launchVisual({running:false}),'idle')
 for(const launchPhase of ['checking','preparing','starting','stopping'])assert.equal(launchVisual({running:true,launchPhase,spawned:launchPhase==='stopping'}),'waiting')
 assert.equal(launchVisual({running:true,launchPhase:'running',spawned:false}),'waiting')
 assert.equal(launchVisual({running:true,launchPhase:'running',spawned:true}),'stop')
})
test('selected, created and malformed time do not invent history',()=>{
 const h=launcherHome([{id:'first',created:800,favorite:true},{id:'bad',lastPlayed:'fake'}])
 assert.equal(h.resume,null);assert.equal(h.others[0].id,'first');assert.deepEqual(launcherHome([]).others,[])
 const onlyOnePlayed=launcherHome([{id:'played',lastPlayed:50},{id:'unplayed',created:90}]);
 assert.equal(onlyOnePlayed.resume.id,'played');assert.deepEqual(onlyOnePlayed.others,[])
})
test('new-play gate follows actual global blocker but preserves Stop for live operations',()=>{
 assert.equal(launchActionBlocked({running:false},true),true)
 assert.equal(launchActionBlocked({running:false},false),false)
 assert.equal(launchActionBlocked({installing:true,running:false},false),true)
 for(const launchPhase of ['checking','preparing','starting','running'])assert.equal(launchActionBlocked({running:true,launchPhase},true),false)
 assert.equal(launchActionBlocked({running:true,stopped:true,launchPhase:'running'},false),true)
 for(const launchPhase of ['stopping','failed','cancelled','exited'])assert.equal(launchActionBlocked({running:true,launchPhase},false),true)
 assert.equal(launchActionLabel({running:true,launchPhase:'exited'},true),'Завершение…')
})
