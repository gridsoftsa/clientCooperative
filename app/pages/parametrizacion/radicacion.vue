<script setup lang="ts">
import { sectorsForParametrizacionRadicacion } from '~/constants/credits-financial-templates'

definePageMeta({
  layout: 'default',
  middleware: 'permission',
  permissions: 'radicacion_catalogos_ver',
  key: route => route.path,
})

const { canConfigureApplicantTrd } = usePermissions()

const sectors = computed(() => {
  const groups = sectorsForParametrizacionRadicacion()
  if (canConfigureApplicantTrd()) {
    return groups
  }

  return groups.map(group => ({
    ...group,
    templates: group.templates.filter(template => template.value !== 'credit-decision-documents'),
  }))
})
</script>

<template>
  <ParametrizacionTemplateParametrizacionPlanoView
    :sectors="sectors"
    page-title="Radicación (catálogos del formulario)"
    page-description="Catálogos del formulario: solicitante (género, documento, vivienda, actividad, estado civil, ocupación, cargo, documentos auxiliares, asegurabilidad en revisión documental, documentos FNG cuando la solicitud tiene garantía FNG, estado de asegurabilidad cuando aplica), destino del crédito, aprobadores (niveles parametrizables), excepciones (motivos cuando la operación es excepción — director de crédito) y Análisis y Score (bancos, ING)."
    breadcrumb-label="Radicación"
    :show-categories-tab="false"
    nav-placement="top"
    :sister-link="{ to: '/parametrizacion/plantillas', label: 'Plantillas' }"
    back-to="/parametrizacion/plantillas"
  />
</template>
