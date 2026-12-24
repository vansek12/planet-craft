import {createApp,h,reactive,nextTick} from 'vue'
import ControlAccentPalette from '../src/ControlAccentPalette.vue'
import {normalizeSettings,visualPreferences,readVisualPreferences} from '../src/preferences.js'
import '../src/designTokens.css'
import '../src/ControlCenter.css'
import '../src/controlForm.css'
import '../src/style.css'
const q=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)]
const ok=(name,yes)=>{if(!yes)throw Error(name);checks.push(name)},checks=[]
const defaults={theme:'light',motion:'off',uiScale:100,accentColor:'#3975dc',glassMatte:12,glassReduceTransparency:false,memoryMb:4096,maxConcurrentDownloads:10,friendsServer:'wss://test.invalid'}
const state=reactive(normalizeSettings(defaults,{})),root=document.documentElement
root.dataset.theme='light';root.dataset.motion='off'
const host=q('#app');host.className='cc-frame';host.style.cssText='display:block;width:590px;height:420px;overflow:auto'
const app=createApp({render:()=>h('div',{class:'cc-flow'},[h('div',{class:'cc-band cc-personalize'},[h(ControlAccentPalette,{settings:state,defaults,lang:'en',t:k=>k,presets:['#1bd96a','#4f9cff','#c78aff','#ffa347','#ff496e','#22d3ee']})])])})
const wait=async()=>{await nextTick();await new Promise(r=>setTimeout(r,70))}
async function run(){
 app.mount(host);await wait()
 ok('actual semantic selected theme accent',q('.accent-dot[aria-pressed=true]').title.includes('#3975dc'))
 q('button[title$="#1bd96a"]').click();await wait()
 ok('preset and history applied',state.accentColor==='#1bd96a'&&state.accentRecentColors[0]==='#1bd96a')
 q('.pc-accent-extra summary').click();await wait()
 const input=q('.pc-accent-rgb input')
 input.value='rgb(31, 92, 161)';input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));await wait()
 ok('RGB applies canonical accent',state.accentColor==='#1f5ca1'&&state.accentRecentColors[0]==='#1f5ca1')
 input.value='255, 0, 999';input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('blur'));await wait()
 ok('invalid RGB stays local and preserves accent',input.getAttribute('aria-invalid')==='true'&&state.accentColor==='#1f5ca1')
 input.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));await wait()
 ok('Escape restores canonical value',input.value==='31, 92, 161'&&input.getAttribute('aria-invalid')==='false')
 q('button[aria-label="Save current color as favorite"]').click();await wait()
 ok('favorite stored',state.accentFavoriteColors.includes('#1f5ca1'))
 q('button[aria-label="Remove current color from favorites"]').click();await wait()
 ok('favorite removable',!state.accentFavoriteColors.includes('#1f5ca1'))
 q('button[aria-label="Save current color as favorite"]').click();await wait()
 const cv=document.createElement('canvas');cv.width=48;cv.height=27;const ctx=cv.getContext('2d');ctx.fillStyle='#784eb2';ctx.fillRect(0,0,48,27);state.customBg=cv.toDataURL('image/jpeg',1);await wait()
 const pick=all('button').find(b=>b.textContent.includes('Pick color'))
 ok('actual local wallpaper enables color sampler',pick&&!pick.disabled)
 pick.click();for(let i=0;i<20&&state.accentColor==='#1f5ca1';i++)await wait()
 ok('wallpaper color applied from pixels, not synthetic preset',/^#7[789a]4[def]b[0123]$/.test(state.accentColor))
 const before=state.accentColor
 const snap=readVisualPreferences(JSON.stringify(visualPreferences(state)))
 ok('collections persisted in validated settings',snap.accentFavoriteColors.includes('#1f5ca1')&&snap.accentRecentColors[0]===before)
 const rect=host.getBoundingClientRect();ok('no horizontal overflow',host.scrollWidth<=host.clientWidth+1&&rect.width===590)
 root.dataset.theme='dark';await wait();ok('theme switch keeps current selection',state.accentColor===before)
 app.unmount();return checks
}
run().then(result=>fetch('/result',{method:'POST',body:JSON.stringify({result})})).catch(error=>fetch('/result',{method:'POST',body:JSON.stringify({error:error.stack||String(error)})}))
