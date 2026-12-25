// Сервер друзей для Planet Craft (Render / VPS): онлайн-статус, мини-профили, заявки и обмен/синхронизация сборок (без чата).
// Запуск: npm install && npm start   (порт: process.env.PORT, по умолчанию 8787)
const http = require('http');
const { WebSocketServer } = require('ws');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const {hashPassword,verifyPassword,createCredentialGate,createSocketGate,SIGN_IN_TIMEOUT_MS}=require('./social-access-guard');
const credentialGate=createCredentialGate(),socketGate=createSocketGate();
const admin=require('./admin-state');
const adminHttp=require('./admin');
const adminRuntime=require('./admin-runtime');
const telemetry=require('./admin-telemetry');
const websiteViewsModule=require('./website-views');
const supportCore=require('./support-core');
const supportTelegram=require('./support-telegram');
const diagnostics=adminRuntime.makeDiagnostics();

const PORT = process.env.PORT === '0' ? 0 : Number(process.env.PORT) || 8787;
const FILE = process.env.DATA_FILE ? path.resolve(process.env.DATA_FILE) : path.join(__dirname, 'data.json');
const GIST_ID = (process.env.GIST_ID || '').trim();
const GITHUB_TOKEN = (process.env.GITHUB_TOKEN || '').trim();
const UPSTASH_URL = (process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
const UPSTASH_TOKEN = (process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
const NAME_RE = /^[\w\-]{2,24}(?:#\d{4})?$/;
const LOGIN_RE = /^[a-zA-Z0-9_.\-]{3,24}$/;

const emptyDb=()=>({schema:2,users:{},friends:{},pending:{},inbox:{},syncs:{}});
let db=emptyDb();
let socialStorageHealthy=true;
const isBlocked=(snapshot,user)=>admin.moderation(snapshot,'social',user);
const socialFlag=(snapshot,k)=>admin.flag(snapshot,'social',k);
function loadSnapshot(value) {
  if (value?.schema !== 2 || !value.users || typeof value.users !== 'object') throw new Error('Unsupported friends database');
  // A sparse remote snapshot must not inherit stale local contacts or inbox.
  const next = { ...emptyDb(), ...value };
  for (const field of ['users', 'friends', 'pending', 'inbox', 'syncs']) {
    if (!next[field] || typeof next[field] !== 'object' || Array.isArray(next[field])) throw new Error('Invalid database field ' + field);
    for(const entry of Object.values(next[field])){
      if(field==='users'?(!entry||typeof entry!=='object'||Array.isArray(entry)):!Array.isArray(entry))throw Error('Invalid database field '+field);
      if(['friends','pending'].includes(field)&&entry.some(v=>typeof v!=='string'))throw Error('Invalid database field '+field);
      if(['inbox','syncs'].includes(field)&&entry.some(v=>!v||typeof v!=='object'||Array.isArray(v)))throw Error('Invalid database field '+field);
    }
    next[field] = Object.assign(Object.create(null), next[field]);
  }
  admin.validateAdmin(next,'social');
  db = next;
}
try {
  loadSnapshot(JSON.parse(fs.readFileSync(FILE, 'utf8')));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  loadSnapshot(db);
}
async function requestRemote(url, options) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  return response;
}

// Compare the previous bytes atomically so an older instance cannot overwrite a
// newer login during a rolling deploy. The digest is a version marker only.
const revision = payload => crypto.createHash('sha1').update(payload).digest('hex');
let remoteRevision;
const saveSnapshot = [
  "local old = redis.call('GET', KEYS[1])",
  "if not old then return -1 end",
  "if old == ARGV[2] then return 2 end",
  "if redis.sha1hex(old) ~= ARGV[1] then return 0 end",
  "redis.call('SET', KEYS[1], ARGV[2])",
  "return 1",
].join('\n');

async function loadRemoteDb() {
  if (Boolean(UPSTASH_URL) !== Boolean(UPSTASH_TOKEN)) throw new Error('Incomplete storage configuration');
  if (process.env.RENDER === 'true' && !remoteConfigured) throw new Error('Persistent database required');
  if (UPSTASH_URL && UPSTASH_TOKEN) {
    const r = await requestRemote(`${UPSTASH_URL}/get/planet_craft_db`, {
      headers: { Authorization: `Bearer ${UPSTASH_TOKEN}` },
    });
    const j = await r.json();
    if (j?.error || typeof j?.result !== 'string') throw new Error('Missing remote snapshot');
    loadSnapshot(JSON.parse(j.result));
    remoteRevision = revision(j.result);
  } else if (GIST_ID && GITHUB_TOKEN) {
    const r = await requestRemote(`https://api.github.com/gists/${GIST_ID}`, {
      headers: { Authorization: `Bearer ${GITHUB_TOKEN}`, 'User-Agent': 'planet-craft-server' },
    });
    const j = await r.json();
    if (!j?.files) throw new Error('Invalid remote snapshot');
    const file = j.files['data.json'];
    if (file && (file.truncated || typeof file.content !== 'string')) throw new Error('Incomplete remote snapshot');
    const content = file?.content;
    if (typeof content === 'string') {
      const parsed = JSON.parse(content);
      loadSnapshot(parsed);
    }
  }
}

async function saveRemoteDb(payload) {
  try {
    if (UPSTASH_URL && UPSTASH_TOKEN) {
      const response = await requestRemote(UPSTASH_URL, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + UPSTASH_TOKEN, 'Content-Type': 'application/json' },
        body: JSON.stringify(['EVAL', saveSnapshot, '1', 'planet_craft_db', remoteRevision, payload]),
      });
      const result = await response.json();
      if (![1,2].includes(result?.result)) {
        console.error('Snapshot write refused: check storage and concurrent deployments');
        return false;
      }
      remoteRevision = revision(payload);
    } else if (GIST_ID && GITHUB_TOKEN) {
      await requestRemote(`https://api.github.com/gists/${GIST_ID}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${GITHUB_TOKEN}`,
          'User-Agent': 'planet-craft-server',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ files: { 'data.json': { content: payload } } }),
      });
    }
    return true;
  }catch(e){
    // A reply may be lost after a successful CAS. Confirm only the exact
    // requested bytes; do not overwrite or adopt an unrelated remote state.
    if(UPSTASH_URL&&UPSTASH_TOKEN)try{
      const answer=await requestRemote(UPSTASH_URL+'/get/planet_craft_db',{headers:{Authorization:'Bearer '+UPSTASH_TOKEN}});
      const value=await answer.json();
      if(value?.result===payload){remoteRevision=revision(payload);return true}
    }catch{}
    console.error('Remote DB save error:',e.name);return false;
  }
}

