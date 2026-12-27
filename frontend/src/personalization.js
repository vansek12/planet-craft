// UI-only personalization, shared between both launcher webviews and their
// migration/transfer layer. No account, storage path or game data is projected.
import {HOME_SECTIONS as homeSectionIds,HOME_QUICK as homeQuickIds,HOME_FOOTER as homeFooterIds,HOME_COMMANDS as pinCommandIds,HOME_STARTS,HOME_LAYOUT_DEFAULTS,HOME_ARC_ACTIONS,HOME_ARC_MODES,HOME_ARC_LABELS,HOME_ARC_LIMITS,HOME_LOOK_OPTIONS,HOME_LOOK_RANGES,normalizeHomeLayout} from './homeLayout.js'
import {normalizeAccentCollection,validAccentCollection,ACCENT_RECENT_LIMIT,ACCENT_FAVORITE_LIMIT} from './accentPaletteControls.js'
export {HOME_LAYOUT_DEFAULTS} from './homeLayout.js'
export const interfaceDensities=Object.freeze(['compact','normal','comfortable'])
export const catalogViewModes=Object.freeze(['list','cards','gallery','split'])
export const effectFields=Object.freeze({
 gradualBlurEnabled:'pcGradualBlurEnabled', ditherEnabled:'pcDither',chromaticGlowEnabled:'pcPlayGlow',
 animatedCountEnabled:'pcAnimatedCountEnabled',animatedListEnabled:'pcAnimatedListEnabled',
 morphImageEnabled:'pcMorphImageEnabled',apertureEnabled:'pcApertureEnabled',
 staggeredMenuEnabled:'pcStaggeredMenuEnabled',liquidGlassEnabled:'pcLiquidGlassEnabled',cursorReactionEnabled:'pcCursorReactionEnabled',lightBurstEnabled:'pcLightBurstEnabled'
})
const orderFields={homeSectionOrder:homeSectionIds,homeQuickOrder:homeQuickIds,homeFooterOrder:homeFooterIds,homeArcOrder:HOME_ARC_ACTIONS}
const hiddenFields={homeHiddenSections:homeSectionIds,homeHiddenQuick:homeQuickIds,homeHiddenFooter:homeFooterIds,homeArcHidden:HOME_ARC_ACTIONS}
const enumFields={
 ...HOME_LOOK_OPTIONS,seasonalBaseTheme:['dark','light','oled','liquid-glass','system'],garlandColor:['classic','gold','ice'],winterEffect:['snow','frost','off'],
 interfaceDensity:interfaceDensities,catalogViewMode:catalogViewModes,
 installedContentGroup:['none','type','state','updates'],libraryViewMode:['list','grid','compact'],libraryCardSize:['small','medium','large'],catalogCardSize:['small','medium','large'],
 navigationMode:['floating','fixed','auto'],navigationHideSensitivity:['low','normal','high'],startScreen:HOME_STARTS,
 homeActionMenuMode:HOME_ARC_MODES,homeArcLabels:HOME_ARC_LABELS,
 effectsPreset:['minimal','balanced','cinematic','none','custom'],textSize:[90,100,110,120]
}
export const glassOpticDefaults=Object.freeze({glassIntensity:55,glassRefraction:35,glassHighlights:35})
export const glassThemeResetKeys=Object.freeze(['glassMatte',...Object.keys(glassOpticDefaults),'glassAnimationsEnabled'])
const numericFields={...Object.fromEntries(Object.keys(glassOpticDefaults).map(key=>[key,[0,100]])),...HOME_ARC_LIMITS,...HOME_LOOK_RANGES,homeRecentCount:[0,8],libraryPaneWidth:[240,640],catalogPaneWidth:[240,640],
 controlSidebarWidth:[150,320],immersiveBlurSidebarStrength:[0,32],immersiveBlurSettingsStrength:[0,32],windowCornerRadius:[8,40],effectSpeed:[.5,1.5],effectIntensity:[.5,1.5],customBgBlur:[0,24],customBgDim:[0,85]}
