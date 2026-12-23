import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveContentFolder} from './resolveContentFolder.js';
const kinds=[{id:'mods',type:'mod'},{id:'resourcepacks',type:'resourcepack'},{id:'shaderpacks',type:'shader'}];
test('a scanned file opens its actual folder, or reports ambiguity/missing/read failure without guessing',async()=>{
 const row={file:'pack.zip'},files={mods:[],resourcepacks:[],shaderpacks:[{file_name:'pack.zip.disabled'}]};
 const read=folder=>Promise.resolve(files[folder]);
 assert.deepEqual(await resolveContentFolder(row,kinds,read),{status:'found',folder:'shaderpacks',file:'pack.zip.disabled'});
 files.resourcepacks.push({file_name:'PACK.ZIP'});assert.equal((await resolveContentFolder(row,kinds,read)).status,'ambiguous');
 files.shaderpacks=[];assert.equal((await resolveContentFolder(row,kinds,id=>id==='mods'?Promise.reject(Error('offline')):read(id))).status,'unavailable');
 files.resourcepacks=[];assert.equal((await resolveContentFolder(row,kinds,read)).status,'missing');
 assert.equal((await resolveContentFolder({...row,type:'resourcepack'},kinds,()=>assert.fail('indexed content needs no folder scan'))).folder,'resourcepacks');
});
