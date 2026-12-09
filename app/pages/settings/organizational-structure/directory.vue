<script setup lang="ts">
import { toast } from 'vue-sonner'
import { DEFAULT_LIST_PAGE_SIZE } from '~/constants/list-pagination'
import type { OrgStaffListItem } from '~/types/org-structure'

definePageMeta({
  layout: 'default',
  middleware: 'permission',
  permissions: 'estructura_org_ver',
})

const { $api } = useNuxtApp()
const orgApi = useOrgStructureApi()

const q = ref('')
const filterOfficeId = ref<number | null>(null)
const filterUnitId = ref<number | null>(null)
const filterPositionId = ref<number | null>(null)
const filterSupervisorId = ref<number | null>(null)
const offices = ref<Array<{ id: number, name: string, code: string }>>([])
const units = ref<Array<{ id: number, name: string, code: string, org_office_id: number }>>([])
const positions = ref<Array<{ id: number, name: string, code: string, org_unit_id: number }>>([])
const supervisors = ref<Array<{ id: number, name: string }>>([])
let debounceTimer: ReturnType<typeof setTimeout> | null = null

const rows = ref<OrgStaffListItem[]>([])
const loading = ref(false)
const pagination = ref({
  current_page: 1,
  last_page: 1,
  per_page: DEFAULT_LIST_PAGE_SIZE,
  total: 0,
})

const officeFilterOptions = computed(() => [
  { value: 'all', label: 'Todas las agencias' },
  ...offices.value.map(office => ({
    value: String(office.id),
    label: [office.name, office.code].filter(Boolean).join(' · '),
  })),
])

const unitFilterOptions = computed(() => {
  const source = filterOfficeId.value == null
    ? units.value
    : units.value.filter(unit => unit.org_office_id === filterOfficeId.value)

  return [
    { value: 'all', label: 'Todas las áreas' },
    ...source.map(unit => ({
      value: String(unit.id),
      label: [unit.name, unit.code].filter(Boolean).join(' · '),
    })),
  ]
})

const positionFilterOptions = computed(() => {
  const source = positions.value.filter((position) => {
    if (filterUnitId.value != null)
      return position.org_unit_id === filterUnitId.value
    if (filterOfficeId.value == null)
      return true
    const unit = units.value.find(item => item.id === position.org_unit_id)

    return unit?.org_office_id === filterOfficeId.value
  })

  return [
    { value: 'all', label: 'Todos los cargos' },
    ...source.map(position => ({
      value: String(position.id),
      label: [position.name, position.code].filter(Boolean).join(' · '),
    })),
  ]
})

const supervisorFilterOptions = computed(() => [
  { value: 'all', label: 'Todos los jefes' },
  ...supervisors.value.map(person => ({
    value: String(person.id),
    label: person.name,
  })),
])

const hasActiveFilters = computed(() =>
  q.value.trim() !== ''
  || filterOfficeId.value != null
  || filterUnitId.value != null
  || filterPositionId.value != null
  || filterSupervisorId.value != null,
)

function clearPositionIfOutOfScope(): void {
  if (filterPositionId.value == null)
    return
  const position = positions.value.find(item => item.id === filterPositionId.value)
  const unit = position ? units.value.find(item => item.id === position.org_unit_id) : undefined
  const outsideUnit = filterUnitId.value != null && position?.org_unit_id !== filterUnitId.value
  const outsideOffice = filterOfficeId.value != null && unit?.org_office_id !== filterOfficeId.value
  if (!position || outsideUnit || outsideOffice)
    filterPositionId.value = null
}

const officeFilterModel = computed({
  get: () => (filterOfficeId.value == null ? 'all' : String(filterOfficeId.value)),
  set: (value: string | number | null) => {
    filterOfficeId.value = value === 'all' || value == null || value === '' ? null : Number(value)
    if (filterOfficeId.value != null && filterUnitId.value != null) {
      const unit = units.value.find(item => item.id === filterUnitId.value)
      if (unit && unit.org_office_id !== filterOfficeId.value)
        filterUnitId.value = null
    }
    clearPositionIfOutOfScope()
  },
})

const unitFilterModel = computed({
  get: () => (filterUnitId.value == null ? 'all' : String(filterUnitId.value)),
  set: (value: string | number | null) => {
    filterUnitId.value = value === 'all' || value == null || value === '' ? null : Number(value)
    clearPositionIfOutOfScope()
  },
})

