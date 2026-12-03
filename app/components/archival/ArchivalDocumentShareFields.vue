<script setup lang="ts">
import type { CatalogTreeSeries } from '~/types/archival-trd'
import {
  emptyTrdShareTarget,
  rememberTrdShares,
  type ArchivalDocumentShareTarget,
} from '~/utils/trd-document-shares'

const props = defineProps<{
  excludeDocumentTypeId?: number | null
  trackFile?: File | null
  disabled?: boolean
  forceEnabled?: boolean
}>()

const enabled = ref(false)
const shares = ref<ArchivalDocumentShareTarget[]>([emptyTrdShareTarget()])
const areas = ref<Array<{ id: number, name: string, code?: string | null }>>([])
const catalogs = ref<Record<number, CatalogTreeSeries[]>>({})
const loadingAreas = ref(false)

const trdApi = useTrdApi()
const { $api } = useNuxtApp()

watch([enabled, shares, () => props.trackFile], () => {
  if (props.trackFile) {
    rememberTrdShares(props.trackFile, enabled.value ? shares.value : [])
  }
}, { deep: true })

watch(() => props.forceEnabled, (value) => {
  if (value) {
    enabled.value = true
  }
}, { immediate: true })

watch(enabled, (isEnabled) => {
  if (isEnabled && areas.value.length === 0) {
    void loadAreas()
  }
  if (isEnabled && shares.value.length === 0) {
    shares.value = [emptyTrdShareTarget()]
  }
})

async function loadAreas() {
  loadingAreas.value = true
  try {
    const response = await $api<{ data: Array<{ id: number, name: string, code?: string | null }> }>(
      '/archival-files/document-shortcuts/areas',
    )
    areas.value = response.data ?? []
  }
  catch {
    areas.value = []
  }
  finally {
    loadingAreas.value = false
  }
}

async function loadCatalog(orgUnitId: number) {
  if (catalogs.value[orgUnitId]) {
    return
  }

  catalogs.value = {
    ...catalogs.value,
    [orgUnitId]: await trdApi.fetchCatalogTree(orgUnitId),
  }
}

const areaOptions = computed(() => areas.value.map(area => ({
  value: area.id,
  label: area.code ? `${area.code} — ${area.name}` : area.name,
})))

function catalogId(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === '') {
    return null
  }

  const numeric = Number(value)

  return Number.isFinite(numeric) ? numeric : null
}

function seriesOf(row: ArchivalDocumentShareTarget): CatalogTreeSeries[] {
  if (row.org_unit_id == null) {
    return []
  }

  return catalogs.value[row.org_unit_id] ?? []
}

function subseriesOf(row: ArchivalDocumentShareTarget) {
  return seriesOf(row).find(series => series.id === row.doc_series_id)?.subseries ?? []
}

function typesOf(row: ArchivalDocumentShareTarget) {
  const types = subseriesOf(row).find(subseries => subseries.id === row.doc_subseries_id)?.document_types ?? []

  if (props.excludeDocumentTypeId == null) {
    return types
  }

  return types.filter(type => type.id !== props.excludeDocumentTypeId)
}

function seriesOptions(row: ArchivalDocumentShareTarget) {
  return seriesOf(row).map(series => ({
    value: series.id,
    label: `${series.code} — ${series.name}`,
  }))
}

function subseriesOptions(row: ArchivalDocumentShareTarget) {
  return subseriesOf(row).map(subseries => ({
    value: subseries.id,
    label: `${subseries.code} — ${subseries.name}`,
  }))
}

function typeOptions(row: ArchivalDocumentShareTarget) {
  return typesOf(row).map(type => ({
    value: type.id,
    label: `${type.code} — ${type.name}`,
  }))
}

function onAreaChange(row: ArchivalDocumentShareTarget, value: string | number | null | undefined) {
  row.org_unit_id = catalogId(value)
  row.doc_series_id = null
  row.doc_subseries_id = null
  row.doc_document_type_id = null
  if (row.org_unit_id != null) {
    void loadCatalog(row.org_unit_id)
  }
}

function onSeriesChange(row: ArchivalDocumentShareTarget, value: string | number | null | undefined) {
  row.doc_series_id = catalogId(value)
  row.doc_subseries_id = null
  row.doc_document_type_id = null
}

function onSubseriesChange(row: ArchivalDocumentShareTarget, value: string | number | null | undefined) {
  row.doc_subseries_id = catalogId(value)
  row.doc_document_type_id = null
}

function onTypeChange(row: ArchivalDocumentShareTarget, value: string | number | null | undefined) {
  row.doc_document_type_id = catalogId(value)
}

function addRow() {
  shares.value.push(emptyTrdShareTarget())
}

function removeRow(index: number) {
  shares.value.splice(index, 1)
  if (shares.value.length === 0) {
    shares.value.push(emptyTrdShareTarget())
  }
}

defineExpose({
  enabled,
  shares,
})
</script>

<template>
  <div class="space-y-3 rounded-md border border-dashed p-3">
    <Checkbox v-model="enabled" :disabled="disabled">
      Compartir con otras áreas
    </Checkbox>
    <p class="text-xs text-muted-foreground">
      El archivo queda una sola vez. En cada área marcada se crea un acceso directo en la serie, subserie y tipo documental que elija.
    </p>

    <div v-if="enabled" class="space-y-3">
      <p v-if="loadingAreas" class="text-xs text-muted-foreground">
        Cargando áreas…
      </p>
      <div
        v-for="(row, index) in shares"
        :key="index"
        class="grid gap-2 md:grid-cols-2"
      >
        <div class="min-w-0 space-y-1">
          <Label>Área</Label>
          <ArchivalSingleMultiselect
            :model-value="row.org_unit_id"
            coerce-number
            :options="areaOptions"
            placeholder="Seleccione el área"
            :disabled="disabled"
            @update:model-value="onAreaChange(row, $event)"
          />
        </div>
        <div class="min-w-0 space-y-1">
          <Label>Serie</Label>
          <ArchivalSingleMultiselect
            :model-value="row.doc_series_id"
            coerce-number
            :options="seriesOptions(row)"
            placeholder="Seleccione la serie"
            :disabled="disabled || row.org_unit_id == null"
            @update:model-value="onSeriesChange(row, $event)"
          />
        </div>
        <div class="min-w-0 space-y-1">
          <Label>Subserie</Label>
          <ArchivalSingleMultiselect
            :model-value="row.doc_subseries_id"
            coerce-number
            :options="subseriesOptions(row)"
            placeholder="Seleccione la subserie"
            :disabled="disabled || row.doc_series_id == null"
            @update:model-value="onSubseriesChange(row, $event)"
          />
        </div>
        <div class="min-w-0 space-y-1">
          <Label>Tipo documental</Label>
          <ArchivalSingleMultiselect
            :model-value="row.doc_document_type_id"
            coerce-number
            :options="typeOptions(row)"
            placeholder="Seleccione el tipo"
            :disabled="disabled || row.doc_subseries_id == null"
            @update:model-value="onTypeChange(row, $event)"
          />
        </div>
        <div class="md:col-span-2 flex justify-end">
          <Button type="button" variant="ghost" size="sm" :disabled="disabled" @click="removeRow(index)">
            Quitar área
          </Button>
        </div>
      </div>
      <Button type="button" variant="outline" size="sm" :disabled="disabled" @click="addRow">
        Compartir con otra área
      </Button>
    </div>
  </div>
</template>
