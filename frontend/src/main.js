import { createApp, defineAsyncComponent } from 'vue'
import {reportDiagnostic,diagnosticReference,exportDiagnosticText,flushDiagnostics} from './diagnostics.js'
import './style.css'
import './designTokens.css'
import {installScrollEdges} from './scrollEdges.js'
import './scrollEdges.css'
// Select the root before importing App.vue: the preferences WebView must never
// initialize the launcher writer, game listeners, friends socket or Discord RPC.
const isControl = window.__TAURI__?.window?.getCurrentWindow?.().label === 'control'
const App = defineAsyncComponent({loader:isControl ? () => import('./ControlWindow.vue') : () => import('./App.vue'),timeout:30000})

const app = createApp(App)
const root = document.getElementById('app')
const lifetime = new AbortController()
let lastShown = '', startupFailed = false
function reportFailure(source,error,operation){
  const record=reportDiagnostic(source,error,{operation})
  // A deliberately sanitized support reference, not the exception payload.
  const reference=diagnosticReference(record)
  if(reference!==lastShown){
    lastShown=reference
    if(root?.querySelector('.pc-shell,.pc-control-window,.cc-frame'))
      window.dispatchEvent(new CustomEvent('planetcraft-error',{detail:reference}))
  }
  return record
}
function showStartupFailure(record,initialLifecycle=false){
  const splash=document.getElementById('splash')
  if(startupFailed||!splash||splash.classList.contains('hide')||splash.inert||
    (!initialLifecycle&&root?.querySelector('.pc-shell,.pc-control-window,.cc-frame')))return
  startupFailed=true
  splash.inert=false
  splash.classList.remove('hide')
  splash.removeAttribute('data-tauri-drag-region')
  splash.setAttribute('role','alert')
  const box=document.createElement('div')
  box.style.cssText='max-width: min(390px,85vw);text-align:center;line-height:1.55;padding:20px;'
  const title=document.createElement('strong')
  title.textContent='Planet Craft — сбой запуска / Startup failed'
  const info=document.createElement('p');info.textContent=diagnosticReference(record)
  const actions=document.createElement('div');actions.style.cssText='display:flex;gap:12px;justify-content:center;flex-wrap:wrap'
  const copy=document.createElement('button');copy.type='button';copy.className='btn';copy.textContent='Копировать диагностику / Copy diagnostics'
  copy.addEventListener('click',async()=>{
    try{await navigator.clipboard.writeText(exportDiagnosticText());copy.textContent='Скопировано / Copied'}
    catch(error){reportDiagnostic('bootstrap',error,{operation:'export'});copy.textContent='Ошибка буфера обмена / Clipboard unavailable'}
  },{signal:lifetime.signal})
  const close=document.createElement('button');close.type='button';close.className='btn';close.textContent='Закрыть / Close'
  close.addEventListener('click',async()=>{
    try{const native=window.__TAURI__?.window?.getCurrentWindow?.();if(native)await native.close();else window.close()}
    catch(error){const next=reportDiagnostic('bootstrap',error,{operation:'startup'});info.textContent=diagnosticReference(next)}
  },{signal:lifetime.signal})
  actions.append(copy,close);box.append(title,info,actions);splash.replaceChildren(box)
  copy.focus({preventScroll:true})
}
function vueOperation(info){
  if(typeof info!=='string')return 'runtime'
  if(info.includes('setup'))return 'setup'
  if(info.includes('render'))return 'render'
  if(info.includes('mounted'))return 'mounted'
  if(info.includes('watcher'))return 'watcher'
  if(info.includes('event handler'))return 'event-handler'
  if(info.includes('async component'))return 'load-view'
  if(info.includes('update'))return 'component-update'
  return 'runtime'
}
app.config.errorHandler = (err, _instance, info) => {
  const operation=vueOperation(info),record=reportFailure('vue',err,operation)
  // Vue production emits abbreviated lifecycle hook codes. Only an initial
  // mounted/setup/render failure can strand an already-rendered shell under
  // its still-blocking startup splash. Ordinary runtime errors never replace it.
  showStartupFailure(record,['setup','render','mounted','load-view'].includes(operation)||['m','0','1','13'].includes(String(info)))
}
// Dev warnings can contain component values. Keep their support metadata only.
app.config.warnHandler = (message) => {reportDiagnostic('vue',message,{operation:'runtime',severity:'warning'})}
window.addEventListener('unhandledrejection', (e) => {
  const record=reportFailure('promise',e.reason,'promise-rejection')
  e.preventDefault() // safe support record/UI notice above instead of raw credentials in the console
  showStartupFailure(record)
}, {signal:lifetime.signal})
window.addEventListener('error',e=>{
  // Do not turn optional image/font resource failures into a fatal startup error.
  if(!(e instanceof ErrorEvent))return
  const record=reportFailure('window',e.error||e.message,'window-error')
  e.preventDefault()
  showStartupFailure(record)
},{signal:lifetime.signal})
window.addEventListener('pagehide',()=>{flushDiagnostics();lifetime.abort()},{once:true})
app.mount('#app')
installScrollEdges(root,{signal:lifetime.signal})

