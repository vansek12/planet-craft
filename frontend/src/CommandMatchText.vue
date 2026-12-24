<script setup>
import {computed} from 'vue'
import {highlightCommandParts} from './commandSearch.js'
const p=defineProps({text:String,query:String})
const parts=computed(()=>highlightCommandParts(p.text,p.query))
</script>
<template><template v-for="(part,i) in parts" :key="i"><mark v-if="part.match" class="cmd-match">{{part.text}}</mark><template v-else>{{part.text}}</template></template></template>