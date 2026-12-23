<script setup>
import {computed,ref,watch,onMounted,onBeforeUnmount} from 'vue';
import {countValue,planCount,sampleCount,countMotionAllowed,trackCount,claimCountIntro,formatCount} from './animatedCount.js';
const props=defineProps({
  value:{type:Number,default:null}, formatter:Function, lang:{type:String,default:'en'},
  duration:{type:Number,default:260}, progress:Boolean, disabled:Boolean, appear:Boolean,
  resetKey:{type:[String,Number],default:''}, formatKey:{type:[String,Number],default:''},
  onceKey:{type:String,default:''}, suffix:{type:String,default:''}
});
const el=ref(null),displayed=ref(countValue(props.value));
const actual=computed(()=>countValue(props.value));
const label=value=>value===null?'—':String(props.formatter?.(value,actual.value)??formatCount(value,props.lang))+props.suffix;
const exact=computed(()=>label(actual.value));
const visual=computed(()=>label(displayed.value==null?null:props.progress?Math.floor(displayed.value):displayed.value));
let inView=false, mounted=false, pendingIntro=props.appear, observer=null, cancelFrame=()=>{}, plan=null;
function stop(){cancelFrame();cancelFrame=()=>{};plan=null;}
function settle(){stop();displayed.value=actual.value;}
function allowed(){return mounted&&inView&&!props.disabled&&countMotionAllowed(el.value?.ownerDocument)}
function move(from,target){
  const previousDeadline=plan?.deadline??null;
  stop();
  if(!allowed()){displayed.value=target;return;}
  const now=el.value.ownerDocument.defaultView.performance.now();
  plan=planCount(from,target,now,props.duration,previousDeadline,props.progress);
  if(!plan){displayed.value=target;return;}
  displayed.value=from;
  cancelFrame=trackCount(el.value,now=>{
    const sampled=sampleCount(plan,now);
    displayed.value=sampled.value;
    if(sampled.done){plan=null;cancelFrame=()=>{};displayed.value=actual.value;return false;}
    return true;
  },settle);
}
function intro(){
  if(!pendingIntro||!inView)return;
  pendingIntro=false;
  if(!props.appear||props.progress||!claimCountIntro(el.value?.ownerDocument,props.onceKey))return;
  // Only decorative read-only known values introduce from zero. The actual
  // value is already exposed to assistive technology; operational meters
  // never use this path.
  const target=actual.value;
  if(target!==null&&target>0&&allowed())move(0,target);
}
watch([actual,()=>props.resetKey,()=>props.formatKey,()=>props.lang,()=>props.disabled,()=>props.onceKey],
 ([target,key,formatKey,lang,disabled,onceKey],[oldTarget,oldKey,oldFormat,oldLang,oldDisabled,oldOnce])=>{
    if(key!==oldKey||onceKey!==oldOnce){
      settle();pendingIntro=props.appear;intro();return;
    }
    if(disabled||oldDisabled||formatKey!==oldFormat||lang!==oldLang||target===null||oldTarget===null){settle();return;}
    if(props.progress&&target<oldTarget){settle();return;}
    if(target!==oldTarget)move(displayed.value,target);
 },{flush:'sync'});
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
  }else{
    // Static fallback if viewport visibility cannot be observed reliably.
    pendingIntro=false;inView=false;settle();
  }
});
onBeforeUnmount(()=>{mounted=false;observer?.disconnect();stop();});
</script>
<template>
  <span ref="el" class="pc-animated-count" :data-count-exact="exact">
    <span aria-hidden="true">{{visual}}</span><span class="pc-count-readable">{{exact}}</span>
  </span>
</template>
<style scoped>
.pc-animated-count{font-variant-numeric:tabular-nums;white-space:nowrap;position:relative}
.pc-count-readable{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;padding:0;border:0;margin:-1px}
</style>