let saveTimer = null;
const remoteConfigured = !!((UPSTASH_URL && UPSTASH_TOKEN) || (GIST_ID && GITHUB_TOKEN));
let writes = Promise.resolve();
const pendingLogins = new Set();
async function saveLocal(payload) {
  const tmp = FILE + '.' + crypto.randomUUID() + '.tmp';
  try {
    await fs.promises.writeFile(tmp, payload, { flag: 'wx', mode: 0o600 });
    await fs.promises.rename(tmp, FILE);
    return true;
  } catch (error) {
    await fs.promises.unlink(tmp).catch(() => {});
    console.error('Local DB save error:', error.code);
    return false;
  }
}
// All enduring mutations commit a private candidate on the single write
// queue. A failed CAS or local write leaves the last acknowledged state intact.
class SocialReject extends Error {}
let queuedWrites=0;
function copyDb(){
  const next=structuredClone(db);
  for(const field of ['users','friends','pending','inbox','syncs'])next[field]=Object.assign(Object.create(null),next[field]);
  return next;
}
function commitDb(mutate){
  if(queuedWrites>=32)return Promise.resolve({ok:false,error:'Сервер занят. Повторите позже.'});
  queuedWrites++;
  const task=writes.then(async()=>{
    const next=copyDb(),changed=mutate(next);
    if(changed===false)return {ok:true};
    const payload=JSON.stringify(next);
    if(remoteConfigured&&!await saveRemoteDb(payload)){socialStorageHealthy=false;diagnostics.record('error','storage','SOCIAL_CAS_FAILED');return {ok:false}}
    const local=await saveLocal(payload);
    if(!remoteConfigured&&!local){socialStorageHealthy=false;diagnostics.record('error','storage','SOCIAL_LOCAL_WRITE_FAILED');return {ok:false}}
    socialStorageHealthy=true;db=next;return {ok:true};
  }).catch(e=>({ok:false,error:e instanceof SocialReject?e.message:undefined,adminError:e instanceof admin.AdminError?e:undefined})).finally(()=>queuedWrites--);
  writes=task.then(()=>{},()=>{});
  return task;
}
async function flush(login,candidate,registering,previousHandle) {
  return (await commitDb(next=>{
    if(isBlocked(next,login)||(registering&&!socialFlag(next,'socialRegistrations')))throw new SocialReject('FEATURE_DISABLED');
    const saved=next.users[login];
    if(registering ? Boolean(saved?.pwHash||saved?.h) : (!saved || saved.pwHash!==candidate.pwHash || saved.h!==previousHandle))throw new SocialReject('SOCIAL_AUTH_CHANGED');
    // Do not copy a stale full profile across an asynchronous password check.
    next.users[login]=registering?candidate:{...saved,...candidate};
  })).ok;
}
// Presence remains in the online map. Batch only profile/last-seen patches,
// never friend acceptance, share/inbox changes or a credential commit.
const pendingProfiles=new Map();
let socialWriteWarning=false;
function queueProfile(user,patch){
  const hash=db.users[user]?.h;if(!hash||isBlocked(db,user))return;
  const old=pendingProfiles.get(user);
  pendingProfiles.set(user,{hash,patch:{...(old?.hash===hash?old.patch:{}),...patch}});
  if(!saveTimer)saveTimer=setTimeout(flushProfiles,400);
}
async function flushProfiles(){
  saveTimer=null;
  const updates=[...pendingProfiles];pendingProfiles.clear();
  const result=await commitDb(next=>{
    let changed=false;
    for(const [user,item] of updates){
      const target=next.users[user];if(target?.h!==item.hash||isBlocked(next,user))continue;
      const patch={...item.patch};
      if(Number.isFinite(patch.lastSeen))patch.lastSeen=Math.max(target.lastSeen||0,patch.lastSeen);
      Object.assign(target,patch);changed=true;
    }
    return changed;
  });
  if(result.ok){
    socialWriteWarning=false;
    for(const [user] of updates)pushFriendsOf(user);
  }else if(!socialWriteWarning){
    socialWriteWarning=true;
    for(const client of online.values())if(client.ws.readyState===1)try{client.ws.send(JSON.stringify({t:'error',msg:'Сервер не подтвердил сохранение профиля. Повторите после восстановления связи.'}))}catch{}
  }
}

