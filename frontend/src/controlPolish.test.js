import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {compileScript,compileTemplate,parse} from '@vue/compiler-sfc'
import {createRenderer,createSSRApp,defineComponent,h,nextTick,reactive} from 'vue'
import {renderToString} from 'vue/server-renderer'
import {searchSettings,settingSearchTerms} from './controlSchema.js'
import {MESSAGES} from './language.js'
import {composingKey,plainControlKey} from './controlFieldUtils.js'

function compile(name){
 const filename=name+'.vue',src=readFileSync(new URL(filename,import.meta.url),'utf8'),{descriptor,errors}=parse(src,{filename});assert.deepEqual(errors,[])
 const s=compileScript(descriptor,{id:name})
 assert.deepEqual(compileTemplate({source:descriptor.template.content,filename,id:name,compilerOptions:{bindingMetadata:s.bindings}}).errors,[])
 return s.content
}
async function loadComponent(name){
 const motion='data:text/javascript,export const slideSelection=()=>{},disposeMotionContainer=()=>{},revealInteraction=()=>{},cancelInteraction=()=>{},installInteractiveFeedback=()=>()=>{}'
 const src=compile(name).replace(/^import ['"].+\.css['"];?\s*$/gm,'').replace(/from (['"])(vue|lucide-vue-next|\.\/controlColor\.js|\.\/controlFieldUtils\.js|\.\/interactionMotion\.js|\.\/hotkeys\.js|\.\/controlRangePolish\.js)\1/g,(_,q,spec)=>'from '+JSON.stringify(spec.endsWith('interactionMotion.js')?motion:import.meta.resolve(spec)))
 return (await import('data:text/javascript;base64,'+Buffer.from(src).toString('base64'))).default
}
const event=(key,extras={})=>({key,...extras,preventDefault(){this.defaultPrevented=true},stopPropagation(){this.stopped=true}})

test('both local/global metadata search real description words and omit unavailable conditional rows',()=>{
 assert.ok(searchSettings('не переносятся').some(r=>r.key==='appDirTitle'))
 assert.ok(searchSettings('скорость экрана').some(r=>r.key==='motionTitle'))
 // The Performance Center now has a real, searchable Memory section as
 // well as the independently searchable RAM slider. Exact title ranks first.
 assert.deepEqual(searchSettings('оперативная память'),[{key:'performanceMemory',tab:'java'},{key:'allocatedMemoryTitle',tab:'java'}])
 assert.equal(searchSettings('выделенная память')[0].key,'allocatedMemoryTitle')
 assert.ok(searchSettings('понижение прозрачности').some(r=>r.key==='glassReduceTransparency'))
 assert.equal(MESSAGES.ru.glassReduceTransparency,'Уменьшение прозрачности')
 assert.equal(settingSearchTerms('glassMatte',{theme:'dark'}),null)
 assert.ok(searchSettings('frosting',{theme:'liquid-glass'}).some(r=>r.key==='glassMatte'))
 assert.equal(settingSearchTerms('rpcDemo',{discordRpc:false}),null)
 assert.ok(searchSettings('local preview',{discordRpc:true}).some(r=>r.key==='rpcDemo'))
 assert.ok(settingSearchTerms('customBgTitle',{}).includes('background'))
 assert.ok(settingSearchTerms('appDirTitle',{}).includes('files are not moved')||settingSearchTerms('appDirTitle',{}).includes('не переносятся'))
})

test('actual Control search consumes plain Enter only, preserving IME and repeated/modified shortcuts',async()=>{
 const cmp=await loadComponent('ControlCenter'),messages=[]
 let api;const props=reactive({active:'java',query:'RAM',results:[{tab:'java',key:'allocatedMemoryTitle'}],t:k=>k,lang:'en',contentReady:true})
 await renderToString(createSSRApp({setup(){api=cmp.setup(props,{emit:(...args)=>messages.push(args),expose(){}});return ()=>h('div')}}))
 for(const e of [event('Enter',{isComposing:true}),event('Enter',{keyCode:229}),event('Enter',{ctrlKey:true}),event('Enter',{repeat:true})])api.queryKey(e)
 assert.deepEqual(messages,[]);const e=event('Enter');api.queryKey(e)
 assert.ok(e.defaultPrevented&&e.stopped);assert.deepEqual(messages,[['update:query',''],['reveal',{tab:'java',key:'allocatedMemoryTitle'}]])
 assert.ok(composingKey(event('Process')));assert.ok(!plainControlKey(event('Escape',{isComposing:true})))
})

test('real compiled HEX controller writes only complete canonical values; invalid/IME/escape/reset are predictable',async()=>{
 const cmp=await loadComponent('ControlAccentHex')
 const props=reactive({modelValue:'#1bd96a',lang:'en',resetRevision:0}),updates=[]
 let api;const setup=cmp.setup
 cmp.setup=(p,ctx)=>{api=setup(p,ctx);return api};cmp.render=()=>h('div')
 const renderer=createRenderer({
  createElement:()=>({children:[]}),createText:()=>({}),createComment:()=>({}),setText(){},setElementText(){},patchProp(){},
  parentNode:n=>n?.parent||null,nextSibling:()=>null,
  insert(n,p){n.parent=p;p.children??=[];p.children.push(n)},remove(n){if(n.parent)n.parent.children=n.parent.children.filter(x=>x!==n)}
 })
 const app=renderer.createApp(defineComponent({setup(){return ()=>h(cmp,{...props,'onUpdate:modelValue':v=>{updates.push(v);props.modelValue=v}})}}))
 app.mount({children:[]})
 try{
  api.input('#12');api.key(event('Enter',{isComposing:true}));assert.equal(api.invalid.value,false);assert.deepEqual(updates,[])
  api.key(event('Enter'));assert.equal(api.invalid.value,true);assert.equal(props.modelValue,'#1bd96a')
  let e=event('Escape',{isComposing:true});api.key(e);assert.equal(api.draft.value,'#12')
  e=event('Escape');api.key(e);assert.ok(e.defaultPrevented&&e.stopped);assert.equal(api.draft.value,'#1bd96a')
  api.input('AABBcc');await nextTick();assert.equal(props.modelValue,'#aabbcc');assert.deepEqual(updates,['#aabbcc']);api.commit();assert.equal(api.draft.value,'#aabbcc')
  api.input('x');api.commit();assert.equal(api.invalid.value,true);props.resetRevision++;await nextTick();assert.equal(api.draft.value,'#aabbcc');assert.equal(api.invalid.value,false)
 }finally{app.unmount()}
})
test('actual themed previews, controls and localized layout compile',()=>{
 for(const n of ['ControlThemePreview','ControlFields','ControlAccentHex','ControlCenter','ControlSelect','ControlColorPicker'])compile(n)
 const preview=readFileSync(new URL('./ControlThemePreview.vue',import.meta.url),'utf8')
 for(const marker of ['cc-preview-search','cc-preview-build','cc-preview-command','cc-preview-footer','accentPalette'])assert.ok(preview.includes(marker),marker)
})

