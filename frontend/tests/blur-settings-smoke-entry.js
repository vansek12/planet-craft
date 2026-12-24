// Isolated live preference -> actual ControlFields -> scroll edge renderer -> snapshot.
import {createApp,h,ref,reactive,computed,watchEffect,nextTick} from 'vue';
import ControlCenter from '../src/ControlCenter.vue';
import ControlFields from '../src/ControlFields.vue';
import {MESSAGES} from '../src/language.js';
import {normalizeSettings,parseSnapshot,visualPreferences,readVisualPreferences,scales,motions,DEFAULT_ACCENT} from '../src/preferences.js';
import {searchSettings,focusSetting,validPatch,pickControlSettings} from '../src/controlSchema.js';
import {installScrollEdges} from '../src/scrollEdges.js';
import {personalizationPaint,applyPersonalizationPaint} from '../src/personalization.js';
import '../src/personalization.css';
import '../src/style.css';
import '../src/designTokens.css';
import '../src/shell.css';
import '../src/workSurfaces.css';
import '../src/scrollEdges.css';

const host=document.querySelector('#test'),report=document.querySelector('#summary'),flags=document.documentElement.dataset;
const defaults={theme:'dark',motion:'full',uiScale:100,lang:'ru',accentColor:DEFAULT_ACCENT,glassMatte:12,glassReduceTransparency:false,immersiveBlurDepth:80,immersiveBlurStrength:28,friendsServer:'https://example.invalid'};
const settings=reactive(normalizeSettings(defaults,{...defaults,theme:'dark',customBg:'preserve-fixture'}));
const lang=computed(()=>settings.lang),tab=ref('effects'),query=ref(''),appearanceInput=ref('');
const t=(key,p={})=>{let s=MESSAGES[lang.value]?.[key]??key;for(const [k,v] of Object.entries(p))s=s.replaceAll('{'+k+'}',String(v));return s};
let copied='';const ctx=reactive({settings,defaults,lang,t,settingsTab:tab,copyText:text=>{copied=text},appliedScale:100,ACCENT_PRESETS:['#1bd96a','#4f9cff'],scales,motions,appearanceInput,visualPreferences,
  glassMatte:computed(()=>settings.glassMatte),transparencyAllowed:computed(()=>!settings.glassReduceTransparency),resolvedTheme:computed(()=>settings.theme),
  applyAppearance:reset=>Object.assign(settings,reset?visualPreferences(defaults):readVisualPreferences(appearanceInput.value))});
const stopFlags=watchEffect(()=>{applyPersonalizationPaint(document.documentElement,personalizationPaint(settings));Object.assign(flags,{motion:settings.motion,paused:'false',effectsPaused:'false',theme:settings.theme,color:'dark',transparency:'off',
 pcContentReduceTransparency:String(settings.glassReduceTransparency),pcImmersiveBlurDepth:String(settings.immersiveBlurDepth),pcImmersiveBlurStrength:String(settings.immersiveBlurStrength)});
 document.documentElement.style.fontSize=16*settings.uiScale/100+'px';document.documentElement.style.setProperty('--color-brand',settings.accentColor);});
