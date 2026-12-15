<script setup lang="ts">
import { toast } from 'vue-sonner'
import { DEFAULT_LIST_PAGE_SIZE } from '~/constants/list-pagination'

definePageMeta({
  layout: 'default',
  middleware: 'permission',
  permissions: ['estructura_org_ver', 'suplencias_delegaciones_ver'],
})

interface DelegationRow {
  id: number
  starts_on: string
  ends_on: string
  business_days: number
  is_active: boolean
  org_unit?: { id: number; name: string; code: string } | null
  assignor_staff?: { id: number; first_name: string; first_last_name: string }
  delegate_staff?: { id: number; first_name: string; first_last_name: string }
}

const router = useRouter()
const { $api } = useNuxtApp()
const { hasAnyPermission } = usePermissions()
const orgApi = useOrgStructureApi()
const { downloadReportFile } = useReportExport()

const rows = ref<DelegationRow[]>([])
const units = ref<Array<{ id: number, name: string, code: string }>>([])
const loading = ref(true)
const q = ref('')
const filterUnitId = ref<number | null>(null)
const filterStatus = ref<'all' | 'active' | 'inactive'>('all')
let searchDebounce: ReturnType<typeof setTimeout> | null = null
const openingReceiptId = ref<number | null>(null)
const exporting = ref(false)
const deactivatingId = ref<number | null>(null)
const deactivateDialogOpen = ref(false)
const pendingDeactivateId = ref<number | null>(null)
const pagination = ref({
  current_page: 1,
  last_page: 1,
  per_page: DEFAULT_LIST_PAGE_SIZE,
  total: 0,
})

const unitFilterOptions = computed(() => [
  { value: 'all', label: 'Todas las áreas' },
  ...units.value.map(unit => ({
    value: String(unit.id),
    label: [unit.name, unit.code].filter(Boolean).join(' · '),
  })),
])

const statusFilterOptions = [
  { value: 'all', label: 'Todos' },
  { value: 'active', label: 'Activas' },
  { value: 'inactive', label: 'Inactivas' },
]

const hasActiveFilters = computed(() =>
  q.value.trim() !== ''
  || filterUnitId.value != null
  || filterStatus.value !== 'all',
)

const unitFilterModel = computed({
  get: () => (filterUnitId.value == null ? 'all' : String(filterUnitId.value)),
  set: (value: string | number | null) => {
    filterUnitId.value = value === 'all' || value == null || value === '' ? null : Number(value)
  },
})

const statusFilterModel = computed({
  get: () => filterStatus.value,
  set: (value: string | number | null) => {
    filterStatus.value = value === 'inactive' ? 'inactive' : value === 'active' ? 'active' : 'all'
  },
})

function staffLabel(s: { first_name?: string; first_last_name?: string }): string {
  return [s.first_name, s.first_last_name].filter(Boolean).join(' ')
}

function formatBusinessDays(days: number | null | undefined): string {
  return (days ?? 0).toLocaleString('es-CO')
}

async function viewReceipt(id: number) {
  if (openingReceiptId.value != null) {
    return
  }
  openingReceiptId.value = id
  try {
    await orgApi.viewDelegationReceiptInNewTab(id)
  }
  catch (e: unknown) {
    const err = e as { message?: string }
    toast.error(err?.message || 'No se pudo abrir el comprobante PDF')
  }
  finally {
    openingReceiptId.value = null
  }
}

function listFilters(): Record<string, string | number> {
  const query: Record<string, string | number> = {}
  if (q.value.trim()) {
    query.q = q.value.trim()
  }
  if (filterUnitId.value != null) {
    query.org_unit_id = filterUnitId.value
  }
  if (filterStatus.value === 'active') {
    query.is_active = 1
  }
  if (filterStatus.value === 'inactive') {
    query.is_active = 0
  }

  return query
}

async function exportRows() {
  if (exporting.value) {
    return
  }

  exporting.value = true
  try {
    const stamp = new Date().toISOString().slice(0, 10)
    await downloadReportFile(
      '/organizational-structure/org-delegations/export',
      listFilters(),
      `backup-${stamp}.csv`,
      'text/csv',
    )
    toast.success('Exportación descargada')
  }
  catch (e: unknown) {
    const err = e as { message?: string }
    toast.error(err?.message || 'No se pudo exportar el listado de Backup')
  }
  finally {
    exporting.value = false
  }
}

async function load() {
  loading.value = true
  try {
    const res = await $api<{
      data: DelegationRow[]
      meta: { current_page: number, last_page: number, per_page: number, total: number }
    }>('/organizational-structure/org-delegations', {
      query: {
        page: pagination.value.current_page,
        per_page: pagination.value.per_page,
        ...listFilters(),
      },
    })
    rows.value = res.data
    pagination.value = res.meta
  } catch {
    toast.error('No se pudieron cargar los registros de Backup')
    rows.value = []
  } finally {
    loading.value = false
  }
}

