<script setup>
import {computed} from 'vue'
const props=defineProps({color:String,animated:Boolean,mini:Boolean})
const palettes={
 classic:['#ffbd50','#fc6971','#4ed7ac','#6bb8ff','#ffc867','#e493ff'],
 gold:['#ffd17a','#fff3ce','#ffa53f','#ffdf96'],
 ice:['#7ecaff','#e9fbff','#89ede3','#b5baff']
}
const colors=computed(()=>palettes[props.color]||palettes.classic)
</script>
<template>
 <div class="pc-garland" :class="{'pc-garland-mini':mini,'pc-garland-lit':animated&&!mini}" aria-hidden="true">
  <div v-for="i in (mini?1:10)" :key="i" class="pc-festoon">
   <svg viewBox="0 0 120 12" preserveAspectRatio="none"><path d="M0 0 Q60 13 120 0" fill="none" stroke="currentColor" stroke-width="1" vector-effect="non-scaling-stroke"/></svg>
   <i v-for="j in 5" :key="j" :style="{'--light':colors[((i-1)*5+j-1)%colors.length],'--delay':-((i*3+j*7)%17)*.32+'s','--turn':(j-3)*-7+'deg',left:(j*20-10)+'%',top:[19,43,53,43,19][j-1]+'%'}"/>
  </div>
 </div>
</template>
<style scoped>
.pc-garland{position:absolute;inset:1px 5% auto;height:12px;display:flex;z-index:24;pointer-events:none;user-select:none;container-type:inline-size;color:color-mix(in srgb,var(--pc-ink) 35%,transparent)}
.pc-festoon{flex:1;position:relative;display:none}
.pc-festoon:nth-child(-n+3){display:block}
@container (min-width:500px){.pc-festoon:nth-child(-n+4){display:block}}
@container (min-width:690px){.pc-festoon:nth-child(-n+5){display:block}}
@container (min-width:940px){.pc-festoon:nth-child(-n+7){display:block}}
@container (min-width:1350px){.pc-festoon{display:block}}
svg{width:100%;height:100%;display:block}
i{position:absolute;transform:translateX(-50%) rotate(var(--turn));transform-origin:top;width:6px;height:8px;border-radius:48% 48% 55% 55%;background:radial-gradient(ellipse at 42% 60%,#fff 4%,var(--light) 61%);box-shadow:inset 0 0 0 .5px #7f541850,0 1px 5px var(--light),0 0 10px color-mix(in srgb,var(--light) 55%,transparent)}
i::before{content:"";position:absolute;background:var(--pc-ink-muted);width:3px;height:2px;left:1.5px;top:-1px;border-radius:1px}
.pc-garland-mini{height:5px;inset-inline:3px}
.pc-garland-mini i{width:3px;height:3px}
.pc-garland-mini i::before{display:none}
@media (prefers-reduced-motion:no-preference){.pc-garland-lit i{animation:warmth 5.8s ease-in-out var(--delay) infinite}}
@keyframes warmth{0%,34%,100%{opacity:1}59%{opacity:.55}}
@media(forced-colors:active){.pc-garland{display:none}}
@media(max-height:360px){.pc-garland{height:6px}.pc-garland i{height:4px;width:4px}}
</style>
