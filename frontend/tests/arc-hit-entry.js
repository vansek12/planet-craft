// Real CommandSurface, no native IPC, no server/account/game data.
import {createApp,h,reactive,ref} from 'vue'
import GlassLens from '../src/GlassLens.vue'
import CommandSurface from '../src/CommandSurface.vue'
import {normalizeSettings} from '../src/preferences.js'
import '../src/style.css'
import '../src/designTokens.css'
import '../src/desktopMaterial.css'
import '../src/interactionMotion.css'
import '../src/compactChrome.css'
import '../src/launcherHome.css'
import '../src/commandRefinement.css'
import '../src/personalization.css'
import '../src/chromaticPlay.css'
const q=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)],box=e=>e?.getBoundingClientRect().toJSON()
const root=document.documentElement;root.dataset.theme='dark';root.dataset.motion='full';root.dataset.pcDither='off';root.dataset.pcStaggeredMenuEnabled='true';root.dataset.effectsPaused='false';root.dataset.paused='false';root.dataset.transparency='on';root.dataset.glass='low'
const host=q('#app');host.className='pc-shell shell in-command';host.style.cssText='position:relative;width:840px;height:530px;overflow:hidden'
const settings=reactive(normalizeSettings({}, {homeArcButtonSize:38,homeArcRadius:132,homeArcGap:8})),events=[],clicks=[]
const commands=['library','catalog','create','settings','friends','operations'].map(id=>({id,title:id})),items=commands.map(c=>({id:'c:'+c.id,target:c.id,kind:'command',title:c.title,group:'Commands',suggested:true}))
const builds=[{id:'arc-hit-fixture',name:'Arc hit fixture',meta:'Fabric',relative:'5 min',lastPlayed:120,launchPhase:'idle',running:false}]
const record=(...a)=>events.push(a)
const opticStrength=ref(100)
const action=()=>q('.cmd-footer .cmd-action'),surface=()=>q('.cmd-surface'),menu=()=>q('.pc-arc-menu'),circles=()=>all('.pc-arc-menu[data-arc-open=true] .pc-arc-action')
createApp({render:()=>[h(GlassLens,{shared:true,refraction:opticStrength.value}),h(CommandSurface,{fitReady:true,builds,commands,items,activity:{count:3,operations:2,sessions:1},account:{key:'fixture-account',name:'Fixture',avatar:''},homeSettings:settings,lookup:async()=>[],onCommand:key=>record('command',key),onPlay:key=>record('play',key),onStop:key=>record('stop',key),onInspect:key=>record('inspect',key),onFolder:key=>record('folder',key),onFavorite:key=>record('favorite',key)})]}).mount(host)
document.addEventListener('click',e=>{const target=e.target.closest?.('[data-menu-action]');clicks.push(target?.dataset.menuAction||null)},true)
function calibration(on){
 let layer=q('.qa-optic-calibration')
 if(!on){layer?.remove();return}
 if(!layer){
  layer=document.createElement('div');layer.className='qa-optic-calibration';layer.setAttribute('aria-hidden','true')
  layer.style.cssText='position:absolute;inset:0;pointer-events:none;z-index:44;background:repeating-linear-gradient(31deg,transparent 0 16px,#f6f7ed 16px 21px,transparent 21px 31px),repeating-linear-gradient(100deg,#152635 0 15px,#429d97 15px 26px,#111c29 26px 37px)'
  surface().insertBefore(layer,menu())
 }
}
window.arcHit={calibration,refraction:v=>{opticStrength.value=v},identityBeads:()=>{for(const m of q('#pc-wxperia-bead').querySelectorAll('feDisplacementMap'))m.setAttribute('scale','0')},state:()=>({ready:!!action(),open:menu()?.dataset.arcOpen==='true',settled:menu()?.dataset.arcSettled==='true',leaving:!!menu(),classic:!!q('.cmd-action-panel:not([inert])'),anchor:box(action()),boundary:box(surface()),resume:box(q('.home-resume')),play:box(q('.resume-play')),footer:box(q('.cmd-footer')),closeButton:box(q('.pc-arc-menu[data-arc-open=true] .pc-arc-close')),fan:box(q('.pc-arc-backdrop-path')),fanGlass:!!q('.pc-arc-sector-plane')&&getComputedStyle(q('.pc-arc-sector-seat')).display!=='none'&&getComputedStyle(q('.pc-arc-sector-plane>.pc-wxperia-warp')).filter.includes('pc-wxperia-sector'),fanFill:q('.pc-arc-backdrop-path')?getComputedStyle(q('.pc-arc-backdrop-path')).fill:null,fanAnimations:q('.pc-arc-backdrop-path')?.getAnimations().length||0,fanScale:q('.pc-arc-backdrop-path')?new DOMMatrix(getComputedStyle(q('.pc-arc-backdrop-path')).transform).a:null,active:document.activeElement?.dataset.menuAction||null,events:[...events],clicks:[...clicks],circles:circles().map(el=>({key:el.dataset.menuAction,rect:box(el),disabled:el.disabled,filter:getComputedStyle(el).backdropFilter,glass:getComputedStyle(el.querySelector('.pc-wxperia-plane')).display!=='none'&&getComputedStyle(el.querySelector('.pc-wxperia-warp')).filter.includes('pc-wxperia-bead')})),settings:{size:settings.homeArcButtonSize,radius:settings.homeArcRadius,revision:settings.homeArcLayoutRevision}}),hit:(x,y)=>{const e=document.elementFromPoint(x,y);return {key:e?.closest('.pc-arc-action,.pc-arc-close')?.dataset.menuAction||null,fan:!!e?.closest('.pc-arc-backdrop-path'),footer:!!e?.closest('.cmd-footer'),name:e?.className?.baseVal||String(e?.className||'')}},oldFooter:yes=>{q('.cmd-footer').style.pointerEvents=yes?'auto':''},glass:()=>{root.dataset.theme='liquid-glass';root.dataset.glass='full';root.dataset.pcLiquidGlassEnabled='true';root.dataset.pcNativeWebview='true';root.dataset.material='acrylic'},theme:t=>root.dataset.theme=t,reduced:()=>{root.dataset.motion='off'},poseFan:ms=>{const a=q('.pc-arc-backdrop-path')?.getAnimations()[0];if(!a)return null;a.pause();a.currentTime=ms;return new DOMMatrix(getComputedStyle(q('.pc-arc-backdrop-path')).transform).a},fanPoint:(inside)=>{const f=q('.pc-arc-backdrop-path');if(!f)return null;const b=f.getBoundingClientRect();for(let y=b.top+10;y<b.bottom-10;y+=8)for(let x=b.left+10;x<b.right-10;x+=8){const e=document.elementFromPoint(x,y);if(inside&&e===f&&document.elementsFromPoint(x,y).some(n=>n.closest?.('.cmd-row')))return [x,y];if(!inside&&e!==f&&!e?.closest('.pc-arc-action,.pc-arc-close,.cmd-footer')&&e?.closest('.cmd-row'))return [x,y]}return null}}
