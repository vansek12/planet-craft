import test from 'node:test'
import assert from 'node:assert/strict'
import {contentMutationKey,contentViewMatches,catalogSlugForFile,catalogSlugIndex,normalizedContentFilename,removeCatalogFile} from './contentOwnership.js'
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

test('indexed content metadata exactly matches original owner/kind/case/duplicate lookups',()=>{
 const inst={id:'fixture',installedFiles:{foreign:'same.jar',first:'Same.JAR.disabled',alias:'same.jar',pack:'resource.zip',missing:''},installedTypes:{foreign:'resourcepack',first:'mod',alias:'mod',pack:'resourcepack'}};
 const folder=(type,i)=>'instances/'+i.id+'/'+({mod:'mods',resourcepack:'resourcepacks'}[type]);
 for(const kind of ['mods','resourcepacks','shaderpacks']){
  const index=catalogSlugIndex(inst,kind,folder);
  for(const name of ['same.jar','SAME.JAR.disabled','resource.zip','absent.jar','']){
   assert.equal(index.get(normalizedContentFilename(name))||'',catalogSlugForFile(inst,kind,name,folder));
  }
 }
 assert.equal(catalogSlugIndex(inst,'mods',folder).get('same.jar'),'first');
 let calls=0;
 const index=catalogSlugIndex({id:'other',installedFiles:Object.fromEntries(Array.from({length:600},(_,i)=>['id'+i,'mod'+i+'.jar']))},'mods',(type,i)=>{calls++;return folder(type,i)});
 assert.equal(index.size,600);
 assert.equal(calls,1); // folder/type lookup independent of list length
});
