<script setup lang="ts">
useHead({
  titleTemplate: (title?: string) =>
    title ? `${title} · Speech Library` : 'Speech Library',
})
</script>

<template>
  <NuxtLayout>
    <NuxtPage />
  </NuxtLayout>
</template>
