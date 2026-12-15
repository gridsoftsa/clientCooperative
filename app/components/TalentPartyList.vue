<script setup lang="ts">
import type { TalentPartyKind, TalentPartySettings, TalentPartySummary, TalentTrdSeries, TalentTrdSubseries } from '~/types/talent-party'
import { toast } from 'vue-sonner'

const emit = defineEmits<{
  foldersSynced: []
}>()

const props = withDefaults(defineProps<{
  kind: TalentPartyKind
  managePermission?: string
  createPermission?: string
  editPermission?: string
  deactivatePermission?: string
  showRegistry?: boolean
  allowManualCreate?: boolean
}>(), {
  managePermission: 'talento_gestionar',
  createPermission: 'talento_crear',
  editPermission: 'talento_editar',
  deactivatePermission: 'talento_desactivar',
  showRegistry: true,
  allowManualCreate: true,
})

const router = useRouter()
const talentApi = useTalentPartyApi()
const { hasPermission } = usePermissions()

const parties = ref<TalentPartySummary[]>([])
const loading = ref(true)
const search = ref('')
const filterUnitId = ref<number | null>(null)
const areaChoices = ref<Array<{ id: number, name: string, code: string }>>([])
const createOpen = ref(false)
const settingsOpen = ref(false)
const saving = ref(false)
const deactivatingId = ref<number | null>(null)
const deactivateDialogOpen = ref(false)
const pendingDeactivateParty = ref<TalentPartySummary | null>(null)
const settingsSaving = ref(false)
const settingsSyncing = ref(false)
const syncStatus = ref('')
const syncTrack = ref<{
  phase: 'creating' | 'updating'
  done: number
  total: number
  remaining: number
} | null>(null)
let syncRun = 0

const showSyncProgress = computed(() => {
  if (!settingsSyncing.value || syncTrack.value == null) {
    return false
  }

  return syncTrack.value.total > 20 || syncTrack.value.remaining > 20
})

const syncPercent = computed(() => {
  const track = syncTrack.value
  if (track == null || track.total <= 0) {
    return 0
  }

  const percent = (track.done / track.total) * 100

  return track.remaining > 0 ? Math.min(99, percent) : Math.min(100, percent)
})

const syncPercentLabel = computed(() => {
  const percent = syncPercent.value
  if (percent > 0 && percent < 10) {
    return percent.toFixed(1).replace('.', ',')
  }

  return String(Math.round(percent))
})

function formatCount(value: number): string {
  return new Intl.NumberFormat('es-CO').format(value)
}
const displayName = ref('')
const identifier = ref('')
const settingsTrdTableId = ref<number | null>(null)
const savedTrdTableId = ref<number | null>(null)
const savedTrdLabel = ref('')
const savedSubseriesCount = ref(0)
const applyingSettings = ref(false)
const trdOptions = ref<Array<{ value: number, label: string }>>([])
const series = ref<TalentTrdSeries[]>([])
const seriesLoading = ref(false)
const selectedSubseries = ref<number[]>([])
const disabledDocumentTypeIds = ref<number[]>([])
const expandedSubseriesIds = ref<number[]>([])
const subseriesScroller = ref<HTMLElement | null>(null)

const title = computed(() => {
  if (props.kind === 'supplier') {
    return 'Proveedores'
  }
  if (props.kind === 'applicant') {
    return 'Asociados'
  }

  return 'Empleados'
})
const singular = computed(() => {
  if (props.kind === 'supplier') {
    return 'proveedor'
  }
  if (props.kind === 'applicant') {
    return 'asociado'
  }

  return 'empleado'
})
const canManage = computed(() => hasPermission(props.managePermission))
const canCreateParty = computed(() => hasPermission(props.createPermission))
const canEditParty = computed(() => hasPermission(props.editPermission))
const canDeactivateParty = computed(() => hasPermission(props.deactivatePermission))
const canCreate = computed(() => savedTrdTableId.value != null && savedSubseriesCount.value > 0)
const draftSubseriesCount = computed(() => selectedSubseries.value.length)

const isSupplier = computed(() => props.kind === 'supplier')

const searchPlaceholder = computed(() =>
  isSupplier.value
    ? 'Nombre, identificación, correo o celular…'
    : 'Nombre o identificación',
)

const areaFilterOptions = computed(() => [
  { value: 'all', label: 'Todas las áreas' },
  ...areaChoices.value.map(area => ({
    value: String(area.id),
    label: [area.name, area.code].filter(Boolean).join(' · '),
  })),
])

const areaFilterModel = computed({
  get: () => (filterUnitId.value == null ? 'all' : String(filterUnitId.value)),
  set: (value: string | number | null) => {
    filterUnitId.value = value === 'all' || value == null || value === '' ? null : Number(value)
  },
})

const hasActiveFilters = computed(() =>
  search.value.trim() !== '' || filterUnitId.value != null,
)

let searchTimer: ReturnType<typeof setTimeout> | undefined

