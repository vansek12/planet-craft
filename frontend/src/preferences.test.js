import test from 'node:test'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { generation, normalizeSettings, parseSnapshot, recommendedMemory, redact, sessionTime, themes, motions, DEFAULT_ACCENT } from './preferences.js'
import { MESSAGES } from './language.js'

const defaults = { memoryMb: 4096, friendsServer: 'local', lang: 'ru', sharedData: true }
test('legacy settings keep credentials, overrides and explicit false', () => {
  const values = normalizeSettings(defaults, { sharedData: false, pcToken: 'sample', memoryMb: 32768,
    maxConcurrentDownloads: 100, maxConcurrentWrites: 13, cacheLimitGb: 9, accentColor: 'oops' })
  assert.equal(values.sharedData, false)
  assert.equal(values.pcToken, 'sample')
  assert.equal(values.memoryMb, 32768)
  assert.equal(values.maxConcurrentDownloads, 10)
  assert.equal(values.maxConcurrentWrites, 13)
  assert.equal(values.cacheLimitGb, 9)
  assert.equal(values.accentColor, DEFAULT_ACCENT)
  // New neutral palette default is not a migration of a valid saved accent.
  assert.equal(normalizeSettings({...defaults,accentColor:DEFAULT_ACCENT},{accentColor:'#1bd96a'}).accentColor,'#1bd96a')
  assert.equal(normalizeSettings({...defaults,accentColor:DEFAULT_ACCENT},{accentColor:'#68a9ef'}).accentColor,'#68a9ef')
  assert.equal(values.motion, 'system')
  assert.equal(normalizeSettings(defaults, { sharedData: 'false' }).sharedData, true)
})
test('all themes and motion values round-trip in both languages', () => {
  for (const lang of ['ru', 'en']) for (const theme of themes) for (const motion of motions) {
    const data = { settings: { lang, theme, motion }, instances: [{ id: 'a', name: 'Test', version: '1.20', memoryMb: 0 }] }
    const restored = parseSnapshot(JSON.stringify(data), defaults)
    assert.equal(restored.settings.theme, theme)
    assert.equal(restored.settings.motion, motion)
    assert.equal(restored.settings.lang, lang)
    assert.equal(restored.instances[0].memoryMb, 0)
    assert.equal(restored.selectedId, 'a')
  }
  assert.deepEqual(Object.keys(MESSAGES.ru).sort(), Object.keys(MESSAGES.en).sort())
  for (const key of Object.keys(MESSAGES.ru)) {
    const params = text => [...text.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort()
    assert.deepEqual(params(MESSAGES.ru[key]), params(MESSAGES.en[key]), key)
  }
})
test('every literal launcher translation has both RU and EN text', () => {
  const ui = readFileSync(new URL('./App.vue', import.meta.url), 'utf8')
  for (const [, key] of ui.matchAll(/\bt\('([a-zA-Z0-9_]+)'\s*[,)]/g)) {
    for (const lang of ['ru', 'en']) assert.ok(MESSAGES[lang][key], lang + ' ' + key)
  }
})
test('corrupt snapshots cannot be replaced with empty defaults', () => {
  const item = { id: 'test', name: 'Test', version: '1.20' }
  for (const raw of ['{', '{}', '{"instances":[]}', JSON.stringify({settings:{}, instances:[item, item]})]) {
    assert.throws(() => parseSnapshot(raw, defaults))
  }
})
test('session totals require a successful spawn', () => {
  const item = { playtimeMs: 1200 }
  sessionTime(item, { started: null, elapsed: 500 })
  assert.deepEqual(item, { playtimeMs: 1200 })
  sessionTime(item, { started: 1000, elapsed: 501, phase: 'failed' })
  assert.deepEqual(item, { playtimeMs: 1701, lastPlayed: 1000 })
})
test('only the latest request may update its view', () => {
  const start = generation()
  const first = start()
  const latest = start()
  assert.equal(first(), false)
  assert.equal(latest(), true)
})
test('recommendation uses physical memory and reserves space for the OS', () => {
  assert.equal(recommendedMemory(null), null)
  assert.equal(recommendedMemory(4096), 2048)
  assert.equal(recommendedMemory(65536), 8192)
})
test('log copies strip identifiers and configured secrets', () => {
  const line = redact('Bearer abc xyz --accessToken sample C:\\Users\\Somebody\\game', ['xyz'])
  assert.doesNotMatch(line, /abc|xyz|sample|Somebody/)
})

import { fittedScale, visualPreferences, readVisualPreferences, accentPalette } from './preferences.js'

test('visual preferences reject extra fields and never copy account data', () => {
  const values = visualPreferences({
    theme: 'seasonal', uiScale: 115, motion: 'reduced', accentColor: '#112233', compactMode: true,
    glassReduceTransparency: false, glassMatte: 12, pcToken: 'secret', javaPath: 'local', customBg: 'photo',
  })
  const json = JSON.stringify(values)
  assert.doesNotMatch(json, /secret|local|photo/)
  assert.deepEqual(readVisualPreferences(json), values)
  assert.equal(Object.hasOwn(values,'compactMode'),false)
  assert.deepEqual(readVisualPreferences(JSON.stringify({...values,compactMode:true})),values)
  for (const extra of [{ pcToken: 'no' }, { uiScale: 999 }, { motion: 3 }, { accentColor: 'bad' }, { glassMatte: -1 }]) {
    assert.throws(() => readVisualPreferences(JSON.stringify({ ...values, ...extra })))
  }
})
test('scale fits smaller windows and custom accents retain readable foregrounds', () => {
  assert.equal(fittedScale(130, 1024, 768), 100)
  assert.equal(fittedScale(130, 1280, 800), 115)
  assert.equal(fittedScale(130, 1920, 1080), 130)
  assert.equal(accentPalette('#000000', true).foreground, '#ffffff')
  assert.equal(accentPalette('#ffffff', false).foreground, '#000000')
  assert.notEqual(accentPalette('#000000', false).color, '#000000')
})

import { rpcDefaults, rpcActivity } from './preferences.js'
const options = { ...rpcDefaults, discordRpc: true, rpcSection: true }
const context = { since: 10, page: 'library', games: [] }
const activity = (s, c) => rpcActivity({ ...options, ...s }, { ...context, ...c }, key => key)
test('Discord preserves opt-out and hides private fields', () => {
  const migrated = normalizeSettings(options, { discordRpc: false })
  assert.equal(activity(migrated), null)
  for (const name of ['127.0.0.1', 'user.example', 'C:\\private', 'MyLogin', 'myToken']) {
    const games = [{ name, version: '1.21', loader: 'fabric', start: 20 }]
    assert.equal(activity({ rpcInstance: true, pcLogin: 'MyLogin', pcToken: 'myToken' }, { games }).state, 'Fabric')
  }
})
test('Discord prioritizes confirmed games, preserves session timers and falls back', () => {
  const games = [{ name: 'Private', version: '1.21', loader: 'fabric', start: 20 }]
  assert.equal(activity({}, { preparing: true }).state, 'rpcPreparing')
  games.push({ name: 'Sky Islands', version: '1.20', loader: 'forge', start: 30 })
  assert.equal(activity({}, { games, preparing: true }).start, 30)
  assert.equal(activity({ rpcGame: false }, { games }), null)
  assert.equal(activity({ rpcInstance: true }, { games }).state, 'Forge · Sky Islands')
  games.pop()
  assert.equal(activity({}, { games }).state, 'Fabric')
  assert.equal(activity({}, { games }).start, 20)
  assert.equal(activity({ rpcLoader: false }, { games }).state, '')
  games.pop()
  assert.equal(activity({}, { games }).start, 10)
  assert.equal(activity({}, { games }).state, 'rpcLibrary')
})

import {immersiveBlurDefaults,immersiveBlurDepth,immersiveBlurStrength} from './preferences.js'
import {searchSettings,pickControlSettings,validPatch} from './controlSchema.js'
test('immersive blur controls persist safely and migrate legacy visual exports',()=>{
 const base={...defaults,theme:'dark',motion:'system',uiScale:100,accentColor:DEFAULT_ACCENT,glassMatte:12,glassReduceTransparency:false}
 const legacy=visualPreferences(base);delete legacy.immersiveBlurDepth;delete legacy.immersiveBlurStrength;
 const migrated=readVisualPreferences(JSON.stringify(legacy));
 assert.equal(migrated.immersiveBlurDepth,80);assert.equal(migrated.immersiveBlurStrength,28);
 for(const [d,s] of [[64,24],[100,32],[85,29]]){
  const settings=normalizeSettings({...base,...immersiveBlurDefaults},{immersiveBlurDepth:d,immersiveBlurStrength:s,customBg:'kept'});
  const round=readVisualPreferences(JSON.stringify(visualPreferences(settings)));
  assert.equal(round.immersiveBlurDepth,d);assert.equal(round.immersiveBlurStrength,s);
  const loaded=parseSnapshot(JSON.stringify({settings,instances:[],servers:[]}),base).settings;
  assert.equal(loaded.immersiveBlurDepth,d);assert.equal(loaded.immersiveBlurStrength,s);
  assert.equal(loaded.customBg,'kept');
  assert.equal(pickControlSettings(loaded,'java').immersiveBlurDepth,d);assert.ok(validPatch('immersiveBlurStrength',s));
 }
 assert.equal(immersiveBlurDepth(10),64);assert.equal(immersiveBlurDepth(900),100);assert.equal(immersiveBlurDepth('90'),80);
 assert.equal(immersiveBlurStrength(-1),24);assert.equal(immersiveBlurStrength(99),32);assert.equal(immersiveBlurStrength(null),28);
 for(const patch of [{immersiveBlurDepth:63},{immersiveBlurStrength:33},{immersiveBlurStrength:'24'},{immersiveBlurDepth:85.7},{extra:true}])assert.throws(()=>readVisualPreferences(JSON.stringify({...migrated,...patch})));
 for(const q of ['высота размытия','blur depth','интенсивность размытия','blur strength'])assert.equal(searchSettings(q,base)[0].tab,'effects')
})

import {personalizationDefaults,normalizedPersonalization,personalizationPaint} from './personalization.js'
import {normalizedAppearanceProfiles,appearanceCategoryPatch} from './preferences.js'
test('full personalization migrates legacy preferences, round-trips named profiles, rejects malformed fields and keeps secrets out',()=>{
 const base={...defaults,theme:'dark',motion:'system',uiScale:100,accentColor:DEFAULT_ACCENT,glassMatte:12,glassReduceTransparency:false};
 const migrated=normalizeSettings(base,{compactLibrary:true,customBg:'preserve',pcToken:'secret'});
 assert.equal(migrated.libraryViewMode,'compact');assert.equal(migrated.catalogViewMode,'cards');
 assert.equal(migrated.interfaceDensity,'normal');assert.equal(migrated.homeRecentCount,2);
 const values=visualPreferences({...migrated,interfaceDensity:'comfortable',catalogViewMode:'gallery',homeRecentCount:5,animatedCountEnabled:false,effectSpeed:.75,windowCornerRadius:32,customSchemeEnabled:true,customSurfaceColor:'#13192a'});
 assert.deepEqual(readVisualPreferences(JSON.stringify(values)),values);
 assert.equal(appearanceCategoryPatch('home',base).homeRecentCount,2);
 assert.equal(appearanceCategoryPatch('appearance',base).windowCornerRadius,30);
 assert.equal(appearanceCategoryPatch('effects',base).animatedCountEnabled,true);
 assert.equal(personalizationPaint(values).flags.pcAnimatedCountEnabled,'false');
 assert.equal(personalizationPaint(values).flags.pcDensity,'comfortable');
 assert.equal(personalizationPaint(values).style['--pc-effect-speed'],'0.75');
 assert.ok(!JSON.stringify(values).includes('secret')&&!JSON.stringify(values).includes('preserve'));
 const saved=normalizeSettings(base,{...migrated,appearanceProfiles:[{id:'p1',name:'Test',values},{id:'p2',name:'test',values},{id:'invalid',name:'Bad',values:{...values,pcToken:'private'}}]});
 assert.equal(saved.appearanceProfiles.length,1);
 assert.deepEqual(saved.appearanceProfiles[0].values,values);
 assert.ok(!JSON.stringify(saved.appearanceProfiles).includes('secret'));
 assert.equal(parseSnapshot(JSON.stringify({settings:saved,instances:[],servers:[]}),base).settings.appearanceProfiles[0].values.windowCornerRadius,32);
 for(const patch of [{homeRecentCount:99},{homeSectionOrder:['resume','resume','favorites','quick']},{homePinnedBuilds:['../../private']},{effectIntensity:9},{customSurfaceColor:'url(file:///secret)'},{catalogViewMode:'bad'}])assert.throws(()=>readVisualPreferences(JSON.stringify({...values,...patch})));
 for(const key of Object.keys(personalizationDefaults))assert.ok(Object.hasOwn(values,key),key)
})
