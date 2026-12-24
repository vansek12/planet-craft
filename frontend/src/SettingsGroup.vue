<script setup>
import {inject,computed} from 'vue'
import {RotateCcw} from 'lucide-vue-next'
import {settingsGroupContext} from './settingsGrouping.js'
const p=defineProps({label:{type:String,required:true},showLabel:Boolean,resetKeys:{type:Array,default:()=>[]}})
defineOptions({inheritAttrs:false})
const ctx=inject(settingsGroupContext,null),resettable=computed(()=>!!ctx&&p.resetKeys.length>0),title=computed(()=>ctx?.t('appearanceGroupReset')||'Reset group')
</script>
<template>
 <div v-if="showLabel||resettable||$slots.help||$slots.actions" class="cc-group-head">
  <div v-if="$slots.help" class="cc-group-title-with-help"><h2 class="cc-group-label">{{label}}</h2><slot name="help"/></div>
  <h2 v-else class="cc-group-label">{{label}}</h2>
  <div v-if="$slots.actions" class="cc-group-actions"><slot name="actions"/></div>
  <button v-if="resettable" type="button" class="cc-group-reset" :title="title" :aria-label="title+': '+label" @click="ctx.reset(resetKeys)"><RotateCcw :size="13"/></button>
 </div>
 <section class="cc-band" v-bind="$attrs" :aria-label="label"><slot/></section>
</template>
