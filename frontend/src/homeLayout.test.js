import test from 'node:test'
import assert from 'node:assert/strict'
import {normalizeHomeLayout,homeCommandIds,homeVisible,moveHomeItem,insertHomeItem,HOME_LAYOUT_DEFAULTS} from './homeLayout.js'
import {launcherHome} from './launcherHome.js'
const builds=[{id:'a',lastPlayed:120},{id:'b',lastPlayed:100,favorite:true},{id:'c',created:50},{id:'d',lastPlayed:80,hidden:true}]
test('old settings preserve the original continue/recent/quick/footer composition',()=>{
 const h=launcherHome(builds)
 assert.deepEqual(h.sections,['resume','recent','quick'])
 assert.equal(h.resume.id,'a');assert.deepEqual(h.others.map(b=>b.id),['b'])
 assert.deepEqual(homeVisible(h.layout.homeQuickOrder,h.layout.homeHiddenQuick),['library','catalog','create','settings'])
 assert.deepEqual(homeVisible(h.layout.homeFooterOrder,h.layout.homeHiddenFooter),['friends','tasks','actions'])
})
test('pins/favorites share unique actual build IDs, without mutating favorite state',()=>{
 const h=launcherHome(builds,{homeHiddenSections:[],homePinnedBuilds:['b','c','missing','d','a','c'],homeRecentCount:8})
 assert.equal(h.resume.id,'a');assert.deepEqual(h.favorites.map(b=>b.id),['b','c']);assert.deepEqual(h.others,[])
 assert.equal(builds[2].favorite,undefined)
 const hiddenResume=launcherHome(builds,{homeHiddenSections:['resume','favorites']})
 assert.equal(hiddenResume.resume,null);assert.deepEqual(hiddenResume.others.map(b=>b.id),['a','b'])
})
test('stable permutations, corrupt state repair, valid pins, ordering and hide lists',()=>{
 const s=normalizeHomeLayout({homeSectionOrder:['quick','quick','invalid','resume'],homeFooterOrder:['actions','tasks'],homeHiddenQuick:['library','not-a-command','library'],homePinnedBuilds:['abc','../private','a'.repeat(65),'abc'],homePinnedCommands:['check-update','server:bad','settings','settings'],homeRecentCount:99,startScreen:'bogus'})
 assert.deepEqual(s.homeSectionOrder,['quick','resume','recent','favorites'])
 assert.deepEqual(s.homeFooterOrder,['actions','tasks','friends'])
 assert.deepEqual(s.homeHiddenQuick,['library'])
 assert.deepEqual(s.homePinnedBuilds,['abc']);assert.deepEqual(s.homePinnedCommands,['check-update','settings']);assert.equal(s.homeRecentCount,8);assert.equal(s.startScreen,'home')
 const ids=homeCommandIds(s,['library','catalog','create','settings','check-update'].map(id=>({id})))
 assert.deepEqual(ids.pinned,['check-update','settings']);assert.deepEqual(ids.quick,['catalog','create'])
 assert.deepEqual(moveHomeItem(['a','b','c'],'c',0),['c','a','b']);assert.deepEqual(moveHomeItem(['a','b','c'],'b',2),['a','c','b'])
 assert.equal(HOME_LAYOUT_DEFAULTS.startScreen,'home')
})

test('drop edge resolves exact insertion after removing source; shortcuts default and explicit false survive',()=>{
 const list=['a','b','c','d']
 assert.deepEqual(insertHomeItem(list,'d','b',false),['a','d','b','c'])
 assert.deepEqual(insertHomeItem(list,'a','c',true),['b','c','a','d'])
 assert.deepEqual(insertHomeItem(list,'b','c',false),list)
 assert.deepEqual(insertHomeItem(list,'c','b',true),list)
 assert.deepEqual(insertHomeItem(list,'a','a',false),list)
 assert.equal(normalizeHomeLayout({}).homeShowShortcuts,true)
 assert.equal(normalizeHomeLayout({homeShowShortcuts:false}).homeShowShortcuts,false)
 assert.equal(normalizeHomeLayout({homeShowShortcuts:'false'}).homeShowShortcuts,true)
})
