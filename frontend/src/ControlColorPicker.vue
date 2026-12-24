<script setup>
import FloatingGlassPlane from './FloatingGlassPlane.vue'
import {computed,nextTick,onBeforeUnmount,onMounted,ref,useId} from 'vue'
import {Pipette} from 'lucide-vue-next'
import {plainControlKey} from './controlFieldUtils.js'
import ControlPopupTransition from './ControlPopupTransition.vue'
import {clamp,colorInk,fromHSV,normalizeHex,planeAt,popKey,positionColorPopup,toHSV} from './controlColor.js'

const props=defineProps({modelValue:{type:String,required:true},lang:{type:String,default:'ru'},active:Boolean,label:String})
const emit=defineEmits(['update:modelValue'])
const words=computed(()=>props.lang==='ru'
 ?{title:'Свой цвет',before:'Текущий',after:'Новый',h:'Оттенок',s:'Насыщенность',v:'Яркость',cancel:'Отмена',apply:'Применить',invalid:'Введите 6 знаков HEX: 0–9, A–F.'}
 :{title:'Custom color',before:'Current',after:'New',h:'Hue',s:'Saturation',v:'Brightness',cancel:'Cancel',apply:'Apply',invalid:'Enter 6 HEX digits: 0–9, A–F.'})
const id=useId(),trigger=ref(null),panel=ref(null),hue=ref(null),applyButton=ref(null),cancelButton=ref(null)
const open=ref(false),hsv=ref({h:0,s:0,v:0}),text=ref(''),position=ref({visibility:'hidden'})
const color=computed(()=>fromHSV(hsv.value)),valid=computed(()=>!!normalizeHex(text.value))
const signals=new AbortController();let drag=null,ro=null,visibilityGeneration=0

