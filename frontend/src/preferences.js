import {accountEndpointBinding,normalizeInstanceSharing} from './liveSession.js'
import {glassThemeResetKeys,personalizationDefaults,normalizedPersonalization,validPersonalPreference} from './personalization.js'
import {DEFAULT_HOTKEYS,normalizeHotkeys,validHotkeys} from './hotkeys.js'
import {savedWallpaper} from './savedWallpaper.js'
import {resolvedEffectPreset} from './effectPresets.js'
import {normalizePerformanceState,normalizeInstancePerformance} from './performancePreferences.js'

export const DEFAULT_ACCENT = '#3975dc'
export const themes = ['dark', 'light', 'oled', 'liquid-glass', 'seasonal', 'system']
export const motions = ['system', 'full', 'reduced', 'off']
export const integer = (value, low, high, fallback) =>
  Number.isFinite(value) ? Math.min(high, Math.max(low, Math.round(value))) : fallback
export const memory = mb => integer(mb, 512, 65536, 4096)
export const downloadLimit = n => integer(n, 1, 10, 10)
export const writeLimit = n => integer(n, 1, 50, 50)
export const cacheLimit = n => integer(n, 0, 100, 5)
export const immersiveBlurDefaults = Object.freeze({ immersiveBlurDepth:80, immersiveBlurStrength:28 })
export const immersiveBlurDepth = value => integer(value,64,100,immersiveBlurDefaults.immersiveBlurDepth)
export const immersiveBlurStrength = value => integer(value,24,32,immersiveBlurDefaults.immersiveBlurStrength)
export const recommendedMemory = total => total >= 2048
  ? Math.max(512, Math.min(8192, Math.floor(Math.min(total / 2, total - 1536) / 256) * 256)) : null

// Current launcher settings only: the first Arc layout had 38px circles and
// a 132px radius. Upgrade exact former defaults once, without scaling other
// user choices; visual/profile imports stay independent and can select 38
// again. The marker is persisted with the app, never in the visual export.
const HOME_ARC_LAYOUT_REVISION = 2
export function normalizeSettings(defaults, source) {
  const values = { ...immersiveBlurDefaults, ...defaults, telemetryLauncherStarts: defaults.telemetryLauncherStarts===true, homeArcLayoutRevision: HOME_ARC_LAYOUT_REVISION }
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    Object.assign(values,normalizedPersonalization(values))
    values.hotkeys=normalizeHotkeys(values.hotkeys)
    values.effectsPreset=resolvedEffectPreset(values)
    values.appearanceProfiles=normalizedAppearanceProfiles(values.appearanceProfiles)
    return normalizePerformanceState(values,{})
  }
  for (const [key, value] of Object.entries(source)) {
    if (['__proto__', 'constructor', 'prototype'].includes(key)) continue
    if (defaults[key] != null && typeof value !== typeof defaults[key]) continue
    values[key] = value
  }
  if (!Number.isInteger(source.homeArcLayoutRevision) || source.homeArcLayoutRevision < HOME_ARC_LAYOUT_REVISION) {
    if (source.homeArcButtonSize === 38) values.homeArcButtonSize = personalizationDefaults.homeArcButtonSize
    if (source.homeArcRadius === 132) values.homeArcRadius = personalizationDefaults.homeArcRadius
  }
  values.homeArcLayoutRevision = HOME_ARC_LAYOUT_REVISION
  values.telemetryLauncherStarts = values.telemetryLauncherStarts===true
  values.lang = values.lang === 'en' ? 'en' : 'ru'
  if (!themes.includes(values.theme)) values.theme = 'dark'
  if (!motions.includes(values.motion)) values.motion = 'system'
  if (!scales.includes(values.uiScale)) values.uiScale = 100
  values.glassMatte = integer(values.glassMatte, 0, 100, 12)
  values.immersiveBlurDepth = immersiveBlurDepth(values.immersiveBlurDepth)
  values.immersiveBlurStrength = immersiveBlurStrength(values.immersiveBlurStrength)
  Object.assign(values,normalizedPersonalization(values))
  values.hotkeys=normalizeHotkeys(values.hotkeys)
  values.effectsPreset=resolvedEffectPreset(values)
  values.appearanceProfiles=normalizedAppearanceProfiles(values.appearanceProfiles)
  if (!/^#[a-f0-9]{6}$/i.test(values.accentColor)) values.accentColor = DEFAULT_ACCENT
  values.memoryMb = memory(values.memoryMb)
  values.maxConcurrentDownloads = downloadLimit(values.maxConcurrentDownloads)
  values.maxConcurrentWrites = writeLimit(values.maxConcurrentWrites)
  values.cacheLimitGb = cacheLimit(values.cacheLimitGb)
  values.friendsServer = values.friendsServer?.trim() || defaults.friendsServer
  if(values.pcLogin&&values.pcToken)values.pcAccountEndpoint=accountEndpointBinding(values)
  return normalizePerformanceState(values,source)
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
    normalizeInstanceSharing(instance)
    normalizeInstancePerformance(instance)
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
  immersiveBlurDepth: value => Number.isInteger(value) && value>=64 && value<=100,
  immersiveBlurStrength: value => Number.isInteger(value) && value>=24 && value<=32,
  hotkeys: validHotkeys,
  ...Object.fromEntries(Object.keys(personalizationDefaults).map(key=>[key,value=>validPersonalPreference(key,value)])),
}

