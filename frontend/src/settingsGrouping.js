import {appearanceCategoryPatch} from './preferences.js'
import {effectFields} from './personalization.js'
export const settingsGroupContext=Symbol('settings-group-context')
// Explicit keys only. This is intentionally not a generic account/data reset.
export function groupResetPatch(keys,defaults={}){
 const safe={...appearanceCategoryPatch('appearance',defaults),...appearanceCategoryPatch('home',defaults),
 ...appearanceCategoryPatch('workspace',defaults),...appearanceCategoryPatch('navigation',defaults),...appearanceCategoryPatch('effects',defaults),
 ...appearanceCategoryPatch('hotkeys',defaults),
 memoryMb:defaults.memoryMb??4096,javaPath:defaults.javaPath??'',maxConcurrentDownloads:defaults.maxConcurrentDownloads??10,maxConcurrentWrites:defaults.maxConcurrentWrites??50,cacheLimitGb:defaults.cacheLimitGb??5,
 defaultJvmArgs:defaults.defaultJvmArgs??'',defaultEnvVars:defaults.defaultEnvVars??'',
 minimizeOnLaunch:defaults.minimizeOnLaunch??true,focusOnExit:defaults.focusOnExit??true,hideSidebar:defaults.hideSidebar??false,
 showPlaytime:defaults.showPlaytime??false,sharedData:defaults.sharedData??true,discordRpc:defaults.discordRpc??true,
 warnThirdParty:defaults.warnThirdParty??true,skipMinorConfirm:defaults.skipMinorConfirm??false,telemetryLauncherStarts:false}
 const result=Object.fromEntries((keys||[]).filter(k=>Object.hasOwn(safe,k)).map(k=>[k,safe[k]]))
 if(Object.keys(result).some(k=>Object.hasOwn(effectFields,k)||['effectSpeed','effectIntensity','motion','immersiveBlurDepth','immersiveBlurStrength','immersiveBlurSidebarStrength','immersiveBlurSettingsStrength'].includes(k))
 && !Object.hasOwn(result,'effectsPreset'))result.effectsPreset='custom'
 return result
}
