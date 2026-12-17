<script setup>
import { ref, shallowRef, useId, onMounted, onUnmounted } from 'vue';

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
let observer;
let resizeTimer;

// Rounded rim with a neutral center. The R/G channels point toward the lens interior.
// Refraction technique: https://kube.io/blog/liquid-glass-css-svg/
function makeMap(width, height, { radius: cornerRadius, bezel, horizontal = 1 }) {
  const canvas = document.createElement('canvas');
  // Half-resolution maps retain the soft rim on large surfaces.
  const sampling = width * height > 70000 ? 2 : 1;
  canvas.width = Math.ceil(width / sampling);
  canvas.height = Math.ceil(height / sampling);
  const context = canvas.getContext('2d');
  if (!context) return null;
  const pixels = context.createImageData(canvas.width, canvas.height);
  const halfWidth = width / 2;
  const halfHeight = height / 2;
  const radius = Math.min(cornerRadius, halfWidth, halfHeight);

  for (let y = 0, index = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++, index += 4) {
      const px = (x + 0.5) * width / canvas.width - halfWidth;
      const py = (y + 0.5) * height / canvas.height - halfHeight;
      const dx = Math.abs(px) - halfWidth + radius;
      const dy = Math.abs(py) - halfHeight + radius;
      const cornerX = Math.max(dx, 0);
      const cornerY = Math.max(dy, 0);
      const cornerLength = Math.hypot(cornerX, cornerY);
      const distance = radius - cornerLength - Math.min(Math.max(dx, dy), 0);
      const amount = Math.max(0, 1 - Math.max(distance, 0) / bezel) ** 2 * 124;
      const nx = cornerLength ? cornerX / cornerLength : Number(dx >= dy);
      const ny = cornerLength ? cornerY / cornerLength : Number(dy > dx);
      pixels.data[index] = 128 - Math.sign(px) * nx * amount * horizontal;
      pixels.data[index + 1] = 128 - Math.sign(py) * ny * amount;
      pixels.data[index + 3] = 255;
    }
  }

  context.putImageData(pixels, 0, 0);
  return canvas.toDataURL();
}

onMounted(() => {
  if (props.shared) {
    sharedMaps.value = [
      { id: 'pc-glass-surface', strength: 0.21, url: makeMap(180, 90, { radius: 15, bezel: 23, horizontal: 0.36 }) },
      { id: 'pc-glass-card', strength: 0.22, url: makeMap(150, 128, { radius: 16, bezel: 21 }) },
      { id: 'pc-glass-panel', strength: 0.075, url: makeMap(150, 150, { radius: 10, bezel: 11 }) },
    ].filter(preset => preset.url);
    return;
  }
  observer = new ResizeObserver(([entry]) => {
    const width = Math.round(entry.contentRect.width);
    const height = Math.round(entry.contentRect.height);
    if (!width || !height || (map.value?.width === width && map.value?.height === height)) return;
    clearTimeout(resizeTimer);
    const resize = () => {
      const url = makeMap(width, height, props);
      if (url) map.value = { url, width, height };
    };
    if (map.value) resizeTimer = setTimeout(resize, 75);
    else resize();
  });
  observer.observe(lens.value);
});
onUnmounted(() => {
  observer?.disconnect();
  clearTimeout(resizeTimer);
});
</script>

<template>
  <svg v-if="shared" class="glass-defs" width="0" height="0" aria-hidden="true" focusable="false">
    <filter v-for="preset in sharedMaps" :key="preset.id" :id="preset.id"
            x="0%" y="0%" width="100%" height="100%" primitiveUnits="objectBoundingBox" color-interpolation-filters="sRGB">
      <feImage :href="preset.url" x="0" y="0" width="1" height="1" preserveAspectRatio="none" result="rim" />
      <feDisplacementMap in="SourceGraphic" in2="rim" :scale="preset.strength"
                         xChannelSelector="R" yChannelSelector="G" />
    </filter>
  </svg>
  <div v-else ref="lens" class="glass-lens" aria-hidden="true"
       :style="map ? { '--glass-filter': `url(#${filterId})` } : null">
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
  position: absolute;
  inset: 0;
  pointer-events: none;
  border-radius: inherit;
  z-index: 1;
  background: linear-gradient(155deg, #ffffff16, #ffffff03 52%, #ffffff0e), var(--glass-fill, transparent);
  backdrop-filter: blur(.65px);
  backdrop-filter: blur(var(--glass-blur, .65px)) var(--glass-filter, brightness(1));
  box-shadow: inset 0 1px 1px #ffffff77, inset 0 -1px 1px #ffffff30,
              inset 0 0 14px #ffffff10, 0 8px 24px #0000003a;
}
.glass-defs { position: absolute; }
</style>