function apiErrorMessage(error: unknown, fallback: string): string {
  const data = (error as { data?: { message?: string, errors?: Record<string, string[]> } })?.data
  const first = data?.errors ? Object.values(data.errors)[0]?.[0] : undefined

  return first || data?.message || fallback
}

async function loadParties() {
  loading.value = true
  try {
    const response = await talentApi.list(
      props.kind,
      search.value,
      isSupplier.value ? filterUnitId.value : null,
    )
    parties.value = response.data
    if (isSupplier.value && Array.isArray(response.meta?.areas))
      areaChoices.value = response.meta.areas
  }
  catch {
    toast.error(`No se pudo cargar el listado de ${title.value.toLowerCase()}.`)
    parties.value = []
  }
  finally {
    loading.value = false
  }
}

async function loadTrdOptions() {
  try {
    const response = await talentApi.trdOptions()
    trdOptions.value = response.data.map(option => ({
      value: option.id,
      label: option.label,
    }))
  }
  catch {
    toast.error('No se pudieron cargar las TRD.')
  }
}

function settingsSlice(data: TalentPartySettings): {
  configured: TalentPartySettings['employee_trd']
  subseriesIds: number[]
  disabledIds: number[]
} {
  if (props.kind === 'supplier') {
    return {
      configured: data.supplier_trd,
      subseriesIds: data.supplier_doc_subseries_ids,
      disabledIds: data.supplier_disabled_doc_document_type_ids,
    }
  }
  if (props.kind === 'applicant') {
    return {
      configured: data.applicant_trd,
      subseriesIds: data.applicant_doc_subseries_ids,
      disabledIds: data.applicant_disabled_doc_document_type_ids,
    }
  }

  return {
    configured: data.employee_trd,
    subseriesIds: data.employee_doc_subseries_ids,
    disabledIds: data.employee_disabled_doc_document_type_ids,
  }
}

async function applySettings(data: TalentPartySettings) {
  const { configured, subseriesIds, disabledIds } = settingsSlice(data)
  savedTrdTableId.value = configured?.id ?? null
  savedTrdLabel.value = configured?.label ?? ''
  savedSubseriesCount.value = subseriesIds.length
  applyingSettings.value = true
  settingsTrdTableId.value = savedTrdTableId.value
  selectedSubseries.value = [...subseriesIds]
  disabledDocumentTypeIds.value = [...(disabledIds ?? [])]
  await nextTick()
  applyingSettings.value = false
}

async function loadSettings() {
  try {
    const response = await talentApi.settings()
    await applySettings(response.data)
    await loadSeries(savedTrdTableId.value)
  }
  catch {
    toast.error('No se pudo cargar la configuración.')
  }
}

async function saveSettings() {
  if (settingsTrdTableId.value != null && selectedSubseries.value.length === 0) {
    toast.error('Seleccione al menos una subserie.')
    return
  }

  settingsSaving.value = true
  try {
    const response = await talentApi.updateSettings({
      kind: props.kind,
      trd_table_id: settingsTrdTableId.value,
      doc_subseries_ids: settingsTrdTableId.value == null ? [] : selectedSubseries.value,
      disabled_doc_document_type_ids: settingsTrdTableId.value == null
        ? []
        : disabledDocumentTypeIds.value.filter(id => selectedDocumentTypeIds().includes(id)),
    })
    await applySettings(response.data)
    const pending = response.sync?.pending_folders ?? 0
    const created = response.sync?.created_folders ?? 0
    if (pending > 0) {
      void continueFolderSync(response.sync?.next_applicant_id ?? 0, 0, {
        done: created,
        total: created + pending,
      })
      return
    }
    settingsOpen.value = false
    toast.success(response.message || 'Configuración guardada.')
  }
  catch (error: unknown) {
    toast.error(apiErrorMessage(error, 'No se pudo guardar la configuración.'))
  }
  finally {
    settingsSaving.value = false
  }
}

function publishSyncTrack(track: { phase: 'creating' | 'updating', done: number, total: number, remaining: number }): void {
  syncTrack.value = track
  syncStatus.value = track.phase === 'creating'
    ? `Creando carpetas: ${formatCount(track.done)} de ${formatCount(track.total)}. Quedan ${formatCount(track.remaining)}.`
    : `Actualizando carpetas ya creadas. Quedan ${formatCount(track.remaining)}.`

  if (track.total > 20 || track.remaining > 20) {
    return
  }

  toast.loading(syncStatus.value, { id: 'talent-folder-sync' })
}