const boolFields=['libraryPaneVisible','catalogPaneVisible','libraryPanePinned','catalogPanePinned','rememberWindowGeometry','controlSidebarCompact','homeShowShortcuts','customSchemeEnabled','glassGlintsEnabled','glassAnimationsEnabled',...Object.keys(effectFields)]
const colorFields=['homePlayColor','customSurfaceColor','customPanelColor','customInkColor','customMutedColor']
const idPattern=/^[a-z0-9_-]{1,64}$/i
const accentCollections={accentRecentColors:ACCENT_RECENT_LIMIT,accentFavoriteColors:ACCENT_FAVORITE_LIMIT}
export const personalizationDefaults=Object.freeze({
 accentRecentColors:Object.freeze([]),accentFavoriteColors:Object.freeze([]),
 interfaceDensity:'normal',catalogViewMode:'cards',
 ...HOME_LAYOUT_DEFAULTS,seasonalBaseTheme:'dark',garlandColor:'classic',winterEffect:'snow',installedContentGroup:'none',libraryViewMode:'list',libraryCardSize:'medium',catalogCardSize:'medium',
 libraryPaneWidth:520,catalogPaneWidth:480,libraryPaneVisible:true,catalogPaneVisible:true,libraryPanePinned:true,catalogPanePinned:true,
 navigationMode:'auto',navigationHideSensitivity:'normal',rememberWindowGeometry:true,controlSidebarWidth:232,controlSidebarCompact:false,immersiveBlurSidebarStrength:28,immersiveBlurSettingsStrength:28,effectsPreset:'balanced',effectSpeed:1,effectIntensity:1,windowCornerRadius:30,
 textSize:100,customSchemeEnabled:false,customSurfaceColor:'#101012',customPanelColor:'#252529',customInkColor:'#f5f5f5',customMutedColor:'#b0b0b5',
 ...glassOpticDefaults,glassAnimationsEnabled:true,glassGlintsEnabled:true,customBgBlur:0,customBgDim:35,
 ...Object.fromEntries(Object.keys(effectFields).map(k=>[k,true]))
})
export function normalizedPersonalization(settings={}){
 const out={}
 for(const [key,items] of Object.entries(enumFields))out[key]=items.includes(settings[key])?settings[key]:personalizationDefaults[key]
 if(settings.libraryViewMode===undefined&&settings.compactLibrary===true)out.libraryViewMode='compact'
 for(const [key,[lo,hi]] of Object.entries(numericFields)){
  const raw=settings[key],value=raw===undefined&&['immersiveBlurSidebarStrength','immersiveBlurSettingsStrength'].includes(key)?settings.immersiveBlurStrength:raw,n=Number.isFinite(value)?Math.min(hi,Math.max(lo,value)):personalizationDefaults[key]
  out[key]=key==='effectSpeed'||key==='effectIntensity'?Math.round(n*20)/20:Math.round(n)
 }
 for(const key of boolFields)out[key]=typeof settings[key]==='boolean'?settings[key]:personalizationDefaults[key]
 for(const key of colorFields)out[key]=/^#[a-f0-9]{6}$/i.test(settings[key])?settings[key].toLowerCase():personalizationDefaults[key]
 for(const [key,limit] of Object.entries(accentCollections))out[key]=normalizeAccentCollection(settings[key],limit)
 Object.assign(out,normalizeHomeLayout(settings))
 return out
}
export function validPersonalPreference(key,v){
 if(Object.hasOwn(accentCollections,key))return validAccentCollection(v,accentCollections[key])
 if(Object.hasOwn(enumFields,key))return enumFields[key].includes(v)
 if(boolFields.includes(key))return typeof v==='boolean'
 if(colorFields.includes(key))return typeof v==='string'&&/^#[a-f0-9]{6}$/i.test(v)
 if(Object.hasOwn(numericFields,key)){
  const [lo,hi]=numericFields[key];return Number.isFinite(v)&&v>=lo&&v<=hi&&
    (key==='effectSpeed'||key==='effectIntensity'?Math.abs(v*20-Math.round(v*20))<1e-8:Number.isInteger(v))
 }
 if(key==='homePinnedBuilds'||key==='homePinnedCommands')return Array.isArray(v)&&v.length<=16&&new Set(v).size===v.length&&v.every(id=>typeof id==='string'&&(key==='homePinnedBuilds'?idPattern.test(id):pinCommandIds.includes(id)))
 const ids=orderFields[key]||hiddenFields[key]
 if(!Array.isArray(ids)||!Array.isArray(v)||v.length>ids.length||new Set(v).size!==v.length||!v.every(id=>ids.includes(id)))return false
 return !Object.hasOwn(orderFields,key)||v.length===ids.length
}
export function visibleHomeItems(order,hidden){const excluded=new Set(hidden);return order.filter(id=>!excluded.has(id))}
const paintEnums=['homePlayStyle','homePlayShape','homePlaySize','homePlayContent','interfaceDensity','navigationMode','navigationHideSensitivity','textSize']
const paintNumbers=[...Object.keys(glassOpticDefaults),'immersiveBlurSidebarStrength','immersiveBlurSettingsStrength','effectSpeed','effectIntensity']
const paintBooleans=['customSchemeEnabled','glassGlintsEnabled','glassAnimationsEnabled',...Object.keys(effectFields)]
// Paint only primitive values that actually map to DOM. The owner schema
// still validates all Home/Workspace/profile collections on persistence.
function paintValues(settings={}){
 const values={}
 for(const key of paintEnums){const v=settings[key];values[key]=enumFields[key].includes(v)?v:personalizationDefaults[key]}
 for(const key of paintNumbers){
  const [lo,hi]=numericFields[key],raw=settings[key],v=raw===undefined&&key.startsWith('immersiveBlur')?settings.immersiveBlurStrength:raw
  const n=Number.isFinite(v)?Math.min(hi,Math.max(lo,v)):personalizationDefaults[key]
  values[key]=key==='effectSpeed'||key==='effectIntensity'?Math.round(n*20)/20:Math.round(n)
 }
 for(const key of paintBooleans){const v=settings[key];values[key]=typeof v==='boolean'?v:personalizationDefaults[key]}
 for(const key of colorFields){const v=settings[key];values[key]=typeof v==='string'&&/^#[a-f0-9]{6}$/i.test(v)?v.toLowerCase():personalizationDefaults[key]}
 if(settings.theme==='oled'||(settings.theme==='seasonal'&&settings.seasonalBaseTheme==='oled'))values.customSchemeEnabled=false
 return values
}
function flagsFor(values){
 const flags={pcDensity:values.interfaceDensity,pcNavigationMode:values.navigationMode,pcNavigationHideSensitivity:values.navigationHideSensitivity,pcImmersiveBlurSidebarStrength:String(values.immersiveBlurSidebarStrength),pcImmersiveBlurSettingsStrength:String(values.immersiveBlurSettingsStrength),pcCustomScheme:String(values.customSchemeEnabled),pcGlassGlints:String(values.glassGlintsEnabled),pcGlassAnimations:String(values.glassAnimationsEnabled),pcEffectSpeed:String(values.effectSpeed),pcEffectIntensity:String(values.effectIntensity)}
 for(const option of ['Style','Shape','Size','Content'])flags['pcPlay'+option]=values['homePlay'+option]
 for(const [key,attr] of Object.entries(effectFields))flags[attr]=key==='ditherEnabled'||key==='chromaticGlowEnabled'?(values[key]?'on':'off'):String(values[key])
 return flags
}

export function personalizationFlags(settings={}){return flagsFor(paintValues(settings))}

// Colors are validated as HEX and a custom foreground is corrected only when
// contrast would otherwise be unsafe on the user's custom surface.
function luminance(hex){const rgb=hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255);return rgb.reduce((s,v,i)=>s+[.2126,.7152,.0722][i]*(v<=.04045?v/12.92:((v+.055)/1.055)**2.4),0)}
export function customSchemeDark(settings={}){
 if(!settings.customSchemeEnabled)return null
 const color=/^#[0-9a-f]{6}$/i.test(settings.customSurfaceColor)?settings.customSurfaceColor:personalizationDefaults.customSurfaceColor
 return luminance(color)<.179
}
function styleFor(p){
 const a=luminance(p.customSurfaceColor),b=luminance(p.customInkColor)
 const ratio=(a,b)=>(Math.max(a,b)+.05)/(Math.min(a,b)+.05)
 const ink=ratio(a,b)>=4.5?p.customInkColor:a>=.179?'#000000':'#ffffff',i=luminance(ink),panel=luminance(p.customPanelColor),m=luminance(p.customMutedColor)
 const panelColor=ratio(i,panel)>=4.5?p.customPanelColor:'color-mix(in srgb,'+p.customSurfaceColor+' 94%,'+ink+')'
 const muted=ratio(a,m)>=4.5&&ratio(panel,m)>=4.5?p.customMutedColor:ink
 return {'--pc-text-factor':String(p.textSize/100),'--pc-effect-speed':String(p.effectSpeed),'--pc-effect-intensity':String(p.effectIntensity),
 '--pc-glass-intensity':String(p.glassIntensity/100),'--pc-glass-refraction':String(p.glassRefraction/100),'--pc-glass-highlights':String(p.glassGlintsEnabled?p.glassHighlights/100:0),
 '--pc-play-custom':p.homePlayColor,'--pc-play-custom-ink':luminance(p.homePlayColor)>.179?'#000000':'#ffffff',
 '--pc-custom-surface':p.customSurfaceColor,'--pc-custom-panel':panelColor,'--pc-custom-muted':muted,'--pc-custom-ink':ink,'--pc-custom-contrast':a>=.179?'#000000':'#ffffff'}
}
export function personalizationStyle(settings={}){return styleFor(paintValues(settings))}
export function personalizationPaint(settings){const p=paintValues(settings);return {flags:flagsFor(p),style:styleFor(p)}}
export function applyPersonalizationPaint(root,appearance){
 // setAttribute even to an identical value notifies MutationObservers.
 // Avoid cascading edge/layout/effect work for unrelated property changes.
 for(const [key,value] of Object.entries(appearance.flags))if(root.dataset[key]!==value)root.dataset[key]=value
 for(const [key,value] of Object.entries(appearance.style))if(root.style.getPropertyValue(key)!==value)root.style.setProperty(key,value)
}
