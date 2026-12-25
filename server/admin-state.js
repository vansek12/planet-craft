// Optional durable moderation metadata. Stored with the existing social snapshot
// or Blob index so state and audit are committed by the same CAS, never by a
// second best-effort write. Reading an old schema does not initialize anything.
const SOCIAL_FLAGS = ['socialRegistrations','friendRequests','legacyShares'];
const PACK_FLAGS = ['packCreation','packJoin','packWrites'];
const ALL_FLAGS = [...SOCIAL_FLAGS,...PACK_FLAGS];
const LOGIN = /^[a-z0-9_.-]{3,24}$/;
const PACK_ID = /^[a-f0-9]{32}$/;
const KEY_ID = /^apanel-[a-f0-9]{24}$/;
const ACTION_ID = /^[a-f0-9]{32}$/;
const KINDS = new Set(['user.block','user.unblock','pack.freeze','pack.unfreeze','flag.set']);
const dict = x => x && typeof x === 'object' && !Array.isArray(x);
const own = (o,k) => Object.prototype.hasOwnProperty.call(o,k);
const integer = n => Number.isSafeInteger(n) && n >= 0;
const choices = store => store === 'social' ? SOCIAL_FLAGS : PACK_FLAGS;
const cap = store => store === 'social' ? 300 : 100;
const defaultState = store => ({schema:1,revision:0,flags:{},[store==='social'?'blocked':'frozen']:{},audit:[]});
class AdminError extends Error {constructor(status,code){super(code);this.status=status;this.code=code;}}
const invalid = () => new AdminError(400,'ADMIN_INVALID_REQUEST');
const conflict = () => new AdminError(409,'ADMIN_STATE_CHANGED');
const unavailable = () => new AdminError(503,'ADMIN_STORAGE_UNAVAILABLE');
function validReason(v) {
  return typeof v==='string' && [...v].length>=3 && [...v].length<=160 && v.trim().length>=3 && !/[\x00-\x1f\x7f-\x9f]/.test(v);
}
// Keep old stored audit compatible; never persist new reasons that look
// like credentials, URLs or terminal/bidi controls. Diagnostics do not log
// rejected input, headers, request bodies, signatures or free-form messages.
function safeNewReason(v){
  return validReason(v)&&!/[\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/u.test(v)
    &&!/(?:[a-z][a-z0-9+.-]*:\/\/|\b(?:bearer|basic)\s+\S+|-----BEGIN |(?:token|secret|password|webhook|api[_ -]?key)\s*[:=]|(?:github_pat_|gh[pousr]_|glpat-|xox[baprs]-|sk-)[a-z0-9_-]+|\d{6,12}:[a-z0-9_-]{20,}|[a-z0-9+/_=-]{40,})/i.test(v);
}
function displayReason(v){return safeNewReason(v)?v:'[redacted]';}
function storeFor(kind,target) {
  if(kind.startsWith('user.'))return 'social';
  if(kind.startsWith('pack.'))return 'pack';
  if(kind==='flag.set')return SOCIAL_FLAGS.includes(target)?'social':PACK_FLAGS.includes(target)?'pack':null;
  return null;
}
function validateAdmin(doc,store) {
  const a=doc.admin;
  if(a===undefined)return;
  const mapName=store==='social'?'blocked':'frozen';
  if(!dict(a)||Object.keys(a).some(k=>!['schema','revision','flags',mapName,'audit'].includes(k))||a.schema!==1||!integer(a.revision)||!dict(a.flags)||!dict(a[mapName])||!Array.isArray(a.audit)||a.audit.length>cap(store))throw unavailable();
  if(Object.keys(a.flags).some(k=>!choices(store).includes(k)||typeof a.flags[k]!=='boolean'))throw unavailable();
  const targetMap=store==='social'?doc.users:doc.packs;
  for(const [k,v] of Object.entries(a[mapName]))if(v!==true||!(store==='social'?LOGIN:PACK_ID).test(k)||!targetMap||!own(targetMap,k))throw unavailable();
  for(const e of a.audit){
    if(!dict(e)||Object.keys(e).some(k=>!['id','at','actorKeyId','kind','target','reason','before','after','outcome','store'].includes(k))||!ACTION_ID.test(e.id||'')||!KEY_ID.test(e.actorKeyId||'')||!integer(e.at)||!KINDS.has(e.kind)||typeof e.target!=='string'||storeFor(e.kind,e.target)!==store||!validReason(e.reason)||typeof e.before!=='boolean'||typeof e.after!=='boolean'||e.before===e.after||e.outcome!=='success'||e.store!==store)throw unavailable();
    if((e.kind.startsWith('user.')&&!LOGIN.test(e.target))||(e.kind.startsWith('pack.')&&!PACK_ID.test(e.target)))throw unavailable();
  }
}
function state(doc,store){return doc.admin===undefined?defaultState(store):doc.admin;}
function flag(doc,store,key){return state(doc,store).flags[key]!==false;}
function moderation(doc,store,target){const map=state(doc,store)[store==='social'?'blocked':'frozen'];return own(map,target)&&map[target]===true;}
function revision(doc,store,packId){const rev=state(doc,store).revision;return `${store}:${rev}${packId?`:${doc.packs[packId]?.revision}`:''}`;}
function flags(doc,store){return Object.fromEntries(choices(store).map(k=>[k,flag(doc,store,k)]));}
function validateAction(body){
  if(!dict(body)||Object.keys(body).some(k=>!['kind','target','expectedRevision','params','reason'].includes(k)))throw invalid();
  const {kind,target,expectedRevision,params,reason}=body;
  if(!KINDS.has(kind)||typeof target!=='string'||!safeNewReason(reason)||typeof expectedRevision!=='string'||! /^(?:social|pack):\d{1,16}(?::\d{1,16})?$/.test(expectedRevision)||!dict(params))throw invalid();
  const store=storeFor(kind,target);
  if(!store||(kind.startsWith('user.')&&!LOGIN.test(target))||(kind.startsWith('pack.')&&!PACK_ID.test(target)))throw invalid();
  if(kind==='flag.set'){
    if(Object.keys(params).length!==1||typeof params.enabled!=='boolean')throw invalid();
  }else if(Object.keys(params).length!==0)throw invalid();
  return {kind,target,expectedRevision,params,reason,store};
}
function previewAction(doc,action){
  const {store,kind,target,expectedRevision,params}=action;
  if(kind.startsWith('user.')&&!own(doc.users,target))throw new AdminError(404,'ADMIN_NOT_FOUND');
  if(kind.startsWith('pack.')&&!own(doc.packs,target))throw new AdminError(404,'ADMIN_NOT_FOUND');
  if(expectedRevision!==revision(doc,store,kind.startsWith('pack.')?target:undefined))throw conflict();
  const before=kind==='flag.set'?flag(doc,store,target):moderation(doc,store,target);
  const after=kind==='flag.set'?params.enabled:kind==='user.block'||kind==='pack.freeze';
  if(before===after)throw new AdminError(409,'ADMIN_ALREADY_IN_STATE');
  const requiredText=kind==='flag.set'?`SET ${target} ${after?'ON':'OFF'}`:kind==='user.block'?`BLOCK ${target}`:kind==='user.unblock'?`UNBLOCK ${target}`:kind==='pack.freeze'?`FREEZE ${target}`:`UNFREEZE ${target}`;
  const effects=kind==='user.block'?'Block social and shared-pack access and disconnect active sessions; preserve account, friends, inbox and local game data.':kind==='user.unblock'?'Restore social and shared-pack access; revoked sessions must sign in again.':kind==='pack.freeze'?'Pause changes and new joins to this shared pack, including pending publications; preserve members, existing snapshots and downloads.':kind==='pack.unfreeze'?'Allow pack changes again, subject to global flags and existing roles.':'Change only the named enforced server capability; preserve saved data and local gameplay.';
  return {before,after,requiredText,effects};
}
function applyAction(doc,action,actorKeyId,id,now){
  const check=previewAction(doc,action);
  if(!KEY_ID.test(actorKeyId)||!ACTION_ID.test(id)||!integer(now))throw invalid();
  const {kind,store,target,reason}=action;
  if(doc.admin===undefined)doc.admin=defaultState(store);
  const a=doc.admin;
  if(!Number.isSafeInteger(a.revision+1))throw unavailable();
  if(kind==='flag.set')a.flags[target]=check.after;
  else {
    const mapName=store==='social'?'blocked':'frozen';
    // Reject prototype keys by assigning via data property, not prototype setter.
    if(check.after)Object.defineProperty(a[mapName],target,{value:true,enumerable:true,writable:true,configurable:true});
    else delete a[mapName][target];
  }
  a.revision++;
  const entry={id,at:now,actorKeyId,kind,target,reason,before:check.before,after:check.after,outcome:'success',store};
  a.audit=[entry,...a.audit].slice(0,cap(store));
  validateAdmin(doc,store);
  return entry;
}
function paginate(items,body){
  const limit=body.limit??30,cursor=body.cursor??null;
  if(!Number.isSafeInteger(limit)||limit<1||limit>50||(cursor!==null&&(typeof cursor!=='string'||!/^\d{1,7}$/.test(cursor))))throw invalid();
  const offset=cursor===null?0:Number(cursor);if(offset>items.length)throw invalid();
  return {items:items.slice(offset,offset+limit),total:items.length,nextCursor:offset+limit<items.length?String(offset+limit):null};
}
function shape(body,keys){if(!dict(body)||Object.keys(body).some(k=>!keys.includes(k)))throw invalid();return body;}
function searchTerm(search){if(search===undefined)return '';if(typeof search!=='string'||[...search].length>80||/[\x00-\x1f\x7f-\x9f]/.test(search))throw invalid();return search.trim().toLowerCase();}
module.exports={SOCIAL_FLAGS,PACK_FLAGS,ALL_FLAGS,LOGIN,PACK_ID,KEY_ID,ACTION_ID,AdminError,invalid,conflict,unavailable,dict,own,displayReason,validateAdmin,state,flag,moderation,revision,flags,validateAction,previewAction,applyAction,paginate,shape,searchTerm};
