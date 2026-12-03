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

function onAreaChange(row: ArchivalDocumentShareTarget, value: string) {
  row.org_unit_id = value ? Number(value) : null
  row.doc_series_id = null
  row.doc_subseries_id = null
  row.doc_document_type_id = null
  if (row.org_unit_id != null) {
    void loadCatalog(row.org_unit_id)
  }
}

function onSeriesChange(row: ArchivalDocumentShareTarget, value: string) {
  row.doc_series_id = value ? Number(value) : null
  row.doc_subseries_id = null
  row.doc_document_type_id = null
}

function onSubseriesChange(row: ArchivalDocumentShareTarget, value: string) {
  row.doc_subseries_id = value ? Number(value) : null
  row.doc_document_type_id = null
}

function onTypeChange(row: ArchivalDocumentShareTarget, value: string) {
  row.doc_document_type_id = value ? Number(value) : null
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
        <label class="space-y-1 text-xs">
          <span>Área</span>
          <select
            class="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
            :disabled="disabled"
            :value="row.org_unit_id ?? ''"
            @change="onAreaChange(row, ($event.target as HTMLSelectElement).value)"
          >
            <option value="">
              Seleccione el área
            </option>
            <option v-for="area in areas" :key="area.id" :value="area.id">
              {{ area.name }}
            </option>
          </select>
        </label>
        <label class="space-y-1 text-xs">
          <span>Serie</span>
          <select
            class="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
            :disabled="disabled || row.org_unit_id == null"
            :value="row.doc_series_id ?? ''"
            @change="onSeriesChange(row, ($event.target as HTMLSelectElement).value)"
          >
            <option value="">
              Seleccione la serie
            </option>
            <option v-for="series in seriesOf(row)" :key="series.id" :value="series.id">
              {{ series.code }} — {{ series.name }}
            </option>
          </select>
        </label>
        <label class="space-y-1 text-xs">
          <span>Subserie</span>
          <select
            class="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
            :disabled="disabled || row.doc_series_id == null"
            :value="row.doc_subseries_id ?? ''"
            @change="onSubseriesChange(row, ($event.target as HTMLSelectElement).value)"
          >
            <option value="">
              Seleccione la subserie
            </option>
            <option v-for="subseries in subseriesOf(row)" :key="subseries.id" :value="subseries.id">
              {{ subseries.code }} — {{ subseries.name }}
            </option>
          </select>
        </label>
        <label class="space-y-1 text-xs">
          <span>Tipo documental</span>
          <select
            class="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm"
            :disabled="disabled || row.doc_subseries_id == null"
            :value="row.doc_document_type_id ?? ''"
            @change="onTypeChange(row, ($event.target as HTMLSelectElement).value)"
          >
            <option value="">
              Seleccione el tipo
            </option>
            <option v-for="type in typesOf(row)" :key="type.id" :value="type.id">
              {{ type.code }} — {{ type.name }}
            </option>
          </select>
        </label>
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
