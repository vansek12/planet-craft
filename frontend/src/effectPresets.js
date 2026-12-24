// Presets are atomic preference patches, never independent animation state.
export const EFFECT_FLAGS=Object.freeze([
 'liquidGlassEnabled','gradualBlurEnabled','ditherEnabled','lightBurstEnabled',
 'chromaticGlowEnabled','apertureEnabled','animatedListEnabled','animatedCountEnabled',
 'morphImageEnabled','cursorReactionEnabled','staggeredMenuEnabled'
])
const light=new Set(['animatedListEnabled','animatedCountEnabled'])
export function effectPresetPatch(name){
 if(name==='custom')return {effectsPreset:'custom'}
 if(!['minimal','balanced','cinematic','none'].includes(name))return null
 const minimal=name==='minimal',cinematic=name==='cinematic',none=name==='none'
 return {
  effectsPreset:name,motion:none?'off':cinematic?'full':'system',
  effectSpeed:minimal?1.2:cinematic?.8:1,effectIntensity:minimal?.65:cinematic?1.25:1,
  immersiveBlurDepth:cinematic?100:80,immersiveBlurStrength:cinematic?32:28,
  immersiveBlurSidebarStrength:28,immersiveBlurSettingsStrength:cinematic?32:28,
  ...Object.fromEntries(EFFECT_FLAGS.map(key=>[key,!none&&(!minimal||light.has(key))]))
 }
}

export function resolvedEffectPreset(settings={}){
 const name=settings.effectsPreset||'balanced'
 if(name==='custom')return 'custom'
 const patch=effectPresetPatch(name)
 if(!patch)return 'custom'
 // Old snapshots lacking newly independent blur controls inherit the
 // validated legacy strength. Other omitted properties are normalized
 // upstream before this exact comparison.
 return Object.entries(patch).every(([key,v])=>key==='effectsPreset'||(settings[key]??v)===v)?name:'custom'
}