async function continueFolderSync(startApplicantId = 0, startPartyId = 0, seed?: { done: number, total: number }): Promise<void> {
  if (settingsSyncing.value) {
    return
  }

  const run = ++syncRun
  settingsSyncing.value = true
  let afterApplicantId = startApplicantId
  let afterPartyId = startPartyId
  let createdInRun = seed?.done ?? 0
  let totalTarget = seed?.total ?? 0
  let stopAfterCreate = totalTarget > createdInRun

  if (totalTarget > 20) {
    publishSyncTrack({
      phase: 'creating',
      done: createdInRun,
      total: totalTarget,
      remaining: Math.max(0, totalTarget - createdInRun),
    })
  }

  try {
    while (run === syncRun) {
      const response = await talentApi.syncFolders(props.kind, { afterApplicantId, afterPartyId })
      await applySettings(response.data)
      const stats = response.sync
      const pending = stats?.pending_folders ?? 0
      const realignPending = stats?.realign_pending ?? 0
      createdInRun += stats?.created_folders ?? 0

      if (pending > 0) {
        const nextApplicantId = stats?.next_applicant_id ?? 0
        stopAfterCreate = true
        totalTarget = Math.max(totalTarget, createdInRun + pending)
        publishSyncTrack({
          phase: 'creating',
          done: createdInRun,
          total: totalTarget,
          remaining: pending,
        })
        if ((stats?.created_folders ?? 0) === 0 && nextApplicantId <= afterApplicantId) {
          toast.error('No se pudo crear el siguiente grupo de carpetas. Puede reintentar.', { id: 'talent-folder-sync' })
          break
        }
        afterApplicantId = nextApplicantId
        afterPartyId = 0
        continue
      }

      if (stopAfterCreate) {
        syncStatus.value = createdInRun > 0
          ? `Listo. Se crearon ${formatCount(createdInRun)} carpetas.`
          : ''
        toast.success(response.message || 'Carpetas sincronizadas.', { id: 'talent-folder-sync' })
        break
      }

      if (realignPending > 0) {
        const nextPartyId = stats?.next_party_id ?? 0
        publishSyncTrack({
          phase: 'updating',
          done: 0,
          total: 0,
          remaining: realignPending,
        })
        if (nextPartyId <= afterPartyId) {
          toast.success(response.message || 'Carpetas sincronizadas.', { id: 'talent-folder-sync' })
          break
        }
        afterApplicantId = 0
        afterPartyId = nextPartyId
        continue
      }

      syncStatus.value = createdInRun > 0
        ? `Listo. Se crearon ${formatCount(createdInRun)} carpetas.`
        : ''
      toast.success(response.message || 'Carpetas sincronizadas.', { id: 'talent-folder-sync' })
      break
    }
  }
  catch (error: unknown) {
    toast.error(apiErrorMessage(error, 'No se pudieron sincronizar las carpetas.'), { id: 'talent-folder-sync' })
  }
  finally {
    if (run === syncRun) {
      settingsSyncing.value = false
      syncTrack.value = null
      emit('foldersSynced')
    }
  }
}

defineExpose({
  resumeFolderSync: syncFolders,
})

async function syncFolders() {
  if (settingsSaving.value || settingsSyncing.value) {
    return
  }

  syncStatus.value = 'Sincronizando carpetas…'
  await continueFolderSync()
}

onBeforeUnmount(() => {
  syncRun++
})

function openCreate() {
  if (!canCreate.value) {
    toast.error('Guarde la TRD y las subseries antes de crear una carpeta.')
    return
  }

  if (props.kind === 'supplier') {
    void router.push('/settings/organizational-structure/suppliers/create')
    return
  }

  if (props.kind === 'applicant') {
    return
  }

  displayName.value = ''
  identifier.value = ''
  createOpen.value = true
}

function askDeactivateParty(party: TalentPartySummary): void {
  if (!canDeactivateParty.value || deactivatingId.value != null) {
    return
  }
  pendingDeactivateParty.value = party
  deactivateDialogOpen.value = true
}

async function confirmDeactivateParty(reason: string): Promise<void> {
  const party = pendingDeactivateParty.value
  if (!party || !canDeactivateParty.value || deactivatingId.value != null) {
    return
  }

  deactivatingId.value = party.id
  try {
    const response = await talentApi.deactivate(party.id, reason.trim() === '' ? null : reason.trim())
    toast.success(response.message || 'Proveedor inactivado.')
    deactivateDialogOpen.value = false
    pendingDeactivateParty.value = null
    await loadParties()
  }
  catch (error: unknown) {
    toast.error(apiErrorMessage(error, 'No se pudo inactivar el proveedor.'))
  }
  finally {
    deactivatingId.value = null
  }
}

function partyDocumentLabel(party: TalentPartySummary): string {
  if (!party.identifier) {
    return '—'
  }
  if (party.document_type) {
    return `${party.document_type} ${party.identifier}`
  }

  return party.identifier
}

function isSubseriesSelected(id: number): boolean {
  return selectedSubseries.value.includes(Number(id))
}

function setSubseriesSelected(id: number, checked: boolean) {
  const subseriesId = Number(id)

  if (checked) {
    if (!selectedSubseries.value.includes(subseriesId)) {
      selectedSubseries.value = [...selectedSubseries.value, subseriesId]
    }
    if (!expandedSubseriesIds.value.includes(subseriesId)) {
      expandedSubseriesIds.value = [...expandedSubseriesIds.value, subseriesId]
    }
    return
  }

  selectedSubseries.value = selectedSubseries.value.filter(item => item !== subseriesId)
  const typeIds = new Set(documentTypeIdsForSubseries(subseriesId))
  disabledDocumentTypeIds.value = disabledDocumentTypeIds.value.filter(typeId => !typeIds.has(typeId))
}

