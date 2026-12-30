<script setup lang="ts">
import { toast } from 'vue-sonner'
import type { DocDocumentTypeRow, DocSeriesRow, DocSubseriesRow } from '~/types/archival-catalog'
import { messageFromFetchError } from '~/utils/http-error-message'

definePageMeta({
  layout: 'default',
  middleware: 'permission',
  permissions: ['trd_tablas_editar', 'trd_tablas_ver', 'trd_catalogo_ver'],
})

interface CatalogSelectOption {
  value: number
  label: string
  title: string
  subtitle: string
}

const router = useRouter()
const route = useRoute()
const { $api } = useNuxtApp()
const api = useArchivalLifecycleApi()
const catalogApi = useArchivalCatalogApi()

const saving = ref(false)
const deleting = ref(false)
const loadingPage = ref(true)
const confirmDelete = ref(false)
const savedSetting = ref<Awaited<ReturnType<typeof api.fetchTransferActTrdSettings>>[number] | null>(null)
const loadingSeries = ref(false)
const loadingSubseries = ref(false)
const loadingTypes = ref(false)
const restoring = ref(false)

const orgUnitId = ref<number | null>(null)
const seriesId = ref<number | null>(null)
const subseriesId = ref<number | null>(null)
const typeId = ref<number | null>(null)

const units = ref<Array<{ id: number, name: string, code: string }>>([])
const series = ref<DocSeriesRow[]>([])
const subseries = ref<DocSubseriesRow[]>([])
const types = ref<DocDocumentTypeRow[]>([])

function catalogOption(id: number, code: string, name: string): CatalogSelectOption {
  const safeCode = code.trim()
  const safeName = name.trim()

  return {
    value: id,
    label: `${safeCode} — ${safeName}`,
    title: safeName,
    subtitle: safeCode,
  }
}

const unitOptions = computed(() =>
  units.value.map(unit => catalogOption(unit.id, unit.code, unit.name)),
)

const seriesOptions = computed(() =>
  series.value.map(row => catalogOption(row.id, row.code, row.name)),
)

const subseriesOptions = computed(() =>
  subseries.value.map(row => catalogOption(row.id, row.code, row.name)),
)

const typeOptions = computed(() =>
  types.value.map(row => catalogOption(row.id, row.code, row.name)),
)

const selectedUnit = computed(() => units.value.find(unit => unit.id === orgUnitId.value) ?? null)
const selectedSeries = computed(() => series.value.find(row => row.id === seriesId.value) ?? null)
const selectedSubseries = computed(() => subseries.value.find(row => row.id === subseriesId.value) ?? null)
const selectedType = computed(() => types.value.find(row => row.id === typeId.value) ?? null)

const classificationComplete = computed(() =>
  orgUnitId.value != null
  && seriesId.value != null
  && subseriesId.value != null
  && typeId.value != null,
)

const canEdit = computed(() => !saving.value && !deleting.value && !loadingPage.value)

const returnTo = computed(() => {
  const value = route.query.returnTo
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') ? value : null
})

const backTo = computed(() => returnTo.value ?? '/settings/archival/transfers')
const backLabel = computed(() => returnTo.value ? 'Volver al expediente' : 'Actas')

function classificationLabel(row: {
  doc_series?: { code: string, name: string } | null
  doc_subseries?: { code: string, name: string } | null
  doc_document_type?: { code: string, name: string } | null
}): string {
  const pieces = [row.doc_series, row.doc_subseries, row.doc_document_type]
    .filter((item): item is { code: string, name: string } => item != null)
    .map(item => `${item.code} ${item.name}`)

  return pieces.join(' / ')
}

async function loadSavedSetting() {
  const rows = await api.fetchTransferActTrdSettings()
  savedSetting.value = rows[0] ?? null
}

async function loadUnits() {
  try {
    const res = await $api<{ data: Array<{ id: number, name: string, code: string, is_document_producer?: boolean }> }>(
      '/organizational-structure/org-units',
      { query: { per_page: 200, is_active: true } },
    )
    units.value = (res.data ?? [])
      .filter(unit => unit.is_document_producer !== false)
      .map(unit => ({ id: unit.id, name: unit.name, code: unit.code }))
  }
  catch {
    units.value = await api.fetchTransferAllowedOrgUnits()
  }

  if (units.value.length === 1 && orgUnitId.value == null) {
    orgUnitId.value = units.value[0].id
  }
}

