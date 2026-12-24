import test from 'node:test'
import assert from 'node:assert/strict'
import {normalizeSettings,parseSnapshot,visualPreferences} from './preferences.js'
import {PERFORMANCE_DEFAULTS,effectivePerformance,changePerformanceField,resetInstancePerformance,performanceSnapshot,restorePerformanceSnapshot,profilePolicy,rememberWorkingPerformance,validPerformanceField,normalizedBandwidth} from './performancePreferences.js'
const base={memoryMb:4096,javaPath:'',defaultJvmArgs:'',defaultEnvVars:'',theme:'dark',motion:'system',lang:'en',accentColor:'#3975dc',glassMatte:12,glassReduceTransparency:false,downloadBandwidthMiB:0}
test('new policy is automatic while legacy Java/memory/manual flags are preserved',()=>{
 const fresh=normalizeSettings(base,{});assert.deepEqual(fresh.performance,PERFORMANCE_DEFAULTS)
 const old=normalizeSettings(base,{memoryMb:8192,javaPath:'C:\\Legacy\\java.exe',defaultJvmArgs:'-XX:+UseParallelGC -Dprivate=fixture'})
 const config=effectivePerformance(old);assert.equal(config.policy.memory_mode,'manual');assert.equal(config.memoryMb,8192);assert.equal(config.javaPath,old.javaPath);assert.equal(config.policy.gc,'manual');assert.equal(config.jvmArgs,old.defaultJvmArgs)
 assert.equal(config.launchOpts.performance.gc,'manual');assert.equal(config.launchOpts.jvm_args,old.defaultJvmArgs)
 assert.doesNotMatch(JSON.stringify(visualPreferences(old)),/private|Legacy|performanceUndo|performanceLastWorking/)
})
test('validated partial instance overrides and explicit empty JVM override inherit independently',()=>{
 const s=normalizeSettings(base,{memoryMb:6144,javaPath:'C:/Java/java.exe',defaultJvmArgs:'-Dfixture=1'});const inst={id:'fixture',memoryMb:0,javaPath:'',jvmArgs:''}
 assert.equal(effectivePerformance(s,inst).javaPath,s.javaPath);assert.equal(effectivePerformance(s,inst).memoryMb,6144)
 changePerformanceField(s,inst,'game_mode',false);changePerformanceField(s,inst,'override_jvm_args',true);changePerformanceField(s,inst,'java_mode','auto');changePerformanceField(s,inst,'memory_mode','manual');inst.memoryMb=3072
 const cfg=effectivePerformance(s,inst);assert.equal(cfg.policy.game_mode,false);assert.equal(cfg.jvmArgs,'');assert.equal(cfg.javaPath,'');assert.equal(cfg.memoryMb,3072);assert.equal(cfg.launchOpts.performance.memory_mode,'manual');assert.equal(s.performance.game_mode,true)
 const before=performanceSnapshot(s,inst);resetInstancePerformance(inst);assert.equal(effectivePerformance(s,inst).memoryMb,6144);assert.equal(effectivePerformance(s,inst).jvmArgs,s.defaultJvmArgs);assert.ok(restorePerformanceSnapshot(s,inst,before));assert.deepEqual(performanceSnapshot(s,inst),before)
})
test('corrupt fields cannot pass typed policy; frame profile needs measured collector',()=>{const malformed=normalizeSettings(base,{downloadBandwidthMiB:999,performance:{java_mode:'bad',memory_mode:'manual',xms_mb:-1,process_priority:'realtime',game_mode:'false'}});assert.equal(malformed.downloadBandwidthMiB,500);assert.equal(normalizedBandwidth('40'),0);assert.equal(malformed.performance.java_mode,'auto');assert.equal(malformed.performance.xms_mb,null);assert.equal(malformed.performance.process_priority,'normal');assert.equal(malformed.performance.game_mode,true);assert.ok(!validPerformanceField('java_major',1));assert.ok(!profilePolicy('frame-stability'));assert.deepEqual(profilePolicy('frame-stability','genzgc'),{profile:'frame-stability',gc:'genzgc'});assert.equal(profilePolicy('economy').process_priority,'economy')})
test('last working configuration requires real confirmed receipt and restores exact safe runtime, memory and GC',()=>{
 const s=normalizeSettings(base,{}),inst={id:'i',name:'Fixture',version:'1.20.1',memoryMb:0};const cfg=effectivePerformance(s,inst)
 assert.equal(rememberWorkingPerformance(inst,cfg,{started:1,phase:'exited'},'1.20.1'),false)
 assert.equal(rememberWorkingPerformance(inst,cfg,{started:1,phase:'exited',performance:{working:false}},'1.20.1'),false)
 const actual={working:true,java_path:'C:/Fixture/java.exe',java_major:17,java_version:'17.0.17',java_distribution:'temurin',memory:{xms_mb:768,xmx_mb:6144},gc:'g1',jvm_args:['[redacted]']};assert.ok(rememberWorkingPerformance(inst,cfg,{started:1,phase:'exited',performance:actual},'1.20.1'))
 const value=inst.performanceLastWorking.config;assert.equal(value.memoryMb,6144);assert.equal(value.javaPath,actual.java_path);assert.equal(value.policy.java_mode,'manual');assert.equal(value.policy.gc,'g1');assert.equal(value.policy.xms_mb,768);assert.notEqual(value.jvmArgs,'[redacted]')
 const round= parseSnapshot(JSON.stringify({settings:s,instances:[inst]}),base);assert.deepEqual(round.instances[0].performanceLastWorking,inst.performanceLastWorking)
})