const positionFilterModel = computed({
  get: () => (filterPositionId.value == null ? 'all' : String(filterPositionId.value)),
  set: (value: string | number | null) => {
    filterPositionId.value = value === 'all' || value == null || value === '' ? null : Number(value)
  },
})

const supervisorFilterModel = computed({
  get: () => (filterSupervisorId.value == null ? 'all' : String(filterSupervisorId.value)),
  set: (value: string | number | null) => {
    filterSupervisorId.value = value === 'all' || value == null || value === '' ? null : Number(value)
  },
})

async function loadFilterOptions() {
  try {
    const [officeRows, unitRows, positionRows] = await Promise.all([
      orgApi.fetchOffices(),
      orgApi.fetchUnits({ activeOnly: false }),
      orgApi.fetchPositions(),
    ])
    offices.value = officeRows.map(office => ({
      id: office.id,
      name: office.name,
      code: office.code,
    }))
    units.value = unitRows.map(unit => ({
      id: unit.id,
      name: unit.name,
      code: unit.code,
      org_office_id: unit.org_office_id,
    }))
    positions.value = positionRows.map(position => ({
      id: position.id,
      name: position.name,
      code: position.code,
      org_unit_id: position.org_unit_id,
    }))
  }
  catch {
    offices.value = []
    units.value = []
    positions.value = []
  }
}

async function fetchDirectory() {
  loading.value = true
  try {
    const res = await $api<{
      data: OrgStaffListItem[]
      meta: typeof pagination.value & { supervisors?: Array<{ id: number, name: string }> }
    }>('/organizational-structure/meta/directory', {
      query: {
        page: pagination.value.current_page,
        per_page: pagination.value.per_page,
        ...(q.value.trim() ? { q: q.value.trim() } : {}),
        ...(filterOfficeId.value != null ? { org_office_id: filterOfficeId.value } : {}),
        ...(filterUnitId.value != null ? { org_unit_id: filterUnitId.value } : {}),
        ...(filterPositionId.value != null ? { org_position_id: filterPositionId.value } : {}),
        ...(filterSupervisorId.value != null ? { immediate_supervisor_staff_id: filterSupervisorId.value } : {}),
      },
    })
    rows.value = res.data
    pagination.value = {
      current_page: res.meta.current_page,
      last_page: res.meta.last_page,
      per_page: res.meta.per_page,
      total: res.meta.total,
    }
    if (Array.isArray(res.meta.supervisors))
      supervisors.value = res.meta.supervisors
  } catch {
    toast.error('Error al cargar el directorio')
    rows.value = []
  } finally {
    loading.value = false
  }
}

function resetToFirstPageAndFetch() {
  pagination.value.current_page = 1
  void fetchDirectory()
}

function clearFilters() {
  q.value = ''
  filterOfficeId.value = null
  filterUnitId.value = null
  filterPositionId.value = null
  filterSupervisorId.value = null
}

watch(q, () => {
  if (debounceTimer)
    clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => {
    resetToFirstPageAndFetch()
  }, 400)
})

watch([filterOfficeId, filterUnitId, filterPositionId, filterSupervisorId], () => {
  resetToFirstPageAndFetch()
})

function displayName(s: OrgStaffListItem): string {
  if (s.full_name)
    return s.full_name
  return [s.first_name, s.second_name, s.first_last_name, s.second_last_name].filter(Boolean).join(' ')
}

function goToPage(page: number) {
  pagination.value.current_page = page
  void fetchDirectory()
}

function changePerPage(size: number) {
  pagination.value.per_page = size
  pagination.value.current_page = 1
  void fetchDirectory()
}

onMounted(async () => {
  await loadFilterOptions()
  await fetchDirectory()
})
</script>

