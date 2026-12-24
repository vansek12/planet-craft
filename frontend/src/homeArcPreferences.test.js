import test from 'node:test'
import assert from 'node:assert/strict'
import {HOME_ARC_DEFAULTS,HOME_ARC_ACTIONS,HOME_ARC_LIMITS,normalizeHomeArc,normalizeHomeLayout,homeArcActionOrder} from './homeLayout.js'
import {validPersonalPreference} from './personalization.js'
import {normalizeSettings,visualPreferences,readVisualPreferences,normalizedAppearanceProfiles,appearanceCategoryPatch} from './preferences.js'
import {groupResetPatch} from './settingsGrouping.js'
import {searchSettings} from './controlSchema.js'
const base={theme:'dark',motion:'system',uiScale:100,accentColor:'#3975dc',glassMatte:12,glassReduceTransparency:false}
test('legacy settings receive Arc default but keep classic footer order/visibility and account data',()=>{
 const s=normalizeSettings(base,{homeFooterOrder:['actions','tasks','friends'],homeHiddenFooter:['tasks'],pcToken:'fixture only'})
 for(const [k,v] of Object.entries(HOME_ARC_DEFAULTS))assert.deepEqual(s[k],v,k)
 assert.deepEqual(s.homeFooterOrder,['actions','tasks','friends']);assert.deepEqual(s.homeHiddenFooter,['tasks']);assert.equal(s.pcToken,'fixture only')
})
test('validated bounded preferences normalize persisted damage; strict imports reject it',()=>{
 const malformed={homeActionMenuMode:'anything',homeArcOrder:['settings','settings','../../bad','friends'],homeArcHidden:['primary','primary','no'],homeArcRadius:1,homeArcButtonSize:99,homeArcGap:'8',homeArcOpacity:19,homeArcLabels:false}
 const n=normalizeHomeArc(malformed)
 assert.equal(n.homeActionMenuMode,'arc');assert.deepEqual(n.homeArcOrder,['settings','friends',...HOME_ARC_ACTIONS.filter(x=>!['settings','friends'].includes(x))]);assert.deepEqual(n.homeArcHidden,['primary'])
 assert.equal(n.homeArcRadius,100);assert.equal(n.homeArcButtonSize,48);assert.equal(n.homeArcGap,8);assert.equal(n.homeArcOpacity,35);assert.equal(n.homeArcLabels,'hover')
 const visual=visualPreferences(base)
 for(const [k,v] of Object.entries(malformed))assert.throws(()=>readVisualPreferences(JSON.stringify({...visual,[k]:v})),k)
 for(const [k,[lo,hi]] of Object.entries(HOME_ARC_LIMITS)){assert.ok(validPersonalPreference(k,lo));assert.ok(validPersonalPreference(k,hi));assert.ok(!validPersonalPreference(k,hi+.1));assert.ok(!validPersonalPreference(k,String(lo)))}
})
test('Arc order points to actual context descriptors and respects existing footer hides',()=>{
 const settings=normalizeHomeLayout({homeArcOrder:['settings','primary','friends','operations'],homeArcHidden:['primary'],homeHiddenFooter:['tasks']})
 const live=[{key:'primary',run:'existing'},{key:'operations'},{key:'settings'},{key:'friends'},{key:'not-a-command'}]
 const ordered=homeArcActionOrder(settings,live)
 assert.deepEqual(ordered,[live[2],live[3]]);assert.equal(ordered[0],live[2]);assert.equal(live.length,5)
 assert.deepEqual(homeArcActionOrder({...settings,homeArcHidden:HOME_ARC_ACTIONS},live),[])
})
test('export/import/profile snapshot/restoration and Home group reset include every real Arc field',()=>{
 const candidate=normalizeHomeArc({homeActionMenuMode:'classic',homeArcOrder:[...HOME_ARC_ACTIONS].reverse(),homeArcHidden:['fav','size'],homeArcRadius:177,homeArcButtonSize:42,homeArcGap:12,homeArcOpacity:65,homeArcLabels:'always'})
 const visual=visualPreferences({...base,...candidate,pcToken:'never-export-secret'})
 assert.doesNotMatch(JSON.stringify(visual),/never-export-secret/)
 assert.deepEqual(readVisualPreferences(JSON.stringify(visual)),visual)
 const saved=normalizedAppearanceProfiles([{id:'fixture',name:'Arc preferences',values:visual}])
 assert.equal(saved.length,1);for(const [k,v] of Object.entries(candidate))assert.deepEqual(saved[0].values[k],v,k)
 const legacy={...visual};for(const k of Object.keys(candidate))delete legacy[k]
 const restored=readVisualPreferences(JSON.stringify(legacy));for(const [k,v] of Object.entries(HOME_ARC_DEFAULTS))assert.deepEqual(restored[k],v,k)
 const group=groupResetPatch(Object.keys(HOME_ARC_DEFAULTS),base),all=appearanceCategoryPatch('home',base)
 assert.deepEqual(group,HOME_ARC_DEFAULTS);for(const [k,v] of Object.entries(HOME_ARC_DEFAULTS))assert.deepEqual(all[k],v,k)
 for(const query of ['радиус раскрытия','opening radius','arc action menu','видимость действий','action button opacity','подписи действий'])assert.ok(searchSettings(query,base).some(r=>r.tab==='home'),query)
})

test('current legacy defaults migrate once; custom values and imported profiles remain explicit',()=>{
 const upgraded=normalizeSettings(base,{homeArcButtonSize:38,homeArcRadius:132});assert.equal(upgraded.homeArcLayoutRevision,2);assert.equal(upgraded.homeArcButtonSize,46);assert.equal(upgraded.homeArcRadius,156)
 const custom=normalizeSettings(base,{homeArcButtonSize:42,homeArcRadius:173});assert.equal(custom.homeArcButtonSize,42);assert.equal(custom.homeArcRadius,173)
 const changed=normalizeSettings(base,{...upgraded,homeArcButtonSize:38,homeArcRadius:132});assert.equal(changed.homeArcButtonSize,38);assert.equal(changed.homeArcRadius,132)
 const ex=visualPreferences({...base,...changed});assert.ok(!Object.hasOwn(ex,'homeArcLayoutRevision'));assert.equal(readVisualPreferences(JSON.stringify(ex)).homeArcButtonSize,38)
 const saved=normalizedAppearanceProfiles([{id:'old',name:'Old intentional appearance',values:ex}]);assert.equal(saved[0].values.homeArcRadius,132);assert.equal(saved[0].values.homeArcButtonSize,38)
})