/* ---- Плавные подсказки вместо нативных title ---- */
;(() => {
  const tip = document.createElement('div')
  tip.className = 'tooltip'
  tip.setAttribute('role', 'tooltip')
  document.body.appendChild(tip)
  let timer = null
  let warmTimer = null
  let hideTimer = null
  let cur = null
  let isShowing = false
  let warm = false

  const positionTip = (el, text) => {
    tip.textContent = text
    const r = el.getBoundingClientRect()
    const w = tip.offsetWidth
    const h = tip.offsetHeight
    let x, y, dx = 0, dy = 0
    if (r.left < 90) { // левая навигация — справа от кнопки
      x = r.right + 10; y = r.top + r.height / 2 - h / 2; dx = -6
    } else {
      x = r.left + r.width / 2 - w / 2
      y = r.top - h - 8; dy = 6
      if (y < 6) { y = r.bottom + 8; dy = -6 }
    }
    // Keep tooltip glyphs on device-pixel boundaries at fractional Windows DPI.
    const dpr = window.devicePixelRatio || 1
    const snap = (value, limit) => {
      const min = Math.ceil(6 * dpr), max = Math.max(min, Math.floor(limit * dpr))
      return Math.max(min, Math.min(max, Math.round(value * dpr))) / dpr
    }
    tip.style.left = snap(x, window.innerWidth - w - 6) + 'px'
    tip.style.top = snap(y, window.innerHeight - h - 6) + 'px'
    tip.style.setProperty('--dx', dx + 'px')
    tip.style.setProperty('--dy', dy + 'px')
  }

  const hideSoft = () => {
    clearTimeout(timer)
    clearTimeout(warmTimer)
    clearTimeout(hideTimer)
    cur = null
    hideTimer = setTimeout(() => {
      isShowing = false
      tip.style.transition = ''
      tip.classList.remove('show')
      warmTimer = setTimeout(() => {
        warm = false
        tip.classList.remove('glide')
      }, 280)
    }, document.documentElement.dataset.motion === 'off' ? 0 : 90)
  }

  const hideImmediate = () => {
    clearTimeout(timer)
    clearTimeout(warmTimer)
    clearTimeout(hideTimer)
    cur = null
    isShowing = false
    warm = false
    tip.style.transition = 'none'
    tip.classList.remove('show', 'glide')
  }

  const show = (e) => {
    const el = e.target.closest?.('[title],[data-tip]')
    const control = e.target.closest?.('button,[role="button"],a[href],input,select,textarea')
    // Never inherit a neighboring row/title's tooltip in a control without one.
    if (!el || (control && !control.contains(el))) { hideImmediate(); return }
    const text = el.getAttribute('title') || el.getAttribute('data-tip')
    if (!text) { hideImmediate(); return }
    if (el === cur) return
    clearTimeout(hideTimer)
    cur = el
    clearTimeout(timer)
    clearTimeout(warmTimer)

    if (isShowing || warm) {
      tip.classList.add('glide')
      tip.style.transition = ''
      positionTip(el, text)
      tip.classList.add('show')
      isShowing = true
      warm = true
      return
    }

    timer = setTimeout(() => {
      if (cur !== el || !document.contains(el)) return
      tip.classList.remove('glide')
      tip.style.transition = 'none'
      tip.classList.remove('show')
      positionTip(el, text)
      void tip.offsetWidth
      tip.style.transition = ''
      tip.classList.add('show')
      isShowing = true
      warm = true
    }, e.type === 'focusin' ? 0 : 280)
  }
  // Normalize titles added or changed by Vue, keeping keyboard labels in sync.
  const normalize = el => {
    if (!el.hasAttribute('title')) return
    const text = el.getAttribute('title')
    if (!el.hasAttribute('aria-label') || el.getAttribute('aria-label') === el.dataset.tip) {
      el.setAttribute('aria-label', text)
    }
    el.dataset.tip = text
    el.removeAttribute('title')
    if (el === cur) {
      if (text) positionTip(el, text)
      else hideImmediate()
    }
  }
  const appRoot = document.getElementById('app')
  appRoot.querySelectorAll('[title]').forEach(normalize)
  // Watch classes/inert only on actual, currently mounted backdrops. A root
  // class observer would run on every animated row; dropped nodes must release.
  const modalObserver=new MutationObserver(()=>syncDialog())
  let observedModals=[]
  function refreshModals(){
    const next=[...appRoot.querySelectorAll('.modal-back')]
    if(next.length===observedModals.length&&next.every((el,i)=>el===observedModals[i]))return
    modalObserver.disconnect()
    observedModals=next
    for(const el of next)modalObserver.observe(el,{attributes:true,attributeFilter:['class','inert','style']})
  }
  const observer = new MutationObserver(records => {
    if (cur && !cur.isConnected) hideImmediate()
    let checkDialog=false
    for (const record of records) {
      if (record.type === 'attributes') {
        if(record.attributeName==='title') normalize(record.target)
        else if(record.target===cur){
          const text=cur.getAttribute('data-tip')
          if(text)positionTip(cur,text)
          else hideImmediate()
        }
      } else checkDialog=true
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1) continue
        normalize(node)
        node.querySelectorAll('[title]').forEach(normalize)
      }
    }
    if(checkDialog){refreshModals();syncDialog()}
  })
  observer.observe(appRoot, { subtree: true, childList: true, attributes: true, attributeFilter: ['title','data-tip'] })
  window.addEventListener('pagehide',()=>{observer.disconnect();modalObserver.disconnect();observedModals=[];hideImmediate();tip.remove()},{once:true})
  const on=(target,name,handler,capture=false)=>target.addEventListener(name,handler,{capture,signal:lifetime.signal})
  on(document,'mouseover',show)
  on(document,'focusin',show)
  on(document,'focusout',hideImmediate)
  on(window,'blur',hideImmediate)
  on(window,'resize',hideImmediate)
  on(window,'keydown',e=>{if(e.key==='Escape')hideImmediate()})
  on(document,'mouseout',e=>{if(cur&&(!(e.relatedTarget instanceof Node)||!cur.contains(e.relatedTarget)))hideSoft()})
  let dialog
  const previous = new WeakMap(), coveredAria=new WeakMap()
  function setCovered(layer,covered){
    if(covered){
      if(coveredAria.has(layer))return
      coveredAria.set(layer,layer.getAttribute('aria-hidden'))
      if(layer.contains(document.activeElement))document.activeElement?.blur()
      layer.setAttribute('data-pc-modal-covered','')
      layer.setAttribute('aria-hidden','true')
    }else if(coveredAria.has(layer)){
      const old=coveredAria.get(layer);coveredAria.delete(layer)
      layer.removeAttribute('data-pc-modal-covered')
      if(old==null)layer.removeAttribute('aria-hidden');else layer.setAttribute('aria-hidden',old)
    }
  }
  const focusables = el => [...el.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]')]
    .filter(node => node.tabIndex >= 0 && node.getClientRects().length && !node.closest('[inert],[aria-hidden=true]'))
  function syncDialog() {
    const layers=[...appRoot.querySelectorAll('.modal-back:not(.modal-leave-active):not([inert])')].filter(el=>el.getClientRects().length&&!el.closest('[inert]'))
    // An explicit high-z safety or icon-editing sheet may precede the
    // underlying dialog in DOM order. Match actual visual stacking.
    const z=el=>Number.parseInt(getComputedStyle(el).zIndex)||0
    const top=layers.reduce((chosen,el)=>!chosen||z(el)>=z(chosen)?el:chosen,null)
    // If a real new sheet covers the old one, avoid compounded darkening
    // and duplicate visible forms. The old DOM remains available for return.
    const before=document.activeElement
    for(const layer of layers){layer.removeAttribute('data-pc-modal-leaving-overlap');setCovered(layer,layer!==top)}
    for(const layer of observedModals)if(!layers.includes(layer)&&layer!==top){
      // A formerly covered sheet stays hidden during a leave. The sheet
      // actually closing above its restored predecessor may retain its
      // short exit motion, but never a second scrim.
      const leaving=layer.classList.contains('modal-leave-active')
      if(leaving&&top)layer.setAttribute('data-pc-modal-leaving-overlap','')
      else {layer.removeAttribute('data-pc-modal-leaving-overlap');setCovered(layer,false)}
    }
    if (dialog === top) return
    const target = dialog && previous.get(dialog)
    dialog = top
    if (target?.isConnected && !target.closest('[inert]') && target.getClientRects().length && (!top || top.contains(target))) {
      target.focus({ preventScroll: true })
      return
    }
    if (!top) return
    previous.set(top,before)
    const panel = top.querySelector('.modal, [role="dialog"]') || top
    if (!panel.hasAttribute('role')) panel.setAttribute('role', 'dialog')
    panel.setAttribute('aria-modal', 'true')
    if (!panel.hasAttribute('aria-labelledby')) {
      const title = panel.querySelector('.modal-title')?.textContent
      if (title) panel.setAttribute('aria-label', title.trim())
    }
    if (!top.contains(document.activeElement)) focusables(top)[0]?.focus({ preventScroll: true })
  }
  on(document,'keydown',e=>{
    if(e.key!=='Tab')return
    if(dialog&&!dialog.isConnected)syncDialog()
    if(!dialog||dialog.inert||dialog.classList.contains('modal-leave-active')){syncDialog();if(!dialog)return}
    const controls = focusables(dialog)
    if (!controls.length) return
    const edge = e.shiftKey ? controls[0] : controls.at(-1)
    if (!dialog.contains(document.activeElement) || document.activeElement === edge) {
      e.preventDefault()
      ;(e.shiftKey ? controls.at(-1) : controls[0]).focus()
    }
  })
  on(document,'mousedown',hideImmediate,true)
  on(document,'scroll',hideImmediate,true)
  refreshModals()
  syncDialog()
})()
