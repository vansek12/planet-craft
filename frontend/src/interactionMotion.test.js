import test from 'node:test'
import assert from 'node:assert/strict'
import { cancelInteraction, revealInteraction, slideSelection, reconcileMotionRows, disposeMotionContainer, motionAllowed, captureMotionBox, morphInteraction, captureSharedMotion, playSharedMotion, revealInteraction as reveal, warmMotionFonts, snapMotionPixel } from './interactionMotion.js'
import { springTrack, sampleSpring } from './springMotion.js'

function node({mode='full',hidden=false,paused=false,osReduce=false,supported=true,duration=''}={}) {
  const calls=[]
  const view={ matchMedia:()=>({matches:osReduce}),getComputedStyle:()=>({
    getPropertyValue:key=>key==='--pc-motion-ease'?'':duration
  }) }
  const element={isConnected:true,ownerDocument:{hidden,defaultView:view,documentElement:{dataset:{motion:mode,paused:String(paused)}}}}
  if (supported) element.animate=(frames,options)=>{
    const a={frames,options,cancelled:0,cancel(){this.cancelled++;this.oncancel?.()}}
    calls.push(a);return a
  }
  return {element,calls}
}
test('visible foreground feedback is finite, uses semantic duration and never hides the resting content',()=>{
  const {element,calls}=node({duration:'.24s'})
  const result=revealInteraction(element,'panel')
  assert.equal(result,calls[0]);assert.equal(result.options.duration,240)
  assert.equal(result.options.fill,'none');assert.equal(result.frames.at(-1).opacity,1)
  assert.ok(result.frames.every(f=>!('scale'in f)&&!('transform'in f)&&!('translate'in f)));assert.match(result.frames.at(-1).clipPath,/^inset\(0 0 0 0\.00px\)$/)
  assert.ok(result.frames[0].opacity>0)
})
test('no effect with reduced/off/hidden state, unsupported browser or detached element',()=>{
  for (const options of [{mode:'reduced'},{mode:'off'},{paused:true},{hidden:true},{osReduce:true},{supported:false}]){
    const {element,calls}=node(options)
    assert.equal(revealInteraction(element,'category'),undefined)
    assert.equal(calls.length,0)
  }
  const {element,calls}=node();element.isConnected=false
  revealInteraction(element);assert.equal(calls.length,0)
  assert.doesNotThrow(()=>revealInteraction(null))
})
test('rapid reselection cancels the previous effect only and a stale completion cannot clear the new one',()=>{
  const {element}=node()
  const a=revealInteraction(element,'panel'), b=revealInteraction(element,'panel')
  assert.equal(a.cancelled,1);a.onfinish()
  cancelInteraction(element);assert.equal(b.cancelled,1)
  cancelInteraction(element);assert.equal(b.cancelled,1)
})
test('honors CSS zero duration, caps overrides, and has a static fallback on compositor failure',()=>{
  const disabled=node({duration:'0ms'});assert.equal(revealInteraction(disabled.element),undefined)
  const {element}=node({duration:'10s'});assert.equal(revealInteraction(element,'results').options.duration,250)
  element.animate=()=>{throw new Error('unavailable')}
  assert.doesNotThrow(()=>revealInteraction(element,'category'))
})
test('invalid effect, CSS ease or already disposed animation cannot break a committed interaction',()=>{
  const {element,calls}=node()
  assert.equal(revealInteraction(element,'toString'),undefined)
  assert.equal(calls.length,0)
  const a=revealInteraction(element);a.cancel=()=>{throw new Error('disposed')}
  assert.doesNotThrow(()=>revealInteraction(element,'panel'))
})


test('directed pages and categories reverse, including during an active game',()=>{
  const {element}=node()
  element.ownerDocument.documentElement.dataset.effectsPaused='true'
  assert.equal(motionAllowed(element),true)
  const forward=revealInteraction(element,'page',1)
  const back=revealInteraction(element,'page',-1)
  assert.notEqual(forward.frames[0].clipPath,back.frames[0].clipPath)
  for(const a of [forward,back])assert.ok(a.frames.every(f=>!('scale'in f)&&!('transform'in f)&&!('translate'in f)))
  assert.equal(forward.cancelled,1)
  assert.equal(back.options.fill,'none')
})

