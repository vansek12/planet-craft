<script setup>
import {computed} from 'vue'
import MorphImage from './MorphImage.vue'
import {wallpaperGrade} from './savedWallpaper.js'
const props=defineProps({src:{type:String,required:true},blur:[Number,String],dim:[Number,String],motion:String,paused:Boolean})
const style=computed(()=>{
 const {blur,dim}=wallpaperGrade(props.blur,props.dim)
 return {'--wp-filter':blur?`blur(${blur}px)`:'none','--wp-bleed':`${Math.ceil(blur*2)}px`,'--wp-dim':dim}
})
</script>
<template>
 <div class="pc-saved-wallpaper" aria-hidden="true" :style="style">
   <MorphImage class="pc-saved-picture" fit="cover" :src="src" alt="" :motion="motion" :paused="paused"/>
 </div>
</template>
<style scoped>
/* An actual deliberately chosen user image; never used to fake Acrylic.
   Isolate at the shell so the layer is behind content but above its paint.
   No stacking changes are applied to toolbars, popovers or native hit zones. */
:global(.pc-shell:has(>.pc-saved-wallpaper)) { isolation:isolate; }
.pc-saved-wallpaper { position:absolute;inset:0;pointer-events:none;overflow:hidden;border-radius:inherit;z-index:-1; }
.pc-saved-picture { position:absolute;inset:calc(-1 * var(--wp-bleed));filter:var(--wp-filter); }
.pc-saved-wallpaper::after { content:'';position:absolute;inset:0;background:var(--pc-window-solid,var(--surface-1));opacity:calc(.63 + .37 * var(--wp-dim)); }
:global(:root[data-theme=light]) .pc-saved-wallpaper::after { opacity:calc(.72 + .28 * var(--wp-dim)); }
@media (prefers-contrast:more),(forced-colors:active) { .pc-saved-wallpaper {display:none;} }
</style>
