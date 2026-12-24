import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import postcss from 'postcss'
import { accentPalette } from './preferences.js'

const dir=new URL('./',import.meta.url),read=n=>fs.readFileSync(new URL(n,dir),'utf8')
const canonical=postcss.parse(read('designTokens.css'))
const roots=['style.css','shell.css','desktopMaterial.css','workSurfaces.css','launcherHome.css','commandRefinement.css']
const themeProps=new Set(['--pc-window-solid','--pc-solid-base','--pc-fill-window','--pc-work-canvas','--pc-ink','--pc-stage','--pc-material','--pc-opaque','--surface-1','--color-text-primary','--pc-command-solid'])
// Source-level root-cascade fixture; actual native compositor/browser and
// component states are verified separately. Handles the deliberately small
// set of root theme/material predicates used in the canonical stylesheet.
function matches(selector,attrs){
 if(!selector.includes(':root'))return false
 let s=selector.replace(/:not\(([^()]*)\)/g,(_,p)=>p.split(',').some(k=>matchesAttr(k,attrs))?'!':'')
 if(s.includes('!'))return false
 s=s.replace(/:is\(([^()]*)\)/g,(_,p)=>p.split(',').some(k=>matchesAttr(k,attrs))?'':'!')
 return !s.includes('!')&&[...s.matchAll(/\[data-[^\]]+\]/g)].every(m=>matchesAttr(m[0],attrs))
}
function matchesAttr(s,a){
 const m=s.trim().match(/^\[data-([\w-]+)(?:="([^"]*)")?\]$/)
 return !!m&&(m[2]===undefined?Object.hasOwn(a,m[1]):a[m[1]]===m[2])
}
function state(theme,material='opaque',transparency='off',matte='.12',accent){
 const attrs={theme,material,transparency},values=new Map([['--glass-matte',matte]])
 canonical.walkRules(r=>{
   if(r.parent.type==='atrule'&&!['(forced-colors:none)','(forced-colors:none) and (prefers-contrast:no-preference) and (prefers-reduced-transparency:no-preference)'].includes(r.parent.params))return
   if(!r.selectors.some(s=>matches(s,attrs)))return
   r.walkDecls(d=>{if(d.prop.startsWith('--'))values.set(d.prop,d.value)})
 })
 if(accent)values.set('--color-brand',accent)
 function resolve(name,seen=[]){
   if(seen.includes(name))throw Error('Cyclic semantic alias '+[...seen,name].join(' -> '))
   const raw=values.get(name)
   if(raw===undefined)return undefined
   return raw.replace(/var\((--[\w-]+)(?:,([^()]*))?\)/g,(_,k,f)=>{
     const x=resolve(k,[...seen,name]);if(x===undefined&&f===undefined)throw Error('Unresolved '+k+' via '+name);return x??f.trim()
   })
 }
 return resolve
}
function asHex(value){
 const raw=value.trim()
 if(/^#[0-9a-f]{3}$/i.test(raw))return '#'+raw.slice(1).split('').map(v=>v+v).join('')
 if(/^#[0-9a-f]{6}$/i.test(raw))return raw
 const m=raw.match(/^color-mix\(in srgb,\s*(#[0-9a-f]{3,6})\s+([0-9.]+)%,\s*(#[0-9a-f]{3,6})\s*\)$/i)
 assert.ok(m,'Unresolved solid color '+raw)
 return composite(m[1],m[3],Number(m[2])/100)
}
function rgb(value){const hex=asHex(value);return [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255)}
function composite(a,b,t){const x=rgb(a),y=rgb(b);return '#'+x.map((v,i)=>Math.round((v*t+y[i]*(1-t))*255).toString(16).padStart(2,'0')).join('')}
function lum(hex){return rgb(hex).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0)}
function contrast(a,b){const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)}
test('canonical root owns backing palettes; legacy style files cannot redeclare them',()=>{
 for(const file of roots){
   const css=postcss.parse(read(file))
   css.walkRules(r=>{
     if(!r.selectors.some(s=>/^(:root|html\[data-theme[^\]]+\])$/.test(s)))return
     r.walkDecls(d=>assert.ok(!themeProps.has(d.prop),file+' duplicates '+d.prop))
   })
 }
})
test('all resolved themes have a complete distinct palette, including portals and legacy aliases',()=>{
 const themes=['dark','light','oled','seasonal','liquid-glass']
 const keys=['--pc-solid-base','--pc-solid-sidebar','--pc-solid-panel','--pc-solid-control','--pc-solid-selected','--pc-solid-popover','--pc-ink','--pc-ink-muted','--pc-ink-subtle','--pc-danger-ink','--pc-warning-ink','--pc-success-ink','--pc-info-ink','--pc-command-window','--pc-command-plane','--pc-fill-window','--pc-fill-popover','--pc-work-canvas','--pc-settings-stage','--surface-1','--color-base','--color-contrast','--pc-material']
 for(const theme of themes){
   const get=state(theme)
   for(const k of keys){const v=get(k);assert.ok(v&&!v.includes('var('),theme+' unresolved '+k)}
   const native=state(theme,'acrylic','on')
   for(const k of keys)assert.ok(native(k)&&!native(k).includes('var('),theme+' native unresolved '+k)
 }
 for(const role of ['--pc-solid-popover','--pc-command-window','--pc-work-canvas']){
   assert.equal(new Set(themes.map(t=>state(t)(role))).size,themes.length,role+' must visibly distinguish each resolved theme')
 }
})
test('stale acrylic state never overrides OLED/seasonal or effective transparency off',()=>{
 for(const theme of ['oled','seasonal']){
   const base=state(theme),stale=state(theme,'acrylic','on')
   for(const k of ['--pc-command-window','--pc-stage','--pc-material','--pc-work-canvas'])assert.equal(stale(k),base(k),theme+' '+k)
 }
 for(const theme of ['dark','light','liquid-glass']){
   const off=state(theme,'acrylic','off'),opaque=state(theme,'opaque','off')
   assert.equal(off('--pc-command-window'),opaque('--pc-command-window'))
   assert.equal(off('--pc-work-pane'),opaque('--pc-work-pane'))
   const on=state(theme,'acrylic','on')
   assert.notEqual(on('--pc-command-window'),off('--pc-command-window'))
 }
})
test('Graphite/Guardbase actual identity palette and light semantic status inks meet contrast',()=>{
 const dark=state('dark'),light=state('light')
 assert.equal(dark('--pc-command-window'),'#101012')
 assert.equal(dark('--pc-command-plane'),'#18181b')
 assert.equal(dark('--pc-solid-base'),'#101012')
 assert.equal(dark('--pc-solid-settings'),'#18181b')
 assert.equal(dark('--pc-solid-work-base'),'#18181b')
 assert.equal(dark('--pc-solid-panel'),'#252529')
 assert.equal(dark('--pc-command-active'),'#ffffff0d')
 assert.equal(dark('--pc-command-ink'),'#f5f5f5')
 assert.equal(dark('--pc-command-quiet'),'#a0a0a6')
 assert.equal(light('--pc-command-window'),'#fafbfc')
 assert.equal(light('--pc-command-plane'),'#eeeff2')
 assert.equal(light('--pc-solid-settings'),'#fafbfc')
 assert.equal(light('--pc-solid-work-base'),'#fafbfc')
 assert.equal(light('--pc-solid-sidebar'),'#eeeff2')
 assert.equal(light('--pc-stroke-subtle'),'#d5d8de')
 assert.equal(light('--pc-command-ink'),'#14171d')
 for(const get of [dark,light]){
  assert.equal(get('--color-brand'),'#3975dc')
  assert.ok(contrast(get('--color-accent-contrast'),get('--color-brand'))>=4.5)
  assert.equal(get('--color-contrast'),get('--pc-ink'))
 }
 for(const bg of ['--pc-solid-base','--pc-solid-panel','--pc-solid-popover'])for(const ink of ['--pc-ink','--pc-ink-muted','--pc-ink-subtle','--pc-danger-ink','--pc-warning-ink','--pc-success-ink','--pc-info-ink'])
   assert.ok(contrast(light(ink),light(bg))>=4.5,ink+' versus '+bg)
})
test('matte setting changes canonical liquid-glass native tint and group, and low/full cannot conflict',()=>{
 const soft=state('liquid-glass','acrylic','on','.12'),dense=state('liquid-glass','acrylic','on','.8')
 assert.notEqual(soft('--pc-fill-window'),dense('--pc-fill-window'))
 assert.notEqual(soft('--pc-fill-group'),dense('--pc-fill-group'))
 const source=read('style.css')
 assert.doesNotMatch(source,/\[data-glass="full"\][^{}\n]*\[data-glass="low"\]/)
 assert.match(source,/data-transparency="off".*backdrop-filter|data-glass="low"/s)
})


test('meaningful focus/selection marks pass 3:1 and normal text passes 4.5:1 on resolved opaque theme surfaces',()=>{
 for(const theme of ['dark','light','oled','seasonal','liquid-glass']){
  const get=state(theme), bgKeys=['--pc-solid-base','--pc-solid-panel','--pc-solid-control','--pc-solid-selected','--pc-solid-popover','--pc-command-plane']
  for(const key of bgKeys)for(const mark of ['--pc-focus-visible','--pc-selection-mark'])
    assert.ok(contrast(get(mark),get(key))>=3,theme+' '+mark+' versus '+key)
  for(const key of bgKeys)for(const ink of ['--pc-ink','--pc-ink-muted','--pc-ink-subtle'])
    assert.ok(contrast(get(ink),get(key))>=4.5,theme+' '+ink+' versus '+key)
  // Theme status fill is a separate hue. Check its translucent tint over
  // the actual solid selected role, not just against the plain window color.
  for(const name of ['danger','warning','info','success']){
    const fill=get('--pc-'+name),ink=get('--pc-'+name+'-ink')
    const tinted=composite(fill,get('--pc-solid-selected'),.20)
    assert.ok(contrast(ink,tinted)>=4.5,theme+' '+name+' on '+tinted)
  }
 }
})
test('actual accentPalette chooses >=4.5:1 text for representative custom HEX values in both resolved themes',()=>{
 const bytes=[0,32,64,96,128,160,192,224,255]
 for(const light of [false,true])for(const r of bytes)for(const g of bytes)for(const b of bytes){
  const hex='#'+[r,g,b].map(n=>n.toString(16).padStart(2,'0')).join('')
  const choice=accentPalette(hex,light)
  assert.ok(contrast(choice.foreground,choice.color)>=4.5,hex+' '+light)
 }
 // Chromatic Play is the intentional product-specific exception. The generic
 // accent pairing remains for every other accent control.
 const shared=read('designTokens.css'),chroma=read('chromaticPlay.css')
 assert.ok(shared.includes('color:var(--color-accent-contrast);background-color:var(--color-brand)'))
 const root=postcss.parse(chroma);let play=false
 root.walkRules(r=>{if(r.selector.includes('.pc-chromatic-play')&&r.nodes.some(d=>d.prop==='background'&&d.value==='var(--pc-chromatic-surface,#101012)')&&r.nodes.some(d=>d.prop==='color'&&d.value==='var(--pc-chromatic-ink,#fff)'))play=true})
 assert.ok(play,'only opt-in Play uses its dark surface and white ink')
 assert.ok(chroma.includes(':disabled')&&chroma.includes('forced-colors'))
 for(const theme of ['dark','light','oled','seasonal','liquid-glass']){
  const get=state(theme,'opaque','off','.12','#bbccdd')
  assert.equal(get('--pc-halftone-accent'),'#bbccdd')
  assert.ok(get('--pc-halftone-ink'))
  assert.ok(contrast(get('--pc-chromatic-ink'),get('--pc-chromatic-surface'))>=4.5)
 }
})
test('Command visual hierarchy keeps compact target sizes, one actual launch block and glyph-safe press styles',()=>{
 const get=state('dark'),css=read('commandRefinement.css'),shared=read('designTokens.css')
 assert.equal(get('--pc-row-command'),'2.75rem')
 assert.equal(get('--pc-target-main'),'2.5rem')
 assert.equal(get('--pc-target-compact'),'1.75rem')
 assert.ok(get('--pc-type-shortcut').startsWith('500 .75rem'))
 assert.ok(css.includes('min-height:var(--pc-target-main)'))
 assert.ok(!css.includes('translate: 0 1px'))
 assert.ok(!read('launcherHome.css').includes('.cmd-row {height:35px'))
 assert.ok(shared.includes('background-color:var(--color-brand);filter:none'))
})
