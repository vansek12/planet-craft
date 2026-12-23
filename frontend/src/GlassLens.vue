<script setup>
import { ref, shallowRef, useId, onMounted, onUnmounted } from 'vue';
import { makeGlassMapURL, sharedGlassMaps, supportsGlassOptics } from './glassOptics.js';

const props = defineProps({
  shared: Boolean,
  radius: { type: Number, default: 24 },
  bezel: { type: Number, default: 20 },
  strength: { type: Number, default: 40 },
});
const lens = ref(null);
const map = shallowRef(null);
const sharedMaps = shallowRef([]);
const filterId = 'pc-glass-' + useId();
let observer, resizeTimer, disposed=false;

// Existing optical technique: actual Chromium SVG displacement of an in-app
// backdrop. Native DWM is independent; a DOM filter cannot sample the desktop.
onMounted(() => {
  if (!supportsGlassOptics()) return;
  if (props.shared) {
    sharedMaps.value=sharedGlassMaps(document);
    return;
  }
  if (!lens.value || typeof ResizeObserver!=='function') return;
  observer = new ResizeObserver(([entry]) => {
    const width=Math.round(entry.contentRect.width),height=Math.round(entry.contentRect.height);
    if (!width || !height || (map.value?.width===width && map.value?.height===height)) return;
    clearTimeout(resizeTimer);
    const resize=()=>{
      if(disposed)return;
      const url=makeGlassMapURL(document,width,height,props);
      if (url) map.value={url,width,height};
    };
    if(map.value)resizeTimer=setTimeout(resize,75);
    else resize();
  });
  observer.observe(lens.value);
});
onUnmounted(() => {
  disposed=true;
  observer?.disconnect();
  clearTimeout(resizeTimer);
});
</script>

<template>
  <svg v-if="shared" class="glass-defs" width="0" height="0" aria-hidden="true" focusable="false"
       :data-pc-glass-ready="sharedMaps.length===3?'true':'false'">
    <filter v-for="preset in sharedMaps" :key="preset.id" :id="preset.id"
            x="0%" y="0%" width="100%" height="100%" primitiveUnits="objectBoundingBox" color-interpolation-filters="sRGB">
      <feImage :href="preset.url" x="0" y="0" width="1" height="1" preserveAspectRatio="none" result="rim" />
      <feDisplacementMap in="SourceGraphic" in2="rim" :scale="preset.strength"
                         xChannelSelector="R" yChannelSelector="G" />
    </filter>
  </svg>
  <div v-else ref="lens" class="glass-lens" aria-hidden="true"
       :data-pc-lens-ready="map?'true':'false'" :style="map ? { '--glass-filter': `url(#${filterId})` } : null">
    <svg v-if="map" class="glass-defs" width="0" height="0" focusable="false">
      <filter :id="filterId" x="0%" y="0%" width="100%" height="100%" color-interpolation-filters="sRGB">
        <feImage :href="map.url" x="0" y="0" :width="map.width" :height="map.height"
                 preserveAspectRatio="none" result="rim" />
        <feDisplacementMap in="SourceGraphic" in2="rim" :scale="strength"
                           xChannelSelector="R" yChannelSelector="G" />
      </filter>
    </svg>
  </div>
</template>

<style scoped>
.glass-lens {
  position:absolute;inset:0;pointer-events:none;border-radius:inherit;z-index:1;
  background:var(--glass-fill,transparent);
  backdrop-filter:none;
}
.glass-lens[data-pc-lens-ready="true"] {
  backdrop-filter:blur(var(--glass-blur,.65px)) var(--glass-filter);
  box-shadow:inset 0 1px 1px #ffffff42,inset 0 -1px 1px #ffffff25,0 8px 24px #0000003a;
}
.glass-defs {position:absolute;}
</style>
