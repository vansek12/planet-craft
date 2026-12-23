// Targeted settings-window bridge. Only the main window owns persistence/IPC.
// This protocol correlates two trusted local webviews. A session is not an ACL:
// the host MUST project public state and validate every setting and named action.
const TO_MAIN='pc:control:request', TO_CONTROL='pc:control:reply', V=1;
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const safe=k=>k!=='__proto__'&&k!=='constructor'&&k!=='prototype';
const obj=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
const noop=()=>{};
const err=code=>Object.assign(new Error(code),{code});
const json=v=>JSON.parse(JSON.stringify(v));
const token=()=>globalThis.crypto.randomUUID();
const idOK=s=>typeof s==='string'&&s.length>=16&&s.length<=100;
function timer(fn,ms,repeat=false){const t=(repeat?setInterval:setTimeout)(fn,ms);t.unref?.();return t;}
function pending(){let resolve,reject;const promise=new Promise((y,n)=>{resolve=y;reject=n});return {promise,resolve,reject};}
function target(label){return {kind:'WebviewWindow',label};}
function send(tauri,to,name,msg){return Promise.resolve().then(()=>tauri.event.emitTo(target(to),name,{...msg,v:V}));}
function listen(tauri,to,name,fn){return tauri.event.listen(name,e=>{if(e?.payload?.v===V)fn(e.payload);},{target:target(to)});}
function delta(before,after){
  const put={},del=[];
  for(const k of Object.keys(after))if(safe(k)&&(!own(before,k)||JSON.stringify(before[k])!==JSON.stringify(after[k])))put[k]=after[k];
  for(const k of Object.keys(before))if(safe(k)&&!own(after,k))del.push(k);
  return {put,del};
}
function applyDelta(before,d){const out={...before};for(const k of d.del)if(safe(k))delete out[k];for(const k of Object.keys(d.put))if(safe(k))out[k]=d.put[k];return out;}
const dirty=d=>d.del.length>0||Object.keys(d.put).length>0;
const extras=s=>{const {settings,...rest}=s;return rest;};
export function createControlHost(tauri,h,opt={}){
  const lease=opt.leaseMs??90000, candidates=new Map();
  let active=null,disposed=false,starting=null,off=null,sweeper;
  function flip(b){try{h.onActive?.(b);}catch{/* Lifecycle hint, not authority. */}}
  function drop(){if(active){active=null;flip(false);}}
  const curr=s=>!disposed&&active===s;
  function emit(s,msg){return send(tauri,'control',TO_CONTROL,{sid:s.sid,nonce:s.nonce,...msg});}
  function publish(force=false){
    const s=active;if(!s||disposed)return Promise.resolve();
    // Serialize diff bases as well as sends. An obsolete snapshot must never win.
    const job=async()=>{
      if(!curr(s))return;const state=json(await h.snapshot());if(!curr(s))return;
      if(!obj(state)||!obj(state.settings))throw err('CONTROL_INVALID_SNAPSHOT');
      const rev=s.rev+1;
      if(force||!s.cache){await emit(s,{op:'state',rev,state});}
      else {const settings=delta(s.cache.settings,state.settings),extra=delta(extras(s.cache),extras(state));
        if(!dirty(settings)&&!dirty(extra))return;
        await emit(s,{op:'delta',base:s.rev,rev,settings,extra});}
      if(curr(s)){s.rev=rev;s.cache=state;}
    };
    const next=s.out.then(job);s.out=next.catch(noop);return next;
  }
  function age(){const now=Date.now();for(const [id,c] of candidates)if(now-c.seen>lease)candidates.delete(id);if(active&&now-active.seen>lease)drop();}
  function recv(m){
    if(disposed||!idOK(m.sid))return;age();
    if(m.op==='hello'){
      let c=active?.sid===m.sid?active:candidates.get(m.sid);
      if(!c){if(candidates.size>=16)candidates.delete(candidates.keys().next().value);c={sid:m.sid,nonce:token(),seen:Date.now()};candidates.set(m.sid,c);}
      emit(c,{op:'challenge'}).catch(noop);return;
    }
    const s=active;
    if(m.op==='accept'){
      const c=candidates.get(m.sid);
      if(c&&c.nonce===m.nonce){
        drop();candidates.clear();active={...c,seen:Date.now(),rev:0,expected:1,out:Promise.resolve(),work:Promise.resolve(),cache:null};flip(true);
        // onActive may have called publish already; at least one full snapshot is required.
        publish(true).catch(noop);
      }else if(s?.sid===m.sid&&s.nonce===m.nonce){s.seen=Date.now();publish(true).catch(noop);}
      return;
    }
    if(!s||s.sid!==m.sid||s.nonce!==m.nonce){
      if(m.op==='ping'||m.op==='request'||m.op==='sync')send(tauri,'control',TO_CONTROL,{op:'reset',sid:m.sid,nonce:m.nonce}).catch(noop);
      return;
    }
    s.seen=Date.now();
    if(m.op==='bye'){drop();return;}
    if(m.op==='ping')return;
    if(m.op==='sync'){publish(true).catch(noop);return;}
    if(m.op!=='request'||!Number.isSafeInteger(m.seq)||m.seq!==s.expected)return;
    ++s.expected; // duplicate deliveries or duplicate confirmations must not repeat actions
    const run=async()=>{
      if(!curr(s))return;
      try{
        let result;
        if(m.method==='patch'&&typeof m.key==='string'&&safe(m.key)&&own(m,'value'))result=await h.patch(m.key,m.value);
        else if(m.method==='action'&&typeof m.name==='string'&&safe(m.name)&&Array.isArray(m.args))result=await h.action(m.name,m.args);
        else throw err('CONTROL_BAD_REQUEST');
        if(!curr(s))return;
        // A state-transfer failure is distinct from a failed mutation. Never replay it here.
        try{await publish();}catch{if(curr(s))await emit(s,{op:'resync'}).catch(noop);}
        if(curr(s))await emit(s,{op:'ack',seq:m.seq,ok:true,result:result===undefined?null:json(result)});
      }catch{if(curr(s))await emit(s,{op:'ack',seq:m.seq,ok:false}).catch(noop);}
    };
    s.work=s.work.then(run,run).catch(noop);
  }
  function start(){
    if(disposed)return Promise.reject(err('CONTROL_CLOSED'));
    if(!starting)starting=Promise.resolve().then(()=>listen(tauri,'main',TO_MAIN,recv)).then(unlisten=>{
      if(disposed){unlisten();throw err('CONTROL_CLOSED');}off=unlisten;sweeper=timer(age,Math.min(15000,Math.max(20,lease/2)),true);
    }).catch(e=>{starting=null;throw e;});
    return starting;
  }
  function dispose(){if(disposed)return;disposed=true;clearInterval(sweeper);if(active)emit(active,{op:'reset'}).catch(noop);drop();candidates.clear();off?.();off=null;}
  return {start,publish:()=>publish(),dispose};
}
export function createControlClient(tauri,h,opt={}){
  const helloMs=opt.helloMs??300,startMs=opt.startMs??9000,patchMs=opt.patchMs??12000,actionMs=opt.actionMs??180000,pingMs=opt.pingMs??12000;
  let sid=token(),nonce=null,closed=false,listener=null,off=null,greeting=null,helloTimer,helloLimit,pulse,ack=null,seq=0,rev=0,state=null,queue=Promise.resolve(),syncing=false;
  const post=msg=>send(tauri,'main',TO_MAIN,{sid,nonce,...msg});
  function warn(e){try{h.onError?.(e);}catch{/* error notification is optional */}}
  function clearGreeting(){clearInterval(helloTimer);clearTimeout(helloLimit);const g=greeting;greeting=null;return g;}
  function breakSession(e,notify=true){
    if(ack){clearTimeout(ack.timeout);ack.reject(e);ack=null;}
    clearGreeting()?.reject(e);clearInterval(pulse);sid=token();nonce=null;seq=rev=0;state=null;syncing=false;
    if(notify&&!closed)warn(e);
  }
  function requestSync(){if(!syncing){syncing=true;post({op:'sync'}).catch(()=>{syncing=false;});}}
  function recv(m){
    if(closed||m.sid!==sid)return;
    if(m.op==='challenge'&&greeting&&idOK(m.nonce)){nonce=m.nonce;post({op:'accept'}).catch(noop);return;}
    if(!nonce||nonce!==m.nonce)return;
    if(m.op==='reset'){breakSession(err('CONTROL_HOST_DISCONNECTED'));if(!closed)start().catch(noop);return;}
    if(m.op==='resync'){requestSync();return;}
    if(m.op==='ack'){
      if(!ack||ack.seq!==m.seq)return;clearTimeout(ack.timeout);const a=ack;ack=null;
      if(m.ok===true)a.resolve(m.result);else{const e=err('CONTROL_REQUEST_REJECTED');a.reject(e);warn(e);}return;
    }
    if(!Number.isSafeInteger(m.rev)||m.rev<=rev)return;
    if(m.op==='state'&&obj(m.state)&&obj(m.state.settings))state=m.state;
    else if(m.op==='delta'){
      if(!state||m.base!==rev){requestSync();return;}
      if(!obj(m.extra?.put)||!Array.isArray(m.extra.del)||!obj(m.settings?.put)||!Array.isArray(m.settings.del)){requestSync();return;}
      state={...applyDelta(extras(state),m.extra),settings:applyDelta(state.settings,m.settings)};
    }else return;
    rev=m.rev;syncing=false;
    // Keep an immutable protocol baseline even if the UI edits its projected model.
    try{h.onSnapshot?.(json(state));}catch{warn(err('CONTROL_SNAPSHOT_HANDLER'));}
    if(greeting){clearGreeting().resolve();clearInterval(pulse);pulse=timer(()=>post({op:'ping'}).catch(noop),pingMs,true);}
  }
  function start(){
    if(closed)return Promise.reject(err('CONTROL_CLOSED'));if(state)return Promise.resolve();if(greeting)return greeting.promise;
    const g=greeting=pending(),id=sid;
    const fail=()=>{if(sid===id&&!closed)breakSession(err('CONTROL_CONNECT_TIMEOUT'));};
    helloLimit=timer(fail,startMs);
    if(!listener)listener=Promise.resolve().then(()=>listen(tauri,'control',TO_CONTROL,recv)).then(fn=>{if(closed){fn();throw err('CONTROL_CLOSED');}off=fn;}).catch(e=>{listener=null;throw e;});
    listener.then(()=>{if(sid!==id||closed||!greeting)return;const hello=()=>post({op:'hello'}).catch(noop);hello();helloTimer=timer(hello,helloMs,true);},fail);
    return g.promise;
  }
  function request(data,ms){
    if(closed)return Promise.reject(err('CONTROL_CLOSED'));const id=sid;
    // Serialize requests rather than allowing an older slider change to overtake a later one.
    const run=async()=>{
      if(id!==sid||closed)throw err('CONTROL_SESSION_ENDED');await start();if(id!==sid||closed)throw err('CONTROL_SESSION_ENDED');
      const seqNo=++seq,p=pending();ack={...p,seq:seqNo,timeout:timer(()=>{if(ack?.seq===seqNo&&id===sid)breakSession(err('CONTROL_REQUEST_TIMEOUT'));},ms)};
      post({op:'request',seq:seqNo,...data}).catch(()=>{if(id===sid&&ack?.seq===seqNo)breakSession(err('CONTROL_SEND_FAILED'));});
      return p.promise;
    };
    const next=queue.then(run);queue=next.catch(noop);return next;
  }
  function dispose(){
    if(closed)return;closed=true;if(nonce)post({op:'bye'}).catch(noop);
    breakSession(err('CONTROL_CLOSED'),false);off?.();off=null;globalThis.removeEventListener?.('pagehide',dispose);
  }
  globalThis.addEventListener?.('pagehide',dispose,{once:true});
  return {start,dispose,patch:(key,value)=>request({method:'patch',key,value},patchMs),action:(name,args=[])=>request({method:'action',name,args},actionMs)};
}