function isSubseriesExpanded(id: number): boolean {
  return expandedSubseriesIds.value.includes(Number(id))
}

function toggleSubseriesExpanded(id: number) {
  const subseriesId = Number(id)
  if (isSubseriesExpanded(subseriesId)) {
    expandedSubseriesIds.value = expandedSubseriesIds.value.filter(item => item !== subseriesId)
    return
  }

  expandedSubseriesIds.value = [...expandedSubseriesIds.value, subseriesId]
}

function documentTypeIdsForSubseries(id: number): number[] {
  for (const item of series.value) {
    const subseries = item.subseries.find(row => row.id === id)
    if (subseries) {
      return subseries.document_types.map(type => type.id)
    }
  }

  return []
}

function selectedDocumentTypeIds(): number[] {
  return selectedSubseries.value.flatMap(id => documentTypeIdsForSubseries(id))
}

function isDocumentTypeEnabled(subseriesId: number, typeId: number): boolean {
  return isSubseriesSelected(subseriesId) && !disabledDocumentTypeIds.value.includes(Number(typeId))
}

function setDocumentTypeEnabled(subseriesId: number, typeId: number, checked: boolean) {
  if (!isSubseriesSelected(subseriesId)) {
    return
  }

  const documentTypeId = Number(typeId)
  if (checked) {
    disabledDocumentTypeIds.value = disabledDocumentTypeIds.value.filter(id => id !== documentTypeId)
    return
  }

  if (!disabledDocumentTypeIds.value.includes(documentTypeId)) {
    disabledDocumentTypeIds.value = [...disabledDocumentTypeIds.value, documentTypeId]
  }
}

function documentTypeSummary(subseries: TalentTrdSubseries): string {
  const total = subseries.document_types.length
  const noun = total === 1 ? 'tipo documental' : 'tipos documentales'
  if (!isSubseriesSelected(subseries.id)) {
    return `${total} ${noun}`
  }

  const disabled = subseries.document_types.filter(type => disabledDocumentTypeIds.value.includes(type.id)).length
  if (disabled === 0) {
    return `${total} ${noun}`
  }

  const disabledLabel = disabled === 1 ? '1 deshabilitado' : `${disabled} deshabilitados`

  return `${total} ${noun} · ${disabledLabel}`
}

function expandSubseriesLabel(id: number): string {
  return isSubseriesExpanded(id) ? 'Ocultar tipos documentales' : 'Ver tipos documentales'
}

function subseriesCheckboxId(id: number): string {
  return `talent-subseries-${props.kind}-${id}`
}

function documentTypeCheckboxId(subseriesId: number, typeId: number): string {
  return `talent-doctype-${props.kind}-${subseriesId}-${typeId}`
}

function keepSubseriesScroll(event: FocusEvent): void {
  const scroller = subseriesScroller.value
    ?? (event.currentTarget instanceof HTMLElement ? event.currentTarget : null)
  if (!scroller) {
    return
  }

  const top = scroller.scrollTop
  requestAnimationFrame(() => {
    scroller.scrollTop = top
  })
}

function partyFileHref(party: Pick<TalentPartySummary, 'id' | 'org_unit_id' | 'archival_file_id' | 'applicant_id'>): string | null {
  if (!party.archival_file_id) {
    return null
  }

  if (props.kind === 'supplier') {
    return `/settings/organizational-structure/suppliers/${party.id}/archivo`
  }

  if (props.kind === 'applicant' && party.applicant_id) {
    return `/asociados/${party.applicant_id}/archivo`
  }

  return areaRepositoryFolderHref(party.org_unit_id, party.archival_file_id)
}

function areaRepositoryFolderHref(orgUnitId: number | null | undefined, archivalFileId: number | null | undefined): string | null {
  if (!orgUnitId || !archivalFileId) {
    return null
  }

  return `/expedientes/area?org_unit_id=${orgUnitId}&archival_file_id=${archivalFileId}`
}

async function loadSeries(tableId: number | null) {
  series.value = []
  if (tableId == null) {
    return
  }

  seriesLoading.value = true
  try {
    const response = await talentApi.trdSubseries(tableId)
    series.value = response.data
  }
  catch {
    toast.error('No se pudo cargar la estructura de la TRD.')
  }
  finally {
    seriesLoading.value = false
  }
}

watch(settingsTrdTableId, (tableId, previous) => {
  if (applyingSettings.value || Number(tableId) === Number(previous)) {
    return
  }

  selectedSubseries.value = []
  disabledDocumentTypeIds.value = []
  expandedSubseriesIds.value = []
  void loadSeries(tableId)
})

function clearFilters() {
  search.value = ''
  filterUnitId.value = null
}

