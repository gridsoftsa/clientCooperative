<script setup lang="ts">
import { toast } from 'vue-sonner'
import { formatFinalDispositionLabels } from '~/constants/archival-trd'
import { ARCHIVAL_PHASE_LABELS } from '~/constants/archival-lifecycle'
import { DEFAULT_LIST_PAGE_SIZE } from '~/constants/list-pagination'
import type { ArchivalLifecycleDocumentRow } from '~/composables/useArchivalLifecycleApi'

definePageMeta({
  layout: 'default',
  middleware: 'permission',
  permissions: ['trd_ciclo_vida_ver', 'trd_tablas_ver', 'trd_catalogo_ver'],
})

const router = useRouter()
const { $api } = useNuxtApp()
const api = useArchivalLifecycleApi()

const loading = ref(false)
const rows = ref<ArchivalLifecycleDocumentRow[]>([])
const orgUnitFilter = ref<string>('all')
const phaseFilter = ref<string>('all')
const sourceFilter = ref<string>('all')
const filterQuery = ref('')
const eligibleOnly = ref(false)
const units = ref<Array<{ id: number, name: string, code: string }>>([])
const filtersReady = ref(false)
let searchDebounce: ReturnType<typeof setTimeout> | null = null

const pagination = ref({
  current_page: 1,
  last_page: 1,
  per_page: DEFAULT_LIST_PAGE_SIZE,
  total: 0,
})

const sourceFilterOptions = [
  { value: 'all', label: 'Todos los orígenes' },
  { value: 'credit_application', label: 'Solicitud de crédito' },
  { value: 'ventanilla_filing', label: 'Radicación ventanilla' },
  { value: 'talent_party', label: 'Talento humano' },
  { value: 'manual', label: 'Carga manual' },
  { value: 'workflow', label: 'Workflow' },
  { value: 'entity_registration', label: 'Registro de entidad' },
  { value: 'migration', label: 'Migración documental' },
]

async function loadUnits() {
  try {
    const res = await $api<{ data: Array<{ id: number, name: string, code: string, is_document_producer?: boolean }> }>(
      '/organizational-structure/org-units',
      { query: { per_page: 200, is_active: true } },
    )
    units.value = (res.data ?? []).filter(u => u.is_document_producer)
  } catch {
    units.value = []
  }
}

async function load() {
  loading.value = true
  try {
    const result = await api.fetchLifecycleFiles({
      org_unit_id: orgUnitFilter.value === 'all' ? undefined : Number(orgUnitFilter.value),
      phase: phaseFilter.value === 'all' ? undefined : phaseFilter.value,
      source: sourceFilter.value === 'all' ? undefined : sourceFilter.value,
      q: filterQuery.value.trim() || undefined,
      eligible_transfer: eligibleOnly.value ? 1 : undefined,
      page: pagination.value.current_page,
      per_page: pagination.value.per_page,
    })
    rows.value = result.rows
    pagination.value = result.meta
  } catch {
    toast.error('No se pudo cargar el ciclo de vida documental')
    rows.value = []
  } finally {
    loading.value = false
  }
}

function resetToFirstPageAndFetch() {
  pagination.value.current_page = 1
  void load()
}

function goToPage(page: number) {
  pagination.value.current_page = page
  void load()
}

function changePerPage(size: number) {
  pagination.value.per_page = size
  pagination.value.current_page = 1
  void load()
}

function phaseLabel(p: string) {
  return ARCHIVAL_PHASE_LABELS[p] ?? p
}

function dispositionLabel(d: string | null | undefined) {
  return formatFinalDispositionLabels(d)
}

function areaRepositoryPath(row: ArchivalLifecycleDocumentRow): string {
  const unitId = row.org_unit?.id
  if (unitId == null) {
    return '/expedientes/area'
  }
  return `/expedientes/area?org_unit_id=${unitId}&archival_file_id=${row.id}`
}

function transferActPath(row: ArchivalLifecycleDocumentRow): string {
  const kind = row.archival_phase === 'central' ? 'secondary' : 'primary'
  return `/settings/archival/transfers/create?org_unit_id=${row.org_unit?.id ?? ''}&transfer_kind=${kind}`
}

watch(filterQuery, () => {
  if (!filtersReady.value) {
    return
  }
  if (searchDebounce) {
    clearTimeout(searchDebounce)
  }
  searchDebounce = setTimeout(() => {
    resetToFirstPageAndFetch()
  }, 400)
})

watch([orgUnitFilter, phaseFilter, sourceFilter, eligibleOnly], () => {
  if (!filtersReady.value) {
    return
  }
  resetToFirstPageAndFetch()
})

onMounted(async () => {
  await loadUnits()
  await load()
  filtersReady.value = true
})
</script>

