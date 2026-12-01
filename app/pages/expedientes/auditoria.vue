<script setup lang="ts">
definePageMeta({
  layout: 'default',
  middleware: 'permission',
  permissions: 'expedientes_ver',
})

await navigateTo('/gestion-documental/auditoria?area=expedientes', { replace: true })
</script>

<template>
  <div />
</template>
