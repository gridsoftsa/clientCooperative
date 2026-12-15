<script setup lang="ts">
import { toast } from 'vue-sonner'
import type { OrgPositionRow } from '~/composables/useOrgStructureApi'
import { DEFAULT_LIST_PAGE_SIZE } from '~/constants/list-pagination'

definePageMeta({
  layout: 'default',
  middleware: 'permission',
  permissions: 'estructura_org_ver',
})

const router = useRouter()
const { hasPermission } = usePermissions()
const { $api } = useNuxtApp()
const orgApi = useOrgStructureApi()

const positions = ref<OrgPositionRow[]>([])
const unitOptions = ref<Array<{ id: number; label: string }>>([])
const loading = ref(false)
const filterQuery = ref('')
const filterUnitId = ref<number | null>(null)
const filterStatus = ref<'all' | 'active' | 'inactive'>('all')
const deactivatingId = ref<number | null>(null)
const deactivateDialogOpen = ref(false)
const pendingDeactivatePosition = ref<OrgPositionRow | null>(null)
let searchDebounce: ReturnType<typeof setTimeout> | null = null

const unitFilterOptions = computed(() => [
  { value: 'all', label: 'Todas las áreas' },
  ...unitOptions.value.map(unit => ({ value: String(unit.id), label: unit.label })),
])

const statusFilterOptions = [
  { value: 'all', label: 'Todos' },
  { value: 'active', label: 'Activos' },
  { value: 'inactive', label: 'Inactivos' },
]

const hasActiveFilters = computed(() =>
  filterQuery.value.trim() !== ''
  || filterUnitId.value != null
  || filterStatus.value !== 'all',
)

const unitFilterModel = computed({
  get: () => (filterUnitId.value == null ? 'all' : String(filterUnitId.value)),
  set: (value: string | number | null) => {
    filterUnitId.value = value === 'all' || value == null || value === '' ? null : Number(value)
  },
})
const pagination = ref({
  current_page: 1,
  last_page: 1,
  per_page: DEFAULT_LIST_PAGE_SIZE,
  total: 0,
})

async function loadUnitOptions() {
  try {
    const units = await orgApi.fetchUnits({ activeOnly: false })
    unitOptions.value = units.map(u => ({
      id: u.id,
      label: [u.name, u.code, u.org_office?.name].filter(Boolean).join(' · '),
    }))
  } catch {
    unitOptions.value = []
  }
}

async function fetchPositions() {
  loading.value = true
  try {
    const q: Record<string, string | number> = {
      page: pagination.value.current_page,
      per_page: pagination.value.per_page,
    }
    const search = filterQuery.value.trim()
    if (search !== '')
      q.q = search
    if (filterUnitId.value != null)
      q.org_unit_id = filterUnitId.value
    if (filterStatus.value === 'active')
      q.is_active = 1
    if (filterStatus.value === 'inactive')
      q.is_active = 0
    const res = await $api<{
      data: OrgPositionRow[]
      meta: { current_page: number, last_page: number, per_page: number, total: number }
    }>('/organizational-structure/org-positions', { query: q })
    positions.value = res.data
    pagination.value = res.meta
  } catch {
    toast.error('Error al cargar cargos')
    positions.value = []
  } finally {
    loading.value = false
  }
}

function resetToFirstPageAndFetch() {
  pagination.value.current_page = 1
  void fetchPositions()
}

function clearFilters() {
  filterQuery.value = ''
  filterUnitId.value = null
  filterStatus.value = 'all'
}

watch(filterQuery, () => {
  if (searchDebounce)
    clearTimeout(searchDebounce)
  searchDebounce = setTimeout(() => {
    resetToFirstPageAndFetch()
  }, 400)
})

watch([filterUnitId, filterStatus], () => {
  resetToFirstPageAndFetch()
})

function goToPage(page: number) {
  pagination.value.current_page = page
  void fetchPositions()
}

function changePerPage(size: number) {
  pagination.value.per_page = size
  pagination.value.current_page = 1
  void fetchPositions()
}

function askDeactivatePosition(position: OrgPositionRow) {
  if (!hasPermission('estructura_org_desactivar') || deactivatingId.value != null)
    return
  pendingDeactivatePosition.value = position
  deactivateDialogOpen.value = true
}

async function confirmDeactivatePosition(reason: string) {
  const position = pendingDeactivatePosition.value
  if (!position || !hasPermission('estructura_org_desactivar') || deactivatingId.value != null)
    return
  deactivatingId.value = position.id
  try {
    await $api(`/organizational-structure/org-positions/${position.id}/deactivate`, {
      method: 'PATCH',
      body: {
        deactivation_reason: reason.trim() === '' ? null : reason.trim(),
      },
    })
    toast.success('Cargo inactivado')
    deactivateDialogOpen.value = false
    pendingDeactivatePosition.value = null
    await fetchPositions()
  } catch (e: any) {
    toast.error(e?.data?.message || 'No se pudo inactivar')
  } finally {
    deactivatingId.value = null
  }
}

onMounted(async () => {
  await loadUnitOptions()
  await fetchPositions()
})
</script>

