import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {compileScript,compileTemplate,parse} from '@vue/compiler-sfc'
import {createSSRApp,defineComponent,h,nextTick,reactive} from 'vue'
import {renderToString} from 'vue/server-renderer'
import {colorInk,fromHSV,normalizeHex,planeAt,popKey,positionColorPopup,toHSV} from './controlColor.js'

test('HSV is lossless at byte precision; grays preserve hue and pointer drags clamp to the plane',()=>{
 for(let r=0;r<=255;r+=17)for(let g=0;g<=255;g+=17)for(let b=0;b<=255;b+=17){
  const hex='#'+[r,g,b].map(n=>n.toString(16).padStart(2,'0')).join('');assert.equal(fromHSV(toHSV(hex)),hex)
 }
 assert.equal(toHSV('#444444',197).h,197)
 assert.equal(normalizeHex(' eeAA01 '),'#eeaa01');assert.equal(normalizeHex('#123'),null)
 assert.equal(colorInk('#ffffff'),'#151517');assert.equal(colorInk('#101010'),'#fff')
 const r={left:10,top:20,width:200,height:100}
 assert.deepEqual(planeAt(110,45,r),{s:50,v:75});assert.deepEqual(planeAt(300,-1,r),{s:100,v:100})
})
test('anchored panel fits below, flips above, stays within a narrow window',()=>{
 for(const [w,h,a] of [[840,620,{top:70,bottom:92,right:755}],[840,620,{top:490,bottom:512,right:825}],[280,280,{top:100,bottom:122,right:278}]]){
  const width=Math.min(w-16,276),r=positionColorPopup(a,{width,height:280},w,h),top=parseFloat(r.top),left=parseFloat(r.left),height=Math.min(280,parseFloat(r.maxHeight))
  assert.ok(top>=8&&top+height<=h-8);assert.ok(left>=8&&left+width<=w-8)
  if(a.top===490)assert.ok(top+height<=a.top-6);else assert.ok(top>=a.bottom)
 }
})
test('Escape is consumed locally; Tab and Shift-Tab keep focus on actionable controls',()=>{
 const first={focus(){this.hit=true}},last={focus(){this.hit=true}};let canceled=0
 const exec=(key,target,shiftKey=false)=>{const e={key,target,shiftKey,preventDefault(){this.prevented=true},stopPropagation(){this.stopped=true}};popKey(e,{first,last,cancel:()=>canceled++});return e}
 assert.equal(exec('Tab',last).prevented,true);assert.ok(first.hit);assert.equal(exec('Tab',first,true).prevented,true);assert.ok(last.hit)
 const esc=exec('Escape',first);assert.ok(esc.prevented&&esc.stopped);assert.equal(canceled,1);assert.equal(exec('ArrowUp',first).prevented,undefined)
})
test('the compiled picker edits locally, rejects malformed HEX, cancels cleanly and applies one canonical update',async()=>{
 const source=readFileSync(new URL('./ControlColorPicker.vue',import.meta.url),'utf8'),filename='ControlColorPicker.vue'
 const {descriptor,errors}=parse(source,{filename});assert.deepEqual(errors,[])
 const sfc=compileScript(descriptor,{id:'picker-test'}),tmpl=compileTemplate({source:descriptor.template.content,filename,id:'picker-test',compilerOptions:{bindingMetadata:sfc.bindings}})
 assert.deepEqual(tmpl.errors,[]);assert.doesNotMatch(descriptor.template.content,/type="color"/)
 for(const mark of ['role="dialog"','data-color-apply','data-color-cancel','data-color-hex','data-channel="h"'])assert.ok(descriptor.template.content.includes(mark),mark)
 // Exercise the real compiled setup function in a Vue instance, with only geometry/focus stubbed.
 const moduleSource=sfc.content.replace(/from (['"])(vue|lucide-vue-next|\.\/controlFieldUtils\.js|\.\/controlColor\.js|\.\/(?:ControlPopupTransition|FloatingGlassPlane)\.vue)\1/g,(_,q,name)=>'from '+JSON.stringify(name.endsWith('.vue')?'data:text/javascript,export default {}':import.meta.resolve(name)))
 const {default:cmp}=await import('data:text/javascript;base64,'+Buffer.from(moduleSource).toString('base64'))
 const props=reactive({modelValue:'#68a9ef',lang:'en'}),messages=[];let api
 const harness=defineComponent({setup(){api=cmp.setup(props,{emit:(...args)=>messages.push(args),expose(){}});return ()=>h('div')}})
 await renderToString(createSSRApp(harness))
 const trigger={isConnected:true,focus(){this.focused=true},getBoundingClientRect:()=>({bottom:220,top:200,right:740}),closest:()=>null}
 api.trigger.value=trigger;api.panel.value={scrollHeight:240,getBoundingClientRect:()=>({width:260})};api.hue.value={focus(){}}
 globalThis.innerWidth=840;globalThis.innerHeight=620
 try{
  const first=api.show();api.dismiss(true);const latest=api.show();await Promise.all([first,latest]);assert.equal(api.open.value,true);assert.ok(!trigger.focused);api.channel('h',245);assert.notEqual(api.color.value,props.modelValue);assert.equal(messages.length,0)
  api.dismiss(true);await nextTick();assert.ok(trigger.focused);assert.equal(messages.length,0)
  await api.show();assert.equal(api.color.value,props.modelValue);api.editHex('#12');api.apply();assert.equal(api.open.value,true);assert.equal(messages.length,0)
  api.editHex('BbCC22');api.apply();await nextTick();assert.equal(api.open.value,false);assert.deepEqual(messages,[['update:modelValue','#bbcc22']])
 }finally{delete globalThis.innerWidth;delete globalThis.innerHeight}
})
