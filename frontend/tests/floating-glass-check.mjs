// One pass in isolated Chromium. Pixel delta is measured on the very same
// open menu, with only the SVG portion removed (same tint, blur and glyphs).
import assert from 'node:assert/strict'
export async function checkFloatingGlass({evaluate,capture,request}){
 const c=await evaluate('popupProbe.select()')
 assert.ok(c?.defs&&c.portal&&c.hit,JSON.stringify(c));assert.match(c.style,/pc-wxperia-floating/);assert.match(c.blur,/blur\(/);assert.equal(c.filter,'none');assert.equal(c.hostFilter,'none');assert.equal(c.hostBackdrop,'none');assert.ok(c.alpha<.90&&c.alpha>=.77,JSON.stringify(c))
 for(const [k,v] of [['paused','true'],['pcInactive','true'],['effectsPaused','true'],['pcLiquidGlassEnabled','false'],['transparency','off'],['glass','low'],['theme','dark']]){
  const off=await evaluate('popupProbe.set('+JSON.stringify(k)+','+JSON.stringify(v)+')')
  assert.equal(off.style,'none',k);assert.deepEqual(off.rect,c.rect,k)
  await evaluate('popupProbe.set('+JSON.stringify(k)+','+JSON.stringify(({paused:'false',pcInactive:'false',effectsPaused:'false',pcLiquidGlassEnabled:'true',transparency:'on',glass:'full',theme:'liquid-glass'})[k])+')')
 }
 // Native material availability and in-app optics are independent. If the
 // native compositor falls back to solid, actual app content can still bend.
 const appOnly=await evaluate("popupProbe.set('material','opaque')")
 assert.match(appOnly.style,/pc-wxperia-floating/);assert.ok(appOnly.alpha<.90&&appOnly.alpha>=.77,JSON.stringify(appOnly))
 await evaluate("popupProbe.set('material','acrylic')")
 await request('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'},{name:'prefers-reduced-transparency',value:'reduce'}]})
 assert.equal((await evaluate("popupProbe.state('.cc-select-menu')")).style,'none','system reduction')
 await request('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'},{name:'prefers-reduced-transparency',value:'no-preference'},{name:'forced-colors',value:'none'}]})
 await evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))")
 const scroll=await evaluate('popupProbe.scroll()')
 assert.ok(scroll.top>0&&scroll.hit&&Math.abs(scroll.after.top-scroll.before.top)<1&&Math.abs(scroll.after.height-scroll.before.height)<1,JSON.stringify(scroll))
 const on=await capture(),plain=await evaluate('popupProbe.noRim()'),off=await capture()
 assert.equal(plain.style,'none');assert.match(plain.blur,/blur\(/)
 let different=0,peak=0;const [l,t,r,b]=c.rect
 for(let y=t+2;y<b-2;y++)for(let x=l+2;x<r-2;x++){
  if(Math.min(x-l,r-x,y-t,b-y)>16)continue
  const a=on.rgb(x,y),z=off.rgb(x,y),delta=Math.max(...a.map((v,i)=>Math.abs(v-z[i])))
  if(delta>=1)different++;peak=Math.max(peak,delta)
 }
 assert.ok(different>=200&&peak>=14,'Insufficient visible background refraction: '+JSON.stringify({different,peak,c,plain}))
 const ui=await evaluate('popupProbe.interact()')
 assert.ok(ui.closed&&ui.focused&&ui.menu.hit&&ui.menu.filter==='none',JSON.stringify(ui))
 assert.deepEqual(ui.calls,['settings']);assert.equal(ui.v,'b');assert.match(ui.menu.style,/pc-wxperia-floating/)
 const context=await evaluate('popupProbe.context()')
 assert.ok(context?.hit,JSON.stringify(context));assert.match(context.style,/pc-wxperia-floating/);assert.equal(context.filter,'none')
 const contextOn=await capture();await evaluate("popupProbe.noRim('.cmd-action-panel')");const contextOff=await capture()
 let contextPeak=0,contextDiff=0;const [cl,ct,cr,cb]=context.rect
 for(let y=ct+3;y<cb-3;y++)for(let x=cl+3;x<cr-3;x++){
  if(Math.min(x-cl,cr-x,y-ct,cb-y)>16)continue
  const p=contextOn.rgb(x,y),q=contextOff.rgb(x,y),delta=Math.max(...p.map((v,i)=>Math.abs(v-q[i])))
  if(delta>=3)contextDiff++;contextPeak=Math.max(contextPeak,delta)
 }
 assert.ok(contextPeak>=14&&contextDiff>=200,JSON.stringify({context,contextPeak,contextDiff}))
 const chosen=await evaluate('popupProbe.contextRun()')
 assert.ok(chosen.closed&&chosen.focus);assert.deepEqual(chosen.calls,['settings','configure'])
 await evaluate('popupProbe.stop()')
 console.log('Context actions actual pixel delta:',contextDiff,contextPeak)
 console.log('PASS Floating Glass: real popup hit/focus/actions, seven gates + system reduction, shared SVG edge vs same blur-only backdrop:',different,'pixels; peak RGB delta',peak)
}
