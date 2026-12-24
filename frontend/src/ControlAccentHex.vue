<script setup>
// Local typing is not a second preference. Complete valid HEX updates the
// existing owner immediately; incomplete input never writes invalid values.
import {ref,watch,useId} from 'vue'
import {normalizeHex} from './controlColor.js'
import {plainControlKey} from './controlFieldUtils.js'
const props=defineProps({modelValue:{type:String,required:true},lang:{type:String,default:'ru'},resetRevision:{type:Number,default:0},label:{type:String,default:'HEX'}})
const emit=defineEmits(['update:modelValue'])
const id=useId(),draft=ref(props.modelValue),invalid=ref(false)
function restore(){draft.value=props.modelValue;invalid.value=false}
watch(()=>props.modelValue,value=>{if(normalizeHex(draft.value)!==normalizeHex(value))restore()})
watch(()=>props.resetRevision,restore)
function input(value){
 draft.value=value
 const normalized=normalizeHex(value)
 if(normalized){invalid.value=false;if(normalized!==normalizeHex(props.modelValue))emit('update:modelValue',normalized)}
}
function commit(){
 const normalized=normalizeHex(draft.value)
 if(!normalized){invalid.value=true;return}
 invalid.value=false;draft.value=normalized
 if(normalized!==props.modelValue)emit('update:modelValue',normalized)
}
function key(e){
 if(!plainControlKey(e))return
 if(e.key==='Enter'){e.preventDefault();e.stopPropagation();if(!e.repeat)commit();return}
 if(e.key!=='Escape')return
 if(!invalid.value&&draft.value===props.modelValue)return
 e.preventDefault();e.stopPropagation();restore()
}
</script>
<template>
 <div class="cc-accent-hex-wrap">
  <input class="input accent-hex" type="text" maxlength="7" :aria-label="label" spellcheck="false" autocomplete="off" :aria-invalid="invalid" :aria-describedby="invalid?id:undefined"
     :value="draft" @input="input($event.target.value)" @blur="commit" @keydown="key"/>
  <small v-if="invalid" :id="id" class="cc-accent-hex-error" role="alert">{{lang==='ru'?'6 знаков HEX':'6 HEX digits'}}</small>
 </div>
</template>
<style>
.cc-accent-hex-wrap{width:5.4rem;max-width:100%;min-width:0;display:grid;align-content:center;gap:.12rem}
.cc-accent-hex-wrap .accent-hex{width:100%;font-variant-numeric:tabular-nums}
.cc-frame .cc-flow .accent-hex[aria-invalid=true]{border-color:var(--pc-danger-ink,var(--pc-danger))}
.cc-accent-hex-error{font:var(--pc-type-group);color:var(--pc-danger-ink,var(--pc-ink));overflow-wrap:anywhere;line-height:1.2}
@media(forced-colors:active){.cc-accent-hex-error{color:CanvasText}.cc-frame .cc-flow .accent-hex[aria-invalid=true]{border-color:Highlight}}
</style>
