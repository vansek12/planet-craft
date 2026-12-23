<script setup>
defineProps({label:{type:String,required:true},showLabel:Boolean})
defineOptions({inheritAttrs:false})
</script>
<template>
 <h2 v-if="showLabel" class="cc-group-label">{{label}}</h2>
 <section class="cc-band" v-bind="$attrs" :aria-label="label"><slot/></section>
</template>