export function visualPreferences(settings) {
  const values = Object.fromEntries(Object.keys(visualFields).map(key => [key, settings[key]]))
  values.immersiveBlurDepth = immersiveBlurDepth(values.immersiveBlurDepth)
  values.immersiveBlurStrength = immersiveBlurStrength(values.immersiveBlurStrength)
  Object.assign(values,normalizedPersonalization(settings))
  values.hotkeys=normalizeHotkeys(settings.hotkeys)
  values.effectsPreset=resolvedEffectPreset(values)
  return values
}
export function readVisualPreferences(text) {
  if (typeof text!=='string'||text.length > 16384) throw new RangeError()
  const data = JSON.parse(text)
  if (typeof data !== 'object' || !data || Array.isArray(data)) throw new TypeError()
  // Accept older exported themes without reviving the retired global density setting.
  if (Object.hasOwn(data,'compactMode')) { if(typeof data.compactMode!=='boolean')throw new TypeError();delete data.compactMode }
  // Pre-Immersive UI exports did not contain these two values. Use the same
  // documented defaults as Reset Appearance, and retain strict checking of all other keys.
  for(const key of ['immersiveBlurSidebarStrength','immersiveBlurSettingsStrength'])if(!Object.hasOwn(data,key)&&Number.isInteger(data.immersiveBlurStrength)&&data.immersiveBlurStrength>=24&&data.immersiveBlurStrength<=32)data[key]=data.immersiveBlurStrength
  for(const [key,value] of Object.entries({...immersiveBlurDefaults,...personalizationDefaults,hotkeys:DEFAULT_HOTKEYS}))if(!Object.hasOwn(data,key))data[key]=value
  if (Object.keys(data).length !== Object.keys(visualFields).length) throw new TypeError()
  for (const [key, valid] of Object.entries(visualFields)) {
    if (!Object.hasOwn(data, key) || !valid(data[key])) throw new TypeError()
  }
  return visualPreferences(data)
}