<template>
  <SettingsLayout :wide="true">
    <div class="w-full flex flex-col gap-4">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div class="space-y-1">
          <PageBackButton to="/settings/organizational-structure">
            Módulo
          </PageBackButton>
          <h2 class="text-2xl font-bold tracking-tight">
            Cargos
          </h2>
        </div>
        <div class="shrink-0">
          <PermissionGate permission="estructura_org_crear">
            <Button @click="router.push('/settings/organizational-structure/positions/create')">
              <Icon name="i-lucide-plus" class="mr-2 h-4 w-4" />
              Nuevo cargo
            </Button>
          </PermissionGate>
        </div>
      </div>

      <Card>
        <CardHeader class="gap-2">
          <CardTitle class="leading-snug">
            Listado de cargos
          </CardTitle>
          <CardDescription class="leading-relaxed">
            Puestos por área, nivel jerárquico, reporte a cargo superior y estado.
          </CardDescription>
        </CardHeader>
        <CardContent class="space-y-4">
          <div class="grid grid-cols-1 gap-3 rounded-lg border bg-muted/30 p-4 sm:grid-cols-2 xl:grid-cols-4">
            <div class="flex min-w-0 flex-col gap-1.5 sm:col-span-2 xl:col-span-1">
              <Label for="fsearch" class="text-xs text-muted-foreground">Buscar</Label>
              <Input
                id="fsearch"
                v-model="filterQuery"
                class="h-11"
                placeholder="Nombre o código del cargo…"
                autocomplete="off"
              />
            </div>
            <div class="flex min-w-0 flex-col gap-1.5">
              <Label for="funit" class="text-xs text-muted-foreground">Área</Label>
              <ArchivalSingleMultiselect
                id="funit"
                v-model="unitFilterModel"
                :can-clear="false"
                :options="unitFilterOptions"
                placeholder="Nombre o código del área"
                no-options-text="No hay áreas"
                no-results-text="Sin coincidencias"
              />
            </div>
            <div class="flex min-w-0 flex-col gap-1.5">
              <Label for="fstatus" class="text-xs text-muted-foreground">Estado</Label>
              <ArchivalSingleMultiselect
                id="fstatus"
                v-model="filterStatus"
                :can-clear="false"
                :searchable="false"
                :options="statusFilterOptions"
                placeholder="Todos"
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
          <div v-else-if="positions.length === 0" class="py-12 text-center text-muted-foreground leading-relaxed">
            {{ hasActiveFilters ? 'Ningún cargo coincide con los filtros.' : 'No hay cargos. Cree antes áreas.' }}
          </div>
          <div v-else class="border rounded-lg overflow-hidden">
            <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nombre</TableHead>
                <TableHead>Código</TableHead>
                <TableHead>Área</TableHead>
                <TableHead>Nivel</TableHead>
                <TableHead>Reporta a</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead class="text-right">
                  Acciones
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow v-for="p in positions" :key="p.id">
                <TableCell class="font-medium">
                  {{ p.name }}
                </TableCell>
                <TableCell>{{ p.code }}</TableCell>
                <TableCell>{{ p.org_unit?.name ?? '—' }}</TableCell>
                <TableCell>{{ p.hierarchy_level }}</TableCell>
                <TableCell>{{ p.reports_to_position?.name ?? '—' }}</TableCell>
                <TableCell>
                  <Badge :variant="p.is_active ? 'default' : 'secondary'">
                    {{ p.is_active ? 'Activo' : 'Inactivo' }}
                  </Badge>
                </TableCell>
                <TableCell class="text-right">
                  <div class="flex flex-wrap justify-end gap-1">
                    <PermissionGate permission="estructura_org_editar">
                      <Button
                        variant="outline"
                        size="sm"
                        class="h-8 gap-1.5 px-2 text-xs"
                        @click="router.push(`/settings/organizational-structure/positions/${p.id}/edit`)"
                      >
                        Editar
                      </Button>
                    </PermissionGate>
                    <PermissionGate permission="estructura_org_desactivar">
                      <Button
                        v-if="p.is_active"
                        type="button"
                        variant="destructive"
                        size="sm"
                        class="h-8 gap-1.5 px-2 text-xs"
                        :disabled="deactivatingId === p.id"
                        @click="askDeactivatePosition(p)"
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
          </div>
          <ListPaginationBar
            v-if="pagination.total > 0"
            :page="pagination.current_page"
            :last-page="pagination.last_page"
            :per-page="pagination.per_page"
            :total="pagination.total"
            item-label="cargos"
            :loading="loading"
            @update:page="goToPage"
            @update:per-page="changePerPage"
          />
        </CardContent>
      </Card>
    </div>
    <ConfirmWithReasonDialog
      v-model:open="deactivateDialogOpen"
      title="Desactivar cargo"
      :description="`¿Está seguro de desactivar el cargo ${pendingDeactivatePosition?.name ?? ''}?`"
      reason-label="Motivo"
      reason-placeholder="Puede indicar por qué se desactiva"
      confirm-text="Desactivar"
      cancel-text="Cancelar"
      :min-length="0"
      :loading="deactivatingId != null"
      @confirm="confirmDeactivatePosition"
    />
  </SettingsLayout>
</template>
