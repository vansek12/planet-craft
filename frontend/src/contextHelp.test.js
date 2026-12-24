import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {contextHelpTopics,helpText} from './contextHelp.js'
import {canonicalHelpTopic,helpLabel} from './contextHelpLabels.js'
import {performanceReason,performanceErrorCode} from './performanceMessages.js'
const vec=x=>[x.title,x.summary,x.recommended,x.details]
test('all 66 RU/EN topics are complete and reachable through actual controls or their related disclosures',()=>{
 assert.equal(contextHelpTopics.length,66)
 const files=readdirSync(new URL('./',import.meta.url)).filter(s=>s.endsWith('.vue'))
 const direct=new Set(),dynamic=[]
 for(const name of files){const body=readFileSync(new URL(name,import.meta.url),'utf8')
   for(const [,topic] of body.matchAll(/<ContextHelp\s+topic="([^"]+)"/g))direct.add(canonicalHelpTopic(topic))
   if(name==='ControlEffects.vue')for(const match of body.matchAll(/(?:field\('([a-zA-Z]+)'|\{key:'([a-zA-Z]+)')/g))dynamic.push(canonicalHelpTopic(match[1]||match[2]))
 }
 for(const topic of dynamic)direct.add(topic)
 for(const topic of [...direct])for(const rel of helpText(topic,'en')?.related||[])direct.add(rel.topic)
 for(const key of contextHelpTopics){assert.ok(direct.has(key),key+' cannot be discovered from actual controls');for(const lang of ['ru','en']){const detail=helpText(key,lang);assert.equal(detail.title,helpLabel(key,lang));assert.ok(vec(detail).every(s=>typeof s==='string'&&s.trim()));assert.ok(['game','launcher','none'].includes(detail.restart),key)}}
 for(const sample of ['g1','zgc','genzgc','generational-zgc','shenandoah','parallel']){const a=helpText('gc','ru',sample.replace(/^genzgc$/,'generational-zgc'));assert.ok(a.selected);assert.ok(a.related.every(x=>x.title!==a.selected.title))}
 assert.equal(helpText('unknown','en'),null)
})
test('metrics and system-handoff descriptions match actual behavior',()=>{
 assert.equal(helpText('ram').restart,'none');assert.equal(helpText('gcLogging','en','measurement').restart,'none');assert.equal(helpText('appDirectory').restart,'launcher')
 assert.match(helpText('low1','en').details,/At least 100 frames/);assert.match(helpText('low01','en').details,/1,000 frames/);assert.match(helpText('frametime','en').details,/ceil\(0.99 × N\)/)
 assert.match(helpText('gpuPreference','en').details,/Let Windows decide/);assert.match(helpText('hardwareAcceleration','en').recommended,/no separate/);assert.match(helpText('virtualization','en').recommended,/do not use virtualization/);assert.match(helpText('parallelDownloads','en').details,/MiB\/s/)
})
test('error suffixes preserve actionable translated code without displaying a private path',()=>{
 const raw='JAVA_REQUIRED_MAJOR_MISMATCH: expected 17 (C:/Fixture/private)';assert.equal(performanceErrorCode(raw),'JAVA_REQUIRED_MAJOR_MISMATCH');assert.match(performanceReason(raw,'en'),/major does not match/);assert.ok(!performanceReason(raw,'ru').includes('Fixture'));assert.equal(performanceErrorCode('network offline'),null);assert.match(performanceReason('PERF_HEAP_PERCENTAGE_CONFLICT: value', 'en'),/RAMPercentage/)
})
