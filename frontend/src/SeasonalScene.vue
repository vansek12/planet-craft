<script setup>
defineProps({
  animated: { type: Boolean, default: false },
});

const particles = Array.from({ length: 14 }, (_, index) => ({
  '--x': `${8 + (index * 23) % 88}%`,
  '--y': `${7 + (index * 31) % 73}%`,
  '--drift': `${-14 + (index * 13) % 40}px`,
  '--size': `${2 + index % 4}px`,
  '--duration': `${7 + (index * 7) % 9}s`,
  '--delay': `${-index * 1.87}s`,
}));
</script>

<template>
  <div class="seasonal-scene" :class="{ 'scene-animated': animated }" aria-hidden="true">
    <div class="scene-sky"></div>
    <div class="scene-sun"></div>
    <div class="scene-hill scene-hill-far"></div>
    <div class="scene-hill scene-hill-near"></div>
    <div class="scene-tree" v-for="tree in 5" :key="tree" :class="'scene-tree-' + tree"></div>
    <div class="scene-weather">
      <span v-for="(particle, index) in particles" :key="index" class="scene-particle" :style="particle"></span>
    </div>
  </div>
</template>

<style scoped>
.seasonal-scene {
  position: absolute;
  inset: 0 0 0 auto;
  width: min(58%, 35rem);
  border-radius: inherit;
  pointer-events: none;
  overflow: hidden;
  mask-image: linear-gradient(90deg, transparent, #000 36%);
  --sky: #203b5e;
  --halo: #86caff;
  --sun: #ddf7ff;
  --hill-far: #537da9;
  --hill-near: #a4cae5;
  --hill-shade: #487390;
  --tree: #2a5373;
  --tree-light: #a2d4eb;
  --particle: #e4faff;
}
.scene-sky {
  position: absolute;
  inset: 0;
  background: radial-gradient(ellipse at 68% 28%, var(--halo), transparent 60%),
              linear-gradient(170deg, var(--sky), var(--hill-shade));
  opacity: .73;
}
.scene-sun {
  position: absolute;
  width: clamp(18px, 4vw, 48px);
  aspect-ratio: 1;
  right: 12%;
  top: 14%;
  background: var(--sun);
  border-radius: 50%;
  box-shadow: 0 0 22px var(--halo);
  opacity: .85;
}
.scene-hill { position: absolute; inset: auto 0 0 0; }
.scene-hill-far {
  height: 66%;
  clip-path: polygon(0 100%, 22% 68%, 36% 45%, 52% 12%, 59% 24%, 63% 34%, 71% 21%, 82% 55%, 88% 42%, 100% 66%, 100% 100%);
  background: linear-gradient(165deg, #f3fbff 12%, #9abfdd 27%, #52799f 52%, #2b4568);
}
.scene-hill-near {
  height: 40%;
  clip-path: polygon(0 100%, 17% 72%, 32% 56%, 48% 68%, 65% 38%, 78% 53%, 88% 30%, 100% 46%, 100% 100%);
  background: linear-gradient(169deg, #d6efff 21%, #76a3cb 56%, #496c91);
}
.scene-tree {
  position: absolute;
  width: clamp(20px, 5vw, 60px);
  height: 51%;
  bottom: 3%;
  background: repeating-linear-gradient(171deg, #cceafb 0% 6%, #7498b6 9% 12%, #183753 17% 26%);
  clip-path: polygon(50% 0, 72% 32%, 62% 32%, 84% 61%, 72% 61%, 100% 89%, 57% 86%, 57% 100%, 46% 100%, 46% 86%, 0 89%, 27% 61%, 16% 61%, 39% 32%, 28% 32%);
}
.scene-tree-1 { left: 7%; transform: scale(.64); opacity: .46; }
.scene-tree-2 { left: 18%; transform: scale(.46); opacity: .34; }
.scene-tree-3 { right: 24%; transform: scale(.59); opacity: .52; }
.scene-tree-4 { right: 11%; transform: scale(.83); }
.scene-tree-5 { right: 2%; transform: scale(1.13); }
.scene-weather { position: absolute; inset: 0; overflow: hidden; }
.seasonal-wallpaper {
  inset: 0;
  width: 100%;
  mask-image: none;
  --fall: clamp(180px, 42vh, 360px);
}
.seasonal-wallpaper .scene-sky {
  opacity: .86;
  background:
    radial-gradient(ellipse at 72% 4%, #73e5cd5e, transparent 40%),
    radial-gradient(ellipse at 96% 14%, #91bcfd9c, transparent 42%),
    radial-gradient(ellipse at 24% 0%, #7082c286, transparent 46%),
    linear-gradient(#10172b, #192e4a 62%, #638db4);
}
.seasonal-wallpaper .scene-sun {
  top: 10%;
  right: 12%;
  width: clamp(44px, 7vw, 110px);
  opacity: .56;
}
.seasonal-wallpaper .scene-hill-far { height: 46%; opacity: .54; }
.seasonal-wallpaper .scene-hill-near { height: 24%; opacity: .62; }
.seasonal-wallpaper .scene-tree {
  width: clamp(45px, 9vw, 160px);
  height: 23%;
  transform-origin: bottom;
}
.seasonal-wallpaper .scene-weather {
  inset: 5% 0 auto auto;
  width: min(64%, 53rem);
  height: var(--fall);
  mask-image: linear-gradient(90deg, transparent, #000 32%), linear-gradient(#000 75%, transparent);
  mask-composite: intersect;
}
.scene-particle {
  position: absolute;
  left: var(--x);
  top: var(--y);
  width: var(--size);
  height: var(--size);
  border-radius: 50%;
  background: var(--particle);
  box-shadow: 0 0 4px var(--particle);
  opacity: .58;
}
.scene-animated .scene-particle {
  top: 0;
  animation: seasonal-fall var(--duration) linear var(--delay) infinite;
}
@keyframes seasonal-fall {
  from { transform: translate(-8px, -6px) scale(.8); opacity: 0; }
  13%, 77% { opacity: .68; }
  to { transform: translate(var(--drift), var(--fall, 135px)) scale(1.05); opacity: 0; }
}

:global(html[data-pc-inactive=true] .seasonal-scene.scene-animated .scene-particle),
:global(html[data-paused=true] .seasonal-scene.scene-animated .scene-particle),
:global(html[data-effects-paused=true] .seasonal-scene.scene-animated .scene-particle) { animation: none; top: var(--y); }
@media (prefers-reduced-motion: reduce) {
  .scene-animated .scene-particle { animation: none; top: var(--y); }
}
</style>
