<script setup>
import {computed,ref,watch,onMounted,onBeforeUnmount,nextTick,provide} from 'vue'
import {Minus,Square,X} from 'lucide-vue-next'
import ControlCenter from './ControlCenter.vue'
import GlassLens from './GlassLens.vue'
import {hotkeyContext} from './hotkeys.js'
import ControlFields from './ControlFields.vue'
import {createControlModel,createSettingsCloseGuard} from './controlClientModel.js'
import {isTab,groups,focusSetting,searchSettings} from './controlSchema.js'
import {accentPalette,fittedScale} from './preferences.js'
import {resolveAppearance} from './appearancePolicy.js'
import {materialQueue} from './desktopWindow.js'
import './workSurfaces.css'
import './controlWindow.css'
import './commandRefinement.css'
import './chromaticPlay.css'
import './personalization.css'
import {personalizationPaint,applyPersonalizationPaint} from './personalization.js'
import './interactionMotion.css'

const api=window.__TAURI__,win=api.window.getCurrentWindow()
const params=new URLSearchParams(location.search)
const tab=ref(isTab(params.get('tab'))?params.get('tab'):'appearance'),query=ref(''),key=ref(params.get('settingKey')||'')
const message=ref(''),messageType=ref('error'),fatal=ref(false),connected=ref(false),scale=ref(100)
let stale=false,offNavigation,noticeTimer,navGeneration=0
const media={light:matchMedia('(prefers-color-scheme:light)'),reduce:matchMedia('(prefers-reduced-motion:reduce)'),slow:matchMedia('(update:slow)'),solid:matchMedia('(prefers-reduced-transparency:reduce)'),contrast:matchMedia('(forced-colors:active)')}
const uiSignals=new AbortController()
function report(error,type='error'){if(stale)return;clearTimeout(noticeTimer);messageType.value=type;const msg=String(error?.message||error)
 message.value=msg.startsWith('CONTROL_')?(ctx.lang==='en'?'The launcher could not finish this action.':'Лаунчер не смог завершить действие.'):msg
 noticeTimer=setTimeout(()=>{if(!fatal.value)message.value=''},6500)}
function paintAccent(hex){const {color,foreground,rgb}=accentPalette(hex||'#68a9ef',document.documentElement.dataset.color==='light');const style=document.documentElement.style
 style.setProperty('--color-brand',color);style.setProperty('--color-accent-contrast',foreground);style.setProperty('--color-brand-highlight','rgba('+rgb.join(',')+',.18)')}
const model=createControlModel(api,tab,report,scale,paintAccent),ctx=model.ctx
provide(hotkeyContext,computed(()=>ctx.settings?.hotkeys));
const available=computed(()=>model.state.value?.ready && model.state.value?.category===tab.value)
const results=computed(()=>searchSettings(query.value,ctx.settings))
const material=materialQueue((enabled,dark,theme)=>api.core.invoke('set_window_material',{enabled,dark,theme}),value=>{if(!stale)document.documentElement.dataset.material=value})
let materialKey=''
function fit(){scale.value=fittedScale(ctx.settings.uiScale||100,innerWidth,innerHeight);document.documentElement.style.fontSize=16*scale.value/100+'px'}
// Legacy label is unavailable in the new native runtime. If opened by an
// older owner, the bridge still has no separate settings writer and uses
// the same pure appearance policy as main.
function paint(forceMaterial=false){
 const s=ctx.settings,root=document.documentElement;root.lang=ctx.lang
 const paused=document.hidden||innerWidth<=0||innerHeight<=0
 const effectsPaused=paused||model.state.value?.effectsPaused!==false
 const a=resolveAppearance(s,{light:media.light.matches,reducedMotion:media.reduce.matches,slowDisplay:media.slow.matches,reducedTransparency:media.solid.matches,forcedColors:media.contrast.matches},{desktop:true,effectsPaused})
 root.dataset.theme=a.theme;root.dataset.themeChoice=a.selectedTheme;root.dataset.color=a.dark?'dark':'light'
 root.dataset.motion=a.motionMode;root.dataset.motionLevel=a.motionLevel
 root.dataset.transparency=a.transparencyAllowed?'on':'off';root.dataset.effectsPaused=String(effectsPaused);root.dataset.pcContentReduceTransparency=String(!!s.glassReduceTransparency);root.dataset.pcImmersiveBlurDepth=String(s.immersiveBlurDepth??80);root.dataset.pcImmersiveBlurStrength=String(s.immersiveBlurStrength??28)
 root.dataset.paused=String(paused);root.dataset.glass=a.opticalGlass?'full':'low'
 root.style.setProperty('--glass-matte',String(a.glassOpacity))
 ctx.resolvedTheme=a.theme;ctx.transparencyAllowed=a.transparencyAllowed
 fit();paintAccent(s.accentColor)
 if(!model.state.value)return
 if(forceMaterial===true||a.signature!==materialKey){materialKey=a.signature;void material(a.nativeMaterial,a.dark,a.theme)}
}
watch(()=>personalizationPaint(ctx.settings),value=>applyPersonalizationPaint(document.documentElement,value),{immediate:true,flush:'pre'})
watch(()=>[ctx.settings.customSchemeEnabled,ctx.settings.customSurfaceColor,ctx.settings.liquidGlassEnabled,ctx.settings.theme,ctx.settings.motion,ctx.settings.uiScale,ctx.settings.accentColor,ctx.settings.glassReduceTransparency,ctx.settings.immersiveBlurDepth,ctx.settings.immersiveBlurStrength,ctx.settings.glassMatte,ctx.lang,model.state.value?.effectsPaused],paint,{immediate:true})
async function showTarget(){if(!available.value||!key.value)return;const id=tab.value,k=key.value
 await nextTick();if(stale||!available.value||id!==tab.value||k!==key.value)return
 key.value='';focusSetting(id,k,ctx.t)}
