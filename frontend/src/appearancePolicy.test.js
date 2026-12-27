import test from 'node:test'
import assert from 'node:assert/strict'
import {resolveAppearance,resolveThemeName} from './appearancePolicy.js'
import {themes} from './preferences.js'
test('all six stored themes resolve consistently without changing the user preference',()=>{
 for(const theme of themes){
  const settings={theme,motion:'system',accentColor:'#68a9ef'}
  const dark=resolveAppearance(settings,{light:false}),light=resolveAppearance(settings,{light:true})
  assert.equal(dark.selectedTheme,theme);assert.equal(light.selectedTheme,theme)
  assert.equal(dark.theme,theme==='system'||theme==='seasonal'?'dark':theme)
  assert.equal(light.theme,theme==='system'?'light':theme==='seasonal'?'dark':theme)
  assert.equal(settings.theme,theme)
  if(theme==='system')assert.notEqual(dark.signature,light.signature)
 }
 assert.equal(resolveThemeName('unsupported',true),'dark')
})
test('native material and optical refraction are independent and honor accessibility',()=>{
 const s={theme:'liquid-glass',motion:'full',glassMatte:22}
 const full=resolveAppearance(s)
 assert.equal(full.nativeMaterial,true);assert.equal(full.opticalGlass,true);assert.equal(full.customCorners,false)
 const off=resolveAppearance({...s,liquidGlassEnabled:false});assert.equal(off.nativeMaterial,false);assert.equal(off.opticalGlass,false);assert.equal(off.customCorners,true);assert.notEqual(off.signature,full.signature)
 assert.equal(full.glassOpacity,.22)
 for(const media of [{forcedColors:true},{reducedTransparency:true,moreContrast:true}]){
  const a=resolveAppearance(s,media)
  assert.equal(a.nativeMaterial,false);assert.equal(a.opticalGlass,false);assert.equal(a.glassOpacity,1);assert.equal(a.transparencyAllowed,false)
 }
 assert.equal(resolveAppearance(s,{}, {effectsPaused:true}).opticalGlass,false)
 assert.equal(resolveAppearance(s,{reducedMotion:true}).opticalGlass,false)
 assert.equal(resolveAppearance(s,{}, {desktop:false}).nativeMaterial,false)
 assert.equal(resolveAppearance({...s,glassReduceTransparency:true}).nativeMaterial,false)
 for(const theme of ['dark','light','oled','seasonal','system']){const a=resolveAppearance({...s,theme});assert.equal(a.nativeMaterial,false);assert.equal(a.customCorners,true)}
 assert.notEqual(resolveAppearance({...s,theme:'dark'}).signature,full.signature)
})
test('Liquid Glass can sample local pixels in an opaque window without enabling desktop transparency',()=>{
 const s={theme:'liquid-glass',motion:'full'},media={reducedTransparency:true}
 const a=resolveAppearance(s,media)
 assert.equal(a.internalGlass,true);assert.equal(a.opticalGlass,true)
 assert.equal(a.transparencyAllowed,false);assert.equal(a.glassOpacity,1);assert.equal(a.nativeMaterial,false)
 for(const override of [{glassReduceTransparency:true},{liquidGlassEnabled:false},{theme:'oled'},{motion:'off'}])
  assert.equal(resolveAppearance({...s,...override},media).opticalGlass,false)
 for(const override of [{forcedColors:true},{moreContrast:true},{reducedMotion:true}])
  assert.equal(resolveAppearance(s,{...media,...override}).opticalGlass,false)
})
test('motion always respects OS reduced motion and system mode on slow displays',()=>{
 const prefs={theme:'dark',motion:'system'}
 assert.equal(resolveAppearance(prefs,{slowDisplay:true}).motionMode,'reduced')
 assert.equal(resolveAppearance(prefs).motionLevel,'normal')
 assert.equal(resolveAppearance({...prefs,motion:'full'},{slowDisplay:true}).motionLevel,'max')
 assert.equal(resolveAppearance({...prefs,motion:'full'},{reducedMotion:true}).motionMode,'reduced')
 assert.equal(resolveAppearance({...prefs,motion:'off'}).motionMode,'off')
 assert.equal(resolveAppearance({...prefs,motion:'reduced'}).motionMode,'reduced')
})
