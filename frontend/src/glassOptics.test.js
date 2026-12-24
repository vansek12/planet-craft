import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parse,compileScript,compileTemplate} from '@vue/compiler-sfc'
import postcss from 'postcss'
import {glassOpticDefaults} from './personalization.js'
import {glassFilterRoles,opticalScale,supportsGlassOptics} from './glassOptics.js'
const read=f=>readFileSync(new URL('./'+f,import.meta.url),'utf8')
test('four pinned official static role filters, no local displacement maps or shader worker',()=>{
 const pkg=JSON.parse(read('../package.json')),lock=JSON.parse(read('../package-lock.json'))
 assert.equal(pkg.dependencies['@wxperia/liquid-glass-vue'],'1.0.9')
 assert.equal(lock.packages['node_modules/@wxperia/liquid-glass-vue'].integrity,'sha512-uCGz2GIxhjMY6OshbYUmu+mNKhwiaLb5tdeeM7fdCXhrSrIqxPAirvZ15BtGfTi0yYKmodU6ssBIdjLg0PUhag==')
 assert.deepEqual(glassFilterRoles.map(r=>r.id),['pc-wxperia-capsule','pc-wxperia-field','pc-wxperia-bead','pc-wxperia-floating'])
 assert.ok(Object.isFrozen(glassFilterRoles)&&glassFilterRoles.every(Object.isFrozen))
 for(const role of glassFilterRoles){assert.ok(['standard','prominent'].includes(role.mode));assert.ok(role.strength>0&&role.strength<=64)}
 assert.doesNotMatch(read('glassOptics.js'),/canvas|getContext|displacementMap\(|new Worker/)
})
test('capability guard is conservative and component compiles without a parallel backend',()=>{
 assert.equal(supportsGlassOptics(null,{}),false)
 assert.equal(supportsGlassOptics({supports:()=>true},{}),false)
 assert.equal(supportsGlassOptics({supports:()=>true},{SVGFEDisplacementMapElement:class{},SVGFEImageElement:class{}}),true)
 const source=read('GlassLens.vue'),{descriptor,errors}=parse(source,{filename:'GlassLens.vue'})
 assert.deepEqual(errors,[])
 const script=compileScript(descriptor,{id:'glass'})
 assert.deepEqual(compileTemplate({source:descriptor.template.content,filename:'GlassLens.vue',id:'glass',compilerOptions:{bindingMetadata:script.bindings}}).errors,[])
 assert.match(source,/data-pc-glass-ready/)
 assert.match(source,/GlassFilter as WxperiaGlassFilter/);assert.match(source,/v-for="role in glassFilterRoles"/);assert.match(source,/:key="role.id"/);assert.match(source,/data-pc-wxperia-ready/)
 assert.doesNotMatch(source,/requestAnimationFrame|setInterval|getDisplayMedia/)
})
function luminance(c){return c.map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0)}
const contrast=(a,b)=>(Math.max(luminance(a),luminance(b))+.05)/(Math.min(luminance(a),luminance(b))+.05)
const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16))
test('actual liquid glass palette keeps normal text and selected state readable over worst white backdrop',()=>{
 const theme=postcss.parse(read('designTokens.css')).nodes.find(n=>n.selector===':root[data-theme="liquid-glass"]')
 const get=p=>theme.nodes.find(n=>n.prop===p).value
 const bg=rgb(get('--pc-solid-popover')),worst=bg.map(x=>Math.round(x*.78+255*.22))
 const selected=rgb(get('--pc-solid-selected'))
 for(const role of ['--pc-ink','--pc-ink-muted','--pc-ink-subtle']){
  assert.ok(contrast(rgb(get(role)),worst)>=4.5,role+' over bright underlying content')
  assert.ok(contrast(rgb(get(role)),selected)>=4.5,role+' selected')
 }
})
test('official shared floating optics target only stationary, empty viewport warps',()=>{
 const css=read('style.css'),parsed=postcss.parse(css)
 let warp,policy
 parsed.walkRules(r=>{
   if(r.nodes.some(d=>d.prop==='filter'&&d.value==='url(#pc-wxperia-floating)')){warp=r;policy=r.parent}
 })
 assert.ok(warp&&policy)
 assert.match(warp.selector,/\.pc-wxperia-floating-warp/)
 assert.ok(warp.nodes.some(n=>n.prop==='backdrop-filter'&&/blur\(/.test(n.value)))
 assert.ok(policy.nodes.some(n=>n.prop==='background'&&n.value==='transparent'))
 for(const key of ['data-theme="liquid-glass"','data-glass="full"','data-transparency="on"','data-pc-wxperia-ready','data-paused','data-effects-paused','data-pc-liquid-glass-enabled','data-pc-inactive','data-pc-popup-moving','data-action-sequence','data-pc-floating-ready','fade-enter-active','pc-menu-leave-active'])assert.ok(policy.selector.includes(key),key)
 for(const key of ['.cmd-action-panel','.pc-app-menu','.lib-pop','.cc-select-menu','.cc-color-pop','.pc-context-card','.cat-gallery-pop','.ict-bulk-panel','.ver-dropdown-list','.pc-context-panel'])assert.ok(policy.selector.includes(key),key)
 assert.doesNotMatch(policy.selector,/\.cmd-row|\.input[,)]/)
 for(const mq of ['prefers-reduced-motion','prefers-reduced-transparency','prefers-contrast','forced-colors'])assert.ok(policy.parent.params.includes(mq))
 assert.doesNotMatch(css,/url\(#pc-glass-(surface|panel|card)\)/)
 assert.match(css,/\[data-glass="low"\][^\{]*\{\s*backdrop-filter: none !important/)
 const plane=read('FloatingGlassPlane.vue'),transition=read('ControlPopupTransition.vue')
 assert.match(plane,/node.style.height='0px'/)
 assert.match(plane,/setProperty\('--pc-floating-view-height','0px'\)/)
 assert.match(plane,/ResizeObserver/);assert.doesNotMatch(plane,/addEventListener\(['"]scroll|new Worker|<svg/)
 assert.match(transition,/setAttribute\('data-pc-popup-moving'/);assert.match(transition,/removeAttribute\('data-pc-popup-moving'/)
})

test('refraction uniform follows the same visual preference without remapping a texture',()=>{
 assert.equal(opticalScale(.12,0),0);assert.equal(opticalScale(.12),opticalScale(.12,glassOpticDefaults.glassRefraction));assert.equal(opticalScale(.12,100),.12)
 assert.equal(opticalScale(40,-300),0);assert.equal(opticalScale(40,1000),40);assert.equal(opticalScale(40,NaN),opticalScale(40,glassOpticDefaults.glassRefraction))
 const shared='<GlassLens shared';for(const f of ['App.vue','ControlWindow.vue']){const source=read(f);assert.ok(source.includes(shared));assert.match(source,/shared :refraction=/);assert.doesNotMatch(source,/<GlassLens v-if=/)}
 const lens=read('GlassLens.vue');assert.match(lens,/opticalScale\(role.strength,refraction\)/)
 assert.match(lens,/opticalScale\(role.aberration,refraction\)/);assert.doesNotMatch(read('ArcActionMenu.vue'),/new ResizeObserver.*glass|<GlassLens /)
})
test('official empty warp is the only filtered control paint plane',()=>{
 const css=read('liquidGlassControls.css');const parsed=postcss.parse(css);
 for(const c of ['.pc-chromatic-play','.cmd-action-dock','.cmd-head','.cc-tab[aria-selected=true]','.auth-seg-btn[aria-pressed=true]','.cc-switch-thumb','::-webkit-slider-thumb','data-pc-arc-optical','data-pc-wxperia-ready','data-effects-paused','prefers-reduced-transparency'])assert.ok(css.includes(c),c)
 assert.doesNotMatch(css,/\.cmd-row|\.lib-item|url\(#pc-glass-/);let warps=0;parsed.walkRules(r=>{if(r.nodes?.some(n=>n.prop==='filter')){warps++;assert.match(r.selector,/\.pc-wxperia-warp/);assert.ok(r.nodes.some(n=>n.prop==='backdrop-filter'))}});assert.equal(warps,1)
})
test('native acrylic and moving arc never create nested backdrop compositor surfaces',()=>{
 const css=read('liquidGlassControls.css');
 assert.match(css,/data-pc-native-webview=true.*pc-arc-menu[^{}]*,[\s\S]*?pc-arc-menu:not\(\[data-arc-settled=true\]\)[^{}]*\{backdrop-filter:none!important\}/);
 assert.match(css,/:not\(\[data-material="acrylic"\],\[data-pc-native-webview=true\]\)[^{}]*\[data-arc-settled=true\][^{}]*\{[^{}]*url\(#pc-wxperia-bead\)/);
})