function locate(payload={}){if(!isTab(payload.tab))return
 ++navGeneration;tab.value=payload.tab;query.value='';key.value=groups[tab.value].split(' ').includes(payload.settingKey)?payload.settingKey:''
 if(connected.value)void model.action('category',[tab.value]);void showTarget()}
watch([available,tab,key],()=>void showTarget(),{flush:'post'})
function onEscape(e){if(e.defaultPrevented||e.key!=='Escape')return;void close()}
const closeGuard=createSettingsCloseGuard(win,model.settleForClose,()=>window.confirm(ctx.lang==='en'
 ? 'The launcher did not confirm your last changes. Close Settings without confirmation? Choose Cancel to keep editing.'
 : 'Лаунчер не подтвердил последние изменения. Закрыть настройки без подтверждения? Нажмите «Отмена», чтобы продолжить редактирование.'),report)
const close=closeGuard.close
async function setup(){try{
 document.getElementById('splash')?.remove()
 await closeGuard.start();if(stale)return
 for(const m of Object.values(media))m.addEventListener('change',paint,{signal:uiSignals.signal})
 window.addEventListener('resize',paint,{signal:uiSignals.signal});document.addEventListener('visibilitychange',paint,{signal:uiSignals.signal})
 const refreshGlassFocus=()=>{if(ctx.resolvedTheme==='liquid-glass')paint(true)}
 window.addEventListener('focus',refreshGlassFocus,{signal:uiSignals.signal});window.addEventListener('blur',refreshGlassFocus,{signal:uiSignals.signal})
 window.addEventListener('keydown',onEscape,{signal:uiSignals.signal})
 window.addEventListener('pagehide',()=>model.dispose(),{once:true,signal:uiSignals.signal})
 offNavigation=await api.event.listen('pc-control-navigate',e=>locate(e.payload),{target:{kind:'WebviewWindow',label:'control'}})
 if(stale){offNavigation();return}
 const gen=navGeneration,cold=await api.core.invoke('control_window_ready');if(cold&&navGeneration===gen)locate(cold)
 await model.start();if(stale)return;connected.value=true;await model.action('category',[tab.value]);void showTarget()
 }catch(e){fatal.value=true;report(e)}}
onMounted(setup)
onBeforeUnmount(()=>{stale=true;clearTimeout(noticeTimer);uiSignals.abort();offNavigation?.();closeGuard.dispose();model.dispose()})
</script>
<template>
 <main :aria-label="ctx.lang==='en'?'Planet Craft Settings':'Настройки Planet Craft'" class="pc-shell pc-control-window">
  <GlassLens shared :refraction="ctx.settings.glassRefraction"/>
  <header class="pc-control-titlebar" data-tauri-drag-region>
   
   <div class="pc-control-caption-buttons">
    <button type="button" :aria-label="ctx.lang==='en'?'Minimize':'Свернуть'" @click="win.minimize().catch(report)"><Minus :size="14"/></button>
    <button type="button" :aria-label="ctx.lang==='en'?'Maximize or restore':'Развернуть или восстановить'" @click="win.toggleMaximize().catch(report)"><Square :size="11"/></button>
    <button type="button" class="close" :aria-label="ctx.lang==='en'?'Close settings':'Закрыть настройки'" @click="close"><X :size="16"/></button>
   </div>
  </header>
  <ControlCenter native-caption v-model:sidebar-width="ctx.settings.controlSidebarWidth" v-model:sidebar-compact="ctx.settings.controlSidebarCompact" :settings="ctx.settings" :content-ready="available" :active="tab" @update:active="id=>locate({tab:id})" v-model:query="query" :results="results" :t="ctx.t" :lang="ctx.lang" :version="ctx.appVersion" :opaque="ctx.settings.glassReduceTransparency" @reveal="m=>locate({tab:m.tab,settingKey:m.key})" @close="close" @changelog="ctx.openAppChangelog()">
   <ControlFields v-if="available" :ctx="ctx"/>
   <div v-else class="pc-control-status" role="status">{{(fatal||(model.state.value&&!model.state.value.ready))?(ctx.lang==='en'?'Cannot connect to the launcher. Close and reopen Settings.':'Нет связи с лаунчером. Закройте и снова откройте настройки.'):(ctx.lang==='en'?'Loading preferences…':'Загрузка настроек…')}}</div>
  </ControlCenter>
  <div v-if="message" class="pc-control-alert" :role="messageType==='error'?'alert':'status'">{{message}}<button :aria-label="ctx.t('dismiss')" @click="message=''"><X :size="14"/></button></div>
 </main>
</template>
