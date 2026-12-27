// One pure appearance policy for every renderer and native material request.
// Owner controls persistence; resolving the OS colour scheme never changes
// the stored preference ('system'), writes data, or touches DOM/IPC.
import {themes,motions,accentPalette,integer} from './preferences.js'
import {customSchemeDark,personalizationDefaults} from './personalization.js'
export function resolveThemeName(value,light=false,base='dark'){
 const candidate=value==='seasonal'?base:value
 const selected=themes.includes(candidate)&&candidate!=='seasonal'?candidate:'dark'
 return selected==='system'?(light?'light':'dark'):selected
}
export function resolveAppearance(settings={},media={}, {desktop=true,effectsPaused=false}={}){
 const selectedTheme=themes.includes(settings.theme)?settings.theme:'dark'
 const theme=resolveThemeName(selectedTheme,!!media.light,settings.seasonalBaseTheme),dark=(!media.forcedColors&&theme!=='oled'?customSchemeDark(settings):null)??(theme!=='light')
 const motion=motions.includes(settings.motion)?settings.motion:'system'
 const motionMode=motion==='off'?'off':motion==='reduced'||media.reducedMotion||(motion==='system'&&media.slowDisplay)?'reduced':'full'
 const motionLevel=motionMode==='full'?(motion==='full'?'max':'normal'):motionMode
 const opaque=!!settings.glassReduceTransparency||!!media.reducedTransparency||!!media.forcedColors
 const transparencyAllowed=!opaque
 // Custom HWND radii and native desktop Acrylic cannot share a visual clipping path.
 const liquidThemeEnabled=theme==='liquid-glass'&&settings.liquidGlassEnabled!==false
 const customCorners=!liquidThemeEnabled
 const nativeMaterial=!!desktop&&transparencyAllowed&&liquidThemeEnabled
 // Reduced desktop transparency keeps the window opaque. A selected lens
 // can sample our own pixels without requesting any desktop material.
 const internalGlass=liquidThemeEnabled&&!!media.reducedTransparency&&!settings.glassReduceTransparency&&!media.forcedColors&&!media.moreContrast
 const opticalGlass=liquidThemeEnabled&&(transparencyAllowed||internalGlass)&&!media.moreContrast&&!effectsPaused&&motionMode==='full'
 const glassMatte=integer(settings.glassMatte,0,100,12)
 const glassOpacity=opaque?1:glassMatte/100
 const accentBackdrop=theme!=='oled'&&settings.customSchemeEnabled&&!media.forcedColors?(/^#[0-9a-f]{6}$/i.test(settings.customSurfaceColor)?settings.customSurfaceColor:personalizationDefaults.customSurfaceColor):undefined
 const accent=accentPalette(settings.accentColor,dark===false,accentBackdrop)
 return {selectedTheme,theme,dark,motionMode,motionLevel,transparencyAllowed,nativeMaterial,customCorners,internalGlass,opticalGlass,glassMatte,glassOpacity,accent,accentBackdrop,
  // Different effective surface themes are distinct lifecycle inputs even
  // if DWM receives the same enabled/dark values. CSS owns theme styling.
  signature:theme+':'+String(nativeMaterial)+':'+String(customCorners)+':'+String(dark)}
}
