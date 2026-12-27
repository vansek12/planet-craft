import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {compileScript,compileTemplate,parse} from '@vue/compiler-sfc'
import {createSSRApp,h,reactive} from 'vue'
import {renderToString} from 'vue/server-renderer'
import {commitNumericPreference} from './controlFieldUtils.js'
import {focusSetting,searchSettings} from './controlSchema.js'
import {memory,downloadLimit,normalizeSettings,parseSnapshot,rpcDefaults,themes,motions,scales,visualPreferences,readVisualPreferences,DEFAULT_ACCENT} from './preferences.js'
import {resolveAppearance} from './appearancePolicy.js'
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8')
function compile(name){
 const filename=name+'.vue',{descriptor,errors}=parse(read(filename),{filename});assert.deepEqual(errors,[])
 const script=compileScript(descriptor,{id:name})
 const template=compileTemplate({source:descriptor.template.content,filename,id:name,compilerOptions:{bindingMetadata:script.bindings}})
 assert.deepEqual(template.errors,[]);return {script,template}
}

test('numeric edits preserve the actual preference on empty/invalid input and display the clamped exact value',()=>{
 const settings={memoryMb:4097,maxConcurrentDownloads:6}
 let input={valueAsNumber:NaN,value:''};commitNumericPreference(input,settings,'memoryMb',memory);assert.deepEqual([settings.memoryMb,input.value],[4097,'4097'])
 input={valueAsNumber:999999,value:'999999'};commitNumericPreference(input,settings,'memoryMb',memory);assert.deepEqual([settings.memoryMb,input.value],[65536,'65536'])
 input={valueAsNumber:3001,value:'3001'};commitNumericPreference(input,settings,'memoryMb',memory);assert.deepEqual([settings.memoryMb,input.value],[3001,'3001'])
 input={valueAsNumber:NaN,value:''};commitNumericPreference(input,settings,'maxConcurrentDownloads',downloadLimit);assert.deepEqual([settings.maxConcurrentDownloads,input.value],[6,'6'])
 input={valueAsNumber:40,value:'40'};commitNumericPreference(input,settings,'maxConcurrentDownloads',downloadLimit);assert.deepEqual([settings.maxConcurrentDownloads,input.value],[10,'10'])
})

test('mounted language/theme/RAM search focuses the selected or exact real input, never a stale or disabled target',()=>{
 const log=[];let current='language',keySearch='languageTitle',available=true,preferred=true
 const selected={matches:()=>true,closest:()=>null,focus(){log.push('selected')}}
 const label={textContent:'RAM',matches:()=>false,closest:()=>group,focus(){log.push('label')}}
 const group={matches:()=>false,closest:()=>null,querySelector(q){return preferred&&/checked|aria-pressed|range/.test(q)?selected:null},scrollIntoView(){log.push('scroll')}}
 const page={contains:()=>true,closest:q=>q==='.settings-pane'?group:null,querySelector:()=>current==='java'?null:group,querySelectorAll:()=>available?[label]:[]}
 globalThis.document={querySelector:q=>q.endsWith('cc-page-'+current)?page:null}
 try{
  assert.equal(focusSetting('appearance','themeTitle',()=>''),false)
  assert.equal(focusSetting('language','languageTitle',()=>''),true);assert.deepEqual(log.splice(0),['scroll','selected'])
  current='appearance';assert.equal(focusSetting('appearance','themeTitle',()=>''),true);assert.deepEqual(log.splice(0),['scroll','selected'])
  current='java';assert.equal(focusSetting('java','allocatedMemoryTitle',()=> 'RAM'),true);assert.deepEqual(log.splice(0),['scroll','selected'])
  available=false;assert.equal(focusSetting('java','allocatedMemoryTitle',()=> 'RAM'),false);assert.deepEqual(log,[])
 }finally{delete globalThis.document}
})

