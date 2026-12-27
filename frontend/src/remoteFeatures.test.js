import test from 'node:test'
import assert from 'node:assert/strict'
import {remoteFeatureDefaults,cachedRemoteFeatures,mergeRemoteFeatures,remoteFeatureForSocialAction,remoteFeatureForLiveAction} from './remoteFeatures.js'
test('no cache or corrupt/foreign flags fall back to supported enabled defaults',()=>{
 assert.deepEqual(cachedRemoteFeatures(null),remoteFeatureDefaults)
 assert.deepEqual(cachedRemoteFeatures({schema:1,flags:{...remoteFeatureDefaults,play:false}}),remoteFeatureDefaults)
 assert.deepEqual(cachedRemoteFeatures({schema:1,flags:{...remoteFeatureDefaults,packWrites:'false'}}),remoteFeatureDefaults)
 const saved={...remoteFeatureDefaults,packWrites:false}
 assert.deepEqual(cachedRemoteFeatures({schema:1,flags:saved}),saved)
})
test('unavailable stores preserve last verified booleans; malformed responses cannot replace policy',()=>{
 const current={...remoteFeatureDefaults,friendRequests:false,packWrites:false}
 const next=mergeRemoteFeatures(current,{available:false,revisions:{social:null,packs:2},flags:{
  socialRegistrations:null,friendRequests:null,legacyShares:null,packCreation:false,packJoin:true,packWrites:true}})
 assert.deepEqual(next,{...current,packCreation:false,packWrites:true})
 assert.equal(current.packWrites,false)
 assert.equal(mergeRemoteFeatures(current,{available:true,revisions:{social:2,packs:2},flags:{...remoteFeatureDefaults,play:false}}),null)
 assert.equal(mergeRemoteFeatures(current,{available:true,revisions:{social:2,packs:2},flags:{...remoteFeatureDefaults,packWrites:'false'}}),null)
 const unavailable=mergeRemoteFeatures(current,{available:false,revisions:{social:null,packs:null},flags:{...remoteFeatureDefaults}})
 assert.deepEqual(unavailable,current)
})
test('only intended remote social/live mutations gated; reads, declines, local launch unaffected',()=>{
 for(const t of ['add','accept'])assert.equal(remoteFeatureForSocialAction(t),'friendRequests')
 for(const t of ['share','sync_pack'])assert.equal(remoteFeatureForSocialAction(t),'legacyShares')
 for(const t of ['login','auth_token','presence','decline','remove','inbox_clear','sync_clear','launch_instance'])assert.equal(remoteFeatureForSocialAction(t),null)
 assert.equal(remoteFeatureForLiveAction('live_create'),'packCreation')
 assert.equal(remoteFeatureForLiveAction('live_join'),'packJoin')
 assert.equal(remoteFeatureForLiveAction('live_role'),'packWrites')
 assert.equal(remoteFeatureForLiveAction('live_rollback'),'packWrites')
 for(const t of ['live_status','live_history','apply_live_pack','launch_instance'])assert.equal(remoteFeatureForLiveAction(t),null)
})
