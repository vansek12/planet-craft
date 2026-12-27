<script setup>
// Tiny, deliberately non-interactive samples of the real compact Command
// surface: search, last build/play, command rows and footer. Only illustrative
// palettes differ from the live root, so previewing another theme never mutates
// the actual theme, material or typography.
import HolidayLights from './HolidayLights.vue'
import {accentPalette} from './preferences.js'
const props=defineProps({variant:{type:String,required:true},base:String,garlandColor:String,accent:{type:String,default:'#3975dc'}})
function accents(tone){const {color,foreground}=accentPalette(props.accent,tone==='light');return {'--preview-accent':color,'--preview-on-accent':foreground}}
</script>
<template>
 <span class="cc-theme-thumb" :class="'preview-'+variant"  aria-hidden="true">
  <span v-for="tone of (variant==='system'?['light','dark']:[variant])" :key="tone" class="cc-preview-layer" :class="'tone-'+(tone==='seasonal'?base||'dark':tone)" :style="accents(tone==='seasonal'?base:tone)">
   <HolidayLights v-if="variant==='seasonal'" mini :color="garlandColor"/>
   <span class="cc-preview-window">
    <i class="cc-preview-search"><b></b><em></em></i>
    <i class="cc-preview-build"><b></b><em class="cc-preview-name"></em><em class="cc-preview-meta"></em><strong></strong></i>
    <i class="cc-preview-command command-first"><b></b><em></em></i>
    <i class="cc-preview-command command-next"><b></b><em></em></i>
    <i class="cc-preview-footer"></i>
   </span>
  </span>
 </span>
</template>
<style>
.cc-theme-thumb{width:clamp(3.65rem,11.4cqw,5.25rem);aspect-ratio:1.55;display:block;position:relative;overflow:hidden;border-radius:.43rem;isolation:isolate;box-shadow:0 0 0 1px var(--cc-line)}
/* These miniature swatches intentionally depict alternate palettes using the
   actual semantic values of Planet Craft's current Command materials. */
.cc-preview-layer{position:absolute;inset:0;display:block;--preview-bg:#fafbfc;--preview-panel:#eeeff2;--preview-row:#e5e7eb;--preview-ink:#14171d;--preview-muted:#585e69;--preview-edge:#d5d8de;background:var(--preview-bg)}
.cc-preview-layer.tone-dark{--preview-bg:#101012;--preview-panel:#18181b;--preview-row:#252529;--preview-ink:#f5f5f5;--preview-muted:#a0a0a6;--preview-edge:#34343a}
.cc-preview-layer.tone-oled{--preview-bg:#000;--preview-panel:#141414;--preview-row:#242424;--preview-ink:#f4f4f4;--preview-muted:#b1b1b5;--preview-edge:#363638}
.cc-preview-layer.tone-liquid-glass{--preview-bg:#18191b;--preview-panel:#222326;--preview-row:#343538;--preview-ink:#f6f6f7;--preview-muted:#d2d3d5;--preview-edge:#717276}
.cc-preview-layer.tone-seasonal{--preview-bg:var(--season-base,#20384d);--preview-panel:color-mix(in srgb,var(--season-base,#20384d) 88%,var(--season-glow,#83a6bb));--preview-row:color-mix(in srgb,var(--preview-panel) 80%,var(--season-glow,#83a6bb));--preview-ink:#f3f3f5;--preview-muted:#c5d5e0;--preview-edge:var(--season-glow,#83a6bb)}
.preview-system .tone-dark{clip-path:inset(0 0 0 50%)}
/* Percent geometry keeps recognisable hierarchy at every supported UI scale.
   No screenshot, image filter, canvas or secondary theme instance. */
.cc-preview-window{position:absolute;inset:10% 10%;display:block;overflow:hidden;border-radius:.24rem;background:var(--preview-panel);box-shadow:0 0 0 .65px var(--preview-edge),0 1px 3px #0002}
.cc-preview-window i{position:absolute;display:block;left:8%;right:8%;margin:0;border-radius:.10rem}
.cc-preview-window b,.cc-preview-window em,.cc-preview-window strong{position:absolute;display:block;margin:0;border-radius:.08rem}
.cc-preview-search{top:9%;height:17%;background:var(--preview-row)}
.cc-preview-search>b{left:5%;top:24%;width:7%;aspect-ratio:1;border:1px solid var(--preview-muted);border-radius:50%}
.cc-preview-search>em{left:19%;top:47%;width:46%;height:12%;background:var(--preview-muted)}
.cc-preview-build{top:35%;height:26%;background:var(--preview-row)}
.cc-preview-build>b{left:4%;top:16%;width:18%;aspect-ratio:1;background:var(--preview-accent);border-radius:.13rem}
.cc-preview-build>.cc-preview-name{left:27%;top:27%;width:35%;height:12%;background:var(--preview-ink)}
.cc-preview-build>.cc-preview-meta{left:27%;top:59%;width:28%;height:10%;background:var(--preview-muted)}
.cc-preview-build>strong{right:4%;top:22%;bottom:22%;width:23%;background:#101012;border-radius:1rem;box-shadow:0 1px 2px var(--preview-accent)}
.cc-preview-build>strong::after{content:'';position:absolute;left:43%;top:30%;width:0;height:0;border-block:.10rem solid transparent;border-inline-start:.14rem solid #fff}
.cc-preview-command{height:9%}
.cc-preview-command.command-first{top:68%}.cc-preview-command.command-next{top:79%}
.cc-preview-command>b{left:4%;height:73%;width:8%;background:var(--preview-muted);opacity:.7}
.cc-preview-command>em{left:18%;top:28%;width:51%;height:42%;background:var(--preview-ink);opacity:.7}
.cc-preview-command.command-next>em{width:36%}
.cc-preview-footer{top:92%;height:4%;background:var(--preview-edge);opacity:.75}
.tone-liquid-glass .cc-preview-window{box-shadow:0 0 0 .8px var(--preview-edge),inset 0 2px 6px -4px #ffffff28,0 1px 3px #0003}
.cc-theme-choice:has(input:checked) .cc-theme-thumb{outline:2px solid var(--pc-selection-mark,var(--cc-focus));outline-offset:2px}
@media(prefers-reduced-motion:no-preference){
 html[data-motion=full]:not([data-paused=true]) .cc-theme-thumb{outline:2px solid transparent;outline-offset:2px;transition:outline-color var(--pc-motion-hover,120ms) var(--pc-motion-ease,ease-out)}
 html[data-motion=full]:not([data-paused=true]) .cc-theme-choice:has(input:checked) .cc-theme-thumb{outline-color:var(--pc-selection-mark,var(--cc-focus))}
}
@media(forced-colors:active){.cc-theme-thumb{forced-color-adjust:none}.cc-theme-choice:has(input:checked) .cc-theme-thumb{outline-color:Highlight}}
</style>
