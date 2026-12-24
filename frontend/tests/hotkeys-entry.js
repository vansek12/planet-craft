// Live Vue fixture: controls, real keyboard dispatch and semantic commands.
import {createApp,h,provide,reactive,ref,computed,nextTick} from 'vue'
import CommandSurface from '/src/CommandSurface.vue'
import ControlHotkeys from '/src/ControlHotkeys.vue'
import WorkspaceLibrary from '/src/WorkspaceLibrary.vue'
import {DEFAULT_HOTKEYS,validHotkeys,hotkeyContext} from '/src/hotkeys.js'
import '/src/style.css'
import '/src/designTokens.css'
import '/src/controlForm.css'
import '/src/interactionMotion.css'
const q=s=>document.querySelector(s),root=q('#test'),report=q('#summary')
const settings=reactive({hotkeys:{...DEFAULT_HOTKEYS}})
let app,count=0,commands=[]
const expect=(v,m)=>{++count;if(!v)throw Error(m)}
const tick=async()=>{for(let i=0;i<5;i++)await nextTick()}
const dispatch=(el,key,code,mods={ctrlKey:true})=>el.dispatchEvent(new KeyboardEvent('keydown',{key,code,...mods,bubbles:true,cancelable:true}))
document.documentElement.dataset.motion='reduced'
const commandRows=['library','catalog','create','settings'].map(id=>({id,title:id,alias:id}))
try{
 app=createApp({setup(){
  provide(hotkeyContext,computed(()=>settings.hotkeys))
  return()=>h('div',{class:'pc-shell shell'},[
   h(ControlHotkeys,{settings,lang:'en',t:s=>s}),
   h(CommandSurface,{commands:commandRows,lookup:async()=>[],onCommand:id=>commands.push(id)}),
  ])
 }})
 app.mount(root);await tick()
 const btn=id=>q('#pc-hotkey-'+id),field=q('.cmd-head input')
 expect(validHotkeys(settings.hotkeys)&&field,'actual controls and default bindings mounted')
 btn('library').focus();btn('library').click()
 dispatch(btn('library'),'f','KeyF');await tick()
 expect(settings.hotkeys.library===DEFAULT_HOTKEYS.library&&q('[role=status]')?.textContent.includes('Already assigned'),'conflict rejected in UI')
 dispatch(btn('library'),'j','KeyJ',{metaKey:true});await tick()
 expect(settings.hotkeys.library===DEFAULT_HOTKEYS.library&&q('[role=status]')?.textContent.includes('Windows system shortcut'),'Windows key reserved')
 dispatch(btn('library'),'v','KeyV');await tick()
 expect(settings.hotkeys.library===DEFAULT_HOTKEYS.library&&q('[role=status]')?.textContent.includes('reserved'),'text shortcut rejected')
 dispatch(btn('library'),'j','KeyJ');await tick()
 expect(settings.hotkeys.library==='Control+KeyJ'&&validHotkeys(settings.hotkeys),'new chord stored in real settings model')
 expect(q('.home-key')?.textContent.includes('J'),'rendered keycap is reactive')
 field.focus();dispatch(field,'b','KeyB');expect(!commands.length,'old chord disabled')
 dispatch(field,'j','KeyJ',{ctrlKey:true,isComposing:true});expect(!commands.length,'IME ignored')
 dispatch(field,'j','KeyJ');expect(commands.join()==='library','new binding executes real command')
 btn('actions').focus();btn('actions').click();dispatch(btn('actions'),'g','KeyG',{altKey:true});await tick()
 dispatch(field,'a','KeyA',{altKey:true});await tick();expect(!q('.cmd-action-panel'),'old action chord disabled')
 dispatch(field,'g','KeyG',{altKey:true});await tick();expect(!!q('.cmd-action-panel')&&document.activeElement?.closest('.cmd-action-panel'),'new action chord opens/focuses real menu')
 dispatch(q('.cmd-action-panel input'),'Escape','Escape',{});await tick()
 expect(!q('.cmd-action-panel'),'Escape close remains available')
 q('#pc-hotkey-reset-library').click();await tick()
 expect(settings.hotkeys.library===DEFAULT_HOTKEYS.library&&settings.hotkeys.actions==='Alt+KeyG','reset one shortcut does not modify unrelated mappings')
 const reset=[...root.querySelectorAll('button')].find(x=>x.textContent.trim()==='Reset shortcuts');reset.click();await tick()
 expect(JSON.stringify(settings.hotkeys)===JSON.stringify(DEFAULT_HOTKEYS),'reset restores defaults')
 dispatch(field,'b','KeyB');expect(commands.join()==='library,library','original command dispatch restored')
 report.textContent='PASS '+count+' actual hotkey capture, conflict and dispatch checks';document.body.dataset.result='pass'
}catch(e){report.textContent='FAIL '+count+' '+(e.stack||e);document.body.dataset.result='fail'}finally{app?.unmount()}