<template>
  <SettingsLayout :wide="true" hide-intro>
    <div class="w-full flex flex-col gap-4">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div class="space-y-1">
          <h2 class="text-2xl font-bold tracking-tight">
            Ciclo de vida documental
          </h2>
          <p class="max-w-3xl text-sm leading-relaxed text-muted-foreground">
            Expedientes del repositorio por área: crédito, ventanilla, talento humano y cargas en el área.
            La transferencia de fase se hace con
            <NuxtLink class="underline" to="/settings/archival/transfers">actas de transferencia</NuxtLink>
            (inventario, aprobación y ejecución).
          </p>
        </div>
        <div class="flex flex-wrap gap-2">
          <Button variant="outline" @click="router.push('/settings/archival/transfers')">
            Actas de transferencia
          </Button>
          <Button variant="outline" @click="router.push('/settings/archival/disposition')">
            Actas de disposición
          </Button>
        </div>
      </div>

      <Card>
        <CardContent class="space-y-4 pt-6">
          <div class="grid grid-cols-1 gap-3 rounded-lg border bg-muted/30 p-4 sm:grid-cols-2 xl:grid-cols-5">
            <div class="flex min-w-0 flex-col gap-1.5 sm:col-span-2 xl:col-span-1">
              <Label for="lifecycle-search" class="text-xs text-muted-foreground">Buscar</Label>
              <Input
                id="lifecycle-search"
                v-model="filterQuery"
                class="h-11"
                placeholder="Número, título o entidad…"
                autocomplete="off"
              />
            </div>
            <div class="flex min-w-0 flex-col gap-1.5">
              <Label class="text-xs text-muted-foreground">Área productora</Label>
              <Select v-model="orgUnitFilter">
                <SelectTrigger class="h-11">
                  <SelectValue placeholder="Todas" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    Todas
                  </SelectItem>
                  <SelectItem v-for="u in units" :key="u.id" :value="String(u.id)">
                    {{ u.name }} ({{ u.code }})
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div class="flex min-w-0 flex-col gap-1.5">
              <Label class="text-xs text-muted-foreground">Origen</Label>
              <Select v-model="sourceFilter">
                <SelectTrigger class="h-11">
                  <SelectValue placeholder="Todos" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem v-for="option in sourceFilterOptions" :key="option.value" :value="option.value">
                    {{ option.label }}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div class="flex min-w-0 flex-col gap-1.5">
              <Label class="text-xs text-muted-foreground">Fase</Label>
              <Select v-model="phaseFilter">
                <SelectTrigger class="h-11">
                  <SelectValue placeholder="Todas" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    Todas
                  </SelectItem>
                  <SelectItem v-for="(label, key) in ARCHIVAL_PHASE_LABELS" :key="key" :value="key">
                    {{ label }}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div class="flex items-end gap-2 pb-1">
              <Checkbox id="eligible" v-model="eligibleOnly" />
              <Label for="eligible" class="cursor-pointer text-sm leading-snug">
                Solo pendientes de transferencia
              </Label>
            </div>
          </div>

          <div v-if="loading" class="flex justify-center py-8">
            <Icon name="i-lucide-loader-2" class="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
          <div v-else-if="rows.length === 0" class="py-12 text-center text-sm text-muted-foreground leading-relaxed">
            No hay expedientes en el repositorio por área para estos filtros.
            Incluye radicación de crédito, ventanilla y demás carpetas del área.
          </div>
          <div v-else class="border rounded-lg overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Expediente</TableHead>
                  <TableHead>Origen</TableHead>
                  <TableHead>Área</TableHead>
                  <TableHead>Fase</TableHead>
                  <TableHead>Fin gestión</TableHead>
                  <TableHead>Fin central</TableHead>
                  <TableHead>Docs</TableHead>
                  <TableHead>Disposición TRD</TableHead>
                  <TableHead class="text-right">
                    Acciones
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow v-for="row in rows" :key="row.id">
                  <TableCell>
                    <span class="font-mono text-xs">{{ row.file_number ?? '—' }}</span>
                    <span class="block truncate max-w-[240px] font-medium">{{ row.title }}</span>
                  </TableCell>
                  <TableCell class="text-sm">
                    {{ row.source_label ?? '—' }}
                  </TableCell>
                  <TableCell class="text-sm text-muted-foreground max-w-[180px] truncate" :title="row.org_unit?.name ?? ''">
                    {{ row.org_unit?.name ?? '—' }}
                  </TableCell>
                  <TableCell>
                    {{ phaseLabel(row.archival_phase) }}
                  </TableCell>
                  <TableCell class="text-xs tabular-nums whitespace-nowrap">
                    {{ row.archival_management_ends_at || '—' }}
                  </TableCell>
                  <TableCell class="text-xs tabular-nums whitespace-nowrap">
                    {{ row.archival_central_ends_at || '—' }}
                  </TableCell>
                  <TableCell class="tabular-nums">
                    {{ row.documents_count ?? 0 }}
                  </TableCell>
                  <TableCell class="text-xs">
                    {{ dispositionLabel(row.final_disposition) }}
                  </TableCell>
                  <TableCell class="text-right">
                    <div class="flex flex-wrap justify-end gap-1">
                      <Button
                        variant="outline"
                        size="sm"
                        class="h-8 gap-1.5 px-2 text-xs"
                        @click="router.push(areaRepositoryPath(row))"
                      >
                        Ver en área
                      </Button>
                      <Button
                        v-if="row.can_transfer_to_next_phase"
                        size="sm"
                        class="h-8 gap-1.5 px-2 text-xs"
                        @click="router.push(transferActPath(row))"
                      >
                        Acta de transferencia
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </div>
          <ListPaginationBar
            v-if="pagination.total > 0"
            :page="pagination.current_page"
            :last-page="pagination.last_page"
            :per-page="pagination.per_page"
            :total="pagination.total"
            item-label="expedientes"
            :loading="loading"
            @update:page="goToPage"
            @update:per-page="changePerPage"
          />
        </CardContent>
      </Card>
    </div>
  </SettingsLayout>
</template>
