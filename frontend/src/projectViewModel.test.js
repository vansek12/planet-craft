import test from 'node:test';
import assert from 'node:assert/strict';
import {compatibleProjectVersions,projectDependencyReferences,projectHasInstall} from './projectViewModel.js';
test('project and catalogue agree on loader and Minecraft support; explicit all versions retained',()=>{
 const versions=[{id:'forge',game_versions:['1.21'],loaders:['forge']},{id:'fabric',game_versions:['1.21'],loaders:['fabric']},{id:'resource',game_versions:['1.21'],loaders:['minecraft']},{id:'old',game_versions:['1.20'],loaders:['forge']}];
 const target={version:'1.21',loader:'forgeoptifine'};
 assert.deepEqual(compatibleProjectVersions(versions,target,'mod').map(x=>x.id),['forge']);
 assert.deepEqual(compatibleProjectVersions(versions,{...target,loader:'quilt'},'mod').map(x=>x.id),['fabric']);
 assert.deepEqual(compatibleProjectVersions(versions,{...target,loader:'vanilla'},'mod'),[]);
 assert.deepEqual(compatibleProjectVersions(versions,target,'resourcepack').map(x=>x.id),['forge','fabric','resource']);
 assert.equal(compatibleProjectVersions(versions,target,'mod',false),versions);
 assert.equal(compatibleProjectVersions(versions,target,'modpack'),versions);
});
test('dependencies with version-only/file reference are not presented as empty, limit disclosed',()=>{
 const d=projectDependencyReferences({dependencies:[{project_id:'abc',dependency_type:'required'},{version_id:'x',dependency_type:'incompatible'},{file_name:'file.jar',dependency_type:'optional'},null]},2);
 assert.equal(d.total,3);assert.equal(d.entries.length,2);assert.equal(d.entries[0].projectId,'abc');assert.equal(d.entries[1].projectId,null);assert.equal(d.entries[1].label,'x');
});
test('install lock includes project slug and all exact version keys',()=>{
 const versions=[{id:'version-a'},{id:'version-b'}];
 assert.equal(projectHasInstall(['version-b'],'mod-a',versions),true);
 assert.equal(projectHasInstall(['mod-a'],'mod-a',versions),true);
 assert.equal(projectHasInstall(['different'],'mod-a',versions),false);
});
