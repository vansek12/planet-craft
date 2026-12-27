import test from 'node:test'
import assert from 'node:assert/strict'
import {normalizeSettings,parseSnapshot,visualPreferences,readVisualPreferences,normalizedAppearanceProfiles,appearanceCategoryPatch} from './preferences.js'
import {groupResetPatch} from './settingsGrouping.js'
import {personalizationPaint,glassOpticDefaults,glassThemeResetKeys} from './personalization.js'
import {searchSettings} from './controlSchema.js'
const defaults={theme:'liquid-glass',glassMatte:12,glassReduceTransparency:false,motion:'system',lang:'ru',uiScale:100,accentColor:'#3975dc',friendsServer:''}
const chosen={glassMatte:72,glassIntensity:81,glassRefraction:41,glassHighlights:0,glassAnimationsEnabled:false}
test('legacy exports gain balanced glass defaults; custom and zero values survive disk, export and profiles',()=>{
 const settings=normalizeSettings(defaults,{...defaults,...chosen}),v=visualPreferences(settings)
 const disk=parseSnapshot(JSON.stringify({settings,instances:[]}),defaults)
 const profiles=normalizedAppearanceProfiles([{id:'qa-glass',name:'QA',values:v}])
 for(const obj of [disk.settings,readVisualPreferences(JSON.stringify(v)),profiles[0].values])for(const [k,value] of Object.entries(chosen))assert.equal(obj[k],value,k)
 const legacy={...v};for(const k of [...Object.keys(glassOpticDefaults),'glassAnimationsEnabled'])delete legacy[k]
 const upgraded=readVisualPreferences(JSON.stringify(legacy));assert.equal(upgraded.glassMatte,72);assert.equal(upgraded.glassAnimationsEnabled,true)
 for(const [k,n] of Object.entries(glassOpticDefaults))assert.equal(upgraded[k],n)
 assert.equal(upgraded.glassRefraction,35)
 for(const saved of [0,30,65,100]){
  assert.equal(normalizeSettings(defaults,{...defaults,glassRefraction:saved}).glassRefraction,saved)
  assert.equal(readVisualPreferences(JSON.stringify({...v,glassRefraction:saved})).glassRefraction,saved)
 }
 // A previously stored 30 may have been intentionally chosen. Changing the
 // default changes absent fields/reset only, never rewrites an existing value.
 assert.equal(normalizeSettings(defaults,{...defaults,glassRefraction:30}).glassRefraction,30)
 assert.equal(readVisualPreferences(JSON.stringify({...v,glassRefraction:30})).glassRefraction,30)
 for(const [key,bad] of [['glassRefraction',101],['glassIntensity',-.1],['glassHighlights','22'],['glassAnimationsEnabled',1]]){
  assert.throws(()=>readVisualPreferences(JSON.stringify({...v,[key]:bad})))
 }
})
test('restoring the glass theme does not modify global accessibility, effect presets, wallpaper or other themes',()=>{
 const reset=groupResetPatch(glassThemeResetKeys,defaults)
 assert.deepEqual(reset,{glassMatte:12,...glassOpticDefaults,glassAnimationsEnabled:true})
 assert.equal(Object.hasOwn(appearanceCategoryPatch('effects',defaults),'glassAnimationsEnabled'),false)
 assert.equal(searchSettings('frosting',{theme:'liquid-glass'})[0]?.key,'glassMatte')
 const painted=personalizationPaint(chosen);assert.equal(painted.flags.pcGlassAnimations,'false');assert.equal(painted.style['--pc-glass-refraction'],'0.41')
 assert.equal(personalizationPaint({...chosen,glassHighlights:96,glassGlintsEnabled:false}).style['--pc-glass-highlights'],'0')
})