async function restoreSetting() {
  const row = savedSetting.value
  if (!row) {
    return
  }

  restoring.value = true
  try {
    orgUnitId.value = row.org_unit_id
    seriesId.value = row.doc_series_id
    loadingSubseries.value = true
    subseries.value = await catalogApi.fetchSubseries(row.doc_series_id)
    subseriesId.value = row.doc_subseries_id
    loadingTypes.value = true
    types.value = await catalogApi.fetchDocumentTypes(row.doc_subseries_id)
    typeId.value = row.doc_document_type_id
  }
  finally {
    loadingSubseries.value = false
    loadingTypes.value = false
    restoring.value = false
  }
}

async function loadSeriesList() {
  restoring.value = true
  series.value = []
  subseries.value = []
  types.value = []
  seriesId.value = null
  subseriesId.value = null
  typeId.value = null
  restoring.value = false

  if (orgUnitId.value == null) {
    return
  }

  loadingSeries.value = true
  try {
    series.value = await catalogApi.fetchSeries(200, orgUnitId.value)
    if (savedSetting.value?.org_unit_id === orgUnitId.value) {
      await restoreSetting()
    }
  }
  finally {
    loadingSeries.value = false
  }
}

async function save() {
  if (!classificationComplete.value || seriesId.value == null || subseriesId.value == null || typeId.value == null) {
    toast.error('Complete área del catálogo, serie, subserie y tipo documental')
    return
  }

  saving.value = true
  try {
    const res = await api.saveTransferActTrdSetting({
      doc_series_id: seriesId.value,
      doc_subseries_id: subseriesId.value,
      doc_document_type_id: typeId.value,
    })
    toast.success(res.message ?? 'Configuración guardada')
    await loadSavedSetting()
    if (returnTo.value) {
      await router.push(returnTo.value)
    }
  }
  catch (error: unknown) {
    toast.error(messageFromFetchError(error, 'No se pudo guardar'))
  }
  finally {
    saving.value = false
  }
}

watch(orgUnitId, (next, prev) => {
  if (next === prev || restoring.value) {
    return
  }
  void loadSeriesList()
})

watch(seriesId, async (next, prev) => {
  if (restoring.value || next === prev) {
    return
  }

  subseries.value = []
  types.value = []
  subseriesId.value = null
  typeId.value = null
  if (next == null) {
    return
  }

  loadingSubseries.value = true
  try {
    subseries.value = await catalogApi.fetchSubseries(next)
  }
  finally {
    loadingSubseries.value = false
  }
})

watch(subseriesId, async (next, prev) => {
  if (restoring.value || next === prev) {
    return
  }

  types.value = []
  typeId.value = null
  if (next == null) {
    return
  }

  loadingTypes.value = true
  try {
    types.value = await catalogApi.fetchDocumentTypes(next)
  }
  finally {
    loadingTypes.value = false
  }
})

async function confirmDeleteSetting() {
  deleting.value = true
  try {
    const res = await api.deleteTransferActTrdSetting()
    toast.success(res.message ?? 'Ubicación eliminada')
    confirmDelete.value = false
    savedSetting.value = null
    orgUnitId.value = null
    seriesId.value = null
    subseriesId.value = null
    typeId.value = null
    series.value = []
    subseries.value = []
    types.value = []
  }
  catch (error: unknown) {
    toast.error(messageFromFetchError(error, 'No se pudo eliminar la ubicación'))
  }
  finally {
    deleting.value = false
  }
}

onMounted(async () => {
  loadingPage.value = true
  try {
    await Promise.all([loadUnits(), loadSavedSetting()])
    if (savedSetting.value) {
      await restoreSetting()
      if (orgUnitId.value != null) {
        loadingSeries.value = true
        try {
          series.value = await catalogApi.fetchSeries(200, orgUnitId.value)
        }
        finally {
          loadingSeries.value = false
        }
      }
    }
  }
  catch (error: unknown) {
    toast.error(messageFromFetchError(error, 'No se pudo cargar la configuración'))
  }
  finally {
    loadingPage.value = false
  }
})
</script>