const cleanAvatar = (v) => {
  if (typeof v !== 'string') return '';
  if (/^https?:\/\//i.test(v)) return v.slice(0, 256);
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(v)) return v.slice(0, 16384);
  return '';
};
const key = (n) => String(n || '').trim().toLowerCase();
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const online = new Map(); // key -> { ws, name, playing }

const list = (o, k) => (o[k] ||= []);
const areFriends=(a,b,snapshot=db)=>(snapshot.friends[a]||[]).includes(b);
const addUniqueFriend=(a,b,snapshot)=>{
  if(!a||!b||a===b)return;
  if(!list(snapshot.friends,a).includes(b))list(snapshot.friends,a).push(b);
  if(!list(snapshot.friends,b).includes(a))list(snapshot.friends,b).push(a);
};

function stateFor(k) {
  const seen = new Set();
  const uniqueFriends = [];
  for (const f of list(db.friends, k)) {
    const fk = key(f);
    if (!fk || fk === k || seen.has(fk)) continue;
    seen.add(fk);
    uniqueFriends.push(fk);
  }
  return {
    t: 'state',
    onlineCount: online.size,
    friends: uniqueFriends.map((f) => {
      const u = db.users[f] || {};
      const on = online.get(f);
      return {
        name: u.name || f,
        login: u.login || u.name || f,
        nick: u.nick || (u.name || f).split('#')[0],
        online: Boolean(on),
        playing: on?.sharePlaying === false ? null : on?.playing || null,
        avatar: u.avatar || '',
        accountType: u.accountType || 'offline',
        bio: u.bio || '',
        lastSeen: u.lastSeen || null,
      };
    }),
    requests: list(db.pending, k).map((r) => db.users[r]?.name || r),
    inbox: list(db.inbox, k),
    syncs: list(db.syncs ||= {}, k),
  };
}
function push(k) {
  const c = online.get(k);
  if(c&&c.ws.readyState===1)try{c.ws.send(JSON.stringify(stateFor(k)))}catch{}
}
const pushFriendsOf = (k) => list(db.friends, k).forEach(push);
const broadcastStats = () => {
  const msg = JSON.stringify({ t: 'stats', onlineCount: online.size });
  online.forEach(c=>{if(c.ws.readyState===1)try{c.ws.send(msg)}catch{}});
};

const packStorage=require('./live-pack-storage').createStoragePolicy({
  configured:process.env.LIVE_PACKS_DIR,
  fallback:path.join(path.dirname(FILE),'live-packs'),
  render:process.env.RENDER==='true',
});
const blobToken=String(process.env.UPSTASH_BLOB_TOKEN||'').trim();
const publicLiveErrors=new Set(['LIVE_INVALID_ID','LIVE_PACK_MISSING','LIVE_FORBIDDEN','LIVE_CONFLICT','LIVE_SNAPSHOT_MISSING','LIVE_SERVER_ERROR','LIVE_STORAGE_UNAVAILABLE','LIVE_SERVER_LIMIT','LIVE_AUTH_REQUIRED','LIVE_FEATURE_DISABLED',
  'Invalid pack settings','Invalid share code','Shared pack is full','Only the owner can change roles','Invalid pack role','Unknown share command']);
const authenticate=header=>{
  if(typeof header!=='string')return null;
  const match=/^Bearer ([\w.-]{3,24}):([a-f0-9]{48})$/.exec(header);
  if(!match)return null;
  const user=key(match[1]);return !isBlocked(db,user)&&db.users[user]?.h===sha(match[2])?user:null;
};
const deliver=(user,message)=>{
  const client=online.get(user);if(client?.ws.readyState===1)try{client.ws.send(JSON.stringify(message))}catch{}
};
// During Blob initialization/migration failure the old local pack files may
// still be rescued by authorized readers. Never write into a stale fallback.
const localLive=require('./live-packs')({directory:packStorage.directory,
  storageStatus:()=>blobToken?{writable:false}:packStorage.status(),authenticate,deliver});
let blobLive=null,blobActive=false,preparingBlob=null,recheckBlobAt=0;
function blobHealth(){return blobToken?(blobActive?blobLive.status():{writable:false,verified:false,mode:'blob-unavailable'}):packStorage.status()}
async function ensureLegacyMigrated(index){
  let entries;try{entries=await fs.promises.readdir(packStorage.directory,{withFileTypes:true})}
  catch(e){if(e.code==='ENOENT')return;throw e}
  // Do not change the active storage backend if any surviving local manifest
  // has not been explicitly migrated with its entire retained revision set.
  for(const entry of entries){
    if(!entry.isDirectory()||!/^([a-f0-9]{32})$/.test(entry.name))continue;
    const source=JSON.parse(await fs.promises.readFile(path.join(packStorage.directory,entry.name,'pack.json'),'utf8'));
    const target=index.packs[entry.name];
    if(!target||target.owner!==source.owner||target.invite!==source.invite||target.revision<source.revision||
      target.migratedFrom!==crypto.createHash('sha256').update(JSON.stringify(source)).digest('hex'))throw Error('LEGACY_PACK_MIGRATION_REQUIRED');
  }
}
async function liveBackend(){
  if(!blobToken)return localLive;
  if(blobActive)return blobLive;
  if(preparingBlob)return preparingBlob;
  if(Date.now()<recheckBlobAt)return localLive;
  preparingBlob=(async()=>{
    try{
      if(!blobLive){const {Bucket}=require('@upstash/blob');
        const bucket=new Bucket({token:blobToken,cache:'no-store',enableTelemetry:false,retry:false});
        blobLive=require('./live-packs-blob').createBlobLive({bucket,authenticate,deliver,bootstrap:process.env.LIVE_PACKS_BLOB_BOOTSTRAP==='1'});
      }
      const index=await blobLive.prepare();await ensureLegacyMigrated(index);
      blobActive=true;console.log('Shared-pack private durable storage ready');return blobLive;
    }catch{
      recheckBlobAt=Date.now()+15000;
      console.error('Shared-pack durable storage unavailable or legacy migration required; existing local files remain read-only.');
      return localLive;
    }
  })().finally(()=>{preparingBlob=null});
  return preparingBlob;
}
if(!blobToken&&!packStorage.status().writable)
  console.error('Shared-pack storage unavailable: shared-pack changes are blocked until a dedicated persistent mount is verified; available existing data remains readable.');

