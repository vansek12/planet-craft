// Real grouped ControlCenter navigation, synthetic settings slot only.
// Browser-native focus, scroll, ResizeObserver and WAAPI; no Tauri or user data.
import {createApp,h,nextTick,reactive} from 'vue'
import ControlCenter from '/src/ControlCenter.vue'
import {MESSAGES} from '/src/language.js'
import {fittedScale} from '/src/preferences.js'
import {warmMotionFonts,motionAllowed} from '/src/interactionMotion.js'
import {installScrollEdges} from '/src/scrollEdges.js'
import '/src/style.css'
import '/src/designTokens.css'
import '/src/shell.css'
import '/src/desktopMaterial.css'
import '/src/workSurfaces.css'
import '/src/interactionMotion.css'
import '/src/compactChrome.css'
import '/src/scrollEdges.css'

const doc=document,host=doc.getElementById('app'),root=doc.documentElement
const state=reactive({active:'appearance',query:'',lang:'en',sidebarWidth:232,sidebarCompact:false,settings:{uiScale:100}})
const ids=['behavior','language','hotkeys','appearance','home','workspace','navigation','effects','profiles','java','resources','profile']
const groups=['basic','personalization','system','account'],membership=['basic','basic','basic','personalization','personalization','personalization','personalization','personalization','personalization','system','system','account']
const colors=['#686c76','#128f8b','#686c76','#326de0','#4381bb','#617cbf','#128f8b','#9560c4','#4b936a','#b66b2b','#487fb1','#9560c4']
const logo='data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="32" height="32"%3E%3Ccircle cx="16" cy="16" r="13" fill="%2374c4a0"/%3E%3C/svg%3E'
Object.assign(root.dataset,{theme:'dark',color:'dark',material:'opaque',transparency:'off',motion:'full',motionLevel:'max',paused:'false',effectsPaused:'false',pcGradualBlurEnabled:'true',pcImmersiveBlurDepth:'80',pcImmersiveBlurStrength:'28',pcImmersiveBlurSidebarStrength:'28'})
root.style.fontSize='16px';doc.body.style.margin='0'
const t=key=>MESSAGES[state.lang]?.[key]||key
const records=[],errors=[],checks=[],motion=[]
const q=s=>host.querySelector(s),all=s=>[...host.querySelectorAll(s)],tab=id=>q('#cc-tab-'+id),nav=()=>q('.cc-categories'),port=()=>q('.cc-side-scroll'),selected=()=>q('.cc-tab[aria-selected=true]')
const expect=(v,m)=>{if(!v)throw Error(m);checks.push(m)}
const tick=async()=>{await nextTick();await Promise.resolve();await nextTick()}
const frames=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
const key=(el,k)=>el.dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true}))
const type=(el,value)=>{el.value=value;el.dispatchEvent(new Event('input',{bubbles:true}))}
const visible=el=>{const a=port().getBoundingClientRect(),b=el.getBoundingClientRect();return b.top>=a.top-1.5&&b.bottom<=a.bottom+1.5}
const actualSize=()=>q('.cc-frame').getBoundingClientRect()
const checkOverflow=stage=>{for(const selector of ['.cc-frame','.cc-sidebar','.cc-side-scroll','.cc-categories','.cc-main']){const el=q(selector);expect(el.scrollWidth<=el.clientWidth+2,stage+' no horizontal overflow '+selector)}}
const verifyGroups=(labels,compact=false)=>{
 const headings=all('.cc-nav-group-heading'),tabs=all('[role=tab]')
 expect(headings.map(x=>x.textContent.trim()).join('|')===labels.join('|'),'localized group labels '+state.lang)
 expect(headings.map(x=>x.dataset.ccNavGroup).join('|')===groups.join('|'),'all four groups in approved order')
 expect(tabs.map(x=>x.dataset.tab).join('|')===ids.join('|'),'all twelve existing routes in approved order')
 expect(headings.every(x=>x.parentNode===nav()&&x.tabIndex===-1&&x.tagName==='SPAN'&&x.getAttribute('aria-hidden')==='true'&&(getComputedStyle(x).display==='none')===compact),'group headers noninteractive '+(compact?'compact':'normal'))
 expect(tabs.every((x,i)=>x.parentNode===nav()&&x.getAttribute('aria-describedby')==='cc-nav-group-'+membership[i]&&x.title===x.getAttribute('aria-label')&&x.hasAttribute('data-pc-selection-target')&&x.querySelector('.cc-category-icon').style.getPropertyValue('--cc-icon-color')===colors[i]&&x.getClientRects().length),'flat labeled tabs and original icon colors')
 expect(tabs.filter(x=>x.tabIndex===0).length===1&&selected().tabIndex===0,'one roving keyboard tab stop')
 if(!compact)expect(headings.every(x=>parseFloat(getComputedStyle(x).fontSize)<parseFloat(getComputedStyle(tabs[0]).fontSize)&&x.getBoundingClientRect().height>0),'small visible headings')
 else expect([...tabs].slice(1).filter(x=>x.dataset.ccGroupStart==='true').every(x=>parseFloat(getComputedStyle(x).marginBlockStart)>0),'compact group spacing without labels')
 checkOverflow(state.lang+(compact?' compact':' normal'))
}
const app=createApp({render:()=>h('main',{class:'shell pc-shell in-control in-stage',style:{position:'relative',display:'grid',width:'840px',height:'530px',gridTemplateRows:'0 minmax(0,1fr)'}},[
 h(ControlCenter,{active:state.active,query:state.query,results:state.query.trim()?[{key:'performanceTitle',tab:'java'}]:[],lang:state.lang,t,logo,nativeCaption:false,embeddedWindow:false,
  sidebarWidth:state.sidebarWidth,sidebarCompact:state.sidebarCompact,settings:state.settings,
  'onUpdate:active':id=>{state.active=id;records.push(id)},'onUpdate:query':query=>state.query=query,'onUpdate:sidebarWidth':n=>state.sidebarWidth=n,'onUpdate:sidebarCompact':v=>state.sidebarCompact=v,
  onReveal:r=>{records.push('reveal:'+r.tab);state.active=r.tab;state.query=''},onClose:()=>records.push('closed')},
  {default:()=>h('div',{style:{minHeight:'1100px'}},[h('button',{type:'button'},'Synthetic setting')])})
])})
app.config.errorHandler=(error,_,info)=>errors.push(String(error?.stack||error)+' '+info)
const animate=Element.prototype.animate
Element.prototype.animate=function(keyframes,opts){
 if(opts?.id==='pc-selection'&&this.classList.contains('pc-motion-selection')){
  const a=nav().getBoundingClientRect(),b=selected().getBoundingClientRect()
  motion.push({active:state.active,aria:this.getAttribute('aria-hidden'),pointer:getComputedStyle(this).pointerEvents,
   dx:Math.abs(parseFloat(this.style.left)-(b.left-a.left-nav().clientLeft+nav().scrollLeft)),
   dy:Math.abs(parseFloat(this.style.top)-(b.top-a.top-nav().clientTop+nav().scrollTop)),
   dh:Math.abs(parseFloat(this.style.height)-b.height),dw:Math.abs(parseFloat(this.style.width)-b.width)})
 }
 return animate.call(this,keyframes,opts)
}
let stopEdges=()=>{}
try{
 app.mount(host);stopEdges=installScrollEdges(host);await doc.fonts.ready;warmMotionFonts(doc);await Promise.resolve();warmMotionFonts(doc);await frames();await tick()
 const size=actualSize(),outer=q('.shell').getBoundingClientRect()
 expect(Math.abs(outer.width-840)<1&&Math.abs(outer.height-530)<1&&size.width>800&&size.height>490,'same compact shell size')
 expect(!!q('.cc-brand-slot img')&&q('.cc-history').querySelectorAll('button').length===2&&!!q('#cc-find'),'brand, history and search preserved')
 verifyGroups(['Basic','Personalization','System','Account'])
 expect(port().scrollHeight>port().clientHeight,'grouped list actually scrolls at 840×530')
 // The dense rail must not blur two full navigation rows or its fixed footer.
 const sidebarPaint=()=>q('.cc-sidebar > [data-pc-edge-paint][data-pc-edge-scope=sidebar]')
 const edge=which=>sidebarPaint()?.querySelector('[data-pc-edge-band='+which+']')
 port().scrollTop=0;await frames()
 expect(!!edge('bottom')&&!edge('bottom').hidden,'real optical bottom edge at start')
 const bottomEdge=edge('bottom').getBoundingClientRect(),footer=q('.cc-sidebar-tools').getBoundingClientRect()
 expect(bottomEdge.height<=21&&bottomEdge.bottom<=footer.top+1,'navigation edge is at most 20px and never covers collapse footer')
 const samples=[...edge('bottom').querySelectorAll('[data-pc-edge-sample]')]
 expect(samples.length===8&&Math.abs(Math.hypot(...samples.map(n=>parseFloat(getComputedStyle(n).backdropFilter.slice(5))))-7)<.03,'sidebar still uses real eight-layer 7px sigma')
 root.dataset.pcImmersiveBlurSidebarStrength='0';await frames();expect(!sidebarPaint(),'sidebar intensity zero removes only sidebar paint')
 root.dataset.pcImmersiveBlurSidebarStrength='32';root.dataset.pcImmersiveBlurDepth='100';await frames()
 expect(edge('bottom').getBoundingClientRect().height<=26,'maximum sidebar depth remains smaller than one navigation row')
 root.dataset.pcImmersiveBlurSidebarStrength='28';root.dataset.pcImmersiveBlurDepth='80';port().scrollTop=port().scrollHeight;await frames()
 expect(!port().hasAttribute('data-pc-edge-bottom')&&visible(tab('profile')),'last Account row fully reachable without bottom blur')
 port().scrollTop=0;await frames()
 const detail=q('.cc-pane'),detailPaint=()=>q('.cc-main > [data-pc-edge-paint][data-pc-edge-scope=settings]'),detailBand=()=>detailPaint()?.querySelector('[data-pc-edge-band=bottom]')
 const detailSigma=()=>Math.hypot(...[...detailBand().querySelectorAll('[data-pc-edge-sample]')].map(n=>parseFloat(getComputedStyle(n).backdropFilter.slice(5))))
 expect(detailBand().getBoundingClientRect().height<=45&&Math.abs(detailSigma()-15.4)<.03,'compact actual settings pane has real narrow 44px/15.4px blur')
 const shell=q('.shell');shell.style.height='800px';await frames();await frames()
 expect(detail.clientHeight>=700&&Math.abs(detailBand().getBoundingClientRect().height-80)<1&&Math.abs(detailSigma()-28)<.03,'large settings window restores actual configured 80px/28px blur')
 shell.style.height='530px';await frames();await frames()
 expect(detailBand().getBoundingClientRect().height<=45&&Math.abs(detailSigma()-15.4)<.03,'actual resize restores compact adaptation without changing preferences')
 tab('appearance').focus({preventScroll:true});key(tab('appearance'),'ArrowUp');await tick()
 expect(state.active==='hotkeys'&&doc.activeElement===tab('hotkeys')&&selected()===tab('hotkeys'),'ArrowUp crosses group boundary')
 key(tab('hotkeys'),'ArrowDown');await tick()
 expect(state.active==='appearance'&&doc.activeElement===tab('appearance'),'ArrowDown crosses group heading without focusing it')
 if(motionAllowed(nav())&&!matchMedia('(forced-colors:active)').matches){
  expect(motion.some(x=>['hotkeys','appearance'].includes(x.active)&&x.aria==='true'&&x.pointer==='none'&&Math.max(x.dx,x.dy,x.dh,x.dw)<1.5),'actual moving selection targets correct row beneath group header')
 }
 await frames();key(tab('appearance'),'End');await tick();await frames()
 expect(state.active==='profile'&&doc.activeElement===tab('profile')&&visible(tab('profile'))&&port().scrollTop>0,'End reaches last Account tab fully in scrolling pane')
 key(tab('profile'),'Home');await tick();await frames()
 expect(state.active==='behavior'&&doc.activeElement===tab('behavior')&&visible(tab('behavior')),'Home reaches first Basic tab')
 q('.cc-history button').click();await tick();await frames();expect(state.active==='profile'&&visible(tab('profile')),'history back preserves actual category')
 q('.cc-history button:last-child').click();await tick();expect(state.active==='behavior','history forward restores category')
 const input=q('#cc-find');input.focus();type(input,'performance');await tick()
 expect(getComputedStyle(nav()).display==='none'&&q('.cc-results small').textContent==='Performance Center'&&input.getAttribute('aria-activedescendant')==='cc-match-0','search routes and labels independent of grouping')
 key(input,'Enter');await tick();await frames()
 expect(state.active==='java'&&records.includes('reveal:java')&&visible(tab('java')),'search reveal reaches actual System route')
 state.lang='ru';await tick();verifyGroups(['Основные','Персонализация','Система','Аккаунт'])
 expect(q('.cc-page-head h1').textContent==='Производительность','localized category heading retained')
 state.settings.uiScale=130
 root.style.fontSize=16*fittedScale(130,840,530)/100+'px'
 await frames();expect(visible(tab('java')),'requested high scale fits compact window')
 // Stress actual 130% text metrics independently of the fit cap without
 // changing the physical window or user's system DPI settings.
 root.style.fontSize='20.8px';await frames();await tick()
 expect(visible(tab('java')),'selected row remains visible after actual text resize')
 checkOverflow('130% text stress')
 tab('java').focus({preventScroll:true});key(tab('java'),'End');await tick();await frames();expect(visible(tab('profile')),'bottom account reachable at large text')
 q('.cc-compact-toggle').click();await tick();await frames();verifyGroups(['Основные','Персонализация','Система','Аккаунт'],true)
 expect(q('.cc-frame').classList.contains('cc-compact-nav')&&q('.cc-sidebar').getBoundingClientRect().width<=85&&visible(tab('profile')),'compact width and active final tab at large text')
 tab('profile').focus({preventScroll:true});key(tab('profile'),'Home');await tick();await frames()
 expect(state.active==='behavior'&&visible(tab('behavior'))&&doc.activeElement===tab('behavior'),'compact keyboard navigation preserved')
 q('.cc-search-icon').click();await tick();await frames();expect(doc.activeElement===q('#cc-find')&&!q('.cc-frame').classList.contains('cc-compact-nav'),'compact sidebar expands for search')
 type(q('#cc-find'),'производительность');await tick();key(q('#cc-find'),'Enter');await tick();await frames()
 expect(state.active==='java'&&q('.cc-frame').classList.contains('cc-compact-nav')&&visible(tab('java')),'compact search reveal restores icon-only sidebar and active route')
 q('.cc-compact-toggle').click();await tick();await frames();expect(!q('.cc-frame').classList.contains('cc-compact-nav')&&visible(tab('java')),'expand restores text group layout')
 const final=actualSize(),finalOuter=q('.shell').getBoundingClientRect();expect(Math.abs(final.width-size.width)<1&&Math.abs(final.height-size.height)<1&&Math.abs(finalOuter.width-outer.width)<1&&Math.abs(finalOuter.height-outer.height)<1,'no window geometry change from grouping/scale/collapse')
 // GradualBlur overlays are decorative; the active row remains a real target.
 const bounds=selected().getBoundingClientRect(),hit=doc.elementFromPoint((bounds.left+bounds.right)/2,(bounds.top+bounds.bottom)/2)
 expect(selected().contains(hit),'scroll-edge material does not intercept active tab')
 expect(!errors.length,'no Vue runtime exceptions')
 await fetch('/result',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({checks:checks.length,motion:motion.length,viewport:[Math.round(final.width),Math.round(final.height)],devicePixelRatio})})
}catch(error){await fetch('/result',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({error:String(error?.stack||error),checks,motion,errors})})}
finally{stopEdges();app.unmount();Element.prototype.animate=animate}