const probe=document.createElement('section');probe.style.cssText='position:fixed;right:12px;top:12px;width:320px;height:420px;';
const port=document.createElement('div');port.style.cssText='width:100%;height:100%;overflow:auto';port.setAttribute('data-pc-immersive-scroll','');
port.innerHTML='<div style="height:1800px">Scrolling content</div>';probe.append(port);document.body.append(probe);
host.style.cssText='width:840px;height:660px';
const app=createApp({render:()=>h('main',{class:'shell pc-shell in-control in-stage',style:{position:'relative',width:'100%',height:'100%',gridTemplateRows:'0 minmax(0,1fr)'}},[h(ControlCenter,{active:tab.value,query:query.value,results:searchSettings(query.value,settings),lang:lang.value,t,nativeCaption:true,embeddedWindow:true},{default:()=>h(ControlFields,{ctx})})])});
const stop=installScrollEdges(probe);
let n=0,phase='mount';
const check=(v,m)=>{n++;if(!v)throw Error(phase+': '+m)};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function wait(f){for(let i=0;i<120;i++){const value=f();if(value)return value;await sleep(20)}throw Error(phase+': timed out waiting for live renderer')}
const range=id=>host.querySelector('#cc-immersive-blur-'+id);
const change=async(id,value)=>{const input=range(id);input.value=String(value);input.dispatchEvent(new Event('input',{bubbles:true}));await nextTick()};
const paint=()=>probe.querySelector('[data-pc-edge-paint]');
const px=()=>parseFloat(port.style.getPropertyValue('--pc-edge-depth'));
const intensity=()=>parseFloat(paint()?.style.getPropertyValue('--pc-edge-strength'));
try{
 app.mount(host);await document.fonts.ready;await nextTick();host.querySelector('.pc-effects-advanced').open=true;
 const initial=await wait(()=>paint());check(px()===80,'default 80 logical px applied to actual scrollport');check(Math.abs(intensity()-28/24)<.001,'default radius 28 applied');
 check(range('depth').getAttribute('aria-valuetext')==='80 пкс','localized range accessible value');
 check(range('strength').min==='24'&&range('strength').max==='32','actual bounded native input');
 phase='adjustments';
 await change('depth',96);await change('strength',32);
 check(settings.immersiveBlurDepth===96&&settings.immersiveBlurStrength===32,'fields update canonical state immediately');
 await wait(()=>px()===96&&Math.abs(intensity()-32/24)<.001);
 check(paint()===initial,'paint reused without rebuilding page or window');
 check(paint().dataset.pcEdgeMaterial==='blur'&&paint().querySelector('[data-pc-edge-sample]'),'actual progressive filter independent of opaque native frame');
 const exported=visualPreferences(settings),raw=JSON.stringify({settings,instances:[],servers:[]});
 check(exported.immersiveBlurDepth===96&&exported.immersiveBlurStrength===32,'appearance export contains values');
 const reloaded=parseSnapshot(raw,defaults).settings;check(reloaded.immersiveBlurDepth===96&&reloaded.immersiveBlurStrength===32,'actual persistence normalization roundtrip');
 check(pickControlSettings(settings,'behavior').immersiveBlurDepth===96&&validPatch('immersiveBlurStrength',32),'legacy window projection and bridge allow real values');
 check(!validPatch('immersiveBlurStrength',33)&&!validPatch('immersiveBlurDepth','90'),'invalid native patches denied');
 phase='accessibility';
 check(searchSettings('высота размытия',settings).some(x=>x.key==='immersiveBlurDepth'),'Russian search indexes actual setting');
 check(focusSetting('effects','immersiveBlurDepth',t)&&document.activeElement===range('depth'),'search focuses actual keyboard slider');
 settings.lang='en';await nextTick();check(range('depth').getAttribute('aria-valuetext')==='96 px','language switch updates value without losing preference');
 check(searchSettings('blur strength',settings).some(x=>x.key==='immersiveBlurStrength'),'English search indexes setting');
 const pane=host.querySelector('.cc-pane');check(pane.scrollWidth<=pane.clientWidth+1,'no horizontal overflow');
 settings.glassReduceTransparency=true;await sleep(100);
 check(paint()?.dataset.pcEdgeMaterial==='blur','native transparency remains independent of dedicated Gradual Blur');
 host.querySelector('#cc-effect-gradualBlurEnabled').click();await wait(()=>!paint());
 check(settings.immersiveBlurDepth===96&&settings.immersiveBlurStrength===32,'individual disable removes paint without destroying saved values');
 host.querySelector('#cc-effect-gradualBlurEnabled').click();settings.glassReduceTransparency=false;await wait(()=>paint()?.dataset.pcEdgeMaterial==='blur');
 phase='reset/import';
 const legacy={...exported};delete legacy.immersiveBlurDepth;delete legacy.immersiveBlurStrength;
 appearanceInput.value=JSON.stringify(legacy);ctx.applyAppearance(false);await wait(()=>px()===80&&Math.abs(intensity()-28/24)<.001);
 check(settings.immersiveBlurDepth===80&&settings.immersiveBlurStrength===28,'legacy appearance imports use defaults');
 appearanceInput.value=JSON.stringify(exported);ctx.applyAppearance(false);await wait(()=>px()===96&&Math.abs(intensity()-32/24)<.001);
 check(+range('depth').value===96&&+range('strength').value===32,'new import restores fields and renderer');
 ctx.applyAppearance(true);await wait(()=>px()===80&&Math.abs(intensity()-28/24)<.001);
 check(+range('depth').value===80&&+range('strength').value===28&&settings.customBg==='preserve-fixture','appearance reset restores only visual settings');
 phase='appearance and profile UI';
 tab.value='appearance';await nextTick();
 const nameKey='pc-appearance-profile-name',setName=async(value)=>{const e=host.querySelector('#'+nameKey);e.value=value;e.dispatchEvent(new Event('input',{bubbles:true}));await nextTick()};
 const clickText=async key=>{const b=[...host.querySelectorAll('button')].find(x=>x.textContent.trim()===t(key));if(!b)throw Error('button missing '+key);b.click();await nextTick()};
 const radius=host.querySelector('#pc-window-radius');radius.closest('details').open=true;radius.value='32';radius.dispatchEvent(new Event('input',{bubbles:true}));await nextTick();
 check(settings.windowCornerRadius===32,'native radius control updates real state');
 const schemeSwitch=host.querySelector('[aria-labelledby="pc-custom-scheme-label"]');schemeSwitch.click();await nextTick();
 for(const [key,value] of [['customSurfaceColor','#eeeff0'],['customInkColor','#ffffff']]){
  const field=host.querySelector('[data-setting-key="'+key+'"] input.accent-hex');field.value=value;field.dispatchEvent(new Event('input',{bubbles:true}));await nextTick()
 }
 check(flags.pcCustomScheme==='true'&&getComputedStyle(document.documentElement).getPropertyValue('--pc-solid-base').trim()==='#eeeff0','actual live custom palette changes central surface');
 check(document.documentElement.style.getPropertyValue('--pc-custom-ink')==='#000000','unsafe HEX foreground corrected for actual text contrast');
 const canvas=document.createElement('canvas');canvas.width=160;canvas.height=120;const g=canvas.getContext('2d');g.fillStyle='#132755';g.fillRect(0,0,160,120);
 const png=await new Promise(resolve=>canvas.toBlob(resolve,'image/png')),imageInput=host.querySelector('[data-setting-key=customBgTitle] input[type=file]');
 const files=new DataTransfer();files.items.add(new File([png],'fixture.png',{type:'image/png'}));imageInput.files=files.files;imageInput.dispatchEvent(new Event('change',{bubbles:true}));
 await wait(()=>settings.customBg.startsWith('data:image/jpeg;base64,'));
 const wallpaper=settings.customBg;check(!!host.querySelector('.pc-wallpaper-preview img'),'real local image conversion and preview');
 const blur=host.querySelector('#pc-customBgBlur');blur.value='12';blur.dispatchEvent(new Event('input',{bubbles:true}));await nextTick();
 check(settings.customBgBlur===12&&host.querySelector('.pc-wallpaper-preview img').style.filter.includes('blur(3px)'),'actual wallpaper grading updates preview');
 const density=host.querySelector('#pc-density');density.click();await nextTick();document.querySelector('#pc-density-opt-2').click();await nextTick();
 check(settings.interfaceDensity==='comfortable'&&flags.pcDensity==='comfortable','density control applies actual root tokens');
 tab.value='profiles';await nextTick();
 const createName=host.querySelector('#pc-profile-create-name');createName.value='Fixture';createName.dispatchEvent(new Event('input',{bubbles:true}));await nextTick();await clickText('appearanceProfileCreate');
 check(settings.appearanceProfiles.length===1&&settings.appearanceProfiles[0].name==='Fixture','named profile saved from actual fields');
 const savedValues=settings.appearanceProfiles[0].values;check(savedValues.windowCornerRadius===32&&savedValues.interfaceDensity==='comfortable','named snapshot contains current native/density settings');
 settings.windowCornerRadius=20;settings.interfaceDensity='compact';settings.customBg='';await nextTick();
 await clickText('appearanceProfileApply');
 check(settings.windowCornerRadius===32&&settings.interfaceDensity==='comfortable','profile quick restore updates actual reactive settings');
 check(settings.customBg===wallpaper&&settings.appearanceProfiles[0].wallpaper===wallpaper,'named local profile restores selected bounded wallpaper');
 await setName('Renamed');await clickText('appearanceProfileRename');check(settings.appearanceProfiles[0].name==='Renamed','profile rename');
 await clickText('appearanceProfileCopy');check(settings.appearanceProfiles.length===2,'profile duplicate');
 await clickText('appearanceProfileExport');const portable=JSON.parse(copied);check(portable.values.windowCornerRadius===32&&portable.name.includes('Renamed')&&!Object.hasOwn(portable,'wallpaper'),'profile exports named visual JSON without private image');
 await clickText('appearanceProfileDelete');check(settings.appearanceProfiles.length===1,'delete removes selected profile only');
 portable.name='Imported';const field=host.querySelector('#pc-profile-json');field.closest('details').open=true;field.value=JSON.stringify(portable);field.dispatchEvent(new Event('input',{bubbles:true}));await nextTick();
 const preview=[...host.querySelectorAll('button')].find(x=>x.textContent.trim()==='Предпросмотр');preview.click();await nextTick();
 check(settings.appearanceProfiles.length===1&&!!host.querySelector('.pc-profile-pending'),'valid JSON preview does not apply or save automatically');
 const saveOnly=[...host.querySelector('.pc-profile-pending').querySelectorAll('button')].find(x=>x.textContent.trim()==='Только сохранить');saveOnly.click();await nextTick();
 check(settings.appearanceProfiles.length===2&&settings.appearanceProfiles.some(x=>x.name==='Imported'),'named profile JSON import after explicit save');
 const restored=parseSnapshot(JSON.stringify({settings,instances:[],servers:[]}),defaults).settings;
 check(restored.appearanceProfiles.length===2&&restored.appearanceProfiles[0].values.windowCornerRadius===32&&restored.appearanceProfiles[0].wallpaper===wallpaper,'profiles and bounded wallpaper survive full settings snapshot');
 check(settings.customBg===wallpaper,'profile actions preserve real local background data');
 tab.value='appearance';await nextTick();await clickText('appearanceCategoryReset');
 check(settings.windowCornerRadius===30&&settings.customSchemeEnabled===false&&settings.customBg===wallpaper,'category reset restores appearance defaults without deleting saved image');
 document.body.dataset.result='pass';report.textContent=n+' actual personalization DOM assertions passed: blur controls/independent effects, palette control, native radius, density, named profile create/apply/rename/copy/delete/JSON round-trip';
}catch(e){document.body.dataset.result='fail';report.textContent=e.stack||e.message}
finally{app.unmount();stop();stopFlags();probe.remove()}
