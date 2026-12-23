const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const service=require('./live-packs');

test('pack metadata does not conflate invalid ID, absent manifest, forbidden member and corruption',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pc-live-audit-'));
  t.after(async()=>{assert.equal(path.dirname(path.resolve(dir)),path.resolve(os.tmpdir()));assert.match(path.basename(dir),/^pc-live-audit-/);await fs.rm(dir,{recursive:true,force:true});});
  const m=service({directory:dir,authenticate:h=>h==='fixture-owner'?'owner':h==='fixture-outsider'?'outsider':null,deliver:()=>{}});
  const pack=m.command('owner',{t:'live_create',name:'test pack',loader:'fabric',version:'1.21.4'});
  const missing='b'.repeat(32);
  assert.throws(()=>m.command('owner',{t:'live_status',id:'invalid'}),/LIVE_INVALID_ID/);
  assert.throws(()=>m.command('owner',{t:'live_status',id:missing}),/LIVE_PACK_MISSING/);
  assert.throws(()=>m.command('outsider',{t:'live_status',id:pack.id}),/LIVE_FORBIDDEN/);
  const manifest=path.join(dir,pack.id,'pack.json');
  const data=JSON.parse(await fs.readFile(manifest,'utf8'));
  data.revision=1;await fs.writeFile(manifest,JSON.stringify(data));
  assert.equal(m.command('owner',{t:'live_status',id:pack.id}).snapshotAvailable,false);
  assert.throws(()=>m.command('outsider',{t:'live_join',id:pack.id,invite:pack.invite}),/LIVE_SNAPSHOT_MISSING/);
  assert.throws(()=>m.command('outsider',{t:'live_status',id:pack.id}),/LIVE_FORBIDDEN/);
  async function http(id,auth,revision){
    let status=0;
    await m.http({method:'GET',headers:{authorization:auth,'x-pack-revision':String(revision)}},{writeHead:v=>{status=v},end(){}},id);
    return status;
  }
  assert.equal(await http(pack.id,null,1),401);
  assert.equal(await http(pack.id,'fixture-outsider',1),403);
  assert.equal(await http(missing,'fixture-owner',1),403);
  assert.equal(await http(pack.id,'fixture-owner',2),409);
  assert.equal(await http(pack.id,'fixture-owner',1),404);
  await fs.writeFile(manifest,'{incomplete fixture');
  assert.throws(()=>m.command('owner',{t:'live_status',id:pack.id}),/LIVE_SERVER_ERROR/);
});