<template>
  <SettingsLayout :wide="true">
    <div class="w-full flex flex-col gap-4">
      <div class="space-y-1">
        <PageBackButton to="/settings/organizational-structure">
          Módulo
        </PageBackButton>
        <h2 class="text-2xl font-bold tracking-tight">
          Directorio institucional
        </h2>
      </div>

      <Card>
        <CardHeader class="gap-2">
          <CardTitle class="leading-snug">
            Cuadro de ubicación institucional
          </CardTitle>
          <CardDescription class="leading-relaxed">
            Funcionarios con asignación vigente: cargo, área, agencia y datos de contacto.
          </CardDescription>
        </CardHeader>
        <CardContent class="space-y-4">
          <div class="grid grid-cols-1 gap-3 rounded-lg border bg-muted/30 p-4 sm:grid-cols-2 xl:grid-cols-3">
            <div class="flex min-w-0 flex-col gap-1.5">
              <Label for="q" class="text-xs text-muted-foreground">Buscar</Label>
              <Input
                id="q"
                v-model="q"
                class="h-11"
                placeholder="Nombre, correo, teléfono o extensión…"
                autocomplete="off"
              />
            </div>
            <div class="flex min-w-0 flex-col gap-1.5">
              <Label for="foffice" class="text-xs text-muted-foreground">Agencia</Label>
              <ArchivalSingleMultiselect
                id="foffice"
                v-model="officeFilterModel"
                :can-clear="false"
                :options="officeFilterOptions"
                placeholder="Todas las agencias"
                no-options-text="No hay agencias"
                no-results-text="Sin coincidencias"
              />
            </div>
            <div class="flex min-w-0 flex-col gap-1.5">
              <Label for="funit" class="text-xs text-muted-foreground">Área</Label>
              <ArchivalSingleMultiselect
                id="funit"
                v-model="unitFilterModel"
                :can-clear="false"
                :options="unitFilterOptions"
                placeholder="Todas las áreas"
                no-options-text="No hay áreas"
                no-results-text="Sin coincidencias"
              />
            </div>
            <div class="flex min-w-0 flex-col gap-1.5">
              <Label for="fposition" class="text-xs text-muted-foreground">Cargo</Label>
              <ArchivalSingleMultiselect
                id="fposition"
                v-model="positionFilterModel"
                :can-clear="false"
                :options="positionFilterOptions"
                placeholder="Todos los cargos"
                no-options-text="No hay cargos"
                no-results-text="Sin coincidencias"
              />
            </div>
            <div class="flex min-w-0 flex-col gap-1.5">
              <Label for="fsupervisor" class="text-xs text-muted-foreground">Jefe inmediato</Label>
              <ArchivalSingleMultiselect
                id="fsupervisor"
                v-model="supervisorFilterModel"
                :can-clear="false"
                :options="supervisorFilterOptions"
                placeholder="Todos los jefes"
                no-options-text="No hay jefes"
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
            {{ hasActiveFilters ? 'Nadie coincide con los filtros.' : 'No hay funcionarios con ubicación vigente.' }}
          </div>
          <div v-else class="border rounded-lg overflow-hidden">
            <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nombre</TableHead>
                <TableHead>Cargo</TableHead>
                <TableHead>Área</TableHead>
                <TableHead>Agencia</TableHead>
                <TableHead>Contacto</TableHead>
                <TableHead>Jefe inmediato</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow v-for="s in rows" :key="s.id">
                <TableCell class="font-medium">
                  {{ displayName(s) }}
                </TableCell>
                <TableCell>{{ s.current_assignment?.org_position?.name ?? '—' }}</TableCell>
                <TableCell>{{ s.current_assignment?.org_unit?.name ?? '—' }}</TableCell>
                <TableCell>{{ s.current_assignment?.org_office?.name ?? '—' }}</TableCell>
                <TableCell class="text-sm">
                  <div v-if="s.email">
                    {{ s.email }}
                  </div>
                  <div v-if="s.phone || s.extension" class="text-muted-foreground">
                    <span v-if="s.phone">{{ s.phone }}</span>
                    <span v-if="s.extension"> · Ext. {{ s.extension }}</span>
                  </div>
                  <span v-if="!s.email && !s.phone && !s.extension">—</span>
                </TableCell>
                <TableCell class="text-sm">
                  {{
                    s.current_assignment?.immediate_supervisor_staff
                      ? `${s.current_assignment.immediate_supervisor_staff.first_name} ${s.current_assignment.immediate_supervisor_staff.first_last_name}`
                      : '—'
                  }}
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
            item-label="personas"
            :loading="loading"
            @update:page="goToPage"
            @update:per-page="changePerPage"
          />
        </CardContent>
      </Card>
    </div>
  </SettingsLayout>
</template>
