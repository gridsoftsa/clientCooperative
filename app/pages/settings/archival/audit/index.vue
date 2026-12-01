<script setup lang="ts">
definePageMeta({
  layout: 'default',
  middleware: 'permission',
  permissions: ['trd_auditoria_ver', 'auditoria_ver'],
})

await navigateTo('/gestion-documental/auditoria?area=trd', { replace: true })
</script>

<template>
  <div />
</template>