function listFixture(){
  const effects=[],listeners=new Map(),mediaListeners=new Map(),observers=[]
  let reduce=false,contrast=false
  const views=new Map()
  function listenerMap(map){
    return {addEventListener(key,fn){if(!map.has(key))map.set(key,new Set());map.get(key).add(fn)},
      removeEventListener(key,fn){map.get(key)?.delete(fn)}}
  }
  function fire(map,key){for(const cb of [...(map.get(key)||[])])cb()}
  const doc={hidden:false,...listenerMap(listeners)}
  const view={...listenerMap(views),matchMedia(query){return {
    get matches(){return query.includes('forced-colors')?contrast:reduce},...listenerMap(mediaListeners)
  }},getComputedStyle(el){return {position:'relative',backgroundColor:'rgba(255,255,255,.05)',borderRadius:'8px',
    getPropertyValue(key){return key==='--pc-selection-color'?'#ffffff0d':''}}},
  MutationObserver:class{
    constructor(fn){this.fn=fn}
    observe(){observers.push(this)}
    disconnect(){const i=observers.indexOf(this);if(i>=0)observers.splice(i,1)}
  }}
  doc.defaultView=view
  doc.documentElement={ownerDocument:doc,dataset:{motion:'full',paused:'false',effectsPaused:'true'}}
  function make(x=0,y=0,w=100,h=32){
    const attrs=new Map(),local=new Map()
    const el={ownerDocument:doc,namespaceURI:'http://www.w3.org/1999/xhtml',isConnected:true,parent:null,children:[],style:{},x,y,w,h,...listenerMap(local),
      setAttribute(k,v){attrs.set(k,v)},getAttribute(k){return attrs.get(k)??null},hasAttribute(k){return attrs.has(k)},
      removeAttribute(k){attrs.delete(k)},appendChild(child){this.children.push(child);child.parent=this;child.isConnected=true},
      remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);this.parent=null;this.isConnected=false},
      contains(child){return this.children.some(c=>child===c||c.contains(child))},
      querySelectorAll(selector){const a=selector.slice(1,-1);return this.children.flatMap(c=>[...(c.hasAttribute(a)?[c]:[]),...c.querySelectorAll(selector)])},
      getBoundingClientRect(){const left=this.x,top=this.y;return {left,top,right:left+this.w,bottom:top+this.h,width:this.w,height:this.h}},getClientRects(){return [this.getBoundingClientRect()]},
      animate(frames,options){const effect={frames,options,id:options.id,cancelled:0,cancel(){this.cancelled++;this.oncancel?.()}};effects.push(effect);return effect}
    }
    return el
  }
  doc.createElement=()=>{const el=make();el.getBoundingClientRect=()=>{const x=Number.parseFloat(el.style.left),y=Number.parseFloat(el.style.top),w=Number.parseFloat(el.style.width),h=Number.parseFloat(el.style.height);return {left:x,top:y,right:x+w,bottom:y+h,width:w,height:h}};return el}
  const container=make(0,0,180,180)
  function add(key,y,holder=container){const el=make(0,y,100,32);el.setAttribute('data-motion-key',key);el.setAttribute('data-pc-selection-target','');holder.appendChild(el);return el}
  return {container,add,effects,doc,make,observers,hide(){doc.hidden=true;fire(listeners,'visibilitychange')},mode(m){doc.documentElement.dataset.motion=m;for(const o of [...observers])o.fn()},reduce(v){reduce=v;fire(mediaListeners,'change')},contrast(v){contrast=v;fire(mediaListeners,'change')}}
}
test('keyed results record first render, animate new descendants only, and ignore retained data refreshes',()=>{
 const f=listFixture(),group=f.make(),a=f.add('a',0,group);f.doc.documentElement.dataset.effectsPaused='false';f.container.appendChild(group)
 reconcileMotionRows(f.container)
 assert.equal(f.effects.length,0)
 const b=f.add('b',32,group)
 reconcileMotionRows(f.container);assert.equal(f.effects.length,1);assert.equal(f.effects[0].id,'pc-row-enter')
 reconcileMotionRows(f.container);assert.equal(f.effects.length,1)
 f.effects[0].onfinish()
 group.children=[b,a];b.y=0;a.y=32
 reconcileMotionRows(f.container);assert.equal(f.effects.length,3);assert.ok(f.effects.slice(-2).every(e=>e.id==='pc-row-move'))
 reconcileMotionRows(f.container);assert.equal(f.effects.length,3)
 disposeMotionContainer(f.container)
 assert.ok(f.effects.slice(-2).every(e=>e.cancelled===1));assert.equal(f.observers.length,0)
})
test('selected decoration is ephemeral, pointer/ARIA-neutral, and reverses without restarting the same key',()=>{
 const f=listFixture(),a=f.add('a',0),b=f.add('b',32),c=f.add('c',64)
 assert.equal(slideSelection(f.container,a,'a'),undefined)
 const first=slideSelection(f.container,b,'b')
 assert.equal(f.container.children.length,4)
 let overlay=f.container.children.at(-1)
 assert.equal(overlay.getAttribute('aria-hidden'),'true')
 assert.ok(b.hasAttribute('data-pc-selection-transient'))
 assert.equal(slideSelection(f.container,b,'b'),undefined);assert.equal(f.effects.length,1)
 // Simulate the decoration's painted location during travel.
 overlay.getBoundingClientRect=()=>({left:0,top:15,width:100,height:32,bottom:47,right:100})
 const next=slideSelection(f.container,c,'c')
 assert.equal(first.cancelled,1);assert.equal(next.frames[0].transform,'translate(0px,-49px) scale(1,1)')
 assert.equal(f.container.children.length,4)
 first.onfinish();assert.ok(c.hasAttribute('data-pc-selection-transient'))
 next.onfinish();assert.equal(f.container.children.length,3)
 assert.equal(c.hasAttribute('data-pc-selection-transient'),false)
 assert.equal(f.container.hasAttribute('data-pc-motion-selection'),false)
 assert.equal(f.observers.length,0)
})
test('reduced mode changes and hidden document interrupt active WAAPI and restore selected fill immediately',()=>{
 for (const stop of [f=>f.mode('off'),f=>f.hide(),f=>f.reduce(true),f=>f.contrast(true)]){
  const f=listFixture(),a=f.add('a',0),b=f.add('b',32)
  slideSelection(f.container,a,'a')
  const animation=slideSelection(f.container,b,'b')
  stop(f)
  assert.equal(animation.cancelled,1)
  assert.equal(f.container.children.length,2)
  assert.equal(b.hasAttribute('data-pc-selection-transient'),false)
  assert.equal(f.observers.length,0)
 }
 const f=listFixture(),el=f.add('a',0),animation=revealInteraction(el,'page',1)
 f.mode('reduced');assert.equal(animation.cancelled,1)
})
test('no disconnected/large jump or differently shaped target creates a selection overlay',()=>{
 const f=listFixture(),a=f.add('a',0),b=f.add('b',32);b.h=90
 slideSelection(f.container,a,'a')
 assert.equal(slideSelection(f.container,b,'b'),undefined);assert.equal(f.effects.length,0)
 slideSelection(f.container,null,null)
 f.reduce(true);b.h=32;slideSelection(f.container,b,'b');slideSelection(f.container,a,'a')
 assert.equal(f.effects.length,0)
 disposeMotionContainer(f.container)
})


