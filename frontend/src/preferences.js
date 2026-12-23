import {accountEndpointBinding} from './liveSession.js'

export const DEFAULT_ACCENT = '#3975dc'
export const themes = ['dark', 'light', 'oled', 'liquid-glass', 'seasonal', 'system']
export const motions = ['system', 'full', 'reduced', 'off']
export const integer = (value, low, high, fallback) =>
  Number.isFinite(value) ? Math.min(high, Math.max(low, Math.round(value))) : fallback
export const memory = mb => integer(mb, 512, 65536, 4096)
export const downloadLimit = n => integer(n, 1, 10, 10)
export const recommendedMemory = total => total >= 2048
  ? Math.max(512, Math.min(8192, Math.floor(Math.min(total / 2, total - 1536) / 256) * 256)) : null

export function normalizeSettings(defaults, source) {
  const values = { ...defaults }
  if (!source || typeof source !== 'object' || Array.isArray(source)) return values
  for (const [key, value] of Object.entries(source)) {
    if (['__proto__', 'constructor', 'prototype'].includes(key)) continue
    if (defaults[key] != null && typeof value !== typeof defaults[key]) continue
    values[key] = value
  }
  values.lang = values.lang === 'en' ? 'en' : 'ru'
  if (!themes.includes(values.theme)) values.theme = 'dark'
  if (!motions.includes(values.motion)) values.motion = 'system'
  if (!scales.includes(values.uiScale)) values.uiScale = 100
  values.glassMatte = integer(values.glassMatte, 0, 100, 12)
  if (!/^#[a-f0-9]{6}$/i.test(values.accentColor)) values.accentColor = DEFAULT_ACCENT
  values.memoryMb = memory(values.memoryMb)
  values.maxConcurrentDownloads = downloadLimit(values.maxConcurrentDownloads)
  values.friendsServer = values.friendsServer?.trim() || defaults.friendsServer
  if(values.pcLogin&&values.pcToken)values.pcAccountEndpoint=accountEndpointBinding(values)
  return values
}

export function parseSnapshot(raw, defaults) {
  const data = JSON.parse(raw)
  if (!data?.settings || typeof data.settings !== 'object' || Array.isArray(data.settings) ||
      !Array.isArray(data.instances) || (data.servers !== undefined && !Array.isArray(data.servers))) {
    throw new Error('Invalid launcher_data.json')
  }
  const ids = new Set()
  for (const instance of data.instances) {
    if (typeof instance?.id !== 'string' || !/^[a-z0-9_-]{1,64}$/i.test(instance.id) ||
        ids.has(instance.id.toLowerCase()) || typeof instance.name !== 'string' || typeof instance.version !== 'string') {
      throw new Error('Invalid instance')
    }
    ids.add(instance.id.toLowerCase())
    if (instance.memoryMb) instance.memoryMb = memory(Number(instance.memoryMb))
    // Native operations do not survive a full launcher restart.
    if (instance.installing) instance.installing = false
  }
  const servers = data.servers || []
  if (servers.some(s => !s || typeof s !== 'object' || Array.isArray(s))) throw new Error('Invalid servers')
  return {
    settings: normalizeSettings(defaults, data.settings),
    instances: data.instances,
    servers,
    selectedId: data.instances.find(i => i.id === data.selectedId)?.id ?? data.instances[0]?.id ?? null,
  }
}

export function sessionTime(instance, outcome) {
  if (!Number.isFinite(outcome?.started)) return
  instance.lastPlayed = outcome.started
  instance.playtimeMs = Math.max(0, Number(instance.playtimeMs) || 0) + Math.max(0, Number(outcome.elapsed) || 0)
}

export function redact(text, secrets = []) {
  let safe = String(text)
  for (const token of secrets) {
    if (typeof token === 'string' && token) safe = safe.replaceAll(token, '[redacted]')
  }
  return safe.replace(/((?:access[_-]?token|refresh[_-]?token|authorization|password|bearer|session[_-]?id|api[_-]?key)\b["'\s:=]+)(?:bearer\s+)?[^\s"',;&]+/gi, '$1[redacted]')
    .replace(/([a-z]:\\users\\)[^\\\r\n]+/gi, '$1[user]')
}

export function generation() {
  let current = 0
  return () => {
    const id = ++current
    return () => current === id
  }
}

export const scales = [85, 100, 115, 130]
export function fittedScale(scale, width, height) {
  const capacity = Math.min(width / 1000, height / 680) * 100
  return Math.min(scale, Math.max(100, Math.floor(capacity / 5) * 5))
}

// Only visual preferences cross this boundary. Wallpaper data, accounts,
// file paths, server URLs, environment variables and launch arguments stay local.
const visualFields = {
  theme: value => themes.includes(value),
  motion: value => motions.includes(value),
  uiScale: value => scales.includes(value),
  accentColor: value => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value),
  glassMatte: value => Number.isInteger(value) && value >= 0 && value <= 100,
  glassReduceTransparency: value => typeof value === 'boolean',
}

export function visualPreferences(settings) {
  return Object.fromEntries(Object.keys(visualFields).map(key => [key, settings[key]]))
}
export function readVisualPreferences(text) {
  if (text.length > 1024) throw new RangeError()
  const data = JSON.parse(text)
  if (typeof data !== 'object' || !data || Array.isArray(data)) throw new TypeError()
  // Accept older exported themes without reviving the retired global density setting.
  if (Object.hasOwn(data,'compactMode')) { if(typeof data.compactMode!=='boolean')throw new TypeError();delete data.compactMode }
  if (Object.keys(data).length !== Object.keys(visualFields).length) throw new TypeError()
  for (const [key, valid] of Object.entries(visualFields)) {
    if (!Object.hasOwn(data, key) || !valid(data[key])) throw new TypeError()
  }
  return visualPreferences(data)
}

export function accentPalette(hex, light) {
  const color = /^#[\da-f]{6}$/i.test(hex) ? hex : DEFAULT_ACCENT
  const rgb = color.slice(1).match(/../g).map(part => parseInt(part, 16))
  const luminance = values => values.reduce((total, byte, i) => {
    const v = byte / 255
    return total + [0.2126, 0.7152, 0.0722][i] * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  }, 0)
  // Keep the accent legible against light and dark surfaces.
  let adjusted = rgb
  for (let step = 1; step <= 20; step++) {
    const lum = luminance(adjusted)
    if (light ? lum <= 0.27 : lum >= 0.26) break
    adjusted = rgb.map(v => Math.round(v + ((light ? 0 : 255) - v) * step / 20))
  }
  return {
    rgb: adjusted,
    color: '#' + adjusted.map(v => v.toString(16).padStart(2, '0')).join(''),
    foreground: luminance(adjusted) > 0.179 ? '#000000' : '#ffffff',
  }
}

export const rpcDefaults = Object.freeze({
  rpcLauncher: true, rpcGame: true, rpcSection: false, rpcVersion: true,
  rpcLoader: true, rpcInstance: false, rpcTimer: true, rpcButtons: true,
})
export const rpcLoaders = Object.freeze({
  vanilla: 'Vanilla', fabric: 'Fabric', forge: 'Forge', neoforge: 'NeoForge',
  quilt: 'Quilt', optifine: 'OptiFine', forgeoptifine: 'Forge + OptiFine',
})

export function rpcName(text, settings) {
  const name = String(text || '').trim()
  if (!/^[\p{L}\p{N} ()+_.,!-]{2,56}$/u.test(name) ||
      /\d+\.\d+\.\d+\.\d+|[a-z0-9-]+\.[a-z]{2,}\b|[\w-]{25,}/i.test(name)) return ''
  const secrets = [settings.pcLogin, settings.username, settings.elyby?.username,
    settings.pcToken, settings.friendsToken, settings.elyby?.accessToken]
  return secrets.some(s => s && name.toLowerCase().includes(String(s).toLowerCase())) ? '' : name
}

// Only the projected fields below cross the IPC boundary.
export function rpcActivity(s, context, translate) {
  if (!s.discordRpc) return null
  const { games, preparing, installing, creating, page, since } = context
  const game = games.at(-1)
  if (game ? !s.rpcGame : !s.rpcLauncher) return null
  const kind = preparing ? 'rpcPreparing' : installing ? 'rpcInstalling' : creating ? 'rpcCreating'
    : page === 'library' ? 'rpcLibrary' : ['browse', 'project'].includes(page) ? 'rpcCatalog' : 'rpcOpen'
  const version = game && s.rpcVersion && /^(?:\d{1,2}\.\d{1,2}(?:\.\d{1,2})?(?:-(?:pre|rc)\d{1,2})?|\d{2}w\d{2}[a-z])$/i.test(game.version)
    ? game.version : ''
  const id = String(game?.loader || '').toLowerCase().replace(/[-_+]/g, '')
  const loader = game && s.rpcLoader && Object.hasOwn(rpcLoaders, id) ? id : ''
  const label = game && s.rpcInstance ? rpcName(game.name, s) : ''
  return {
    details: game ? ['Minecraft', version].filter(Boolean).join(' ') : 'Planet Craft',
    state: game ? [rpcLoaders[loader], label].filter(Boolean).join(' · ')
      : translate(s.rpcSection ? kind : 'rpcOpen'),
    loader: loader === 'forgeoptifine' ? 'optifine' : loader,
    start: s.rpcTimer ? (game?.start ?? since) : null,
    buttons: s.rpcButtons, english: s.lang === 'en',
  }
}