async function loadUnits() {
  try {
    const unitRows = await orgApi.fetchUnits({ activeOnly: false })
    units.value = unitRows.map(unit => ({
      id: unit.id,
      name: unit.name,
      code: unit.code,
    }))
  }
  catch {
    units.value = []
  }
}

function resetToFirstPageAndLoad() {
  pagination.value.current_page = 1
  void load()
}

function clearFilters() {
  q.value = ''
  filterUnitId.value = null
  filterStatus.value = 'all'
}

watch(q, () => {
  if (searchDebounce)
    clearTimeout(searchDebounce)
  searchDebounce = setTimeout(() => {
    resetToFirstPageAndLoad()
  }, 400)
})

watch([filterUnitId, filterStatus], () => {
  resetToFirstPageAndLoad()
})

function goToPage(page: number) {
  pagination.value.current_page = page
  void load()
}

function changePerPage(size: number) {
  pagination.value.per_page = size
  pagination.value.current_page = 1
  void load()
}

function openDeactivateDialog(id: number) {
  if (!hasAnyPermission(['suplencias_delegaciones_editar', 'estructura_org_editar'])) {
    toast.error('Sin permiso')
    return
  }
  if (deactivatingId.value != null) {
    return
  }
  pendingDeactivateId.value = id
  deactivateDialogOpen.value = true
}

async function onDeactivateConfirm(reason: string) {
  const id = pendingDeactivateId.value
  if (id == null || deactivatingId.value != null) {
    return
  }
  deactivatingId.value = id
  try {
    await $api(`/organizational-structure/org-delegations/${id}`, {
      method: 'PUT',
      body: {
        is_active: false,
        deactivation_reason: reason.trim() === '' ? null : reason.trim(),
      },
    })
    deactivateDialogOpen.value = false
    pendingDeactivateId.value = null
    toast.success('Backup desactivado. El registro permanece en el listado.')
    await load()
  }
  catch (e: unknown) {
    const err = e as { data?: { message?: string, errors?: Record<string, string[]> } }
    const first = err.data?.errors ? Object.values(err.data.errors)[0]?.[0] : null
    toast.error(first ?? err.data?.message ?? 'No se pudo desactivar')
  }
  finally {
    deactivatingId.value = null
  }
}

watch(deactivateDialogOpen, (open) => {
  if (!open && deactivatingId.value == null) {
    pendingDeactivateId.value = null
  }
})

onMounted(async () => {
  await loadUnits()
  await load()
})
</script>