// Saved appearance profiles are separate from the current appearance export.
// Accept only a bounded collection of exact, visual-only snapshots.
export const MAX_APPEARANCE_PROFILES=12
export const MAX_PROFILE_WALLPAPER=2*1024*1024
export const MAX_PROFILE_WALLPAPERS=2*1024*1024
export const profileName=value=>typeof value==='string'?value.trim().normalize('NFC').replace(/[\s\u00a0]+/g,' ').slice(0,40):''
export function normalizedAppearanceProfiles(value) {
 const result=[],ids=new Set(),names=new Set();let wallpaperBytes=0
 if(!Array.isArray(value))return result
 for(const item of value.slice(0,MAX_APPEARANCE_PROFILES)){
  if(!item||typeof item!=='object'||Array.isArray(item)||Object.keys(item).some(k=>!['id','name','values','wallpaper'].includes(k)))continue
  if(typeof item.id!=='string'||!/^[a-z0-9_-]{1,60}$/i.test(item.id)||ids.has(item.id))continue
  const name=profileName(item.name),fold=name.toLocaleLowerCase()
  if(!name||/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(name)||names.has(fold))continue
  try{
   const values=readVisualPreferences(JSON.stringify(item.values))
   const profile={id:item.id,name,values},image=item.wallpaper
   if(image==='')profile.wallpaper=''
   else if(typeof image==='string'&&image.length<=MAX_PROFILE_WALLPAPER&&wallpaperBytes+image.length<=MAX_PROFILE_WALLPAPERS&&savedWallpaper(image)===image){
    profile.wallpaper=image;wallpaperBytes+=image.length
   }
   result.push(profile);ids.add(item.id);names.add(fold)
  }catch{/* malformed/incompatible old snapshot is not a restorable profile */}
 }
 return result
}
export function validAppearanceProfiles(value){
 if(!Array.isArray(value)||value.length>MAX_APPEARANCE_PROFILES)return false
 const accepted=normalizedAppearanceProfiles(value)
 return accepted.length===value.length&&accepted.every((profile,i)=>!Object.hasOwn(value[i],'wallpaper')||profile.wallpaper===value[i].wallpaper)
}

// Reset only the selected visual category; never delete a saved profile or a user's image.
export function appearanceCategoryPatch(category,defaults={}){
 const all=visualPreferences({theme:'dark',motion:'system',uiScale:100,accentColor:DEFAULT_ACCENT,glassMatte:12,glassReduceTransparency:false,...defaults})
 const groups={
  appearance:['theme','seasonalBaseTheme','garlandColor','winterEffect','uiScale','accentColor','liquidGlassEnabled',...glassThemeResetKeys,'glassReduceTransparency','interfaceDensity','textSize','windowCornerRadius','customSchemeEnabled','customSurfaceColor','customPanelColor','customInkColor','customMutedColor','glassGlintsEnabled','customBgBlur','customBgDim'],
  home:Object.keys(personalizationDefaults).filter(k=>k.startsWith('home')||k==='startScreen'),
  workspace:['rememberWindowGeometry',...Object.keys(personalizationDefaults).filter(k=>k.startsWith('library')||k.startsWith('catalog')||k==='installedContentGroup')],
  navigation:['navigationMode','navigationHideSensitivity','controlSidebarWidth','controlSidebarCompact'],
  effects:['motion','effectsPreset','effectSpeed','effectIntensity','immersiveBlurDepth','immersiveBlurStrength','immersiveBlurSidebarStrength','immersiveBlurSettingsStrength',...Object.keys(personalizationDefaults).filter(k=>k.endsWith('Enabled')&&!['glassGlintsEnabled','glassAnimationsEnabled','customSchemeEnabled','liquidGlassEnabled'].includes(k))],
  hotkeys:['hotkeys']
 }
 const patch=Object.fromEntries((groups[category]||[]).map(k=>[k,all[k]]))
 if(category==='workspace')Object.assign(patch,{hideSidebar:defaults.hideSidebar??false,showPlaytime:defaults.showPlaytime??false})
 return patch
}
export function accentPalette(hex, light, backdrop) {
  const color = /^#[\da-f]{6}$/i.test(hex) ? hex : DEFAULT_ACCENT
  const rgb = color.slice(1).match(/../g).map(part => parseInt(part, 16))
  const luminance = values => values.reduce((total, byte, i) => {
    const v = byte / 255
    return total + [0.2126, 0.7152, 0.0722][i] * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  }, 0)
  // Keep the accent legible against light and dark surfaces.
  let adjusted = rgb
  const custom=typeof backdrop==='string'&&/^#[a-f0-9]{6}$/i.test(backdrop)?luminance(backdrop.slice(1).match(/../g).map(v=>parseInt(v,16))):null
  const towardDark=custom===null?light:custom>=.179
  const enough=lum=>custom===null?(light?lum<=.27:lum>=.26):(Math.max(lum,custom)+.05)/(Math.min(lum,custom)+.05)>=4.5
  const steps=custom===null?20:40
  for (let step = 1; step <= steps; step++) {
    if(enough(luminance(adjusted)))break
    adjusted = rgb.map(v => Math.round(v + ((towardDark ? 0 : 255) - v) * step / steps))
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
