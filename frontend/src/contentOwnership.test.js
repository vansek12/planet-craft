import test from 'node:test'
import assert from 'node:assert/strict'
import {contentMutationKey,contentViewMatches,catalogSlugForFile,removeCatalogFile} from './contentOwnership.js'
test('late content response cannot update another build, kind or tab',()=>{
 assert.equal(contentViewMatches('b','mods','content','a','mods'),false);
 assert.equal(contentViewMatches('a','resourcepacks','content','a','mods'),false);
 assert.equal(contentViewMatches('a','mods','options','a','mods'),false);
 assert.equal(contentViewMatches('a','mods','content','a','mods'),true);
 assert.equal(contentMutationKey('a','mods','My.jar.disabled'),contentMutationKey('a','mods','my.jar'));
 assert.notEqual(contentMutationKey('a','mods','my.jar'),contentMutationKey('b','mods','my.jar'));
});
test('removing a file affects only metadata for its captured content folder',()=>{
 const inst={id:'a',installedFiles:{mod:'same.zip',resource:'same.zip',other:'other.jar'},installedTypes:{mod:'mod',resource:'resourcepack',other:'mod'}};
 const folder=(type,i)=>'instances/'+i.id+'/'+({mod:'mods',resourcepack:'resourcepacks'}[type]);
 const out=removeCatalogFile(inst,'resourcepacks','same.zip.disabled',folder);
 assert.deepEqual(out.files,{mod:'same.zip',other:'other.jar'});assert.deepEqual(out.types,{mod:'mod',other:'mod'});assert.equal(inst.installedFiles.resource,'same.zip');
});

test('same filename in another content folder cannot open the wrong project',()=>{
 const inst={id:'a',installedFiles:{mod:'same.zip',pack:'same.zip'},installedTypes:{mod:'mod',pack:'resourcepack'}};
 const folder=(type,i)=>'instances/'+i.id+'/'+({mod:'mods',resourcepack:'resourcepacks'}[type]);
 assert.equal(catalogSlugForFile(inst,'resourcepacks','same.zip.disabled',folder),'pack');
 assert.equal(catalogSlugForFile(inst,'mods','same.zip',folder),'mod');
 assert.equal(catalogSlugForFile(inst,'shaderpacks','same.zip',folder),'');
});