<template>
  <SettingsLayout :wide="true">
    <div class="w-full flex flex-col gap-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="text-2xl font-bold tracking-tight">
          Backup
        </h2>
        <div class="flex flex-wrap gap-2">
          <Button variant="outline" @click="router.push('/settings/organizational-structure')">
            <Icon name="i-lucide-arrow-left" class="mr-2 h-4 w-4" />
            Volver
          </Button>
          <Button
            variant="outline"
            :disabled="exporting"
            @click="exportRows"
          >
            <Icon
              :name="exporting ? 'i-lucide-loader-2' : 'i-lucide-download'"
              class="mr-2 h-4 w-4"
              :class="exporting ? 'animate-spin' : ''"
            />
            Exportar
          </Button>
          <PermissionGate :any-permission="['estructura_org_editar', 'suplencias_delegaciones_crear']">
            <Button @click="router.push('/settings/organizational-structure/delegations/create')">
              <Icon name="i-lucide-plus" class="mr-2 h-4 w-4" />
              Nuevo Backup
            </Button>
          </PermissionGate>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Listado de Backup</CardTitle>
          <CardDescription class="leading-relaxed">
            Encargos temporales por vacaciones, incapacidad u otras ausencias. Si hay un error, desactive el registro: no se elimina, se conserva el historial y se revierten encargos y trabajo asignado.
          </CardDescription>
        </CardHeader>
        <CardContent class="space-y-4">
          <div class="grid grid-cols-1 gap-3 rounded-lg border bg-muted/30 p-4 sm:grid-cols-2 xl:grid-cols-4">
            <div class="flex min-w-0 flex-col gap-1.5">
              <Label for="bk-q" class="text-xs text-muted-foreground">Buscar</Label>
              <Input
                id="bk-q"
                v-model="q"
                class="h-11"
                placeholder="Titular o backup…"
                autocomplete="off"
              />
            </div>
            <div class="flex min-w-0 flex-col gap-1.5">
              <Label for="bk-unit" class="text-xs text-muted-foreground">Área</Label>
              <ArchivalSingleMultiselect
                id="bk-unit"
                v-model="unitFilterModel"
                :can-clear="false"
                :options="unitFilterOptions"
                placeholder="Todas las áreas"
                no-options-text="No hay áreas"
                no-results-text="Sin coincidencias"
              />
            </div>
            <div class="flex min-w-0 flex-col gap-1.5">
              <Label for="bk-status" class="text-xs text-muted-foreground">Estado</Label>
              <ArchivalSingleMultiselect
                id="bk-status"
                v-model="statusFilterModel"
                :can-clear="false"
                :options="statusFilterOptions"
                placeholder="Todos"
                no-options-text="No hay estados"
                no-results-text="Sin coincidencias"
              />
            </div>
            <div class="flex min-w-0 flex-col gap-1.5">
              <Label class="text-xs text-transparent select-none" aria-hidden="true">Limpiar</Label>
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
          <div v-if="loading" class="flex justify-center py-8">
            <Icon name="i-lucide-loader-2" class="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
          <div v-else-if="rows.length === 0" class="py-12 text-center text-muted-foreground leading-relaxed">
            {{ hasActiveFilters ? 'Ningún Backup coincide con los filtros.' : 'No hay registros de Backup.' }}
          </div>
          <div v-else class="border rounded-lg overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Titular</TableHead>
                  <TableHead>Backup</TableHead>
                  <TableHead>Área</TableHead>
                  <TableHead>Desde</TableHead>
                  <TableHead>Hasta</TableHead>
                  <TableHead>Días laborales</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead class="text-right">
                    Acciones
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow v-for="d in rows" :key="d.id">
                  <TableCell class="font-medium">
                    {{ staffLabel(d.assignor_staff ?? {}) }}
                  </TableCell>
                  <TableCell>{{ staffLabel(d.delegate_staff ?? {}) }}</TableCell>
                  <TableCell class="text-sm text-muted-foreground max-w-[200px] truncate" :title="d.org_unit?.name ?? ''">
                    {{ d.org_unit?.name ?? '—' }}
                  </TableCell>
                  <TableCell class="whitespace-nowrap text-sm tabular-nums">
                    {{ String(d.starts_on).slice(0, 10) }}
                  </TableCell>
                  <TableCell class="whitespace-nowrap text-sm tabular-nums">
                    {{ String(d.ends_on).slice(0, 10) }}
                  </TableCell>
                  <TableCell class="whitespace-nowrap text-sm tabular-nums">
                    {{ formatBusinessDays(d.business_days) }}
                  </TableCell>
                  <TableCell>
                    <Badge :variant="d.is_active ? 'default' : 'secondary'">
                      {{ d.is_active ? 'Activa' : 'Inactiva' }}
                    </Badge>
                  </TableCell>
                  <TableCell class="text-right">
                    <div class="flex justify-end gap-1">
                      <PermissionGate :any-permission="['estructura_org_ver', 'suplencias_delegaciones_ver']">
                        <Button
                          variant="outline"
                          size="sm"
                          class="h-8 gap-1.5 px-2 text-xs"
                          :disabled="openingReceiptId === d.id"
                          @click="viewReceipt(d.id)"
                        >
                          <Icon
                            :name="openingReceiptId === d.id ? 'i-lucide-loader-2' : 'i-lucide-file-text'"
                            class="h-3.5 w-3.5"
                            :class="openingReceiptId === d.id ? 'animate-spin' : ''"
                          />
                          PDF
                        </Button>
                      </PermissionGate>
                      <PermissionGate :any-permission="['estructura_org_editar', 'suplencias_delegaciones_editar']">
                        <Button
                          variant="warning"
                          size="sm"
                          class="h-8 gap-1.5 px-2 text-xs"
                          @click="router.push(`/settings/organizational-structure/delegations/${d.id}/edit`)"
                        >
                          Editar
                        </Button>
                      </PermissionGate>
                      <PermissionGate :any-permission="['estructura_org_editar', 'suplencias_delegaciones_editar']">
                        <Button
                          v-if="d.is_active"
                          variant="destructive"
                          size="sm"
                          class="h-8 gap-1.5 px-2 text-xs"
                          :disabled="deactivatingId === d.id"
                          @click="openDeactivateDialog(d.id)"
                        >
                          <Icon
                            :name="deactivatingId === d.id ? 'i-lucide-loader-2' : 'i-lucide-ban'"
                            class="h-3.5 w-3.5"
                            :class="deactivatingId === d.id ? 'animate-spin' : ''"
                          />
                          Desactivar
                        </Button>
                      </PermissionGate>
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
            item-label="registros"
            :loading="loading"
            @update:page="goToPage"
            @update:per-page="changePerPage"
          />
        </CardContent>
      </Card>
    </div>

    <ConfirmWithReasonDialog
      v-model:open="deactivateDialogOpen"
      title="Desactivar Backup"
      description="¿Está seguro de desactivar este Backup? El registro se conserva, se corta el encargo y el trabajo pendiente vuelve al titular."
      reason-label="Motivo"
      reason-placeholder="Puede indicar por qué se desactiva"
      confirm-text="Desactivar"
      cancel-text="Cancelar"
      :min-length="0"
      :loading="deactivatingId !== null"
      @confirm="onDeactivateConfirm"
    />
  </SettingsLayout>
</template>
