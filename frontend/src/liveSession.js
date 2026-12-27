// Canonical socket/HTTP identities. Never send live-pack metadata or tokens
// over an old connection just because the UI has not yet reconnected.
const ID=/^[a-f0-9]{32}$/;
const INVITE=/^[a-f0-9]{48}$/;
const LOADERS=new Set(['vanilla','fabric','forge','forgeoptifine','neoforge','quilt','optifine']);
const TYPES=new Set(['mod','resourcepack','shader','datapack','modpack']);
const BAD_KEYS=new Set(['__proto__','constructor','prototype']);
export function liveEndpoint(value){
  const u=new URL(String(value||'').trim());
  if(!['http:','https:','ws:','wss:'].includes(u.protocol)||u.username||u.password||u.hash)throw Error('LIVE_ENDPOINT_INVALID');
  const secure=u.protocol==='https:'||u.protocol==='wss:';
  u.protocol=secure?'wss:':'ws:';
  const socket=u.href;
  u.protocol=secure?'https:':'http:';
  const loopback=['localhost','127.0.0.1','[::1]'].includes(u.hostname);
  return {socket,endpoint:u.origin,secure:secure||loopback};
}
export function normalizeLogin(value){return String(value||'').trim().replace(/^@+/,'').toLowerCase();}
const LOGIN=/^[a-z0-9_.-]{3,24}$/i;
const TOKEN=/^[a-f0-9]{48}$/;
export function secureFriendsEndpoint(server){
  const endpoint=liveEndpoint(server);
  if(!endpoint.secure)throw Error('LIVE_HTTPS_REQUIRED');
  return endpoint;
}
// Legacy credentials did not store their endpoint. Bind a legacy pair to
// its configured secure endpoint at settings normalization, never on a later
// connection to a different server. Preserve the saved pair until explicit
// login/logout rather than discarding it on a storage or network failure.
export function accountEndpointBinding(settings){
  if(typeof settings?.pcAccountEndpoint==='string'&&settings.pcAccountEndpoint)return settings.pcAccountEndpoint;
  if(!settings?.pcLogin||!settings?.pcToken)return '';
  try{return secureFriendsEndpoint(settings.friendsServer).socket;}catch{return 'unverified';}
}
export function boundLiveIdentity(settings){
  const address=secureFriendsEndpoint(settings?.friendsServer);
  const login=normalizeLogin(settings?.pcLogin),token=String(settings?.pcToken||'');
  if(!LOGIN.test(login)||!TOKEN.test(token))throw Error('LIVE_AUTH_REQUIRED');
  if(settings.pcAccountEndpoint!==address.socket)throw Error('LIVE_ACCOUNT_MISMATCH');
  return {...address,login,token};
}
export function hasBoundLiveAccount(settings){try{boundLiveIdentity(settings);return true}catch{return false;}}
export function validFriendsState(value){
  if(!value||!Array.isArray(value.friends)||!Array.isArray(value.requests)||!Array.isArray(value.inbox))return null;
  const seen=new Set(),friends=[];
  for(const entry of value.friends){
    if(!entry||typeof entry.name!=='string'||!entry.name.trim())continue;
    const id=normalizeLogin(entry.name);
    if(!id||seen.has(id))continue;
    const string=(v,fallback='')=>typeof v==='string'?v:fallback;
    const avatar=string(entry.avatar);
    seen.add(id);friends.push({name:entry.name,login:string(entry.login,entry.name),nick:string(entry.nick,entry.name),
      online:entry.online===true,playing:entry.online===true&&typeof entry.playing==='string'?entry.playing:null,
      avatar:/^(https?:\/\/|data:image\/(png|jpeg|jpg|webp);base64,)/i.test(avatar)?avatar:'',accountType:entry.accountType==='elyby'?'elyby':'offline',
      bio:string(entry.bio),lastSeen:Number.isFinite(entry.lastSeen)?entry.lastSeen:null});
  }
  return {...value,friends,requests:[...new Set(value.requests.filter(r=>typeof r==='string'&&r.trim()))],
    inbox:value.inbox.filter(i=>i&&typeof i.id==='string'&&typeof i.code==='string'&&typeof i.from==='string')
      .map(i=>({...i,instName:typeof i.instName==='string'?i.instName:'Minecraft',mcVersion:typeof i.mcVersion==='string'?i.mcVersion:'',
        loader:typeof i.loader==='string'?i.loader:'',modsCount:Number.isSafeInteger(i.modsCount)&&i.modsCount>=0?i.modsCount:0}))};
}
export function liveIdentity(server,login,token){
  const address=liveEndpoint(server);
  return {...address,login:normalizeLogin(login),token:String(token||'')};
}
export function sameLiveIdentity(a,b){
  return !!a&&!!b&&!!a.login&&!!a.token&&a.login===b.login&&a.token===b.token&&a.socket===b.socket;
}
export function sameFriendsCacheOwner(a,b){
  return !!a&&!!b&&!!a.login&&a.login===b.login&&a.socket===b.socket;
}
export const validLivePackId=id=>typeof id==='string'&&ID.test(id);
// The link and its local backup are retained when sharing is paused. Legacy
// linked instances default to ON; ordinary local instances default to OFF.
export const sharedPackEnabled=inst=>!!inst?.livePack&&inst.sharedEnabled!==false;
export function normalizeInstanceSharing(inst){
 if(!inst||typeof inst!=='object')return inst;
 inst.sharedEnabled=sharedPackEnabled(inst);
 if(inst.livePack&&inst.sharedEnabled===false)inst.liveReviewRequired=true;
 else if(typeof inst.liveReviewRequired!=='boolean')inst.liveReviewRequired=false;
 return inst;
}