function arrange(){
 const anchor=trigger.value?.getBoundingClientRect(),el=panel.value
 if(!anchor||!el||!open.value)return
 const scrollBox=trigger.value.closest('.cc-pane')?.getBoundingClientRect()
 if(scrollBox&&(anchor.bottom<scrollBox.top||anchor.top>scrollBox.bottom)){dismiss(false);return}
 // scrollHeight also includes content clipped when the available side is short.
 const box={width:el.offsetWidth||el.getBoundingClientRect().width,height:el.scrollHeight+2}
 const placement=positionColorPopup(anchor,box,innerWidth,innerHeight),above=parseFloat(placement.top)<anchor.top
 const originX=Number.isFinite(anchor.width)?clamp(anchor.right-anchor.width/2-parseFloat(placement.left),0,box.width):box.width
 position.value={...placement,'--pc-menu-origin':originX+'px '+(above?'bottom':'top'),'--pc-menu-offset':above?'4px':'-4px'}
}
async function show(){
 if(open.value){dismiss(true);return}
 const generation=++visibilityGeneration
 const original=normalizeHex(props.modelValue)||'#68a9ef'
 hsv.value=toHSV(original);text.value=original.toUpperCase();position.value={visibility:'hidden'};open.value=true
 await nextTick();if(!open.value||generation!==visibilityGeneration)return
 arrange();await nextTick();if(!open.value||generation!==visibilityGeneration)return
 hue.value?.focus({preventScroll:true})
 if(panel.value&&typeof ResizeObserver==='function'){ro=new ResizeObserver(arrange);ro.observe(panel.value)}
}
function dismiss(restore=true){
 if(!open.value)return
 const generation=++visibilityGeneration
 ro?.disconnect();ro=null;drag=null;open.value=false
 if(restore)nextTick(()=>{if(!open.value&&generation===visibilityGeneration&&trigger.value?.isConnected)trigger.value.focus({preventScroll:true})})
}
function apply(){
 const value=normalizeHex(text.value);if(!value)return
 if(value!==props.modelValue)emit('update:modelValue',value)
 dismiss(true)
}
function change(part){
 hsv.value={...hsv.value,...part};text.value=color.value.toUpperCase()
}
function channel(k,value){const n=Number(value);if(Number.isFinite(n))change({[k]:clamp(n,0,k==='h'?359:100)})}
function editHex(value){text.value=value;const parsed=normalizeHex(value);if(parsed)hsv.value=toHSV(parsed,hsv.value.h)}
function plane(e){const v=planeAt(e.clientX,e.clientY,e.currentTarget.getBoundingClientRect());if(v)change(v)}
function down(e){if(!e.isPrimary||e.button!==0)return;e.preventDefault();drag=e.pointerId;e.currentTarget.setPointerCapture(drag);plane(e)}
function move(e){if(drag===e.pointerId)plane(e)}
function stopDrag(){drag=null}
function up(e){if(drag!==e.pointerId)return;plane(e);drag=null}
function outside(e){if(open.value&&!trigger.value?.contains(e.target)&&!panel.value?.contains(e.target))dismiss(false)}
function hexKey(e){if(plainControlKey(e)&&e.key==='Enter'){e.preventDefault();e.stopPropagation();if(!e.repeat)apply()}}
function openerKey(e){if(open.value&&plainControlKey(e)&&e.key==='Escape'){e.preventDefault();e.stopPropagation();dismiss()}}
function key(e){popKey(e,{cancel:()=>dismiss(true),first:hue.value,last:valid.value?applyButton.value:cancelButton.value})}
onMounted(()=>{
 const opt={signal:signals.signal}
 document.addEventListener('pointerdown',outside,opt);document.addEventListener('focusin',outside,opt)
 document.addEventListener('scroll',e=>{if(open.value&&!panel.value?.contains(e.target))arrange()},{...opt,capture:true})
 window.addEventListener('resize',()=>{if(open.value)arrange()},opt)
})
onBeforeUnmount(()=>{++visibilityGeneration;signals.abort();ro?.disconnect()})
</script>
<template>
 <button ref="trigger" class="accent-dot accent-custom" type="button" :class="{active}" :style="{backgroundColor:modelValue,color:colorInk(modelValue)}"
  :aria-label="(label?label+': ':'')+words.title" :title="words.title" aria-haspopup="dialog" :aria-expanded="open" :aria-controls="open?id:undefined"
  @click="show" @keydown="openerKey">
  <Pipette :size="14" aria-hidden="true"/>
 </button>
 <Teleport to="body"><ControlPopupTransition :anchor="trigger" :prepare="arrange"><section v-if="open" data-pc-transition :id="id" ref="panel" class="cc-color-pop" role="dialog" :aria-labelledby="id+'-title'" :style="position" @keydown="key"><FloatingGlassPlane/>
   <h2 :id="id+'-title'">{{words.title}}</h2>
   <div class="cc-color-plane" :style="{'--plane-hue':'hsl('+hsv.h+' 100% 50%)'}" aria-hidden="true"
    @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="stopDrag" @lostpointercapture="stopDrag">
    <i :style="{'--sv-x':hsv.s+'%','--sv-y':(100-hsv.v)+'%',background:color}"/>
   </div>
   <div class="cc-color-channels">
    <label class="cc-color-channel"><span>{{words.h}}</span><input ref="hue" data-channel="h" type="range" min="0" max="359" step="1" :value="Math.round(hsv.h)%360" :aria-valuetext="Math.round(hsv.h)%360+'°'" @input="channel('h',$event.target.value)"/><small aria-hidden="true">{{Math.round(hsv.h)%360}}°</small></label>
    <label v-for="k of ['s','v']" :key="k" class="cc-color-channel"><span>{{words[k]}}</span><input :data-channel="k" type="range" min="0" max="100" step="1" :value="Math.round(hsv[k])" :aria-valuetext="Math.round(hsv[k])+'%'" :style="{'--ramp':k==='s'?'linear-gradient(to right,'+fromHSV({...hsv,s:0})+','+fromHSV({...hsv,s:100})+')':'linear-gradient(to right,#000,'+fromHSV({...hsv,v:100})+')'}" @input="channel(k,$event.target.value)"/><small aria-hidden="true">{{Math.round(hsv[k])}}%</small></label>
   </div>
   <div class="cc-color-code"><i role="img" :aria-label="words.before+': '+modelValue+', '+words.after+': '+color" :title="words.before+': '+modelValue+' · '+words.after+': '+color" :style="{background:'linear-gradient(to right,'+modelValue+' 50%,'+color+' 50%)'}"/><label :for="id+'-hex'">HEX</label><input :id="id+'-hex'" data-color-hex type="text" spellcheck="false" autocomplete="off" maxlength="7" :value="text" :aria-invalid="!valid" :aria-describedby="!valid?id+'-error':undefined" @input="editHex($event.target.value)" @keydown="hexKey"/></div>
   <p v-if="!valid" :id="id+'-error'" class="cc-color-error">{{words.invalid}}</p>
   <footer><button ref="cancelButton" data-color-cancel type="button" @click="dismiss()">{{words.cancel}}</button><button ref="applyButton" data-color-apply type="button" :disabled="!valid" @click="apply">{{words.apply}}</button></footer>
 </section></ControlPopupTransition></Teleport>
</template>
<style src="./controlColorPicker.css"></style>
