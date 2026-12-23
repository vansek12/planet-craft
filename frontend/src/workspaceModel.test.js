import test from 'node:test';
import assert from 'node:assert/strict';
import { sortInstances, releaseMatches, filterLibraryInstances, libraryVersions, contentDisplayName, catalogMetadataPatch, catalogMetadataKey } from './workspaceModel.js';
test('list sorting uses real timestamps and leaves source order intact', () => {
  const list = [{ name: 'Pack 10', created: 8 }, { name: 'Pack 2', created: 3, lastPlayed: 23 }];
  assert.equal(sortInstances(list, 'name', 'en')[0].name, 'Pack 2');
  assert.equal(sortInstances(list, 'recent')[0].name, 'Pack 2');
  assert.equal(sortInstances(list, 'created')[0].name, 'Pack 10');
  assert.equal(list[0].name, 'Pack 10');
});
test('release preview respects selected game version and loader', () => {
  const ver = { game_versions: ['1.20.1'], loaders: ['fabric'] };
  const t = { version: '1.20.1', loader: 'quilt' };
  assert.equal(releaseMatches(ver, t, 'mod'), true);
  assert.equal(releaseMatches(ver, { ...t, loader: 'forge' }, 'mod'), false);
  assert.equal(releaseMatches(ver, { ...t, version: '1.19' }, 'mod'), false);
  assert.equal(releaseMatches(ver, t, 'resourcepack'), true);
  assert.equal(releaseMatches(ver, { ...t, version: '1.19' }, 'resourcepack'), false);
  assert.equal(releaseMatches({ ...ver, loaders:['forge'] }, { ...t, loader:'forgeoptifine' }, 'mod'), true);
  assert.equal(releaseMatches(ver, null, 'mod'), true);
});
test('library sort includes actual versions/loaders and handles absent and ISO timestamps',()=>{
 const list=[{name:'Old',version:'1.9',loader:'forge',lastPlayed:'2023-01-01T10:00:00Z'},{name:'New',version:'1.21.4',loader:'fabric',lastPlayed:'2026-01-01T00:00:00Z'},{name:'Pending',version:'...',loader:'fabric'},{name:'Modern',version:'26.3',loader:'neoforge',lastPlayed:0}];
 assert.deepEqual(sortInstances(list,'version','en').map(x=>x.name),['Modern','New','Old','Pending']);
 assert.deepEqual(sortInstances(list,'loader','en').map(x=>x.name),['New','Pending','Old','Modern']);
 assert.equal(sortInstances(list,'recent','en')[0].name,'New');
 assert.deepEqual(libraryVersions([...list,{name:'Hidden',version:'other',hidden:true}],'en'),['26.3','1.21.4','1.9']);
 assert.equal(list[0].name,'Old');
});
test('library matches multiple actual fields and preserves hidden/filter boundaries',()=>{
 const list=[{name:'New Pack',version:'26.3',loader:'fabric'},{name:'Other',version:'26.3',loader:'forge'},{name:'Hidden',version:'26.3',loader:'fabric',hidden:true}];
 assert.equal(filterLibraryInstances(list,{query:'Fabric 26.3',lang:'en'})[0]?.name,'New Pack');
 assert.deepEqual(filterLibraryInstances(list,{query:'26.3',loader:'forge'}).map(x=>x.name),['Other']);
 assert.deepEqual(filterLibraryInstances(list,{version:'1.21'}),[]);
 assert.deepEqual(filterLibraryInstances(list,{query:'New',loader:'forge'}),[]);
});
test('content names use supplied real metadata, otherwise only normalize actual identifiers',()=>{
 assert.equal(contentDisplayName('Particle Rain','particle-rain','particlerain-4.0.jar'),'Particle Rain');
 assert.equal(contentDisplayName('','mc2-interactive-foliage','mc2_interactivefoliage.jar'),'Mc2 interactive foliage');
 assert.equal(contentDisplayName('','','Local_Mod-1.0.jar.disabled'),'Local Mod 1.0');
 assert.equal(contentDisplayName('','aB12cdEF','actual.jar'),'aB12cdEF');
});

test('catalog title metadata is bound to the exact public requested project ID/slug',()=>{
 const patch=catalogMetadataPatch(['project-slug','absent'],[
  {slug:'project-slug',id:'ab123cd4',title:'Real Project',icon_url:'https://example.test/icon.png'},
  {slug:'other',title:'Unexpected result',icon_url:'http://example.test/x'}]);
 assert.equal(patch.get('project-slug').title,'Real Project');
 assert.equal(patch.get('ab123cd4').title,'Real Project');
 assert.equal(patch.get('absent').title,'');
 assert.equal(patch.has('other'),false);
 assert.equal(catalogMetadataKey('__proto__'),'');
 assert.equal(catalogMetadataKey('local.jar/secret'),'');
 assert.equal(catalogMetadataPatch(['ab123cd4'],null).size,0);
});
