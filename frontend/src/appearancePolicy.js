// One pure appearance policy for every renderer and native material request.
// Owner controls persistence; resolving the OS colour scheme never changes
// the stored preference ('system'), writes data, or touches DOM/IPC.
import {themes,motions,accentPalette,integer} from './preferences.js'
import {customSchemeDark,personalizationDefaults} from './personalization.js'
export function resolveThemeName(value,light=false){
 const selected=themes.includes(value)?value:'dark'
 return selected==='system'?(light?'light':'dark'):selected
}
export function resolveAppearance(settings={},media={}, {desktop=true,effectsPaused=false}={}){
 const selectedTheme=themes.includes(settings.theme)?settings.theme:'dark'
 const theme=resolveThemeName(selectedTheme,!!media.light),dark=(!media.forcedColors?customSchemeDark(settings):null)??(theme!=='light')
 const motion=motions.includes(settings.motion)?settings.motion:'system'
 const motionMode=motion==='off'?'off':motion==='reduced'||media.reducedMotion||(motion==='system'&&media.slowDisplay)?'reduced':'full'
 const motionLevel=motionMode==='full'?(motion==='full'?'max':'normal'):motionMode
 const opaque=!!settings.glassReduceTransparency||!!media.reducedTransparency||!!media.forcedColors
 const transparencyAllowed=!opaque
 const nativeMaterial=!!desktop&&transparencyAllowed&&!['oled','seasonal'].includes(theme)
 const opticalGlass=theme==='liquid-glass'&&settings.liquidGlassEnabled!==false&&!opaque&&!effectsPaused&&motionMode==='full'
 const glassMatte=integer(settings.glassMatte,0,100,12)
 const glassOpacity=opaque?1:glassMatte/100
 const accentBackdrop=settings.customSchemeEnabled&&!media.forcedColors?(/^#[0-9a-f]{6}$/i.test(settings.customSurfaceColor)?settings.customSurfaceColor:personalizationDefaults.customSurfaceColor):undefined
 const accent=accentPalette(settings.accentColor,dark===false,accentBackdrop)
 return {selectedTheme,theme,dark,motionMode,motionLevel,transparencyAllowed,nativeMaterial,opticalGlass,glassMatte,glassOpacity,accent,accentBackdrop,
  // Different effective surface themes are distinct lifecycle inputs even
  // if DWM receives the same enabled/dark values. CSS owns theme styling.
  signature:theme+':'+String(nativeMaterial)+':'+String(dark)}
}
