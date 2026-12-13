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

window.addEventListener('keydown', (e) => {
  if (e.key === 'F5' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r')) {
    e.preventDefault()
    window.location.reload()
  }
})

app.mount('#app')

/* ---- Плавные подсказки вместо нативных title ---- */
;(() => {
  const tip = document.createElement('div')
  tip.className = 'tooltip'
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
    }, 300)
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

  document.addEventListener('mouseover', (e) => {
    const el = e.target.closest?.('[title],[data-tip]')
    if (!el || el === cur) return
    const native = el.getAttribute('title')
    if (native) { // прячем нативную подсказку, текст сохраняем
      el.setAttribute('data-tip', native)
      if (!el.getAttribute('aria-label')) el.setAttribute('aria-label', native)
      el.removeAttribute('title')
    }
    const text = el.getAttribute('data-tip')
    if (!text) return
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
    }, 320)
  })
  document.addEventListener('mouseout', (e) => {
    if (cur && !cur.contains(e.relatedTarget)) hideSoft()
  })
  document.addEventListener('mousedown', hideImmediate, true)
  document.addEventListener('scroll', hideImmediate, true)
})()
