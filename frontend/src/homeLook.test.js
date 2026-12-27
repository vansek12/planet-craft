import test from 'node:test'
import assert from 'node:assert/strict'
import {normalizeHomeLook,HOME_LOOK_DEFAULTS} from './homeLayout.js'
import {personalizationFlags} from './personalization.js'
import {resolveAppearance} from './appearancePolicy.js'
import {appearanceCategoryPatch,visualPreferences,readVisualPreferences} from './preferences.js'
import {searchSettings} from './controlSchema.js'

test('Home appearance settings stay bounded and survive visual profiles',()=>{
 const settings={theme:'seasonal',seasonalBaseTheme:'light',garlandColor:'ice',winterEffect:'frost',motion:'full',uiScale:100,accentColor:'#3388cc',glassMatte:22,glassReduceTransparency:false,homeCardSpeed:127,homeCardOpacity:75,homePlayStyle:'accent',homePlayShape:'straight',homePlayContent:'text',homeFriendCount:'hidden'}
 const look=normalizeHomeLook(settings)
 assert.equal(look.homeCardSpeed,127)
 assert.equal(look.homePlayStyle,'accent')
 assert.equal(personalizationFlags(settings).pcPlayContent,'text')
 assert.equal(normalizeHomeLook({homePlayShape:'abc',homeCardSpeed:700}).homeCardSpeed,150)
 assert.equal(normalizeHomeLook({homeCardMode:'bad'}).homeCardMode,'live')
 const reset=appearanceCategoryPatch('home')
 assert.deepEqual(normalizeHomeLook(reset),HOME_LOOK_DEFAULTS)
 assert.ok(!('seasonalBaseTheme' in reset))
 const imported=readVisualPreferences(JSON.stringify(visualPreferences(settings)))
 assert.equal(imported.homeFriendCount,'hidden')
 assert.equal(imported.garlandColor,'ice')
 assert.equal(imported.winterEffect,'frost')
 assert.equal(appearanceCategoryPatch('appearance').winterEffect,'snow')
 assert.equal(imported.homePlayShape,'straight')
})
test('OLED pauses palette overrides, New Year preserves the base and respects system preferences',()=>{
 const s={theme:'oled',customSchemeEnabled:true,customSurfaceColor:'#ffffff'}
 assert.equal(resolveAppearance(s).dark,true)
 assert.equal(personalizationFlags(s).pcCustomScheme,'false')
 const holiday={...s,theme:'seasonal',seasonalBaseTheme:'oled'}
 assert.equal(resolveAppearance(holiday).theme,'oled')
 assert.equal(personalizationFlags(holiday).pcCustomScheme,'false')
 holiday.seasonalBaseTheme='system'
 assert.equal(resolveAppearance(holiday,{light:true}).theme,'light')
 assert.equal(personalizationFlags(holiday).pcCustomScheme,'true')
 assert.equal(resolveAppearance({theme:'seasonal',seasonalBaseTheme:'liquid-glass'}).nativeMaterial,true)
 assert.equal(resolveAppearance({theme:'seasonal',seasonalBaseTheme:'seasonal'}).theme,'dark')
})
test('personalization is searchable in Russian and English',()=>{
 for(const [q,key] of [['динамический фон','homeCardMode'],['кнопка играть','homePlayStyle'],['счётчик друзей','homeFriendCount'],['гирлянда','themeTitle'],['play button color','homePlayStyle']]){
  assert.ok(searchSettings(q,{}).some(s=>s.key===key),q)
 }
})