test('actual compiled numeric selector preserves value type and applies only on selection',async()=>{
 const {script}=compile('ControlSelect')
 const source=script.content.replace(/from (['"])(vue|lucide-vue-next|\.\/controlFieldUtils\.js|\.\/(?:ControlPopupTransition|FloatingGlassPlane)\.vue)\1/g,(_,q,spec)=>'from '+JSON.stringify(spec.endsWith('.vue')?'data:text/javascript,export default {}':import.meta.resolve(spec)))
 const {default:cmp}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))
 const msg=[],props=reactive({id:'scale',modelValue:100,label:'Scale',options:scales.map(n=>({value:n,label:n+'%'}))});let api
 await renderToString(createSSRApp({setup(){api=cmp.setup(props,{emit:(...args)=>msg.push(args),expose(){}});return ()=>h('div')}}))
 globalThis.innerWidth=840;globalThis.innerHeight=620
 api.trigger.value={getBoundingClientRect:()=>({width:90,right:700,top:200,bottom:225}),focus(){}}
 const key=(k,extras={})=>api.key({key:k,...extras,preventDefault(){},stopPropagation(){}})
 try{assert.equal(api.valueLabel.value,'100%');key('Enter',{isComposing:true});assert.equal(api.open.value,false);key('Enter',{repeat:true});assert.equal(api.open.value,false);key('Enter');assert.equal(api.open.value,true);key('ArrowDown');assert.equal(msg.length,0);key('Enter');assert.deepEqual(msg,[['update:modelValue',115]]);assert.equal(api.open.value,false)}finally{delete globalThis.innerWidth;delete globalThis.innerHeight}
})

test('synthetic profile round-trips the actual UI-owned preferences; imports/OS resolution do not rewrite stored choices',()=>{
 const app=read('App.vue'),literal=app.match(/const defaults = (\{[\s\S]*?\n\});/);assert.ok(literal,'real defaults')
 const defaults=Function('DEFAULT_FRIENDS_SERVER','rpcDefaults','DEFAULT_ACCENT','return ('+literal[1]+')')('wss://example.invalid',rpcDefaults,DEFAULT_ACCENT)
 const fixture={...defaults,theme:'system',motion:'full',uiScale:115,accentColor:'#cf9872',glassMatte:42,glassReduceTransparency:false,lang:'en',
  launchOnBoot:true,minimizeOnLaunch:false,focusOnExit:false,hideSidebar:true,compactLibrary:true,showPlaytime:true,sharedData:false,discordRpc:false,
  discordClientId:'123456789012345678',warnThirdParty:false,skipMinorConfirm:true,sharePlaying:false,username:'QAOnly',customAvatar:'data:image/jpeg;base64,AA==',friendBio:'isolated test',
  javaPath:'C:\\QA\\java.exe',memoryMb:4097,defaultJvmArgs:'-Dqa=true',defaultEnvVars:'QA=1',maxConcurrentDownloads:4,customBg:'preserve',compactMode:true,
  ...Object.fromEntries(Object.entries(rpcDefaults).map(([k,v])=>[k,!v]))}
 const restore=values=>parseSnapshot(JSON.stringify({settings:normalizeSettings(defaults,values),instances:[],servers:[]}),defaults).settings
 const restored=restore(fixture);for(const [k,v] of Object.entries(fixture))assert.deepEqual(restored[k],v,k)
 for(const theme of themes){const saved=restore({...fixture,theme});for(const light of [false,true]){const policy=resolveAppearance(saved,{light});assert.equal(policy.selectedTheme,theme);assert.equal(policy.theme,theme==='system'?(light?'light':'dark'):theme==='seasonal'?saved.seasonalBaseTheme:theme);assert.equal(saved.theme,theme)}}
 for(const motion of motions){const saved=restore({...fixture,motion});assert.equal(saved.motion,motion);assert.equal(resolveAppearance(saved,{reducedMotion:true}).motionMode,motion==='off'?'off':'reduced')}
 assert.equal(restore({...fixture,glassReduceTransparency:true}).glassReduceTransparency,true)
 const exported=visualPreferences(restored);assert.deepEqual(readVisualPreferences(JSON.stringify({...exported,compactMode:false})),exported)
 for(const key of ['customBg','username','javaPath','defaultEnvVars','compactMode','customAvatar','friendBio','pcToken'])assert.ok(!Object.hasOwn(exported,key),key)
})

test('all Control templates compile and theme/chart styles use actual shared tokens',()=>{
 for(const n of ['ControlCenter','ControlFields','ControlSelect','ControlColorPicker','ControlPopupTransition','ControlSwitchThumb','ControlThemePreview'])compile(n)
 const fields=read('ControlFields.vue'),css=read('controlForm.css'),center=read('ControlCenter.css')
 for(const field of ['instances_bytes','saves_bytes','versions_bytes','assets_bytes','libraries_bytes','runtime_bytes','cache_bytes','logs_bytes','other_bytes'])assert.ok(fields.includes(field),field)
 assert.ok(css.includes('.storage-bar .sb-inst{background:var(--cc-chart-instances)}'));assert.ok(css.includes('.storage-bar .sb-cache{background:var(--cc-chart-cache)}'))
 assert.ok(center.includes('--pc-solid-settings'));assert.ok(read('controlColorPicker.css').includes('--pc-solid-popover'));assert.doesNotMatch(fields,/var\(--color-danger\)/)
})


test('Settings search only exposes hide sensitivity for panels that actually auto-hide',()=>{
 const has=mode=>searchSettings('чувствительность скрытия',{navigationMode:mode}).some(r=>r.tab==='navigation'&&r.key==='navigationHideSensitivity')
 assert.ok(has('auto'));assert.ok(has('floating'));assert.equal(has('fixed'),false)
})
