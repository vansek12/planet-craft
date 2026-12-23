import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parse,compileScript,compileTemplate} from '@vue/compiler-sfc'
import postcss from 'postcss'
import {displacementMap,makeGlassMapURL,sharedGlassMaps,supportsGlassOptics,MAX_GLASS_MAP_DIM,MAX_GLASS_MAP_PIXELS} from './glassOptics.js'
const read=f=>readFileSync(new URL('./'+f,import.meta.url),'utf8')
function at(map,x,y){return Array.from(map.pixels.slice((y*map.columns+x)*4,(y*map.columns+x)*4+4))}
test('existing glass maps use a neutral center and symmetric, smoothly decaying rim displacement',()=>{
 const map=displacementMap(180,90,{radius:15,bezel:23,horizontal:.42})
 assert.deepEqual(at(map,90,45),[128,128,128,255])
 const left=at(map,0,45),right=at(map,179,45),inside=at(map,15,45)
 assert.ok(left[0]>128&&right[0]<128)
 assert.ok(Math.abs((left[0]+right[0])-256)<=1)
 assert.ok(inside[0]>128&&inside[0]<left[0])
 const top=at(map,90,0),bottom=at(map,90,89)
 assert.ok(top[1]>128&&bottom[1]<128)
 assert.ok(Math.abs(top[1]+bottom[1]-256)<=1)
})
test('actual resize map bounds guard empty, extreme and high-DPI dimensions',()=>{
 for(const [w,h] of [[180,90],[1,1],[1440,1080],[10000,160],[20,5000],[3840,2160]]){
  const m=displacementMap(w,h,{radius:32,bezel:0,horizontal:2})
  assert.ok(m.columns<=MAX_GLASS_MAP_DIM&&m.rows<=MAX_GLASS_MAP_DIM)
  assert.ok(m.columns*m.rows<=MAX_GLASS_MAP_PIXELS)
  assert.equal(m.pixels.length,m.columns*m.rows*4)
 }
 assert.equal(displacementMap(0,100),null)
 assert.equal(displacementMap(Infinity,100),null)
})
test('shared map generation is cached once per document, no retries/per-frame allocation if canvas unavailable',()=>{
 let allocations=0
 const doc={createElement(type){
  assert.equal(type,'canvas');allocations++
  return {getContext:()=>({createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData(){} }),toDataURL:()=> 'data:image/png;base64,fixture'}
 }}
 const a=sharedGlassMaps(doc),b=sharedGlassMaps(doc)
 assert.strictEqual(a,b);assert.equal(a.length,3);assert.equal(allocations,3)
 assert.ok(Object.isFrozen(a)&&a.every(Object.isFrozen))
 const unsupported={createElement(){allocations++;return {getContext:()=>null}}}
 assert.deepEqual(sharedGlassMaps(unsupported),[]);const before=allocations;assert.deepEqual(sharedGlassMaps(unsupported),[]);assert.equal(allocations,before)
 assert.equal(makeGlassMapURL({createElement(){throw Error('disabled')}},80,80),null)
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
 assert.match(source,/feDisplacementMap in="SourceGraphic" in2="rim"/)
 assert.match(source,/clearTimeout\(resizeTimer\)/)
 assert.doesNotMatch(source,/requestAnimationFrame|setInterval|getDisplayMedia/)
})
function luminance(c){return c.map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0)}
const contrast=(a,b)=>(Math.max(luminance(a),luminance(b))+.05)/(Math.min(luminance(a),luminance(b))+.05)
const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16))
test('actual liquid glass palette keeps normal text and selected state readable over worst white backdrop',()=>{
 const theme=postcss.parse(read('designTokens.css')).nodes.find(n=>n.selector===':root[data-theme="liquid-glass"]')
 const get=p=>theme.nodes.find(n=>n.prop===p).value
 const bg=rgb(get('--pc-solid-popover')),worst=bg.map(x=>Math.round(x*.90+255*.10))
 const selected=rgb(get('--pc-solid-selected'))
 for(const role of ['--pc-ink','--pc-ink-muted','--pc-ink-subtle']){
  assert.ok(contrast(rgb(get(role)),worst)>=4.5,role+' over bright underlying content')
  assert.ok(contrast(rgb(get(role)),selected)>=4.5,role+' selected')
 }
})
test('only actual ready internal floating surfaces opt in; old full-window/modal/input optics remain legacy',()=>{
 const css=read('style.css'),parsed=postcss.parse(css)
 let modern=0
 parsed.walkRules(r=>{
  if(r.nodes.some(d=>d.prop==='backdrop-filter'&&d.value.includes('url(#pc-glass'))){
   if(r.selector.includes('data-pc-glass-ready')){
    modern++
    assert.match(r.selector,/data-glass="full"/);assert.match(r.selector,/data-transparency="on"/)
    assert.match(r.selector,/data-paused="true"/);assert.match(r.selector,/data-effects-paused="true"/)
    for(const k of ['.cmd-action-panel','.pc-app-menu','.lib-pop','.cc-select-menu','.cc-color-pop'])assert.ok(r.selector.includes(k))
    assert.ok(!r.selector.includes('.cmd-row')&&!r.selector.includes('.input,'))
   }else assert.match(r.selector,/\.shell:not\(\.pc-shell\)/)
  }
 })
 assert.equal(modern,1)
 assert.match(css,/prefers-reduced-motion:no-preference/)
 assert.match(css,/prefers-reduced-transparency:reduce/)
 assert.match(css,/prefers-contrast:more/)
 assert.match(css,/\[data-glass="low"\][^\{]*\{\s*backdrop-filter: none !important/)
})
