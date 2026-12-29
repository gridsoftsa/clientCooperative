<script setup lang="ts">
import { toast } from 'vue-sonner'
import { ARCHIVAL_TRANSFER_KIND_OPTIONS } from '~/constants/archival-lifecycle'
import { archivalMultiselectWarningClass } from '~/utils/archival-form-validation'
import { formatIsoDateForDisplay } from '~/utils/dateInputValue'
import { messageFromFetchError } from '~/utils/http-error-message'

definePageMeta({
  layout: 'default',
  middleware: 'permission',
  permissions: 'trd_transferencias_ejecutar',
})

const router = useRouter()
const route = useRoute()
const api = useArchivalLifecycleApi()

const editingActId = computed(() => {
  const raw = route.query.id
  const value = Array.isArray(raw) ? raw[0] : raw
  const parsed = Number(value)

  return Number.isFinite(parsed) && parsed > 0 ? parsed : null
})

const hydratingEdit = ref(false)
const saving = ref(false)
const submitAttempted = ref(false)
const loadingEligible = ref(false)
const orgUnitId = ref<number | null>(null)
const units = ref<Array<{ id: number, name: string, code: string, assigned?: boolean }>>([])
const eligibleFiles = ref<Awaited<ReturnType<typeof api.fetchTransferEligibleFiles>>>([])
const selectedFileIds = ref<number[]>([])
const trdLabel = ref<string | null>(null)
const missingTrd = ref(false)

const trdFilingPath = computed(() => {
  const query = new URLSearchParams()
  if (orgUnitId.value != null) {
    query.set('org_unit_id', String(orgUnitId.value))
  }
  query.set('returnTo', route.fullPath)

  return `/settings/archival/transfers/trd-filing?${query.toString()}`
})

const form = ref({
  act_code: `ATP-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}`,
  transfer_kind: 'primary',
  act_date: new Date().toISOString().slice(0, 10),
  description: '',
})

const unitOptions = computed(() =>
  units.value.map(unit => ({
    value: unit.id,
    label: unit.code ? `${unit.code} — ${unit.name}` : unit.name,
    title: unit.name,
    subtitle: unit.code,
  })),
)

function defaultOrgUnitId(): number | null {
  const mine = units.value.filter(unit => unit.assigned)
  if (mine.length === 1) {
    return mine[0].id
  }

  if (units.value.length === 1) {
    return units.value[0].id
  }

  return null
}

function queryString(name: string): string | null {
  const raw = route.query[name]
  const value = Array.isArray(raw) ? raw[0] : raw
  if (value == null || value === '') {
    return null
  }

  return String(value).trim() || null
}

function applyCreateQueryDefaults() {
  const kind = queryString('transfer_kind')
  if (kind === 'primary' || kind === 'secondary') {
    form.value.transfer_kind = kind
  }

  const rawUnit = Number(queryString('org_unit_id'))
  if (Number.isFinite(rawUnit) && units.value.some(unit => unit.id === rawUnit)) {
    orgUnitId.value = rawUnit
    return
  }

  orgUnitId.value = defaultOrgUnitId()
}

async function loadUnits() {
  units.value = await api.fetchTransferAllowedOrgUnits()
  if (editingActId.value != null) {
    return
  }

  applyCreateQueryDefaults()
}

async function loadTrdSetting() {
  trdLabel.value = null
  missingTrd.value = false
  if (orgUnitId.value == null) {
    return
  }

  const rows = await api.fetchTransferActTrdSettings(orgUnitId.value)
  const row = rows[0]
  if (!row) {
    missingTrd.value = true
    return
  }

  trdLabel.value = [
    row.doc_series ? `${row.doc_series.code} ${row.doc_series.name}` : null,
    row.doc_subseries ? `${row.doc_subseries.code} ${row.doc_subseries.name}` : null,
    row.doc_document_type ? `${row.doc_document_type.code} ${row.doc_document_type.name}` : null,
  ].filter(Boolean).join(' / ')
}

