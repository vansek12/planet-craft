import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readLaunchDependencies,beginStop,stopAttempt,restoreStopFailure} from './launchLifecycle.js'
test('dependency preflight can time out without keeping a launch wait handle',async()=>{
 const launch={phase:'checking',stopped:false}
 let resolve
 const read=()=>new Promise(r=>{resolve=r})
 await assert.rejects(readLaunchDependencies(launch,read,'timeout',5),/timeout/)
 assert.equal(launch.stopChecking,undefined)
 resolve(['late'])
})
test('stop resolves the read-only preflight immediately and does not apply late result',async()=>{
 const launch={phase:'checking',stopped:false}
 let resolve
 const result=readLaunchDependencies(launch,()=>new Promise(r=>{resolve=r}),'timeout',10000)
 await Promise.resolve()
 beginStop(launch);launch.stopChecking()
 assert.equal(await result,undefined)
 resolve(['old'])
 assert.equal(launch.stopChecking,undefined)
 assert.equal(launch.phase,'stopping')
})
test('only latest failed stop attempt restores actual phase, not older attempt or terminal event',()=>{
 const launch={phase:'preparing',stopped:false}
 assert.equal(beginStop(launch),true)
 assert.equal(beginStop(launch),false)
 const a=stopAttempt(launch),b=stopAttempt(launch)
 launch.beforeStopPhase='running'
 assert.equal(restoreStopFailure(launch,a),false)
 assert.equal(restoreStopFailure(launch,b),true)
 assert.equal(launch.phase,'running')
 assert.equal(launch.stopped,false)
 beginStop(launch);const c=stopAttempt(launch);launch.phase='exited'
 assert.equal(restoreStopFailure(launch,c),false)
 assert.equal(launch.phase,'exited')
})
