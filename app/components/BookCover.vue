<script setup lang="ts">
import { computed, ref, watch } from 'vue'

const props = defineProps<{
  src?: string | null
  title: string
  eager?: boolean
}>()

const failed = ref(false)

watch(
  () => props.src,
  () => {
    failed.value = false
  },
)

const initials = computed(() => {
  const words = props.title
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)

  return words
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('')
})
</script>

<template>
  <img
    v-if="src && !failed"
    class="cover-media"
    :src="src"
    alt=""
    :loading="eager ? 'eager' : 'lazy'"
    decoding="async"
    @error="failed = true"
  />
  <div v-else class="cover-fallback" aria-hidden="true">
    <span>{{ initials || '?' }}</span>
  </div>
</template>