const TERMINAL_SYNC=new Set(['LIVE_PACK_MISSING','LIVE_SNAPSHOT_MISSING','LIVE_INVALID_ID','LIVE_FORBIDDEN','LIVE_REVISION_REGRESSED','LIVE_CONFLICT','LIVE_STORAGE_UNAVAILABLE','LIVE_SERVER_LIMIT','LIVE_FEATURE_DISABLED']);
export function liveFailureCode(error){
 const value=String(error?.message||error||'');
 if(value==='Shared pack not found')return 'LIVE_PACK_MISSING';
 if(value==='Shared pack access denied')return 'LIVE_FORBIDDEN';
 return /^LIVE_[A-Z_]+$/.test(value)?value:'';
}
export function liveQuotaPaused(failure,link){return !!link&&failure?.packId===link.id&&(failure.code==='LIVE_SERVER_LIMIT'||failure.quotaPaused===true);}
export function liveAutoPaused(failure,link){return !!link&&failure?.packId===link.id&&(TERMINAL_SYNC.has(failure.code)||liveQuotaPaused(failure,link));}
export function mergeLiveFailure(previous,next,link){
 if(liveAutoPaused(previous,link)&&!liveAutoPaused(next,link))return previous;
 if(liveQuotaPaused(previous,link)||liveQuotaPaused(next,link))return {...next,quotaPaused:true};
 return next;
}
// Only a fresh, accepted status for the exact link can unblock a terminal
// failure. Never recreate, discard, overwrite or silently bypass a conflict.
export function liveCanResume(failure,link,pack){
 if(!liveAutoPaused(failure,link)||!validLivePack(pack,link.id)||pack.revision<link.revision||(pack.revision>0&&pack.snapshotAvailable===false))return false;
 // A writable status does not establish that the same archive fits the
 // per-file, aggregate or provider quota. Manual sync may retry; only its
 // successful completion (or an explicit recovery) clears this diagnosis.
 if(failure.code==='LIVE_INVALID_ID'||failure.code==='LIVE_FEATURE_DISABLED'||liveQuotaPaused(failure,link))return false;
 if(failure.code==='LIVE_STORAGE_UNAVAILABLE'&&pack.storageWritable!==true)return false;
 if(failure.code==='LIVE_SNAPSHOT_MISSING'&&pack.revision>0&&pack.snapshotAvailable!==true)return false;
 if(link.dirty&&(!['owner','editor'].includes(pack.role)||pack.revision!==link.revision))return false;
 return true;
}
export function liveLinkMatch(link,account){
  if(!account||!link||!ID.test(link.id||'')||normalizeLogin(link.login)!==account.login)return null;
  if(link.endpoint===account.endpoint)return 'exact';
  // Old clients incorrectly mapped configured https:// URLs to http://.
  // Never connect to the insecure URL. Only the exact secure upgrade of
  // the same origin/login can be considered, and the caller must verify ID
  // membership against the actual secure server before updating the link.
  try{
    const secure=new URL(account.endpoint);
    if(secure.protocol!=='https:')return null;
    secure.protocol='http:';
    return secure.origin===link.endpoint?'legacy-secure':null;
  }catch{return null;}
}
export function validLivePack(pack,expectedId){
  return !!pack && ID.test(pack.id||'') && (!expectedId||pack.id===expectedId) &&
    Number.isSafeInteger(pack.revision)&&pack.revision>=0 && typeof pack.name==='string' &&
    typeof pack.version==='string' && LOADERS.has(pack.loader) && ['owner','editor','viewer'].includes(pack.role);
}
export function validLiveInvite(value){return typeof value==='string'&&INVITE.test(value);}
function slugOk(value){return typeof value==='string'&&/^[\w!@$()+.,'"-]{2,64}$/.test(value)&&!BAD_KEYS.has(value);}
// Decode before planning a legacy sync; no partial schema/owner matching
// should ever trigger removals. Unknown project types are resolved normally.
export function parseLegacyShare(code){
  const input=String(code||'').trim().replace(/^MCL1:/,'');
  if(!input||input.length>131072)throw Error('LIVE_LEGACY_CODE_INVALID');
  let data;
  try{
    const bytes=Uint8Array.from(atob(input),c=>c.charCodeAt(0));
    data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  }catch{throw Error('LIVE_LEGACY_CODE_INVALID');}
  if(data?.v!==1||typeof data.n!=='string'||!/^[\w.-]{1,32}$/.test(data.g||'')||!LOADERS.has(data.l)||
    !Array.isArray(data.m)||data.m.length>300||!data.m.every(slugOk)||
    (data.sid!=null&&(typeof data.sid!=='string'||data.sid.length===0||data.sid.length>128||!(/^[\w.:-]+$/).test(data.sid))))throw Error('LIVE_LEGACY_CODE_INVALID');
  const types=Object.create(null),slugs=[...new Set(data.m)];
  for(const slug of slugs)if(TYPES.has(data.types?.[slug]))types[slug]=data.types[slug];
  return {v:1,n:data.n,g:data.g,l:data.l,m:slugs,sid:data.sid,types};
}
export function legacyTarget(inst,source,sid){
  return !!inst&&!inst.livePack&&!!inst.syncFrom&&!!source&&
    normalizeLogin(inst.syncFrom.owner)===normalizeLogin(source)&&inst.syncFrom.sid===sid;
}
export function legacyPlan(inst,data){
  if(!inst||inst.version!==data.g||inst.loader!==data.l)throw Error('LIVE_LEGACY_PROFILE_MISMATCH');
  const files=inst.installedFiles||{},want=new Set(data.m);
  return {add:data.m.filter(s=>!Object.prototype.hasOwnProperty.call(files,s)),
    remove:Object.keys(files).filter(s=>!want.has(s)),want};
}
