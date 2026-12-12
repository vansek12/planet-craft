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
