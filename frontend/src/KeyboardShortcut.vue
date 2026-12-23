<script setup>
import { computed } from 'vue'

/** Renders key hints, not another focus target. A button can set aria-keyshortcuts
 * for its actual binding; supply label only if this sequence needs its own voice. */
const props = defineProps({
  keys: { type: [Array, String], default: () => [] },
  label: { type: String, default: '' },
})
const parts = computed(() => (Array.isArray(props.keys) ? props.keys : [props.keys])
  .filter(key => typeof key === 'string' && key.length > 0))
</script>

<template>
  <span v-if="parts.length" class="pc-shortcut" :role="label ? 'img' : undefined"
        :aria-label="label || undefined" :aria-hidden="label ? undefined : 'true'">
    <kbd v-for="(key, index) in parts" :key="index" class="pc-keycap" aria-hidden="true">{{ key }}</kbd>
  </span>
</template>