<template>
  <SettingsLayout wide hide-intro>
    <div class="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <div class="space-y-2">
        <PageBackButton :to="backTo">
          {{ backLabel }}
        </PageBackButton>
        <h2 class="text-2xl font-bold tracking-tight">
          Ubicación TRD del acta
        </h2>
        <p class="max-w-3xl text-sm leading-relaxed text-muted-foreground">
          Hay una sola ubicación para todas las actas de transferencia, de cualquier área. El PDF se radica ahí y no se publica en biblioteca.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle class="text-base">
            Ubicación vigente
          </CardTitle>
          <CardDescription>
            Esta clasificación aplica a todas las transferencias.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div v-if="loadingPage" class="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Icon name="i-lucide-loader-2" class="h-4 w-4 animate-spin" />
            Cargando ubicación…
          </div>
          <p v-else-if="savedSetting == null" class="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
            Todavía no hay una ubicación. Elija serie, subserie y tipo documental y guarde.
          </p>
          <div v-else class="flex flex-wrap items-start justify-between gap-3 rounded-lg border px-4 py-3">
            <div class="space-y-1">
              <p class="font-medium">
                {{ savedSetting.org_unit?.name ?? 'Catálogo TRD' }}
              </p>
              <p class="text-sm leading-relaxed text-muted-foreground">
                {{ classificationLabel(savedSetting) }}
              </p>
            </div>
            <PermissionGate permission="trd_tablas_editar">
              <Button
                variant="destructive"
                size="sm"
                class="h-8"
                :disabled="deleting"
                @click="confirmDelete = true"
              >
                Eliminar
              </Button>
            </PermissionGate>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader class="pb-2">
          <CardTitle class="text-base">
            Clasificación única
          </CardTitle>
          <CardDescription>
            El área solo sirve para ubicar la serie en el catálogo. El orden es área → serie → subserie → tipo documental.
          </CardDescription>
        </CardHeader>
        <CardContent class="space-y-5">
          <div v-if="loadingPage" class="flex items-center gap-2 py-8 text-sm text-muted-foreground">
            <Icon name="i-lucide-loader-2" class="h-4 w-4 animate-spin" />
            Cargando catálogo…
          </div>

          <template v-else>
            <div class="space-y-2">
              <Label for="transfer-act-org-unit">Área del catálogo *</Label>
              <ArchivalSingleMultiselect
                id="transfer-act-org-unit"
                :key="`unit-${unitOptions.length}`"
                v-model="orgUnitId"
                coerce-number
                :options="unitOptions"
                :disabled="!canEdit || units.length === 0"
                placeholder="Buscar y seleccionar el área del catálogo…"
                no-options-text="No hay áreas productoras"
                no-results-text="Sin coincidencias"
              >
                <template #option="{ option }">
                  <div class="archival-ms-option">
                    <span class="archival-ms-option-title">{{ option.title }}</span>
                    <span v-if="option.subtitle" class="archival-ms-option-subtitle">{{ option.subtitle }}</span>
                  </div>
                </template>
              </ArchivalSingleMultiselect>
              <p class="text-xs text-muted-foreground">
                Elija el área dueña de la serie. Esa ubicación queda para todas las transferencias.
              </p>
            </div>

            <div class="space-y-2">
              <Label for="transfer-act-series">Serie *</Label>
              <ArchivalSingleMultiselect
                id="transfer-act-series"
                :key="`series-${orgUnitId ?? 'none'}-${seriesOptions.length}`"
                v-model="seriesId"
                coerce-number
                :options="seriesOptions"
                :disabled="!canEdit || orgUnitId == null || loadingSeries"
                :placeholder="orgUnitId == null ? 'Seleccione primero el área del catálogo' : loadingSeries ? 'Cargando series…' : 'Buscar y seleccionar serie…'"
                no-options-text="El área no tiene series activas"
                no-results-text="Sin coincidencias"
              >
                <template #option="{ option }">
                  <div class="archival-ms-option">
                    <span class="archival-ms-option-title">{{ option.title }}</span>
                    <span v-if="option.subtitle" class="archival-ms-option-subtitle">{{ option.subtitle }}</span>
                  </div>
                </template>
              </ArchivalSingleMultiselect>
              <p class="text-xs text-muted-foreground">
                Series del catálogo TRD de {{ selectedUnit?.name ?? 'el área seleccionada' }}.
              </p>
            </div>

            <div class="space-y-2">
              <Label for="transfer-act-subseries">Subserie *</Label>
              <ArchivalSingleMultiselect
                id="transfer-act-subseries"
                :key="`sub-${seriesId ?? 'none'}-${subseriesOptions.length}`"
                v-model="subseriesId"
                coerce-number
                :options="subseriesOptions"
                :disabled="!canEdit || seriesId == null || loadingSubseries"
                :placeholder="seriesId == null ? 'Seleccione primero la serie' : loadingSubseries ? 'Cargando subseries…' : 'Buscar y seleccionar subserie…'"
                no-options-text="La serie no tiene subseries activas"
                no-results-text="Sin coincidencias"
              >
                <template #option="{ option }">
                  <div class="archival-ms-option">
                    <span class="archival-ms-option-title">{{ option.title }}</span>
                    <span v-if="option.subtitle" class="archival-ms-option-subtitle">{{ option.subtitle }}</span>
                  </div>
                </template>
              </ArchivalSingleMultiselect>
            </div>

            <div class="space-y-2">
              <Label for="transfer-act-type">Tipo documental *</Label>
              <ArchivalSingleMultiselect
                id="transfer-act-type"
                :key="`type-${subseriesId ?? 'none'}-${typeOptions.length}`"
                v-model="typeId"
                coerce-number
                :options="typeOptions"
                :disabled="!canEdit || subseriesId == null || loadingTypes"
                :placeholder="subseriesId == null ? 'Seleccione primero la subserie' : loadingTypes ? 'Cargando tipos…' : 'Buscar y seleccionar tipo documental…'"
                no-options-text="La subserie no tiene tipos documentales activos"
                no-results-text="Sin coincidencias"
              >
                <template #option="{ option }">
                  <div class="archival-ms-option">
                    <span class="archival-ms-option-title">{{ option.title }}</span>
                    <span v-if="option.subtitle" class="archival-ms-option-subtitle">{{ option.subtitle }}</span>
                  </div>
                </template>
              </ArchivalSingleMultiselect>
            </div>

            <div
              v-if="classificationComplete"
              class="rounded-lg border bg-muted/40 px-3 py-2.5 text-sm"
            >
              <p class="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                El PDF de todas las actas se radicará en
              </p>
              <p class="mt-1 leading-relaxed">
                <span class="font-medium">{{ selectedUnit?.name }}</span>
                <span class="text-muted-foreground"> · </span>
                {{ selectedSeries?.code }} {{ selectedSeries?.name }}
                <span class="text-muted-foreground"> / </span>
                {{ selectedSubseries?.code }} {{ selectedSubseries?.name }}
                <span class="text-muted-foreground"> / </span>
                {{ selectedType?.code }} {{ selectedType?.name }}
              </p>
            </div>

            <PermissionGate permission="trd_tablas_editar">
              <Button :disabled="saving || !classificationComplete" @click="save">
                <Icon v-if="saving" name="i-lucide-loader-2" class="mr-2 h-4 w-4 animate-spin" />
                Guardar ubicación única
              </Button>
            </PermissionGate>
          </template>
        </CardContent>
      </Card>
    </div>

    <AlertDialog :open="confirmDelete" @update:open="(open) => { if (!open) confirmDelete = false }">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Eliminar ubicación TRD</AlertDialogTitle>
          <AlertDialogDescription>
            Se quitará la ubicación única de las actas. Las actas ya creadas conservan su clasificación. Las nuevas transferencias pedirán configurar de nuevo serie, subserie y tipo documental.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel :disabled="deleting">
            Cancelar
          </AlertDialogCancel>
          <AlertDialogAction :disabled="deleting" @click.prevent="confirmDeleteSetting">
            {{ deleting ? 'Eliminando…' : 'Eliminar' }}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </SettingsLayout>
</template>

<style scoped>
.archival-single-multiselect :deep(.multiselect-single-label-text) {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