watch(search, () => {
  if (searchTimer) {
    clearTimeout(searchTimer)
  }
  searchTimer = setTimeout(() => {
    void loadParties()
  }, 400)
})

watch(filterUnitId, () => {
  void loadParties()
})

async function createParty() {
  if (!displayName.value.trim()) {
    toast.error(`Indique el nombre del ${singular.value}.`)
    return
  }
  if (!canCreate.value) {
    toast.error('Guarde la TRD y las subseries antes de crear una carpeta.')
    return
  }

  saving.value = true
  try {
    const response = await talentApi.create({
      kind: props.kind,
      display_name: displayName.value.trim(),
      identifier: identifier.value.trim() || undefined,
    })
    toast.success(response.message || 'Carpeta creada.')
    createOpen.value = false
    const href = partyFileHref(response.data)
    if (href) {
      await router.push(href)
      return
    }
    await loadParties()
  }
  catch (error: unknown) {
    toast.error(apiErrorMessage(error, 'No se pudo crear la carpeta.'))
  }
  finally {
    saving.value = false
  }
}

onMounted(() => {
  if (props.showRegistry) {
    void loadParties()
  }
  void loadTrdOptions()
  void loadSettings()
})
</script>

<template>
  <div :class="showRegistry ? 'space-y-6' : 'contents'">
    <Teleport to="body">
      <div
        v-if="showSyncProgress && syncTrack"
        class="fixed inset-x-0 bottom-4 z-50 mx-auto w-[min(36rem,calc(100%-2rem))] rounded-xl border bg-background p-4 shadow-lg"
      >
        <div class="flex items-start gap-3">
          <Icon name="i-lucide-loader-2" class="mt-0.5 size-5 shrink-0 animate-spin text-primary" />
          <div class="min-w-0 flex-1 space-y-2">
            <div class="flex items-start justify-between gap-3">
              <div>
                <p class="font-medium">
                  {{ syncTrack.phase === 'creating' ? 'Creando carpetas' : 'Actualizando carpetas' }}
                </p>
                <p class="text-2xl font-semibold tabular-nums tracking-tight">
                  Quedan {{ formatCount(syncTrack.remaining) }}
                </p>
              </div>
              <p v-if="syncTrack.total > 0" class="text-sm font-semibold tabular-nums">
                {{ syncPercentLabel }}%
              </p>
            </div>
            <Progress v-if="syncTrack.total > 0" :model-value="syncPercent" />
            <div v-else class="relative h-2 overflow-hidden rounded-full bg-primary/20">
              <div class="absolute inset-y-0 left-0 w-1/3 animate-pulse rounded-full bg-primary" />
            </div>
            <p v-if="syncTrack.total > 0" class="text-sm text-muted-foreground">
              {{ formatCount(syncTrack.done) }} de {{ formatCount(syncTrack.total) }}. El número baja con cada grupo.
            </p>
            <p class="text-xs text-muted-foreground">
              Sigue en curso. Puede tardar varios minutos; no cierre esta pestaña.
            </p>
          </div>
        </div>
      </div>
    </Teleport>
    <div v-if="showRegistry" class="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 class="text-2xl font-semibold tracking-tight">
          {{ title }}
        </h1>
        <p class="mt-1 max-w-3xl text-sm text-muted-foreground">
          Cada {{ singular }} es una carpeta con la TRD y las subseries de la configuración.
          {{ kind === 'supplier'
            ? 'El alta se hace en una pantalla completa con identificación y datos de contacto.'
            : 'Al crearla solo se indica el nombre y la identificación.' }}
        </p>
      </div>
      <div v-if="canManage || canCreateParty" class="flex flex-wrap gap-2">
        <Button
          v-if="canManage"
          type="button"
          variant="outline"
          @click="settingsOpen = true"
        >
          <Icon name="i-lucide-settings" class="mr-1.5 size-4" />
          Configuración de archivo
        </Button>
        <Button
          v-if="allowManualCreate && canCreateParty"
          type="button"
          :disabled="kind !== 'supplier' && !canCreate"
          @click="openCreate"
        >
          <Icon name="i-lucide-folder-plus" class="mr-1.5 size-4" />
          Crear {{ singular }}
        </Button>
      </div>
    </div>
    <Button
      v-else-if="canManage"
      type="button"
      variant="outline"
      @click="settingsOpen = true"
    >
      <Icon name="i-lucide-settings" class="mr-1.5 size-4" />
      Configuración de archivo
    </Button>

    <Dialog v-model:open="settingsOpen">
      <DialogContent
        class="h-[min(85vh,44rem)] max-h-[85vh] !flex !flex-col gap-0 !overflow-hidden p-0 sm:max-w-3xl"
        @pointer-down-outside="preventArchivalMultiselectDialogDismiss"
        @focus-outside="preventArchivalMultiselectDialogDismiss"
        @interact-outside="preventArchivalMultiselectDialogDismiss"
      >
        <div class="flex h-full min-h-0 flex-1 flex-col">
        <DialogHeader class="shrink-0 space-y-2 px-6 pt-6 pr-12">
          <DialogTitle>
            {{ showRegistry ? `Configuración de ${title.toLowerCase()}` : 'Configuración del archivo en TRD' }}
          </DialogTitle>
          <DialogDescription>
            {{ kind === 'applicant'
              ? 'Si Gestión documental está activo y guarda esta TRD, la carpeta se crea sola al registrar el asociado en el catálogo o en una radicación.'
              : showRegistry
                ? `Si guarda esta TRD, la carpeta se crea sola al registrar un ${singular}.`
                : 'Si guarda esta TRD, la carpeta se crea sola al registrar un funcionario.' }}
          </DialogDescription>
        </DialogHeader>
        <div class="flex shrink-0 flex-col gap-4 px-6 pt-4">
          <div class="flex flex-col gap-2">
            <Label :for="`talent-settings-trd-${kind}`">TRD del área</Label>
            <ArchivalSingleMultiselect
              :id="`talent-settings-trd-${kind}`"
              v-model="settingsTrdTableId"
              :options="trdOptions"
              :disabled="!canManage || settingsSaving || settingsSyncing"
              placeholder="Buscar TRD del área…"
              no-options-text="No hay TRD"
              no-results-text="Sin coincidencias"
              coerce-number
            />
          </div>
          <p class="text-xs leading-relaxed text-muted-foreground">
            {{ savedTrdLabel
              ? `En uso: ${savedTrdLabel}. ${savedSubseriesCount} subserie${savedSubseriesCount === 1 ? '' : 's'} guardada${savedSubseriesCount === 1 ? '' : 's'}.`
              : 'Aún no hay una TRD guardada.' }}
            <span v-if="settingsTrdTableId != null">
              {{ draftSubseriesCount }} seleccionada{{ draftSubseriesCount === 1 ? '' : 's' }} en esta pantalla.
            </span>
          </p>
        </div>

        <div
          ref="subseriesScroller"
          class="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-6 py-4 [overflow-anchor:none]"
          @focusin="keepSubseriesScroll"
        >
          <div
            v-if="seriesLoading"
            class="text-sm text-muted-foreground"
          >
            Cargando subseries...
          </div>
          <div
            v-else-if="settingsTrdTableId != null && series.length === 0"
            class="text-sm text-muted-foreground"
          >
            Esta TRD no tiene series activas en el catálogo del área.
          </div>
          <div
            v-else
            class="space-y-4"
          >
            <div
              v-for="item in series"
              :key="item.id"
              class="space-y-2"
            >
              <p class="text-sm font-medium">
                {{ item.code }} — {{ item.name }}
              </p>
              <div
                v-for="subseries in item.subseries"
                :key="subseries.id"
                class="rounded-md border"
                :class="isSubseriesSelected(subseries.id) ? 'border-primary/40 bg-primary/5' : ''"
              >
                <div class="flex items-start gap-3 px-3 py-2">
                  <span class="mt-0.5 inline-flex shrink-0">
                    <Checkbox
                      :id="subseriesCheckboxId(subseries.id)"
                      bare
                      :disabled="!canManage || settingsSaving || settingsSyncing"
                      :model-value="isSubseriesSelected(subseries.id)"
                      @update:model-value="setSubseriesSelected(subseries.id, $event === true)"
                    />
                  </span>
                  <Label
                    :for="subseriesCheckboxId(subseries.id)"
                    class="min-w-0 flex-1 cursor-pointer font-normal"
                    @mousedown.prevent
                  >
                    <span class="block text-sm font-normal">{{ subseries.code }} — {{ subseries.name }}</span>
                    <span class="block text-xs font-normal text-muted-foreground">
                      {{ documentTypeSummary(subseries) }}
                    </span>
                  </Label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    class="size-8 shrink-0"
                    :disabled="subseries.document_types.length === 0"
                    :aria-label="expandSubseriesLabel(subseries.id)"
                    @click="toggleSubseriesExpanded(subseries.id)"
                  >
                    <Icon
                      :name="isSubseriesExpanded(subseries.id) ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
                      class="size-4"
                    />
                  </Button>
                </div>
                <div
                  v-if="isSubseriesExpanded(subseries.id)"
                  class="space-y-2 border-t px-3 py-2 pl-10"
                >
                  <p
                    v-if="subseries.document_types.length === 0"
                    class="text-xs text-muted-foreground"
                  >
                    Sin tipos documentales activos.
                  </p>
                  <p
                    v-else-if="!isSubseriesSelected(subseries.id)"
                    class="text-xs text-muted-foreground"
                  >
                    Seleccione la subserie para habilitar o deshabilitar tipos.
                  </p>
                  <div
                    v-for="documentType in subseries.document_types"
                    :key="documentType.id"
                    class="flex items-start gap-3"
                  >
                    <span class="mt-0.5 inline-flex shrink-0">
                      <Checkbox
                        :id="documentTypeCheckboxId(subseries.id, documentType.id)"
                        bare
                        :disabled="!canManage || settingsSaving || settingsSyncing || !isSubseriesSelected(subseries.id)"
                        :model-value="isDocumentTypeEnabled(subseries.id, documentType.id)"
                        @update:model-value="setDocumentTypeEnabled(subseries.id, documentType.id, $event === true)"
                      />
                    </span>
                    <Label
                      :for="documentTypeCheckboxId(subseries.id, documentType.id)"
                      class="min-w-0 cursor-pointer font-normal"
                      :class="!isSubseriesSelected(subseries.id) ? 'cursor-not-allowed opacity-60' : ''"
                      @mousedown.prevent
                    >
                      <span class="block text-sm font-normal">{{ documentType.code }} — {{ documentType.name }}</span>
                    </Label>
                  </div>
                </div>
              </div>
              <p
                v-if="item.subseries.length === 0"
                class="text-sm text-muted-foreground"
              >
                Sin subseries activas.
              </p>
            </div>
          </div>
        </div>

        <DialogFooter v-if="canManage" class="mt-auto shrink-0 border-t bg-background px-6 py-4 sm:justify-between">
          <div class="mr-auto max-w-xl space-y-2">
          <div v-if="showSyncProgress && syncTrack" class="space-y-1.5">
            <p class="text-sm font-medium text-foreground">
              {{ syncStatus }}
            </p>
            <Progress v-if="syncTrack.total > 0" :model-value="syncPercent" />
          </div>
          <p v-else-if="syncStatus" class="text-sm font-medium text-foreground">
            {{ syncStatus }}
          </p>
          <p class="text-xs leading-relaxed text-muted-foreground">
            Al guardar o sincronizar se crea el archivo de quienes aún no lo tienen (asociados cargados antes de esta configuración) y se actualiza el nombre si el catálogo cambió. Las carpetas vacías que ya no correspondan se quitan; las que tienen documentos se conservan.             No se mueve el expediente a otra TRD ni se cambia la retención de documentos ya cargados.
          </p>
          </div>
          <div class="flex flex-wrap items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              :disabled="settingsSaving || settingsSyncing"
              @click="syncFolders"
            >
              <Icon
                v-if="settingsSyncing"
                name="i-lucide-loader-2"
                class="mr-1.5 size-4 animate-spin"
              />
              Sincronizar carpetas
            </Button>
            <Button
              type="button"
              :disabled="settingsSaving || settingsSyncing"
              @click="saveSettings"
            >
              <Icon
                v-if="settingsSaving"
                name="i-lucide-loader-2"
                class="mr-1.5 size-4 animate-spin"
              />
              Guardar configuración
            </Button>
          </div>
        </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>

    <Card v-if="showRegistry">
      <CardHeader class="pb-4">
        <div
          v-if="isSupplier"
          class="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3"
        >
          <div class="flex min-w-0 flex-col gap-1.5">
            <Label for="talent-party-search">Buscar</Label>
            <Input
              id="talent-party-search"
              v-model="search"
              class="h-11"
              :placeholder="searchPlaceholder"
              autocomplete="off"
            />
          </div>
          <div class="flex min-w-0 flex-col gap-1.5">
            <Label for="talent-party-area">Área</Label>
            <ArchivalSingleMultiselect
              id="talent-party-area"
              v-model="areaFilterModel"
              :can-clear="false"
              :options="areaFilterOptions"
              placeholder="Todas las áreas"
              no-options-text="No hay áreas"
              no-results-text="Sin coincidencias"
            />
          </div>
          <div class="flex min-w-0 flex-col gap-1.5">
            <Label class="select-none text-transparent" aria-hidden="true">Limpiar</Label>
            <Button
              type="button"
              variant="outline"
              class="h-11 w-full"
              @click="clearFilters"
            >
              Limpiar filtros
            </Button>
          </div>
        </div>
        <div v-else class="max-w-md space-y-2">
          <Label for="talent-party-search">Buscar</Label>
          <Input
            id="talent-party-search"
            v-model="search"
            :placeholder="searchPlaceholder"
          />
        </div>
      </CardHeader>
      <CardContent>
        <p
          v-if="loading"
          class="text-sm text-muted-foreground"
        >
          Cargando...
        </p>
        <p
          v-else-if="parties.length === 0"
          class="text-sm text-muted-foreground"
        >
          {{ isSupplier && hasActiveFilters ? 'Ningún proveedor coincide con los filtros.' : `No hay ${title.toLowerCase()} creados.` }}
        </p>
        <Table v-else>
          <TableHeader>
            <TableRow>
              <TableHead>Nombre</TableHead>
              <TableHead>Identificación</TableHead>
              <TableHead v-if="kind === 'supplier'">Correo</TableHead>
              <TableHead v-if="kind === 'supplier'">Celular</TableHead>
              <TableHead>Área de la TRD</TableHead>
              <TableHead>Subseries</TableHead>
              <TableHead>Archivos</TableHead>
              <TableHead v-if="kind === 'supplier'">Estado</TableHead>
              <TableHead class="text-right">
                Acciones
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow
              v-for="party in parties"
              :key="party.id"
              :class="kind === 'supplier' && party.is_active === false ? 'bg-destructive/5' : undefined"
            >
              <TableCell class="font-medium">
                {{ party.display_name }}
              </TableCell>
              <TableCell>{{ partyDocumentLabel(party) }}</TableCell>
              <TableCell v-if="kind === 'supplier'">
                {{ party.email || '—' }}
              </TableCell>
              <TableCell v-if="kind === 'supplier'">
                {{ party.phone || '—' }}
              </TableCell>
              <TableCell>{{ party.org_unit?.name || '—' }}</TableCell>
              <TableCell>{{ party.subseries_count }}</TableCell>
              <TableCell>{{ party.documents_count }}</TableCell>
              <TableCell v-if="kind === 'supplier'">
                <Badge :variant="party.is_active === false ? 'secondary' : 'default'">
                  {{ party.is_active === false ? 'Inactivo' : 'Activo' }}
                </Badge>
              </TableCell>
              <TableCell class="whitespace-normal text-right">
                <div class="flex flex-wrap justify-end gap-1">
                  <Button
                    v-if="partyFileHref(party)"
                    variant="outline"
                    size="sm"
                    class="h-8 gap-1.5 px-2 text-xs"
                    as-child
                  >
                    <NuxtLink :to="partyFileHref(party) || '/settings/organizational-structure/suppliers'">
                      Ver archivo
                    </NuxtLink>
                  </Button>
                  <Button
                    v-if="kind === 'supplier'"
                    variant="outline"
                    size="sm"
                    class="h-8 gap-1.5 px-2 text-xs"
                    as-child
                  >
                    <NuxtLink :to="`/settings/organizational-structure/suppliers/${party.id}`">
                      Ver
                    </NuxtLink>
                  </Button>
                  <PermissionGate
                    v-if="kind === 'supplier'"
                    :permission="editPermission"
                  >
                    <Button
                      variant="warning"
                      size="sm"
                      class="h-8 gap-1.5 px-2 text-xs"
                      @click="router.push(`/settings/organizational-structure/suppliers/${party.id}/edit`)"
                    >
                      Editar
                    </Button>
                  </PermissionGate>
                  <PermissionGate
                    v-if="kind === 'supplier'"
                    :permission="deactivatePermission"
                  >
                    <Button
                      v-if="party.is_active !== false"
                      type="button"
                      variant="destructive"
                      size="sm"
                      class="h-8 gap-1.5 px-2 text-xs"
                      :disabled="deactivatingId === party.id"
                      @click="askDeactivateParty(party)"
                    >
                      <Icon name="i-lucide-ban" class="size-4 shrink-0" />
                      Desactivar
                    </Button>
                  </PermissionGate>
                </div>
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </CardContent>
    </Card>

    <Dialog v-model:open="createOpen">
      <DialogContent
        class="max-h-[85vh] overflow-y-auto sm:max-w-2xl"
        @pointer-down-outside="preventArchivalMultiselectDialogDismiss"
        @focus-outside="preventArchivalMultiselectDialogDismiss"
        @interact-outside="preventArchivalMultiselectDialogDismiss"
      >
        <DialogHeader>
          <DialogTitle>Crear {{ singular }}</DialogTitle>
          <DialogDescription>
            Se crea la carpeta con la TRD {{ savedTrdLabel || 'configurada' }} y las {{ savedSubseriesCount }} subseries guardadas.
          </DialogDescription>
        </DialogHeader>

        <div class="space-y-4">
          <div class="space-y-2">
            <Label for="talent-party-name">Nombre</Label>
            <Input
              id="talent-party-name"
              v-model="displayName"
              :placeholder="kind === 'supplier' ? 'Razón social' : 'Nombre del empleado'"
            />
          </div>
          <div class="space-y-2">
            <Label for="talent-party-identifier">Identificación</Label>
            <Input
              id="talent-party-identifier"
              v-model="identifier"
              :placeholder="kind === 'supplier' ? 'NIT' : 'Documento'"
            />
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            @click="createOpen = false"
          >
            Cancelar
          </Button>
          <Button
            type="button"
            :disabled="saving"
            @click="createParty"
          >
            <Icon
              v-if="saving"
              name="i-lucide-loader-2"
              class="mr-1.5 size-4 animate-spin"
            />
            Crear carpeta
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <ConfirmWithReasonDialog
      v-model:open="deactivateDialogOpen"
      title="Desactivar proveedor"
      :description="`¿Está seguro de desactivar el proveedor ${pendingDeactivateParty?.display_name ?? ''}?`"
      reason-label="Motivo"
      reason-placeholder="Puede indicar por qué se desactiva"
      confirm-text="Desactivar"
      cancel-text="Cancelar"
      :min-length="0"
      :loading="deactivatingId != null"
      @confirm="confirmDeactivateParty"
    />
  </div>
</template>