// Admin reads never initialize an empty Blob store or fall back to ephemeral
// pack metadata; existing legacy clients retain their original fallback rules.
async function adminPackIndex(){
 if(!blobActive||!blobLive)throw admin.unavailable();
 try{return (await blobLive.readIndex()).index}catch{throw admin.unavailable()}
}
async function adminInspectPack(id){
 if(!blobActive||!blobLive)throw admin.unavailable();
 try{return await blobLive.adminInspect(id)}catch(e){if(e instanceof admin.AdminError)throw e;throw admin.unavailable()}
}
async function commitSocialAdmin(action,actor,id,now){
 if(!socialStorageHealthy)throw admin.unavailable();let receipt;
 const result=await commitDb(next=>{
  receipt=admin.applyAction(next,action,actor,id,now);
  if(action.kind==='user.block'){
   // Revoke normal password-backed sessions. Preserve a legacy token-only
   // account's credential so unblocking does not strand that account forever;
   // its HTTP and WS access is still denied throughout the block.
   const user=next.users[action.target];if(user?.pwHash)delete user.h;
  }
 });
 if(!result.ok){if(result.adminError)throw result.adminError;throw new admin.AdminError(503,'ADMIN_WRITE_UNCONFIRMED')}
 if(action.kind==='user.block'){
  const client=online.get(action.target);online.delete(action.target);pendingProfiles.delete(action.target);
  if(client?.ws.readyState===1)try{client.ws.send(JSON.stringify({t:'error',msg:'Аккаунт временно заблокирован на сервере'}));client.ws.close(1008,'Account blocked')}catch{}
  pushFriendsOf(action.target);broadcastStats();
 }
 featureEpoch++;featureCache=null;diagnostics.record('info','admin','ADMIN_SOCIAL_CHANGE_COMMITTED');return receipt;
}
async function commitPackAdmin(action,actor,id,now){
 if(!blobActive||!blobLive)throw admin.unavailable();
 try{const receipt=await blobLive.adminCommit(action,actor,id,now);featureEpoch++;featureCache=null;diagnostics.record('info','admin','ADMIN_PACK_CHANGE_COMMITTED');return receipt}catch(e){if(e instanceof admin.AdminError)throw e;if(e?.message==='LIVE_CONFLICT')throw admin.conflict();throw new admin.AdminError(503,'ADMIN_WRITE_UNCONFIRMED')}
}
let redisCheck=null,redisProbe=null;
async function redisStatus(){
 const now=Date.now();if(redisCheck&&now-redisCheck.checkedAt<30000)return redisCheck;if(redisProbe)return redisProbe;
 redisProbe=(async()=>{
  let status='unavailable',roundTripMs=null;if(UPSTASH_URL&&UPSTASH_TOKEN)try{
   const start=performance.now(),answer=await requestRemote(UPSTASH_URL,{method:'POST',headers:{Authorization:'Bearer '+UPSTASH_TOKEN,'Content-Type':'application/json'},body:JSON.stringify(['PING'])}),json=await answer.json();
   if(json?.result==='PONG'){status='online';roundTripMs=Math.round((performance.now()-start)*10)/10}
  }catch{}
  redisCheck={status,roundTripMs,checkedAt:Date.now()};return redisCheck;
 })().finally(()=>{redisProbe=null});return redisProbe;
}
const privateRedis=websiteViewsModule.redisTransport(UPSTASH_URL,UPSTASH_TOKEN);
const websiteViews=websiteViewsModule.createWebsiteViews({redis:privateRedis});
const supportKeys=adminHttp.parseKeys(process.env.PC_ADMIN_PUBLIC_KEYS);
const supportStore=supportCore.createSupportStore({driver:supportCore.redisDriver(privateRedis),keyActive:id=>['read','moderate','flags'].every(s=>supportKeys.get(id)?.scopes.includes(s))});
const supportBot=supportTelegram.createSupportTelegram({store:supportStore,token:process.env.PC_SUPPORT_BOT_TOKEN,webhookSecret:process.env.PC_SUPPORT_WEBHOOK_SECRET,ownerChatId:process.env.PC_SUPPORT_OWNER_CHAT_ID});
const supportHandlers=supportCore.createSupportAdmin({store:supportStore,bot:supportBot});
const adminServices=adminRuntime.createAdminHandlers({websiteSummary:websiteViews.summary,supportAudit:supportStore.adminAudit,getDb:()=>db,getOnline:()=>online,socialAvailable:()=>socialStorageHealthy,getPackIndex:adminPackIndex,inspectPack:adminInspectPack,commitSocial:commitSocialAdmin,commitPack:commitPackAdmin,redisStatus,healthState:()=>({ready:true,persistent:Boolean(remoteRevision)&&socialStorageHealthy,blob:blobHealth()}),diagnostics});
const adminRouter=adminHttp.createAdminRouter({keyConfig:process.env.PC_ADMIN_PUBLIC_KEYS,handlers:{...adminServices.handlers,...supportHandlers},onError:(code,status)=>diagnostics.record(status>=500?'error':'warn','admin',code,{status})});
// Public clients only need feature flags. Coalesce/cache the private Blob metadata
// lookup, so an unauthenticated GET flood cannot spend one provider read per call.
let featureCache=null,featureRequest=null,featureEpoch=0;
async function publicFeatures(){
 if(!featureCache||Date.now()-featureCache.at>=15000){
  if(!featureRequest){const epoch=featureEpoch;featureRequest=adminServices.featureSnapshot().then(value=>{if(featureEpoch===epoch)featureCache={at:Date.now(),value};return value}).finally(()=>{featureRequest=null});}
  await featureRequest;
 }
 const value=structuredClone(featureCache?.value||{available:false,flags:Object.fromEntries(admin.ALL_FLAGS.map(k=>[k,null])),revisions:{social:null,packs:null}});
 // A known persistent failure invalidates cached booleans immediately.
 if(!socialStorageHealthy){for(const k of admin.SOCIAL_FLAGS)value.flags[k]=null;value.revisions.social=null;}
 if(!blobHealth().verified){for(const k of admin.PACK_FLAGS)value.flags[k]=null;value.revisions.packs=null;}
 value.available=value.revisions.social!==null&&value.revisions.packs!==null;return value;
}
// Fixed-size, process-wide limits do not collect IP addresses or identifiers.
const admitFeatureRead=adminRuntime.createFeatureReadBudget();
let telemetryRequests=[];
async function telemetryHttp(req,res){
 try{
  const now=Date.now();telemetryRequests=telemetryRequests.filter(t=>now-t<60000);if(telemetryRequests.length>=20){adminHttp.sendJson(res,429,{error:'TELEMETRY_RATE_LIMIT'});return}telemetryRequests.push(now);
  if(!socialStorageHealthy){adminHttp.sendJson(res,503,{error:'TELEMETRY_UNAVAILABLE'});return}
  const {body}=await adminHttp.readJson(req,512);
  // Validate independently before entering the write queue; no body or IP is stored.
  try{telemetry.recordTelemetry({},body,now)}catch{adminHttp.sendJson(res,400,{error:'TELEMETRY_INVALID'});return}
  let accepted=false;const result=await commitDb(next=>{accepted=telemetry.recordTelemetry(next,body,now);return accepted});
  if(!result.ok){adminHttp.sendJson(res,503,{error:'TELEMETRY_UNAVAILABLE'});return}
  if(!accepted){adminHttp.sendJson(res,429,{error:'TELEMETRY_QUOTA'});return}
  adminHttp.sendJson(res,200,{ok:true});
 }catch(e){adminHttp.sendJson(res,e instanceof admin.AdminError?e.status:503,{error:e instanceof admin.AdminError?'TELEMETRY_INVALID':'TELEMETRY_UNAVAILABLE'})}
}
const server = http.createServer({ requestTimeout: 900_000 }, (req, res) => {
  // Exact paths only; no identifiers or incoming Telegram fields in diagnostics.
  if(req.url===supportTelegram.PATH){void supportBot.http(req,res);return;}
  if(req.url==='/api/support/link'){supportCore.publicLink(req,res,supportBot);return;}
  if(req.url.startsWith('/api/support/')){adminHttp.sendJson(res,404,{error:'SUPPORT_NOT_FOUND'});return;}
  if(req.url===websiteViewsModule.PATH){void websiteViews.http(req,res);return;}
  diagnostics.observeHttp(req,res);
  if(req.url.startsWith('/admin/')){void adminRouter.http(req,res);return;}
  if(req.url==='/api/features'){
   if(req.method!=='GET'){adminHttp.sendJson(res,405,{error:'FEATURES_METHOD_NOT_ALLOWED'});return}
   if(!admitFeatureRead()){adminHttp.sendJson(res,429,{error:'FEATURES_RATE_LIMIT'});return}
   publicFeatures().then(value=>adminHttp.sendJson(res,200,value)).catch(()=>adminHttp.sendJson(res,503,{available:false,flags:Object.fromEntries(admin.ALL_FLAGS.map(k=>[k,null])),revisions:{social:null,packs:null}}));return;
  }
  if(req.url==='/api/telemetry/launcher-start'){
   if(req.method!=='POST'){adminHttp.sendJson(res,405,{error:'TELEMETRY_METHOD_NOT_ALLOWED'});return}void telemetryHttp(req,res);return;
  }
  const snapshot = /^\/live-packs\/([a-f0-9]{32})\/snapshot$/.exec(req.url);
  if (snapshot) {
    // Reject unauthenticated traffic without spending a private storage read.
    if(!authenticate(req.headers.authorization)){res.writeHead(401);res.end();return}
    liveBackend().then(live=>live.http(req,res,snapshot[1])).catch(error => {
      console.error('Live pack transfer failed:', error.name);
      if(!res.headersSent&&!res.destroyed){res.writeHead(503);res.end()}else res.destroy();
    });
    return;
  }
  if (req.method === 'GET' && req.url === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    const storage=blobHealth();
    return res.end(JSON.stringify({ ready: true, persistent: Boolean(remoteRevision), sharedPackStorage:storage.mode, sharedPackWritable:storage.writable, sharedPackDurabilityVerified:storage.verified }));
  }
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Planet Craft Friends Server OK');
});