async function loadEligible(preserveSelection = false) {
  if (!preserveSelection) {
    selectedFileIds.value = []
  }
  eligibleFiles.value = []
  if (orgUnitId.value == null) {
    return
  }

  loadingEligible.value = true
  try {
    eligibleFiles.value = await api.fetchTransferEligibleFiles(
      form.value.transfer_kind,
      orgUnitId.value,
    )
  }
  finally {
    loadingEligible.value = false
  }
}

function mergeFilesIntoEligible(files: Array<{
  id: number
  file_number: string
  title: string
  documents?: Array<{
    id: number
    title: string
    requires_selection?: boolean
    final_disposition?: string | null
    selection_decision?: string | null
    doc_document_type_name?: string | null
    final_disposition_label?: string | null
    inherited_from_label?: string | null
  }>
}>) {
  const byId = new Map(eligibleFiles.value.map(file => [Number(file.id), file]))
  for (const file of files) {
    byId.set(Number(file.id), {
      id: file.id,
      file_number: file.file_number,
      title: file.title,
      documents: file.documents ?? byId.get(Number(file.id))?.documents,
    })
  }
  eligibleFiles.value = [...byId.values()]
}

async function hydrateDraft() {
  if (editingActId.value == null) {
    return
  }

  hydratingEdit.value = true
  try {
    const act = await api.fetchTransferAct(editingActId.value)
    if (act.status !== 'draft') {
      toast.error('Solo se pueden editar actas en borrador.')
      await router.replace(`/settings/archival/transfers/${act.id}`)
      return
    }

    form.value = {
      act_code: act.act_code,
      transfer_kind: act.transfer_kind,
      act_date: act.act_date.slice(0, 10),
      description: act.description ?? '',
    }
    orgUnitId.value = act.org_unit_id != null ? Number(act.org_unit_id) : null
    await loadTrdSetting()
    await loadEligible(true)
    mergeFilesIntoEligible(act.files ?? [])
    selectedFileIds.value = (act.files ?? []).map(file => Number(file.id))
  }
  catch (error: unknown) {
    toast.error(messageFromFetchError(error, 'No se pudo cargar el borrador'))
    await router.replace('/settings/archival/transfers')
  }
  finally {
    hydratingEdit.value = false
  }
}

function isEligibleFileSelected(id: number): boolean {
  const currentId = Number(id)

  return selectedFileIds.value.some(fileId => Number(fileId) === currentId)
}

function onFileCheckboxChange(id: number, checked: boolean) {
  const currentId = Number(id)

  if (checked) {
    if (!isEligibleFileSelected(currentId)) {
      selectedFileIds.value = [...selectedFileIds.value, currentId]
    }
    return
  }

  selectedFileIds.value = selectedFileIds.value.filter(fileId => Number(fileId) !== currentId)
}

const {
  pageItems: pagedEligibleFiles,
  pageCount: eligiblePageCount,
  rangeLabel: eligibleRangeLabel,
  goToPreviousPage: goToPreviousEligiblePage,
  goToNextPage: goToNextEligiblePage,
  resetPage: resetEligiblePage,
  page: eligiblePage,
} = useClientPagination(() => eligibleFiles.value)

const pageFileIds = computed(() => pagedEligibleFiles.value.map(file => Number(file.id)))

const pageSelectState = computed((): boolean | 'indeterminate' => {
  const ids = pageFileIds.value
  if (ids.length === 0) {
    return false
  }

  const selectedCount = ids.filter(id => isEligibleFileSelected(id)).length
  if (selectedCount === 0) {
    return false
  }
  if (selectedCount === ids.length) {
    return true
  }

  return 'indeterminate'
})

function onSelectPage(checked: boolean) {
  const ids = pageFileIds.value
  if (checked) {
    const merged = new Set([...selectedFileIds.value.map(Number), ...ids])
    selectedFileIds.value = [...merged]
    return
  }

  selectedFileIds.value = selectedFileIds.value.filter(fileId => !ids.includes(Number(fileId)))
}

function retentionDate(file: (typeof eligibleFiles.value)[number]): string {
  if (form.value.transfer_kind === 'secondary') {
    return formatIsoDateForDisplay(file.archival_central_ends_at)
  }

  return formatIsoDateForDisplay(file.archival_management_ends_at)
}

watch(() => eligibleFiles.value.length, () => {
  resetEligiblePage()
})