test('physical spring has finite bounded samples, analytically carries velocity through a reversal and settles exactly',()=>{
 const first=springTrack(0,40,0,{duration:350,frequency:30,damping:.80})
 const point=first.sample(55),reverse=springTrack(point.value,0,point.velocity,{duration:350,frequency:30,damping:.80})
 assert.equal(reverse.sample(0).value,point.value);assert.equal(reverse.sample(0).velocity,point.velocity)
 assert.ok(reverse.sample(1).value>point.value,'positive momentum survives new negative destination')
 assert.ok(first.sample(350).value===40&&reverse.sample(350).value===0)
 for(let t=0;t<=350;t++){assert.ok(first.sample(t).value<=42.2);assert.ok(reverse.sample(t).value>=-point.value*.055)}
 const model=sampleSpring({x:2,y:4},{x:0,y:0},{},{duration:999},v=>({translate:v.x+'px '+v.y+'px'}))
 assert.ok(model.duration<=450&&model.frames.length<=57);assert.equal(model.frames.at(-1).offset,1)
})
test('same-node real-state morph dedupes equal keys and accepts old baseline after a long idle',()=>{
 const f=listFixture(),el=f.add('thumb',0),clock=Date.now
 el.setAttribute('data-pc-shared-kind','surface')
 let time=1000;Date.now=()=>time
 try {
   assert.equal(morphInteraction(el,false,{profile:'control',scale:false}),undefined)
   time+=5000;el.x=20
   const first=morphInteraction(el,true,{profile:'control',scale:false})
   assert.ok(first);assert.equal(first.frames[0].transform,'translate(-20px,0px) scale(1,1)')
   assert.equal(morphInteraction(el,true,{profile:'control',scale:false}),undefined)
   first.currentTime=55;el.x=0
   const second=morphInteraction(el,false,{profile:'control',scale:false})
   assert.equal(first.cancelled,1);assert.ok(second)
   const x=Number(second.frames[0].transform.match(/translate\(([-.\d]+)px/)[1]);assert.ok(x>0&&x<20,'starts from the in-flight painted position, not old final box')
   second.onfinish();assert.equal(second.cancelled,1);assert.equal(second.options.fill,'none')
 }finally{Date.now=clock}
})
test('shared transitions only use explicit same-document keys once and reject stale/unknown data',()=>{
 const f=listFixture(),source=f.add('source',0),destination=f.add('destination',64)
 source.setAttribute('data-pc-shared','instance:foo:icon');destination.setAttribute('data-pc-shared','instance:foo:icon')
 const snapshot=captureSharedMotion(source,{prefix:'instance:foo:'});assert.equal(snapshot.anchors.length,1)
 const effects=playSharedMotion(snapshot,destination);assert.equal(effects.length,1)
 assert.equal(playSharedMotion(snapshot,destination).length,0)
 const wrong=captureSharedMotion(source,{keys:['missing']});assert.equal(wrong.anchors.length,0)
 const stale=captureSharedMotion(source);stale.capturedAt-=3000;assert.equal(playSharedMotion(stale,destination).length,0)
 effects[0].onfinish();assert.equal(effects[0].cancelled,1)
 assert.equal(f.observers.length,0)
})
test('max profile supports a bounded cinematic route and real completion effect is suppressed during gameplay',()=>{
 const f=listFixture(),el=f.add('page',0)
 f.doc.documentElement.dataset.motionLevel='max'
 const flight=reveal(el,'page',{direction:-1,view:'catalog'})
 assert.ok(flight.frames.length>10);assert.ok(flight.frames[0].clipPath.startsWith('inset('));assert.ok(flight.frames.every(f=>!f.transform&&!f.scale&&!f.translate))
 assert.equal(reveal(el,'complete'),undefined)
 f.doc.documentElement.dataset.effectsPaused='false'
 const success=reveal(el,'complete');assert.equal(success?.id,'pc-light-burst');assert.ok(el.children.some(n=>n.className==='pc-light-burst-paint'))
 f.reduce(true);assert.equal(success.cancelled,1);assert.equal(f.observers.length,0);assert.ok(!el.children.some(n=>n.className==='pc-light-burst-paint'))
})
test('structural reconcile moves existing visible keys after actual insertion and staggering starts from the entrance pose',()=>{
 const f=listFixture();Object.assign(f.doc.documentElement.dataset,{motionLevel:'max',effectsPaused:'false'})
 const a=f.add('a',0);reconcileMotionRows(f.container)
 a.y=32;const b=f.add('new',0);f.container.children=[b,a]
 reconcileMotionRows(f.container,{structural:true});assert.equal(f.effects.length,2)
 assert.ok(f.effects.some(e=>e.id==='pc-row-enter'))
 assert.ok(f.effects.some(e=>e.id==='pc-row-move'))
 disposeMotionContainer(f.container)
 assert.equal(f.observers.length,0)
})


test('font readiness suppresses first animation, does not queue replay, accepts next interaction',async()=>{
 const {element,calls}=node()
 let resolve
 const ready=new Promise(r=>resolve=r)
 element.ownerDocument.fonts={ready,status:'loading'}
 assert.equal(warmMotionFonts(element.ownerDocument),false)
 assert.equal(revealInteraction(element,'page'),undefined)
 assert.equal(calls.length,0)
 element.ownerDocument.fonts.status='loaded';resolve();await ready;await Promise.resolve()
 assert.equal(calls.length,0)
 assert.ok(warmMotionFonts(element.ownerDocument));assert.ok(revealInteraction(element,'page'))
})
test('real text-bearing menu and matched search/title content never scale or transform glyphs',()=>{
 const f=listFixture(),source=f.add('source',0),title=f.add('title',48)
 source.tagName='DIV';source.setAttribute('data-pc-shared','workspace-search');source.setAttribute('data-pc-shared-kind','text')
 title.tagName='H1';title.setAttribute('data-pc-shared','workspace-search');title.setAttribute('data-pc-shared-kind','text')
 title.x=18.4;title.y=48.2;f.doc.defaultView.devicePixelRatio=1.25
 const a=playSharedMotion(captureSharedMotion(source),title)[0];assert.ok(a)
 assert.ok(a.frames.every(fr=>!('scale'in fr)&&!('transform'in fr)&&!('translate'in fr)))
 for(const fr of a.frames.slice(0,-1)){const l=parseFloat(fr.left),t=parseFloat(fr.top)
  if(l)assert.ok(Math.abs((title.x+l)*1.25-Math.round((title.x+l)*1.25))<1e-8)
  if(t)assert.ok(Math.abs((title.y+t)*1.25-Math.round((title.y+t)*1.25))<1e-8)
 }
 a.onfinish();assert.equal(title.hasAttribute('data-pc-glyph-motion'),false)
 const menu=f.add('menu',70);menu.textContent='Поделиться сборкой';menu.tagName='SECTION'
 const b=morphInteraction(menu,captureMotionBox(source),{kind:'popover',profile:'menu'});assert.ok(b)
 assert.ok(b.frames.every(fr=>!fr.transform&&!fr.scale&&!fr.translate))
 f.reduce(true);assert.equal(b.cancelled,1)
 assert.equal(snapMotionPixel(1.13,1.25),.8)
})
test('actual artwork retains scale, but a marked wrapper containing live text cannot get glyph scaling',()=>{
 const f=listFixture(),a=f.add('a',0),b=f.add('b',64);a.w=18;b.w=48
 a.tagName=b.tagName='IMG'
 const image=morphInteraction(b,captureMotionBox(a),{kind:'shared'});assert.ok(image?.frames[0].transform.includes('scale('))
 image.onfinish();assert.equal(image.cancelled,1)
 const text=f.add('text',40);text.textContent='Minecraft 26.3';text.setAttribute('data-pc-shared-kind','image')
 const safe=morphInteraction(text,captureMotionBox(a),{kind:'shared'});assert.ok(safe)
 assert.ok(safe.frames.every(fr=>!fr.transform&&!fr.scale&&!fr.translate))
 safe.onfinish()
})

test('one shared container measurement and no second visibility/style reads for an unchanged list',()=>{
 const f=listFixture();f.doc.documentElement.dataset.effectsPaused='false'
 const count={container:0,row:0,style:0,query:0}
 for(let i=0;i<80;i++){const row=f.add(String(i),i*32),rect=row.getBoundingClientRect;row.getBoundingClientRect=function(){count.row++;return rect.call(this)}}
 const rect=f.container.getBoundingClientRect,query=f.container.querySelectorAll,style=f.doc.defaultView.getComputedStyle
 f.container.getBoundingClientRect=function(){count.container++;return rect.call(this)}
 f.container.querySelectorAll=function(s){count.query++;return query.call(this,s)}
 f.doc.defaultView.getComputedStyle=function(el){count.style++;return style(el)}
 reconcileMotionRows(f.container)
 assert.deepEqual(count,{container:1,row:80,style:0,query:1})
 for(const k of Object.keys(count))count[k]=0
 reconcileMotionRows(f.container)
 assert.deepEqual(count,{container:1,row:80,style:0,query:1})
 assert.equal(f.effects.length,0)
})
test('Minecraft-active list commits new rows without decorative geometry or WAAPI',()=>{
 const f=listFixture();const one=f.add('one',0);let rects=0
 one.getBoundingClientRect=()=>{rects++;throw Error('decorative measure while gaming')}
 reconcileMotionRows(f.container)
 const two=f.add('two',32);two.getBoundingClientRect=one.getBoundingClientRect
 reconcileMotionRows(f.container,{structural:true});assert.equal(rects,0);assert.equal(f.effects.length,0);assert.equal(f.container.children.length,2)
})

test('Liquid Glass carries only the empty optical seat between navigation rows',()=>{
 const f=listFixture(),a=f.add('appearance',0),b=f.add('home',32)
 f.doc.documentElement.dataset.theme='liquid-glass'
 const create=f.doc.createElement
 f.doc.createElement=(...args)=>{const el=create(...args);el.classList={add(c){el.className+=' '+c}};return el}
 const clone=f.make();let clones=0
 const plane={cloneNode(deep){assert.equal(deep,true);clones++;return clone}}
 b.matches=()=>true;b.querySelector=selector=>selector===':scope > .pc-wxperia-plane'?plane:null
 b.cloneNode=()=>assert.fail('never copy the button or its accessible label')
 slideSelection(f.container,a,'appearance');const animation=slideSelection(f.container,b,'home')
 const overlay=f.container.children.find(el=>el.className?.includes('pc-optic-selection'))
 assert.equal(clones,1);assert.deepEqual(overlay.children,[clone]);assert.equal(overlay.getAttribute('aria-hidden'),'true')
 animation.onfinish();assert.ok(!f.container.contains(overlay));assert.equal(b.hasAttribute('data-pc-selection-transient'),false)
})
