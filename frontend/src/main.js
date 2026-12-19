import { createApp } from 'vue'
import './style.css'
import App from './App.vue'

const app = createApp(App)

app.config.errorHandler = (err, _instance, info) => {
  console.error('[Planet Craft]', info, err)
  window.dispatchEvent(new CustomEvent('planetcraft-error', { detail: String(err?.message || err) }))
}

window.addEventListener('unhandledrejection', (e) => {
  console.error('[Planet Craft unhandledrejection]', e.reason)
})

app.mount('#app')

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
    x = Math.max(6, Math.min(x, window.innerWidth - w - 6))
    y = Math.max(6, Math.min(y, window.innerHeight - h - 6))
    tip.style.left = x + 'px'
    tip.style.top = y + 'px'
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
    if (!el || el === cur) return
    const text = el.getAttribute('title') || el.getAttribute('data-tip')
    if (!text) return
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
  const observer = new MutationObserver(records => {
    if (cur && !cur.isConnected) hideImmediate()
    for (const record of records) {
      if (record.type === 'attributes') normalize(record.target)
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1) continue
        normalize(node)
        node.querySelectorAll('[title]').forEach(normalize)
      }
    }
    syncDialog()
  })
  observer.observe(appRoot, { subtree: true, childList: true, attributes: true, attributeFilter: ['title'] })
  document.addEventListener('mouseover', show)
  document.addEventListener('focusin', show)
  document.addEventListener('focusout', hideImmediate)
  window.addEventListener('blur', hideImmediate)
  window.addEventListener('resize', hideImmediate)
  window.addEventListener('keydown', e => { if (e.key === 'Escape') hideImmediate() })
  document.addEventListener('mouseout', (e) => {
    if (cur && !cur.contains(e.relatedTarget)) hideSoft()
  })
  let dialog
  const previous = new WeakMap()
  const focusables = el => [...el.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]')]
    .filter(node => node.tabIndex >= 0 && node.getClientRects().length)
  function syncDialog() {
    const top = [...appRoot.querySelectorAll('.modal-back:not(.modal-leave-active)')].at(-1)
    if (dialog === top) return
    const target = dialog && previous.get(dialog)
    dialog = top
    if (target?.isConnected && (!top || top.contains(target))) {
      target.focus({ preventScroll: true })
      return
    }
    if (!top) return
    previous.set(top, document.activeElement)
    const panel = top.querySelector('.modal') || top
    if (!panel.hasAttribute('role')) panel.setAttribute('role', 'dialog')
    panel.setAttribute('aria-modal', 'true')
    if (!panel.hasAttribute('aria-labelledby')) {
      const title = panel.querySelector('.modal-title')?.textContent
      if (title) panel.setAttribute('aria-label', title.trim())
    }
    if (!top.contains(document.activeElement)) focusables(top)[0]?.focus({ preventScroll: true })
  }
  document.addEventListener('keydown', e => {
    if (!dialog || e.key !== 'Tab') return
    const controls = focusables(dialog)
    if (!controls.length) return
    const edge = e.shiftKey ? controls[0] : controls.at(-1)
    if (!dialog.contains(document.activeElement) || document.activeElement === edge) {
      e.preventDefault()
      ;(e.shiftKey ? controls.at(-1) : controls[0]).focus()
    }
  })
  document.addEventListener('mousedown', hideImmediate, true)
  document.addEventListener('scroll', hideImmediate, true)
})()