async function submit() {
  submitAttempted.value = true
  if (orgUnitId.value == null) {
    toast.error('Seleccione el área productora')
    return
  }

  saving.value = true
  try {
    const payload = {
      ...form.value,
      org_unit_id: orgUnitId.value,
      archival_file_ids: selectedFileIds.value,
    }

    const res = editingActId.value == null
      ? await api.createTransferAct(payload)
      : await api.updateTransferAct(editingActId.value, payload)
    toast.success(res.message ?? (editingActId.value == null ? 'Acta creada' : 'Borrador actualizado'))
    await router.push(`/settings/archival/transfers/${res.data.id}`)
  }
  catch (error: unknown) {
    toast.error(messageFromFetchError(error, editingActId.value == null ? 'No se pudo crear el acta' : 'No se pudo actualizar el borrador'))
  }
  finally {
    saving.value = false
  }
}

watch([orgUnitId, () => form.value.transfer_kind], async () => {
  if (hydratingEdit.value) {
    return
  }

  await loadTrdSetting()
  await loadEligible(editingActId.value != null)
})

onMounted(async () => {
  await loadUnits()
  if (editingActId.value != null) {
    await hydrateDraft()
    return
  }

  await loadTrdSetting()
  await loadEligible()
})
</script>

<template>
  <SettingsLayout :wide="true" hide-intro>
    <div class="flex w-full flex-col gap-4">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div class="min-w-0 space-y-1">
          <PageBackButton to="/settings/archival/transfers">
            Actas
          </PageBackButton>
          <h2 class="text-2xl font-bold tracking-tight">
            {{ editingActId ? 'Editar borrador de acta' : 'Nueva acta de transferencia' }}
          </h2>
          <p class="max-w-3xl text-sm leading-relaxed text-muted-foreground">
            Solo puede elaborar actas del área que tiene designada. El PDF se radica en la ubicación TRD configurada para esa área.
          </p>
        </div>
        <Button
          class="shrink-0"
          :disabled="saving || missingTrd || orgUnitId == null || selectedFileIds.length === 0 || hydratingEdit"
          @click="submit"
        >
          {{ editingActId ? (saving ? 'Guardando…' : 'Guardar borrador') : (saving ? 'Creando…' : 'Crear acta (borrador)') }}
        </Button>
      </div>

      <Card>
        <CardHeader class="gap-2">
          <CardTitle class="text-base leading-snug">
            Datos del acta
          </CardTitle>
          <CardDescription>
            Identificación, área y tipo de transferencia (primaria o secundaria).
          </CardDescription>
        </CardHeader>
        <CardContent class="space-y-4">
          <div class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            <div class="space-y-2">
              <Label>Código acta *</Label>
              <Input v-model="form.act_code" class="h-11" />
            </div>
            <div class="space-y-2">
              <Label>Tipo *</Label>
              <Select v-model="form.transfer_kind" :disabled="editingActId != null">
                <SelectTrigger class="h-11">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem
                    v-for="option in ARCHIVAL_TRANSFER_KIND_OPTIONS"
                    :key="option.value"
                    :value="option.value"
                  >
                    {{ option.label }}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div class="space-y-2">
              <Label>Fecha acta *</Label>
              <Input v-model="form.act_date" type="date" class="h-11" />
            </div>
            <div class="space-y-2">
              <Label for="transfer-create-org-unit">Área productora *</Label>
              <ArchivalSingleMultiselect
                id="transfer-create-org-unit"
                :key="`unit-${unitOptions.length}`"
                v-model="orgUnitId"
                coerce-number
                :options="unitOptions"
                :disabled="editingActId != null || units.length === 0"
                :can-clear="editingActId == null"
                placeholder="Buscar y seleccionar un área…"
                no-options-text="No tiene áreas productoras asignadas"
                no-results-text="Sin coincidencias"
                :class="archivalMultiselectWarningClass(submitAttempted && orgUnitId == null)"
              >
                <template #option="{ option }">
                  <div class="archival-ms-option">
                    <span class="archival-ms-option-title">{{ option.title }}</span>
                    <span v-if="option.subtitle" class="archival-ms-option-subtitle">{{ option.subtitle }}</span>
                  </div>
                </template>
              </ArchivalSingleMultiselect>
            </div>
          </div>
          <div class="space-y-2">
            <Label>Descripción</Label>
            <Textarea v-model="form.description" rows="2" />
          </div>

          <Alert v-if="!units.length" variant="destructive">
            <AlertTitle>Sin área asignada</AlertTitle>
            <AlertDescription>
              Solicite su designación en estructura organizacional para elaborar actas.
            </AlertDescription>
          </Alert>
          <Alert v-else-if="missingTrd" variant="destructive">
            <AlertTitle>Falta la ubicación TRD del acta</AlertTitle>
            <AlertDescription>
              Configure serie, subserie y tipo documental del PDF.
              <NuxtLink class="ml-1 underline" :to="trdFilingPath">
                Ir a ubicación TRD del acta
              </NuxtLink>
            </AlertDescription>
          </Alert>
          <p v-else-if="trdLabel" class="rounded-lg border bg-muted/30 px-3 py-2 text-sm text-muted-foreground">
            Radicación del PDF:
            <span class="font-medium text-foreground">{{ trdLabel }}</span>
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader class="gap-2">
          <CardTitle class="text-base leading-snug">
            Expedientes con plazo cumplido
          </CardTitle>
          <CardDescription>
            El acta transfiere expedientes del repositorio, no documentos sueltos. {{ selectedFileIds.length }} seleccionado(s).
          </CardDescription>
        </CardHeader>
        <CardContent class="space-y-4">
          <div v-if="loadingEligible" class="flex justify-center py-10">
            <Icon name="i-lucide-loader-2" class="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
          <div
            v-else-if="orgUnitId == null"
            class="rounded-lg border border-dashed px-4 py-10 text-center text-sm text-muted-foreground"
          >
            Seleccione el área productora para listar expedientes elegibles.
          </div>
          <div
            v-else-if="eligibleFiles.length === 0"
            class="rounded-lg border border-dashed px-4 py-10 text-center text-sm text-muted-foreground"
          >
            No hay expedientes cerrados con el plazo TRD vencido para esta transferencia.
          </div>
          <template v-else>
            <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>{{ eligibleRangeLabel }}</span>
              <div v-if="eligiblePageCount > 1" class="flex gap-1">
                <Button type="button" size="sm" variant="outline" class="h-8 px-2" :disabled="eligiblePage <= 1" @click="goToPreviousEligiblePage">
                  Anterior
                </Button>
                <Button type="button" size="sm" variant="outline" class="h-8 px-2" :disabled="eligiblePage >= eligiblePageCount" @click="goToNextEligiblePage">
                  Siguiente
                </Button>
              </div>
            </div>
            <div class="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead class="w-12">
                      <Checkbox
                        bare
                        :checked="pageSelectState"
                        aria-label="Seleccionar expedientes de esta página"
                        @update:checked="onSelectPage($event === true)"
                      />
                    </TableHead>
                    <TableHead>Número</TableHead>
                    <TableHead>Título</TableHead>
                    <TableHead>Docs</TableHead>
                    <TableHead>Fin de plazo</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow v-for="eligibleFile in pagedEligibleFiles" :key="eligibleFile.id">
                    <TableCell>
                      <Checkbox
                        bare
                        :checked="isEligibleFileSelected(eligibleFile.id)"
                        :aria-label="`Seleccionar ${eligibleFile.file_number}`"
                        @update:checked="onFileCheckboxChange(eligibleFile.id, $event === true)"
                      />
                    </TableCell>
                    <TableCell class="font-mono text-sm whitespace-nowrap">
                      {{ eligibleFile.file_number }}
                    </TableCell>
                    <TableCell class="font-medium">
                      {{ eligibleFile.title }}
                    </TableCell>
                    <TableCell class="tabular-nums">
                      {{ eligibleFile.documents_count ?? eligibleFile.documents?.length ?? 0 }}
                    </TableCell>
                    <TableCell class="text-sm tabular-nums whitespace-nowrap">
                      {{ retentionDate(eligibleFile) }}
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </div>
          </template>
        </CardContent>
      </Card>
    </div>
  </SettingsLayout>
</template>
