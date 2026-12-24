import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
const script=readFileSync(new URL('../index.html',import.meta.url),'utf8').match(/<script id="pc-window-startup">([\s\S]*?)<\/script>/)[1]
function fixture(theme='light',radius='32') {
 const calls=[],timers=new Map(),frames=[],dataset={theme,cornerRadius:radius},window={__TAURI__:{core:{invoke:(cmd,args)=>{calls.push([cmd,JSON.parse(JSON.stringify(args))]);return Promise.resolve()}}}}
 let id=0
 runInNewContext(script,{window,document:{documentElement:{dataset}},setTimeout:(fn,delay)=>{timers.set(++id,{fn,delay});return id},clearTimeout:n=>timers.delete(n),requestAnimationFrame:fn=>frames.push(fn)})
 return {calls,dataset,window,timers,frames,fire(delay){for(const [n,t] of timers){if(t.delay===delay){timers.delete(n);t.fn();break}}}}
}
test('initial splash stages its own palette, then a completed Vue paint presents live theme and radius exactly once',()=>{
 const f=fixture()
 assert.deepEqual(f.calls,[['startup_frame',{theme:'light',dark:false,cornerRadius:32,ready:false}]])
 f.dataset.theme='dark';f.dataset.cornerRadius='20'
 f.window.pcStartupReady()
 assert.deepEqual(f.calls[1],['schedule_startup_frame',{theme:'dark',dark:true,cornerRadius:20}])
 assert.equal(f.calls.length,2)
 f.frames.shift()();f.frames.shift()()
 assert.deepEqual(f.calls[2],['startup_frame',{theme:'dark',dark:true,cornerRadius:20,ready:true}])
 f.window.pcStartupReady();f.fire(150);assert.equal(f.calls.length,3)
})
test('hidden document with suspended animation frames presents the cached visible splash via bounded timer',()=>{
 const f=fixture('light','28')
 f.dataset.theme='dark';f.dataset.cornerRadius='30'
 f.fire(750);f.fire(150)
 assert.deepEqual(f.calls[1],['startup_frame',{theme:'light',dark:false,cornerRadius:28,ready:true}])
 f.frames.shift()();f.frames.shift()();f.window.pcStartupReady();assert.equal(f.calls.length,2)
})


test('live functional DOM promotes a pending splash fallback to one native paint grace timer',()=>{
 const f=fixture('light','28')
 f.fire(750);assert.equal(f.calls.length,1) // cached splash deadline alone does not claim live readiness
 f.dataset.theme='oled';f.dataset.cornerRadius='34';f.window.pcStartupReady();f.window.pcStartupReady()
 assert.deepEqual(f.calls[1],['schedule_startup_frame',{theme:'oled',dark:true,cornerRadius:34}]);assert.equal(f.calls.length,2)
 f.fire(150);assert.deepEqual(f.calls[2],['startup_frame',{theme:'oled',dark:true,cornerRadius:34,ready:true}])
 f.frames.shift()();f.frames.shift()();f.window.pcStartupReady();assert.equal(f.calls.length,3)
})
