import test from 'node:test'
import assert from 'node:assert/strict'
import {effectPresetPatch,EFFECT_FLAGS,resolvedEffectPreset} from './effectPresets.js'
test('the real presets change all independent flags and preserve ordinary appearance keys',()=>{
 const balanced=effectPresetPatch('balanced'),cinematic=effectPresetPatch('cinematic'),minimal=effectPresetPatch('minimal'),none=effectPresetPatch('none')
 assert.equal(EFFECT_FLAGS.length,11);assert.ok(EFFECT_FLAGS.every(key=>balanced[key]===true&&cinematic[key]===true&&none[key]===false))
 assert.equal(none.motion,'off');assert.equal(balanced.motion,'system');assert.equal(minimal.motion,'system');assert.equal(cinematic.motion,'full')
 assert.equal(minimal.animatedListEnabled,true);assert.equal(minimal.animatedCountEnabled,true)
 assert.equal(minimal.gradualBlurEnabled,false);assert.equal(cinematic.immersiveBlurDepth,100);assert.equal(cinematic.immersiveBlurStrength,32)
 for(const patch of [balanced,cinematic,minimal,none]){assert.ok(patch.effectSpeed>=.5&&patch.effectSpeed<=1.5);assert.ok(patch.effectIntensity>=.5&&patch.effectIntensity<=1.5);assert.ok(!('theme' in patch)&&!('customBg' in patch))}
 assert.deepEqual(effectPresetPatch('custom'),{effectsPreset:'custom'})
 assert.equal(effectPresetPatch('invalid'),null)
})

test('preset labels describe actual settings rather than stale metadata',()=>{const c=effectPresetPatch('cinematic');assert.equal(resolvedEffectPreset(c),'cinematic');assert.equal(resolvedEffectPreset({...c,immersiveBlurSettingsStrength:4}),'custom');assert.equal(resolvedEffectPreset({...c,animatedListEnabled:false}),'custom');assert.equal(resolvedEffectPreset({...c,effectsPreset:'custom'}),'custom');assert.equal(c.immersiveBlurSidebarStrength,28);assert.equal(c.immersiveBlurSettingsStrength,32)})
