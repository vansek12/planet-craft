// Server-specific Ed25519 administration. No launcher credential is accepted.
// Signed request bodies never go in URLs or logs; all routes are fixed POST.
const crypto=require('node:crypto');
const A=require('./admin-state');
const PREFIX='/admin/v1/';
const scopesAllowed=new Set(['read','moderate','flags']);
const READ=new Set(['identity','users/list','users/detail','packs/list','packs/detail','flags/list','server/status','server/logs','analytics','audit/list']);
const ACTIONS=new Set(['actions/prepare','actions/commit']);
const SUPPORT_PUBLIC=new Set(['support/stats','support/settings']);
const SUPPORT_PRIVATE=new Set(['support/list','support/detail','support/attachment','support/prepare','support/commit']);
const SUPPORT_WRITES=new Set(['support/prepare','support/commit']);
const PATHS=new Set([...READ,...ACTIONS,...SUPPORT_PUBLIC,...SUPPORT_PRIVATE].map(x=>PREFIX+x));
const NONCE=/^[A-Za-z0-9_-]{43}$/;
const SHA=/^[a-f0-9]{64}$/;
const SIG=/^[A-Za-z0-9+/]{86}==$/;
const SPKI_PREFIX=Buffer.from('302a300506032b6570032100','hex');
const LIMIT=16*1024;
const challengeTtl=45_000,confirmationTtl=120_000;
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const bad=()=>new A.AdminError(401,'ADMIN_AUTH_REQUIRED');
const denied=()=>new A.AdminError(403,'ADMIN_SCOPE_REQUIRED');
const busy=()=>new A.AdminError(429,'ADMIN_RATE_LIMIT');
const stale=()=>new A.AdminError(409,'ADMIN_CONFIRMATION_EXPIRED');
function parseKeys(source){
  const keys=new Map();if(typeof source!=='string'||!source.trim())return keys;
  try {
    const all=JSON.parse(source);if(!Array.isArray(all)||all.length<1||all.length>8)throw Error();
    for(const entry of all){
      if(!A.dict(entry)||Object.keys(entry).some(k=>!['keyId','publicKey','scopes'].includes(k))||!A.KEY_ID.test(entry.keyId||'')||keys.has(entry.keyId)||typeof entry.publicKey!=='string'||!/^[A-Za-z0-9+/]{43}=$/.test(entry.publicKey)||!Array.isArray(entry.scopes)||!entry.scopes.length||entry.scopes.length>3||new Set(entry.scopes).size!==entry.scopes.length||entry.scopes.some(s=>!scopesAllowed.has(s)))throw Error();
      const raw=Buffer.from(entry.publicKey,'base64');if(raw.length!==32||raw.toString('base64')!==entry.publicKey||entry.keyId!==`apanel-${hash(raw).slice(0,24)}`)throw Error();
      const publicKey=crypto.createPublicKey({key:Buffer.concat([SPKI_PREFIX,raw]),format:'der',type:'spki'});
      if(publicKey.asymmetricKeyType!=='ed25519')throw Error();keys.set(entry.keyId,{publicKey,scopes:[...entry.scopes]});
    }
  }catch{return new Map()}
  return keys;
}
function signatureMessage({keyId,nonce,expiresAt,path,bodySha256}){return Buffer.from(['PC-ADMIN-V1',keyId,nonce,String(expiresAt),'POST',path,bodySha256].join('\n'),'utf8');}
function sendJson(res,status,value){if(res.destroyed||res.headersSent)return;res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value));}
async function readRaw(req,limit=LIMIT){
  const type=req.headers['content-type'];if(typeof type!=='string'||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(type))throw new A.AdminError(415,'ADMIN_INVALID_CONTENT_TYPE');
  const len=req.headers['content-length'];if(len!==undefined&&(!/^\d+$/.test(len)||Number(len)>limit))throw new A.AdminError(413,'ADMIN_BODY_TOO_LARGE');
  // An absolute deadline (rather than an inactivity timer) is local to this
  // request and cannot change the safety limits of large legacy pack uploads.
  const deadline=setTimeout(()=>req.destroy(),8000);deadline.unref();
  const chunks=[];let total=0;
  try {
    for await(const chunk of req){total+=chunk.length;if(total>limit)throw new A.AdminError(413,'ADMIN_BODY_TOO_LARGE');chunks.push(chunk);}
    return Buffer.concat(chunks,total);
  }finally{clearTimeout(deadline);}
}
function parseBody(raw){
  let body;
  try{body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));}catch{throw A.invalid()}
  if(!A.dict(body))throw A.invalid();return body;
}
async function readJson(req,limit=LIMIT){const raw=await readRaw(req,limit);return {raw,body:parseBody(raw)};}
function createAdminRouter({keyConfig,handlers,clock=Date.now,monotonicClock=()=>performance.now(),onError=()=>{}}){
  const keys=parseKeys(keyConfig),challenges=new Map(),confirmations=new Map();
  let global=[],inbound=[],active=0;const perKey=new Map(),perWrite=new Map();
  // expiresAt is server time, signed verbatim. Check both the wall clock and
  // elapsed monotonic time. Rollback of either clock never extends a ticket.
  function lifetime(ttl){const now=clock(),tick=monotonicClock();return {issuedAt:now,expiresAt:now+ttl,bornTick:tick,ttl};}
  function fresh(x,now,tick){return Number.isSafeInteger(now)&&now>=x.issuedAt&&now<x.expiresAt&&Number.isFinite(tick)&&tick>=x.bornTick&&tick-x.bornTick<x.ttl;}
  function prune(map){const now=clock(),tick=monotonicClock();for(const [id,x] of map)if(!fresh(x,now,tick))map.delete(id);}
  function stamp(array,now,max,window){const live=array.filter(t=>now-t<window);if(live.length>=max)throw busy();live.push(now);return live;}
  function authLimit(keyId,write=false){const now=monotonicClock();const map=write?perWrite:perKey;map.set(keyId,stamp(map.get(keyId)||[],now,write?10:100,60_000));}
  function requireScope(identity,scope){if(!identity.scopes.includes(scope))throw denied();}
  function challenge(body){
    global=stamp(global,monotonicClock(),240,60_000);
    A.shape(body,['keyId','method','path','bodySha256']);const {keyId,method,path,bodySha256}=body;
    if(typeof keyId!=='string'||!A.KEY_ID.test(keyId)||!keys.has(keyId))throw bad();
    if(method!=='POST'||!PATHS.has(path)||typeof bodySha256!=='string'||!SHA.test(bodySha256))throw A.invalid();
    authLimit(keyId);prune(challenges);
    if(challenges.size>=128||[...challenges.values()].filter(x=>x.keyId===keyId).length>=8)throw busy();
    const nonce=crypto.randomBytes(32).toString('base64url'),life=lifetime(challengeTtl);
    challenges.set(nonce,{keyId,nonce,...life,path,bodySha256});return {nonce,expiresAt:life.expiresAt};
  }
  function takeTicket(req){
    const keyId=req.headers['x-pc-admin-key'],nonce=req.headers['x-pc-admin-nonce'],sig=req.headers['x-pc-admin-signature'];
    if(typeof keyId!=='string'||!A.KEY_ID.test(keyId)||typeof nonce!=='string'||!NONCE.test(nonce)||typeof sig!=='string'||!SIG.test(sig))throw bad();
    const key=keys.get(keyId);prune(challenges);
    const item=challenges.get(nonce);
    if(!key||!item||item.keyId!==keyId||item.path!==req.url)throw bad();
    // Take the ticket before reading a byte. A normal launcher credential is
    // never parsed here; a failed/aborted body cannot leave a reusable ticket.
    challenges.delete(nonce);authLimit(keyId);
    return {key,item,sig};
  }
  function authenticate(ticket,raw){
    const {key,item,sig}=ticket;
    if(!fresh(item,clock(),monotonicClock())||item.bodySha256!==hash(raw))throw bad();
    const signature=Buffer.from(sig,'base64');
    if(signature.length!==64||signature.toString('base64')!==sig||!crypto.verify(null,signatureMessage(item),key.publicKey,signature))throw bad();
    return {keyId:item.keyId,scopes:key.scopes};
  }
  function actionScope(action){return action.kind==='flag.set'?'flags':'moderate';}
  async function prepare(identity,body){
    const action=A.validateAction(body);requireScope(identity,actionScope(action));authLimit(identity.keyId,true);
    prune(confirmations);
    if(confirmations.size>=64||[...confirmations.values()].filter(x=>x.keyId===identity.keyId).length>=8)throw busy();
    const view=await handlers.previewAction(action);
    prune(confirmations);
    if(confirmations.size>=64||[...confirmations.values()].filter(x=>x.keyId===identity.keyId).length>=8)throw busy();
    const confirmationId=crypto.randomBytes(16).toString('hex'),life=lifetime(confirmationTtl);
    confirmations.set(confirmationId,{keyId:identity.keyId,action,requiredText:view.requiredText,...life});
    return {confirmationId,expiresAt:life.expiresAt,requiredText:view.requiredText,effects:view.effects,kind:action.kind,target:action.target};
  }
  async function commit(identity,body){
    A.shape(body,['confirmationId','confirmationText']);const {confirmationId,confirmationText}=body;
    if(typeof confirmationId!=='string'||!A.ACTION_ID.test(confirmationId)||typeof confirmationText!=='string'||confirmationText.length>120)throw A.invalid();
    const now=clock();prune(confirmations);const pending=confirmations.get(confirmationId);
    if(!pending||pending.keyId!==identity.keyId)throw stale();
    requireScope(identity,actionScope(pending.action));authLimit(identity.keyId,true);
    if(confirmationText!==pending.requiredText)throw new A.AdminError(400,'ADMIN_CONFIRMATION_TEXT_MISMATCH');
    confirmations.delete(confirmationId);
    const receipt=await handlers.commitAction(pending.action,identity.keyId,confirmationId,now);
    return {ok:true,auditId:receipt.id};
  }
  async function http(req,res){
    let slot=false;
    try{
      if(!keys.size)throw new A.AdminError(503,'ADMIN_NOT_CONFIGURED');
      inbound=stamp(inbound,monotonicClock(),360,60000);
      if(active>=24)throw busy();active++;slot=true;
      if(req.headers.authorization!==undefined||req.headers.cookie!==undefined)throw bad();
      if(req.method!=='POST')throw new A.AdminError(405,'ADMIN_METHOD_NOT_ALLOWED');
      if(req.url===PREFIX+'challenge'){
        const {body}=await readJson(req,2048);sendJson(res,200,challenge(body));return;
      }
      if(!PATHS.has(req.url))throw new A.AdminError(404,'ADMIN_NOT_FOUND');
      const ticket=takeTicket(req),raw=await readRaw(req);const identity=authenticate(ticket,raw),body=parseBody(raw),route=req.url.slice(PREFIX.length);
      if(route==='identity'){A.shape(body,[]);sendJson(res,200,identity);return;}
      if(route==='actions/prepare'){sendJson(res,200,await prepare(identity,body));return;}
      if(route==='actions/commit'){sendJson(res,200,await commit(identity,body));return;}
      requireScope(identity,'read');
      if(SUPPORT_PRIVATE.has(route))requireScope(identity,'moderate');
      if(SUPPORT_WRITES.has(route))authLimit(identity.keyId,true);
      const method=handlers[route];if(typeof method!=='function')throw new A.AdminError(503,'ADMIN_UNAVAILABLE');
      sendJson(res,200,await method(body,identity));
    }catch(error){
      const known=error instanceof A.AdminError;const status=known?error.status:503,code=known?error.code:'ADMIN_STORAGE_UNAVAILABLE';
      onError(code,status);sendJson(res,status,{error:code});
    }finally{if(slot)active--;}
  }
  return {http,enabled:keys.size>0};
}
module.exports={createAdminRouter,parseKeys,signatureMessage,readJson,sendJson};
