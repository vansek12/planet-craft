// Isolated real App settings-to-launch contract; never executes a game or external program.
const fakePath='C:/Fixture/jdk-17/bin/java.exe';
const runtime={path:fakePath,major:17,version:'17.0.17',vendor:'Eclipse Adoptium',distribution:'temurin',arch:'x64',source:'fixture'};
const supported_gc=['auto','standard','manual','g1','zgc','parallel'];
export const performanceFixture=()=>{let updates=0,installed=false;const official={...runtime,path:"C:/Fixture/mojang/bin/java.exe",version:"17.0.19",distribution:"mojang",source:"mojang"};return {
 get_hardware_info:()=>({cpu_name:'Fixture CPU',architecture:'x64',physical_cores:6,logical_cores:12,ram_total_mb:16384,ram_available_mb:12288,gpus:[{name:'Fixture GPU',dedicated_video_memory_bytes:4294967296,shared_system_memory_bytes:8589934592,driver_version:null}],monitor:{name:'Fixture Display',width_px:1920,height_px:1080,refresh_hz:60},storage:{drive_type:'fixed',seek_penalty:false,available_bytes:512000000000,total_bytes:1024000000000},power:{source:'ac',battery_percent:null},gpu_preference_support:'windows_settings',process_priority_support:true}),
 performance_preview:a=>{const p=a.launchOpts.performance;if(p.profile==='economy')throw Error('PERF_JVM_FLAG_UNAVAILABLE: synthetic fixture');return {requirement:{game_version:'1.20.1',loader:'fabric',major:17,component:'java-runtime-gamma',source:'official'},runtime,runtime_pending:false,supported_gc,selected_gc:p.gc==='auto'?'g1':p.gc,memory:{xms_mb:p.xms_mb||512,xmx_mb:p.memory_mode==='manual'?a.memoryMb:4096,recommended_xmx_mb:4096,ram_total_mb:16384,ram_available_mb:12288,reasons:[],warnings:[]},jvm_args:['-Xms'+(p.xms_mb||512)+'M','-Xmx'+(p.memory_mode==='manual'?a.memoryMb:4096)+'M'],warnings:[],reasons:['official-version-baseline'],errors:[]}},
 discover_java_runtimes:a=>{if(a.refresh!==true)throw Error('Explicit search did not bypass the preview cache');return installed?[runtime,official]:[runtime]},
 refresh_official_java:async a=>{if(a.spec!=='1.20.1-fabric')throw Error('Unexpected game spec');if(++updates===1)throw Error('BUSY: storage');await new Promise(r=>setTimeout(r,80));installed=true;return official},
 probe_java_runtime:a=>({runtime:{...runtime,path:a.path},supported_gc}),
 benchmark_status:()=>({running:false,can_capture:false,active:null,records:[],history_error:null,last_error:null}),
 launch_instance:a=>({started:1000,ended:32000,phase:'exited',error:null,performance:{working:true,java_path:fakePath,java_major:17,java_version:runtime.version,java_distribution:'temurin',memory:{xms_mb:a.launchOpts.performance.xms_mb||512,xmx_mb:a.memoryMb},gc:a.launchOpts.performance.gc,gc_logging:false,jvm_args:['-Dredacted']}})
}};
export async function verifyPerformanceSettings({d,q,all,visible,button,check,wait,delay,click,home,homeCommand,manage,options,esc,input,select,countOf,last,errors,unknown,blockedNet,getSnapshot,remount}){
 const panel=()=>visible('.pc-performance');
 const group=key=>q('details[data-setting-key="'+key+'"]',panel());
 const open=async key=>{const el=group(key);if(!el.open)await click(el.querySelector('summary'));await delay(60);return el};
 const choose=async(id,index)=>{await click(q('#'+id));await wait(()=>visible('#'+id+'-menu'),'setting selector opens');await click(q('#'+id+'-opt-'+index));await delay(60)};
 const change=(el,v)=>{el.value=String(v);el.dispatchEvent(new Event('change',{bubbles:true}))};
 const value=()=>getSnapshot().settings;
 const instance=()=>getSnapshot().instances.find(i=>i.id==='fixture-a');
 await wait(()=>countOf('set_download_bandwidth')>=1,'real startup download policy');
 check(countOf('report_launcher_start')===0&&countOf('get_remote_features')===1,'old profile never opts in; one startup policy read, no telemetry');
 check(countOf('performance_preview')===0&&countOf('discover_java_runtimes')===0&&countOf('get_hardware_info')===0&&countOf('benchmark_status')===0,'no Performance IPC before opening the center');
 check(last('set_download_bandwidth').mib===0&&last('set_download_bandwidth').concurrency===10,'default unlimited transfer policy');
 await homeCommand('Settings');await wait(()=>visible('#cc-find'),'actual same-window settings');const reference=await wait(()=>visible('.cc-flow.cc-page-appearance .cc-band'),'actual Appearance group before material comparison');const groupStyle={background:getComputedStyle(reference).backgroundColor,border:getComputedStyle(reference).borderTopColor,radius:getComputedStyle(reference).borderTopLeftRadius};
 await click(q('[data-tab=behavior]'));await wait(()=>visible('[data-setting-key=telemetryLauncherStartsTitle] button'),'privacy setting');
 const consent=q('[data-setting-key=telemetryLauncherStartsTitle] button');check(consent.getAttribute('aria-checked')==='false','explicit consent is off');
 await click(consent);await wait(()=>value().telemetryLauncherStarts===true,'fixture consent saved');check(countOf('report_launcher_start')===0,'no retroactive telemetry when toggled in running process');
 input(q('#cc-find'),'Performance overview');await wait(()=>visible('#cc-match-0'),'search actual performance settings');await click(q('#cc-match-0'));
 await wait(()=>panel()&&q('[data-setting-key=performanceOverview]')?.hasAttribute('data-pc-setting-found'),'lazy performance center search focus',5000);
 check(!!panel()&&q('[data-tab=java]').textContent.includes('Performance'),'existing Java tab integrated as Performance Center');
 const overviewStyle=getComputedStyle(q('.perf-overview'));check(groupStyle&&overviewStyle.backgroundColor===groupStyle.background&&overviewStyle.borderTopColor===groupStyle.border&&overviewStyle.borderTopLeftRadius===groupStyle.radius,'performance card uses existing Control Center material: '+JSON.stringify({reference:groupStyle,actual:{background:overviewStyle.backgroundColor,border:overviewStyle.borderTopColor,radius:overviewStyle.borderTopLeftRadius}}));
 check(q('.cc-pane').scrollWidth<=q('.cc-pane').clientWidth+1&&panel().scrollWidth<=panel().clientWidth+1,'performance overview fits actual settings pane without horizontal scrolling');
 const ordinary=q('.perf-overview').innerText;check(ordinary.includes('Allocated memory')&&ordinary.includes('Memory cleanup')&&!/\b(?:Xmx|GC)\b/.test(ordinary),'normal overview uses plain memory and cleanup terminology');
 check(q('.perf-scope').dataset.local==='false'&&q('.perf-scope').textContent.includes('Global defaults'),'global default scope clearly labeled');
 check(all('[data-performance-group]').map(x=>x.dataset.performanceGroup).join(',')==='launch,diagnostics,launcher'&&all('[data-performance-group] .perf-section').length===9,'all existing groups remain available in three functional bands');
 await choose('cc-performance-ui-mode',1);check(q('.perf-memory-summary').textContent.includes('Xmx'),'expert mode exposes technical memory label');
 await open('performanceMemory');await wait(()=>countOf('performance_preview')>0,'real preview request');
 const memory=q('.pc-performance .ram-native-input');memory.value='6144';memory.dispatchEvent(new Event('input',{bubbles:true}));change(q('[data-setting-key=performanceXms]'),768);
 await wait(()=>value().performance?.memory_mode==='manual'&&value().memoryMb===6144&&value().performance.xms_mb===768,'global actual persisted heap settings',3500);
 check(value().performance.ui_mode==='expert','expert UI persisted');
 await open('performanceJava');await click(button('.pc-performance button','Find installed Java'));await wait(()=>q('#cc-perf-installed-java')?.options.length===2,'inventory from synthetic native result');select(q('#cc-perf-installed-java'),fakePath);
 await wait(()=>value().javaPath===fakePath&&value().performance.java_mode==='manual','selected installed Java persisted',3500);
 check(last('discover_java_runtimes')?.refresh===true,'user search forces native Java inventory refresh');
 const update=q('[data-refresh-official-java]'),status=q('[data-official-java-status]');
 check(status.textContent.includes('Fixture Alpine')&&countOf('refresh_official_java')===0,'target is explicit; opening the panel never installs Java');
 await click(update);await wait(()=>status.textContent.includes('launcher is busy'),'native busy error explained');check(!update.disabled&&value().javaPath===fakePath,'failed update leaves manual path intact and is retryable');
 await click(update);check(update.disabled,'duplicate updates blocked while native refresh is pending');update.click();
 await wait(()=>status.textContent.includes('17.0.19')&&!update.disabled&&q('#cc-perf-installed-java').options.length===3,'verified official version and refreshed installation list');
 check(countOf('refresh_official_java')===2&&last('refresh_official_java')?.spec==='1.20.1-fabric'&&last('discover_java_runtimes')?.refresh===true,'one request per click with the correct loader and inventory refresh');
 check(value().javaPath===fakePath&&value().performance.java_mode==='manual','official update never overrides configured manual runtime');
 await open('performanceJvm');await wait(()=>!q('[data-setting-key=performanceGc] option[value=g1]').disabled,'actual compatible GC options');
 const gc=q('select[data-setting-key=performanceGc]');check(gc.querySelector('option[value=shenandoah]').disabled,'unverified GC disabled');select(gc,'g1');await wait(()=>value().performance.gc==='g1','global GC persisted',3500);
 await open('performanceHardware');await wait(()=>group('performanceHardware').textContent.includes('Fixture GPU'),'hardware rendered on demand');check(group('performanceHardware').textContent.includes('Fixture CPU')&&group('performanceHardware').textContent.includes('Unavailable'),'missing driver is not invented');
 await open('performanceLauncher');change(q('#cc-perf-bandwidth'),45);await wait(()=>last('set_download_bandwidth')?.mib===45&&value().downloadBandwidthMiB===45,'actual bandwidth IPC plus persistence',3500);
 check(last('set_download_bandwidth').concurrency===10&&last('set_download_bandwidth').maxWrites===50&&last('set_download_bandwidth').cacheGib===5,'existing network, writer and cache defaults applied by real startup IPC');
 change(q('#cc-transfer-writers'),2);await wait(()=>last('set_download_bandwidth')?.maxWrites===2&&value().maxConcurrentWrites===2,'file writer limit persisted and applied immediately',3500);
 await open('performanceProfiles');const economy=all('.perf-preset').find(b=>b.textContent.includes('Resource saving'));await click(economy);await wait(()=>visible('.perf-proposal')?.textContent.includes('flag is unavailable'),'native compatibility rejection is displayed');check(q('[data-performance-apply]').disabled&&value().performance.gc==='g1','rejected candidate cannot be applied or alter prior settings');await click(button('.perf-proposal button','Cancel'));
 await click(button('.pc-performance button','Optimize'));await wait(()=>visible('.perf-proposal'),'explicit optimization preview');check(value().performance.memory_mode==='manual'&&value().memoryMb===6144,'preview has not applied anything');
 const apply=await wait(()=>{const e=q('[data-performance-apply]');return e&&!e.disabled&&e},'validated proposal ready');
 const heapChange=q('[data-change-key=memory_mode]');check(heapChange?.classList.contains('substantial')&&heapChange.querySelector('.perf-delta')?.textContent.includes('2')&&heapChange.querySelector('.perf-change-values>div:first-child').textContent.includes('6 GiB')&&heapChange.querySelector('.perf-change-values>div:last-child').textContent.includes('4 GiB')&&heapChange.querySelector('p')?.textContent.trim(),'current 6 GiB and proposed 4 GiB displayed separately with significant delta and reason');
 // Actual pane container queries at narrower width, without changing user window data.
 const frame=q('.cc-frame'),oldWidth=frame.style.width,oldMax=frame.style.maxWidth;frame.style.width='620px';frame.style.maxWidth='100%';await delay(100);
 check(q('.cc-main').getBoundingClientRect().width<480&&q('.cc-pane').scrollWidth<=q('.cc-pane').clientWidth+1&&panel().scrollWidth<=panel().clientWidth+1&&heapChange.scrollWidth<=heapChange.clientWidth+1,'narrow actual Control Center container retains visible comparison without horizontal overflow');frame.style.width=oldWidth;frame.style.maxWidth=oldMax;await delay(80);
 await click(apply);await wait(()=>!visible('.perf-proposal')&&value().performance.profile==='balanced','explicit profile apply saved',3500);
 await open('performanceProfiles');await click(button('.pc-performance button','Undo last application'));await wait(()=>visible('.perf-proposal'),'undo changes shown before applying');await click(q('[data-performance-apply]'));await wait(()=>!visible('.perf-proposal')&&value().performance.memory_mode==='manual'&&value().performance.gc==='g1','undo restores original heap and GC',3500);
 await choose('cc-performance-scope',1);check(q('.perf-scope').dataset.local==='true'&&q('.perf-scope').textContent.includes('Fixture Alpine')&&q('.perf-scope').textContent.includes('only this instance'),'specific instance scope and inheritance are explicit');await wait(()=>q('.pc-performance .ram-native-input')?.value==='6144','instance inherits existing global memory');
 await open('performanceMemory');const scopedMemory=q('.pc-performance .ram-native-input');scopedMemory.value='3584';scopedMemory.dispatchEvent(new Event('input',{bubbles:true}));
 await open('performanceGaming');await click(q('[data-setting-key=performanceGameMode] button[role=switch]'));
 await wait(()=>instance().memoryMb===3584&&instance().performance?.game_mode===false,'per-instance settings saved separately',3500);
 check(value().memoryMb===6144&&value().performance.game_mode===true,'global values unaffected by local override');
 await click(q('[data-tab=resources]'));await wait(()=>visible('#cc-content-cache'),'cache budget in real storage settings');
 change(q('#cc-content-cache'),0);await wait(()=>last('set_download_bandwidth')?.cacheGib===0&&value().cacheLimitGb===0,'disable reusable cache without touching installations',3500);
 const transferCalls=countOf('set_download_bandwidth');await remount();await wait(()=>countOf('set_download_bandwidth')>transferCalls&&last('set_download_bandwidth')?.mib===45,'hydration re-applies actual bandwidth');check(last('set_download_bandwidth').concurrency===10&&last('set_download_bandwidth').maxWrites===2&&last('set_download_bandwidth').cacheGib===0,'hydration re-applies all limits including disabled cache');
 await wait(()=>countOf('report_launcher_start')===1,'consented startup invokes native no-argument report');check(!Object.keys(last('report_launcher_start')||{}).length,'no identity or version supplied by frontend; compiled native version only');
 await manage('Fixture Alpine');await options();await click(q('[data-open-performance]'));await wait(()=>panel(),'instance option opens same Performance Center');await open('performanceMemory');await open('performanceGaming');
 check(q('.pc-performance .ram-native-input').value==='3584'&&q('[data-setting-key=performanceGameMode] button[role=switch]').getAttribute('aria-checked')==='false','actual scoped configuration restored after remount');
 const dark=getComputedStyle(q('.perf-overview')).backgroundColor;await click(q('[data-tab=appearance]'));await wait(()=>visible('.cc-page-appearance [data-choice=light] input'),'actual light theme control');await click(q('.cc-page-appearance [data-choice=light]'));await wait(()=>d.documentElement.dataset.theme==='light','actual theme changed');
 const lightGroup=await wait(()=>visible('.cc-page-appearance .cc-band'),'light theme settings group');const expectedLight=getComputedStyle(lightGroup).backgroundColor;await click(q('[data-tab=java]'));await wait(()=>panel(),'performance reopened in light theme');check(getComputedStyle(q('.perf-overview')).backgroundColor===expectedLight&&expectedLight!==dark&&q('.perf-scope').dataset.local==='true','same material follows theme, instance scope survives navigation');
 esc();await wait(()=>!visible('.cc-frame'),'back to instance from settings');await home();
 const play=await wait(()=>visible('.viewport-home .home-resume button.pc-chromatic-play')||button('.viewport-home .home-resume button','Play'),'actual Play on Home');await click(play);
 await wait(()=>countOf('launch_instance')===1,'actual launch call sent');const args=last('launch_instance');
 check(args.instanceId==='fixture-a'&&args.javaPath===fakePath&&args.memoryMb===3584&&args.launchOpts.performance.memory_mode==='manual'&&args.launchOpts.performance.gc==='g1'&&args.launchOpts.performance.xms_mb===768&&args.launchOpts.process_priority==='normal','actual native launch consumes scoped policy & inherited validated settings');
 await wait(()=>instance().performanceLastWorking?.config?.memoryMb===3584,'actual verified completion stored last working configuration',3500);
 check(instance().performanceLastWorking.config.javaPath===fakePath&&instance().performanceLastWorking.config.policy.gc==='g1','restore data comes from verified launch receipt, not fabricated FPS');
 check(unknown.length===0&&blockedNet.length===0&&errors.length===0,'zero unexpected IPC, external contact or Vue errors');
 return {verifiedLaunch:args.instanceId,previewCalls:countOf('performance_preview'),bandwidthCalls:countOf('set_download_bandwidth'),unknown,errors};
}
