import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {createControlHost,createControlClient} from './controlTransport.js';

function bus(){
  const listeners=new Map(),history=[];let skip=()=>false;
  const event={
    async listen(name,cb,{target}){assert.equal(target.kind,'WebviewWindow');const k=target.label+':'+name;if(!listeners.has(k))listeners.set(k,new Set());listeners.get(k).add(cb);return ()=>listeners.get(k)?.delete(cb);},
    async emitTo(to,name,msg){assert.equal(to.kind,'WebviewWindow');history.push({to:to.label,name,msg:structuredClone(msg)});if(skip(msg))return;for(const cb of listeners.get(to.label+':'+name)||[])queueMicrotask(()=>cb({payload:structuredClone(msg)}));}
  };
  return {api:{event},history,drop:fn=>{skip=fn},listeners};
}
const opts={helloMs:10,startMs:550,leaseMs:700,pingMs:80,patchMs:155,actionMs:500};
const wait=async fn=>{for(let i=0;i<80;i++){if(fn())return;await delay(5);}assert.fail('condition not met');};
function setup(){
  const b=bus(), snaps=[], errors=[], active=[], calls=[],settings={name:'a',wallpaper:'fixture asset'},data={theme:'graphite'};let projected=0;
  const host=createControlHost(b.api,{
    snapshot(){projected++;return {settings,...data};},
    patch(k,v){if(k!=='name')throw Error('private data');settings[k]=v;calls.push(k);},
    async action(k,args){if(k==='delay')await delay(15);calls.push([k,...args]);return args.length;},
    onActive(v){active.push(v);}
  },opts);
  const connect=()=>createControlClient(b.api,{onSnapshot:s=>snaps.push(s),onError:e=>errors.push(e)},opts);
  return {...b,host,connect,snaps,errors,active,calls,settings,data,projected:()=>projected};
}
test('targeted handshake survives late host; no host work while inactive; ordered settings & actions',async()=>{
  const x=setup(),c=x.connect();
  try{
    await x.host.publish();assert.equal(x.projected(),0);
    const ready=c.start();await delay(22);await x.host.start();await ready;
    assert.deepEqual(x.active,[true]);assert.equal(x.snaps.at(-1).settings.name,'a');
    const req=[c.action('delay',['arg']),c.patch('name','b'),c.patch('name','c')];
    assert.deepEqual(await Promise.all(req),[1,null,null]);assert.deepEqual(x.calls,[['delay','arg'],'name','name']);assert.equal(x.snaps.at(-1).settings.name,'c');
    const change=x.history.filter(x=>x.msg.op==='delta');assert.ok(change.length>=2);assert.ok(change.every(c=>!Object.hasOwn(c.msg.settings.put,'wallpaper')));
    await assert.rejects(c.patch('forbidden','secret'),{code:'CONTROL_REQUEST_REJECTED'});assert.doesNotMatch(JSON.stringify(x.history.filter(e=>e.msg.op==='ack')),/private data|secret/);
    c.dispose();await wait(()=>x.active.at(-1)===false);const n=x.projected();await x.host.publish();assert.equal(x.projected(),n);
  }finally{c.dispose();x.host.dispose();}
});
test('lost diff resyncs; old revision cannot overwrite; duplicate command is not re-run',async()=>{
  const x=setup(),c=x.connect();try{
    await x.host.start();await c.start();let lost=false;x.drop(m=>{if(!lost&&m.op==='delta'){lost=true;return true;}return false;});
    x.data.some='one';await x.host.publish();x.data.more='two';await x.host.publish();await wait(()=>x.snaps.at(-1).more==='two');assert.equal(x.snaps.at(-1).some,'one');
    const old=x.history.find(e=>e.msg.op==='state');await x.api.event.emitTo({kind:'WebviewWindow',label:'control'},old.name,old.msg);await delay(5);assert.equal(x.snaps.at(-1).more,'two');
    await c.action('single',[]);const m=x.history.find(e=>e.msg.op==='request');await x.api.event.emitTo({kind:'WebviewWindow',label:'main'},m.name,m.msg);await delay(5);assert.deepEqual(x.calls,[['single']]);
  }finally{c.dispose();x.host.dispose();}
});
test('bounded lost-ack rejects without replay; late stale ack cannot resolve a later operation',async()=>{
  const x=setup(),c=x.connect();try{
    await x.host.start();await c.start();x.drop(m=>m.op==='ack');const timed=c.patch('name','once');const queued=c.action('never',[]);const asserts=Promise.all([assert.rejects(timed,{code:'CONTROL_REQUEST_TIMEOUT'}),assert.rejects(queued,{code:'CONTROL_SESSION_ENDED'})]);
    await Promise.all([asserts,delay(210)]);assert.deepEqual(x.calls,['name']);
    const old=x.history.find(e=>e.msg.op==='ack');x.drop(()=>false);await c.start();await x.api.event.emitTo({kind:'WebviewWindow',label:'control'},old.name,old.msg);assert.equal(await c.action('new',['ok']),1);
    assert.deepEqual(x.active,[true,false,true]);
  }finally{c.dispose();x.host.dispose();}
});
test('lease expires without a close notification, session can rejoin; listeners released',async()=>{
  const x=setup(),c=x.connect();try{
    await x.host.start();await c.start();x.drop(m=>m.op==='ping'||m.op==='bye');c.dispose();await delay(1100);assert.deepEqual(x.active,[true,false]);const c2=x.connect();try{await c2.start();assert.equal(x.active.at(-1),true);}finally{c2.dispose();}
  }finally{x.host.dispose();c.dispose();}assert.equal([...x.listeners.values()].reduce((n,s)=>n+s.size,0),0);
});
test('dispose while connecting rejects startup',async()=>{
  const x=setup(),c=x.connect();const joining=c.start();c.dispose();await assert.rejects(joining,{code:'CONTROL_CLOSED'});await delay(2);assert.equal([...x.listeners.values()].reduce((n,s)=>n+s.size,0),0);
});
