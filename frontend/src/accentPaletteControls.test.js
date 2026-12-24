import test from 'node:test'
import assert from 'node:assert/strict'
import {normalizeAccentCollection,validAccentCollection,rememberAccent,toggleFavoriteAccent,parseRgb,formatRgb,dominantAccent,ACCENT_RECENT_LIMIT} from './accentPaletteControls.js'
import {normalizedPersonalization,validPersonalPreference} from './personalization.js'
import {readVisualPreferences,visualPreferences,accentPalette} from './preferences.js'
test('RGB entry is strict, canonical and round trips',()=>{
 assert.equal(parseRgb('255, 0, 128'),'#ff0080')
 assert.equal(parseRgb('rgb(21, 0, 15)'),'#15000f')
 for(const v of ['256, 1, 2','0, -1, 2','1e2, 0, 2','rgb(1,2,3','1,2,3)','1,2,3,4','11, , 2'])assert.equal(parseRgb(v),null,v)
 assert.equal(formatRgb('#ff0080'),'255, 0, 128')
})
test('accent collections are canonical, bounded, and deduplicated',()=>{
 assert.deepEqual(normalizeAccentCollection(['#aAbBcC','#aabbcc','invalid',4,'#102030'],8),['#aabbcc','#102030'])
 assert.deepEqual(rememberAccent(['#aabbcc','#102030'],'#102030'),['#102030','#aabbcc'])
 assert.equal(rememberAccent(Array.from({length:15},(_,i)=>'#'+i.toString(16).padStart(6,'0')),'#ffffff').length,ACCENT_RECENT_LIMIT)
 assert.deepEqual(toggleFavoriteAccent(['#aabbcc'],'#aabbcc'),[])
 assert.deepEqual(toggleFavoriteAccent(['#aabbcc'],'#ffffff'),['#ffffff','#aabbcc'])
 assert.equal(validAccentCollection(['#AABBCC','#aabbcc'],8),false)
 assert.equal(validPersonalPreference('accentRecentColors',['#nothex']),false)
 assert.deepEqual(normalizedPersonalization({accentFavoriteColors:['#00ff55','nope']}).accentFavoriteColors,['#00ff55'])
})
test('wallpaper accent comes from sampled pixels, not white/black noise',()=>{
 const pixels=Uint8ClampedArray.from([...Array.from({length:64},()=>[51,88,133,255]).flat(),...Array.from({length:64},()=>[255,255,255,255]).flat(),255,0,0,255,0,0,0,255])
 assert.equal(dominantAccent(pixels),'#335885')
 assert.equal(dominantAccent(Uint8ClampedArray.from([0,0,0,255,255,255,255,255])),null)
})
test('appearance JSON migrates previous collections and rejects malformed or duplicated colors',()=>{
 const base={theme:'dark',motion:'system',uiScale:100,accentColor:'#3975dc',glassMatte:12,glassReduceTransparency:false}
 const all=visualPreferences({...base,accentRecentColors:['#ff0000'],accentFavoriteColors:['#0000ff']})
 assert.deepEqual(readVisualPreferences(JSON.stringify(all)).accentFavoriteColors,['#0000ff'])
 delete all.accentRecentColors;assert.deepEqual(readVisualPreferences(JSON.stringify(all)).accentRecentColors,[])
 all.accentFavoriteColors=['#0000ff','#0000FF'];assert.throws(()=>readVisualPreferences(JSON.stringify(all)))
})

test('custom surface adjusts accent contrast without altering the stored HEX',()=>{
 const L=h=>h.slice(1).match(/../g).map(x=>parseInt(x,16)/255).reduce((a,v,i)=>a+[.2126,.7152,.0722][i]*(v<=.04045?v/12.92:((v+.055)/1.055)**2.4),0)
 const ratio=(a,b)=>(Math.max(L(a),L(b))+.05)/(Math.min(L(a),L(b))+.05)
 for(let n=0;n<256;n++){const bg='#'+n.toString(16).padStart(2,'0').repeat(3);for(const c of ['#ff0000','#00ff00','#0000ff','#171717','#666666','#eeeeee']){
  const a=accentPalette(c,n>127,bg)
  assert.ok(ratio(a.color,bg)>=4.5,bg+' '+c)
  assert.ok(ratio(a.color,a.foreground)>=4.5,bg+' '+c)
 }}
})