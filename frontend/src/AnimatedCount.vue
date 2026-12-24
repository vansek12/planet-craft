<script setup>
import {computed,ref,shallowRef,watch,onMounted,onBeforeUnmount} from 'vue';
import {countValue,planCount,sampleCount,countMotionAllowed,trackCount,claimCountIntro,formatCount} from './animatedCount.js';
import {buildCountReels,sampleReels,reserveCountLabel} from './countReels.js';
const props=defineProps({
  value:{type:Number,default:null}, formatter:Function, exactFormatter:Function, lang:{type:String,default:'en'},
  duration:{type:Number,default:260}, progress:Boolean, disabled:Boolean, appear:Boolean, roll:Boolean,
  reserveDigits:{type:Number,default:0}, resetKey:{type:[String,Number],default:''}, formatKey:{type:[String,Number],default:''},
  onceKey:{type:String,default:''}, suffix:{type:String,default:''}
});
const el=ref(null),displayed=ref(countValue(props.value)),frame=shallowRef(null),reserve=ref('');
const actual=computed(()=>countValue(props.value));
const label=value=>value===null?'—':String(props.formatter?.(value,actual.value)??formatCount(value,props.lang))+props.suffix;
const exact=computed(()=>actual.value===null?'—':String(props.exactFormatter?.(actual.value,props.lang)??label(actual.value)));
const visual=computed(()=>label(displayed.value==null?null:props.progress?Math.floor(displayed.value):displayed.value));
const destination=computed(()=>label(actual.value));
const digits=computed(()=>props.suffix==='%'?3:props.reserveDigits);
const targetReserve=computed(()=>reserveCountLabel(destination.value,props.lang,digits.value));
let inView=false, mounted=false, pendingIntro=props.appear, observer=null, cancelFrame=()=>{}, plan=null;
function stop(){cancelFrame();cancelFrame=()=>{};plan=null;frame.value=null;}
function settle(){stop();displayed.value=actual.value;}
function allowed(){return mounted&&inView&&!props.disabled&&countMotionAllowed(el.value?.ownerDocument)}
function move(from,target){
  const previousDeadline=plan?.deadline??null;
  const positions=frame.value&&new Map(frame.value.filter(c=>c.k!==undefined).map(c=>[c.k,c]));
  stop();
  if(!allowed()){displayed.value=target;return;}
  const now=el.value.ownerDocument.defaultView.performance.now();
  const speed=Math.max(.5,Math.min(1.5,Number(el.value.ownerDocument.documentElement.dataset.pcEffectSpeed)||1));
  plan=planCount(from,target,now,props.duration/speed,previousDeadline,props.progress);
  if(!plan){displayed.value=target;return;}
  const startLabel=label(from);
  const model=props.roll&&!props.progress?buildCountReels(startLabel,destination.value,props.lang,positions):null;
  // Reserve endpoint and fractional width before paint, not on each digit change.
  const candidates=[startLabel,destination.value,...(model?[]:[label(from+(target-from)*.417)])]
    .map(x=>reserveCountLabel(x,props.lang,digits.value));
  reserve.value=[reserve.value,...candidates].reduce((a,b)=>a.length>=b.length?a:b,'');
  displayed.value=from;
  if(model)frame.value=sampleReels(model,0,plan.end-plan.start);
  cancelFrame=trackCount(el.value,now=>{
    const sampled=sampleCount(plan,now);
    displayed.value=sampled.value;
    if(sampled.done){plan=null;frame.value=null;cancelFrame=()=>{};displayed.value=actual.value;return false;}
    if(model)frame.value=sampleReels(model,now-plan.start,plan.end-plan.start);
    return true;
  },settle);
}
function intro(){
  if(!pendingIntro||!inView||actual.value===null)return;
  pendingIntro=false;
  if(!props.appear||props.progress||!claimCountIntro(el.value?.ownerDocument,props.onceKey))return;
  if(actual.value>0&&allowed())move(0,actual.value);
}
watch([actual,()=>props.resetKey,()=>props.formatKey,()=>props.lang,()=>props.disabled,()=>props.onceKey],
 ([target,key,formatKey,lang,disabled,onceKey],[oldTarget,oldKey,oldFormat,oldLang,oldDisabled,oldOnce])=>{
    if(key!==oldKey||onceKey!==oldOnce){reserve.value='';settle();pendingIntro=props.appear;intro();return;}
    if(formatKey!==oldFormat||lang!==oldLang){reserve.value='';settle();return;}
    if(disabled||oldDisabled||target===null||oldTarget===null){settle();if(oldTarget===null&&target!==null)intro();return;}
    if(props.progress&&target<oldTarget){settle();return;}
    if(target!==oldTarget)move(displayed.value,target);
 },{flush:'post'});
onMounted(()=>{
  mounted=true;
  const view=el.value?.ownerDocument?.defaultView;
  if(typeof view?.IntersectionObserver==='function'){
    observer=new view.IntersectionObserver(entries=>{
      const entry=entries.find(x=>x.target===el.value);
      if(!entry)return;
      inView=entry.isIntersecting;
      if(inView)intro();else settle();
    },{threshold:0});
    observer.observe(el.value);
  }else{pendingIntro=false;inView=false;settle();}
});
onBeforeUnmount(()=>{mounted=false;observer?.disconnect();stop();});
</script>
<template>
  <span ref="el" class="pc-animated-count" :data-count-exact="exact" :data-count-value="actual">
    <span class="pc-count-face" aria-hidden="true"><template v-if="frame"><template v-for="col in frame" :key="col.key"><i v-if="col.str!==undefined" class="pc-count-mark" :style="{opacity:col.opacity}">{{col.str}}</i><i v-else class="pc-count-reel" :style="{opacity:col.opacity}"><b :style="{transform:'translateY('+col.offset+'em)'}"><i v-for="(n,j) in col.cells" :key="j">{{n}}</i></b></i></template></template><template v-else>{{visual}}</template></span>
    <i aria-hidden="true" class="pc-count-reserve" :data-shape="targetReserve"></i><i v-if="reserve" aria-hidden="true" class="pc-count-reserve" :data-shape="reserve"></i>
    <span class="pc-count-readable">{{exact}}</span>
  </span>
</template>
<style scoped>
.pc-animated-count{display:inline-grid;vertical-align:baseline;grid-template-columns:max-content;white-space:nowrap;position:relative;font-variant-numeric:tabular-nums}
.pc-count-face,.pc-count-reserve{grid-area:1/1;align-self:baseline;text-align:end;white-space:pre;font:inherit;font-variant-numeric:inherit}
.pc-count-face{contain:inline-size;display:block}
.pc-count-reserve{visibility:hidden;pointer-events:none;user-select:none}
.pc-count-reserve::before{content:attr(data-shape)}
.pc-count-mark,.pc-count-reel,.pc-count-reel b,.pc-count-reel i{font:inherit;font-variant-numeric:inherit}
.pc-count-reel{display:inline-block;width:1ch;line-height:1.2em;height:1.2em;vertical-align:-.22em;overflow:hidden;text-align:center}
.pc-count-reel b,.pc-count-reel i{display:block;height:1.2em;line-height:1.2em}
.pc-count-readable{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;padding:0;border:0;margin:-1px}
</style>