// Only HTTP implements the administrative and public REST namespaces. Leave
// existing launcher WebSocket paths untouched; a WS login never grants admin.
const wss = new WebSocketServer({ server, maxPayload: 64 * 1024,verifyClient:({req},done)=>{
  const reserved=/^\/(?:admin|api)(?:\/|\?|$)/.test(req.url);
  if(reserved){done(false,404,'Not Found');return;}
  if(!socketGate.canOpen()){done(false,503,'Service temporarily busy');return;}
  done(true);
} });

wss.on('connection', (ws) => {
  const entry=socketGate.open();
  const signInDeadline=setTimeout(()=>{if(!me)ws.terminate()},SIGN_IN_TIMEOUT_MS); signInDeadline.unref();
  let me = null;
  let stamps = [];
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('error',()=>{diagnostics.wsError();try{ws.terminate()}catch{}});
  const err = msg => {diagnostics.wsError();if(ws.readyState===1)try{ws.send(JSON.stringify({t:'error',msg}))}catch{}};

  let authenticating = false;
  async function commitLogin(k,user,registering,previousHandle) {
    if(ws.readyState!==1) return false;
    const ok=await flush(k,user,registering,previousHandle);
    if(ws.readyState!==1 || isBlocked(db,k))return false;
    if(!ok)err('Не удалось сохранить вход. Попробуйте позже.');
    return ok;
  }
  ws.on('message', async (raw) => {
    try {
    diagnostics.wsMessage();
    if (authenticating) return;
    const now = Date.now();
    stamps = stamps.filter((x) => now - x < 10000);
    if(stamps.length>=40){if(ws.readyState===1)ws.close(1013,'Retry later');return;}
    stamps.push(now);
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    if (me && ['login', 'register', 'auth_token'].includes(m.t)) return err('Already signed in');

    const finishAuth = (k, displayName, m) => {
      if(isBlocked(db,k)){ws.close(1008,'Account blocked');return}
      const prev = online.get(k);
      if (prev && prev.ws !== ws) prev.ws.close();
      me = k;
      entry.signedIn(); clearTimeout(signInDeadline);
      online.set(k, { ws, name: displayName, playing: null, sharePlaying: m.sharePlaying !== false });
      push(k);
      pushFriendsOf(k);
      broadcastStats();
    };

    if (['login', 'register', 'auth_token'].includes(m.t) && typeof m.login === 'string'
        && pendingLogins.has(key(m.login.trim().replace(/^@+/, '')))) {
      if (m.t === 'auth_token') return ws.close(1013, 'Retry later');
      return err('Вход уже выполняется. Повторите попытку позже.');
    }
    if(m.t==='register'||m.t==='login'){
      const k=key(typeof m.login==='string'?m.login.trim().replace(/^@+/,''):'');
      // Rate state is bounded and shared across reconnects; malformed names
      // do not occupy identifier slots. No forwarded IP header is trusted.
      if(!LOGIN_RE.test(k)||typeof m.password!=='string'||m.password.length<4||m.password.length>64)return err('Проверьте логин и пароль (4–64 символа).');
      const release=credentialGate.begin(k,m.t);
      if(!release)return err('Слишком много попыток. Попробуйте через минуту.');
      authenticating=true; pendingLogins.add(k);
      try{
    if (m.t === 'register') {
      const login = typeof m.login === 'string' ? m.login.trim().replace(/^@+/, '') : '';
      const pw = typeof m.password === 'string' ? m.password : '';
      if (!LOGIN_RE.test(login)) return err('Логин: 3–24 символа (латиница, цифры, _ . -)');
      if (pw.length < 4 || pw.length > 64) return err('Пароль должен быть от 4 до 64 символов');
      const k = key(login);
      if(isBlocked(db,k)||!socialFlag(db,'socialRegistrations'))return err('FEATURE_DISABLED: Регистрация временно недоступна');
      if (db.users[k] && (db.users[k].pwHash || db.users[k].h)) {
        return err('Этот логин уже занят');
      }
      const token = crypto.randomBytes(24).toString('hex');
      const nick = typeof m.nick === 'string' && m.nick.trim() ? m.nick.trim().slice(0, 24) : login;
      const avatar = typeof m.avatar === 'string' ? cleanAvatar(m.avatar) : '';
      const accountType = m.accountType === 'elyby' ? 'elyby' : 'offline';
      const bio = typeof m.bio === 'string' ? m.bio.slice(0, 160) : '';
      const user = {
        name: login,
        login,
        nick,
        pwHash: await hashPassword(pw),
        h: sha(token),
        avatar,
        accountType,
        bio,
        lastSeen: now,
      };
      if (!await commitLogin(k, user, true)) return;
      ws.send(JSON.stringify({ t: 'auth_ok', login, token }));
      finishAuth(k, login, m);
      return;
    }

    if (m.t === 'login') {
      const login = typeof m.login === 'string' ? m.login.trim().replace(/^@+/, '') : '';
      const pw = typeof m.password === 'string' ? m.password : '';
      const k = key(login);
      if(isBlocked(db,k))return err('Аккаунт временно заблокирован на сервере');
      const saved=db.users[k];
      const u = {pwHash:saved?.pwHash};
      if (!LOGIN_RE.test(login)||pw.length<4||pw.length>64||!u.pwHash || !await verifyPassword(pw, u.pwHash)) {
        return err('Неверный логин или пароль');
      }
      const token = crypto.randomBytes(24).toString('hex');
      u.h = sha(token);
      if (typeof m.nick === 'string' && m.nick.trim()) u.nick = m.nick.trim().slice(0, 24);
      if (typeof m.avatar === 'string') u.avatar = cleanAvatar(m.avatar) || (m.avatar === '' ? '' : saved.avatar);
      if (m.accountType === 'elyby' || m.accountType === 'offline') u.accountType = m.accountType;
      u.lastSeen = now;
      if (!await commitLogin(k, u, false, saved.h)) return;
      ws.send(JSON.stringify({ t: 'auth_ok', login: saved.login || saved.name, token }));
      finishAuth(k, saved.login || saved.name, m);
      return;
    }

      }finally{release();pendingLogins.delete(k);authenticating=false;}
    }

    if (m.t === 'auth_token') {
      const login = typeof m.login === 'string' ? m.login.trim().replace(/^@+/, '') : '';
      const token = typeof m.token === 'string' ? m.token : '';
      const k = key(login);
      let u = db.users[k];
      if(isBlocked(db,k)){err('Аккаунт временно заблокирован на сервере');ws.close(1008,'Account blocked');return}
      if (!LOGIN_RE.test(login) || !/^[a-f0-9]{48}$/.test(token)) {
        ws.send(JSON.stringify({ t: 'auth_expired', msg: 'Сессия аккаунта истекла, войдите снова' }));
        return;
      }
      if (!u && !Object.keys(db.users).length) {
        ws.send(JSON.stringify({ t: 'auth_unavailable' }));
        return;
      }
      if (!u?.h || u.h !== sha(token)) {
        ws.send(JSON.stringify({ t: 'auth_expired', msg: 'Сессия аккаунта истекла, войдите снова' }));
        return;
      }
      const patch={lastSeen:now};
      if(typeof m.nick==='string'&&m.nick.trim())patch.nick=m.nick.trim().slice(0,24);
      if(typeof m.avatar==='string')patch.avatar=cleanAvatar(m.avatar)||(m.avatar===''?'':u.avatar);
      if(m.accountType==='elyby'||m.accountType==='offline')patch.accountType=m.accountType;
      if(typeof m.bio==='string')patch.bio=m.bio.slice(0,160);
      queueProfile(k,patch);
      finishAuth(k,u.login||u.name,m);
      return;
    }

    if (!me || online.get(me)?.ws !== ws || isBlocked(db,me)) return err('Сначала войдите');
    if (typeof m.t === 'string' && m.t.startsWith('live_')) {
      if (typeof m.request !== 'string' || m.request.length > 64) return;
      const current=()=>ws.readyState===1&&online.get(me)?.ws===ws&&!isBlocked(db,me);
      try {
        const live=await liveBackend();
        if(!current())return;
        const pack=await live.command(me,m,{current});
        if(current())ws.send(JSON.stringify({t:'live_response',request:m.request,pack}));
      }catch(error){
        if(current())ws.send(JSON.stringify({t:'live_response',request:m.request,error:publicLiveErrors.has(error.message)?error.message:'LIVE_SERVER_ERROR'}));
      }
      return;
    }
    const self = online.get(me);

    const sessionHash=db.users[me]?.h;
    // Server state is the acknowledgement. Publish it only after the actual
    // remote/local commit; if storage rejected it, send the unchanged state
    // back to undo any optimistic client-only removal.
    async function social(mutate,recipients=[me]){
      const result=await commitDb(next=>{
        if(!sessionHash||next.users[me]?.h!==sessionHash||isBlocked(next,me))throw new SocialReject('Сессия аккаунта истекла, войдите снова');
        return mutate(next);
      });
      if(!result.ok){err(result.error||'Сервер не сохранил изменения. Повторите позже.');push(me);return false}
      for(const user of new Set(recipients))push(user);
      return true;
    }
    if(m.t==='presence'){
      if(typeof m.sharePlaying==='boolean')self.sharePlaying=m.sharePlaying;
      self.playing=self.sharePlaying&&typeof m.playing==='string'?m.playing.slice(0,64):null;
      queueProfile(me,{lastSeen:now});pushFriendsOf(me);
    }else if(m.t==='profile'){
      const u=db.users[me],patch={};
      if(typeof m.bio==='string')patch.bio=m.bio.slice(0,160);
      if(typeof m.avatar==='string')patch.avatar=m.avatar?(cleanAvatar(m.avatar)||u.avatar):'';
      if(typeof m.nick==='string'&&m.nick.trim())patch.nick=m.nick.trim().slice(0,24);
      if(m.accountType==='elyby'||m.accountType==='offline')patch.accountType=m.accountType;
      if(Object.keys(patch).length)queueProfile(me,patch);
    }else if(m.t==='restore_friends'){
      if(!Array.isArray(m.items))return;
      await social(next=>{
        let changed=false;
        for(const item of m.items.slice(0,50)){
          const raw=typeof item==='string'?item:item?.name;
          if(typeof raw!=='string'||!NAME_RE.test(raw))continue;
          const fk=key(raw);if(fk===me)continue;
          if(next.users[fk]&&areFriends(fk,me,next)&&!areFriends(me,fk,next)){list(next.friends,me).push(fk);changed=true}
        }
        return changed;
      });
    }else if(m.t==='add'){
      const to=key(typeof m.to==='string'?m.to.trim().replace(/^@+/,''):'');
      await social(next=>{
        if(!socialFlag(next,'friendRequests'))throw new SocialReject('FEATURE_DISABLED: Заявки в друзья временно недоступны');
        if(isBlocked(next,to))throw new SocialReject('Игрок недоступен');
        if(to===me)throw new SocialReject('Нельзя добавить самого себя');
        if(!next.users[to])throw new SocialReject('Игрок не найден (проверьте логин или тег Nick#1234)');
        if(areFriends(me,to,next))throw new SocialReject('Вы уже друзья');
        if(list(next.pending,me).includes(to)){next.pending[me]=next.pending[me].filter(x=>x!==to);addUniqueFriend(me,to,next);return true}
        if(!list(next.pending,to).includes(me)){list(next.pending,to).push(me);return true}
        return false;
      },[me,to]);
    }else if(m.t==='accept'||m.t==='decline'){
      const from=key(typeof m.from==='string'?m.from:'');
      await social(next=>{
        if(!list(next.pending,me).includes(from))return false;
        if(m.t==='accept'&&(!socialFlag(next,'friendRequests')||isBlocked(next,from)))throw new SocialReject('FEATURE_DISABLED: Заявки в друзья временно недоступны');
        next.pending[me]=next.pending[me].filter(x=>x!==from);
        if(m.t==='accept')addUniqueFriend(me,from,next);
        return true;
      },[me,from]);
    }else if(m.t==='remove'){
      const friend=key(typeof m.name==='string'?m.name:'');
      await social(next=>{
        if(!areFriends(me,friend,next)&&!areFriends(friend,me,next))return false;
        next.friends[me]=list(next.friends,me).filter(x=>x!==friend);
        next.friends[friend]=list(next.friends,friend).filter(x=>x!==me);
        return true;
      },[me,friend]);
    }else if(m.t==='share'){
      const to=key(typeof m.to==='string'?m.to:'');
      if(typeof m.code!=='string'||m.code.length>40000)return err('Код слишком большой');
      const entry={id:crypto.randomUUID(),from:self.name,code:m.code,
        instName:typeof m.instName==='string'?m.instName.slice(0,48):'',
        mcVersion:typeof m.mcVersion==='string'?m.mcVersion.slice(0,24):'',
        loader:typeof m.loader==='string'?m.loader.slice(0,16):'',
        modsCount:Number.isSafeInteger(m.modsCount)&&m.modsCount>=0?m.modsCount:0,at:now};
      await social(next=>{
        if(!socialFlag(next,'legacyShares')||isBlocked(next,to))throw new SocialReject('FEATURE_DISABLED: Обмен сборками временно недоступен');
        if(!areFriends(me,to,next))throw new SocialReject('Отправлять можно только друзьям');
        const box=list(next.inbox,to);box.push(entry);if(box.length>20)box.shift();return true;
      },[to]);
    }else if(m.t==='inbox_clear'){
      await social(next=>{
        const old=list(next.inbox,me),updated=old.filter(i=>i.id!==m.id);
        if(updated.length===old.length)return false;
        next.inbox[me]=updated;return true;
      });
    }else if(m.t==='sync_pack'){
      const to=key(typeof m.to==='string'?m.to:'');
      if(typeof m.sid!=='string'||typeof m.code!=='string'||m.code.length>40000)return;
      const entry={id:crypto.randomUUID(),from:self.name,sid:m.sid,code:m.code,at:now};
      await social(next=>{
        if(!socialFlag(next,'legacyShares')||isBlocked(next,to))throw new SocialReject('FEATURE_DISABLED: Обмен сборками временно недоступен');
        if(!areFriends(me,to,next))return false;
        const box=list(next.syncs,to),at=box.findIndex(x=>x.sid===m.sid&&key(x.from)===me);
        if(at>=0)box[at]=entry;else box.push(entry);
        if(box.length>20)box.shift();return true;
      },[to]);
    }else if(m.t==='sync_clear'){
      await social(next=>{
        const old=list(next.syncs,me),updated=old.filter(i=>i.id!==m.id);
        if(updated.length===old.length)return false;
        next.syncs[me]=updated;return true;
      });
    }
    }catch{err('Сервер не смог обработать запрос. Повторите позже.');console.error('Friends protocol request failed')}
  });

  ws.on('close', () => {
    entry.close();clearTimeout(signInDeadline);
    if (me && online.get(me)?.ws === ws) {
      online.delete(me);
      queueProfile(me,{lastSeen:Date.now()});
      pushFriendsOf(me);
      broadcastStats();
    }
  });
});

setInterval(() => {
  wss.clients.forEach((ws) => {
    if (!ws.isAlive) return ws.terminate();
    ws.isAlive = false; ws.ping();
  });
}, 30000).unref();

// Never start writing a stale local copy over a configured store we could not read.
loadRemoteDb().then(() => server.listen(PORT, process.env.HOST || undefined, () => {
  console.log(`Сервер друзей запущен на порту ${server.address().port}`);
  // Check configured durable storage after the account DB and socket listener
  // are ready. A slow or unavailable Blob provider must never prevent Friends
  // from starting. No health-poll retry loop and no writes to legacy fallback.
  // Read-only startup inspection; webhook registration is a confirmed admin operation.
  if(supportBot.status().configured)void supportBot.start().catch(()=>{});
  if(blobToken)void liveBackend().catch(()=>console.error('Shared-pack startup verification failed'));
})).catch(() => {
  console.error('Remote database unavailable or invalid. Server startup stopped to protect saved data.');
  process.exitCode = 1;
});
