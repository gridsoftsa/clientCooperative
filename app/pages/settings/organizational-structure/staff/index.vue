<script setup lang="ts">
import { toast } from 'vue-sonner'
import { DEFAULT_LIST_PAGE_SIZE } from '~/constants/list-pagination'
import type { OrgStaffListItem } from '~/types/org-structure'

definePageMeta({
  layout: 'default',
  middleware: 'permission',
  permissions: 'estructura_org_ver',
})

const router = useRouter()
const { hasPermission } = usePermissions()
const { $api } = useNuxtApp()
const orgApi = useOrgStructureApi()

const staff = ref<OrgStaffListItem[]>([])
const offices = ref<Array<{ id: number, name: string, code: string }>>([])
const units = ref<Array<{ id: number, name: string, code: string, org_office_id: number }>>([])
const loading = ref(false)
const q = ref('')
const filterOfficeId = ref<number | null>(null)
const filterUnitId = ref<number | null>(null)
let debounceTimer: ReturnType<typeof setTimeout> | null = null
const deactivatingId = ref<number | null>(null)
const deactivateDialogOpen = ref(false)
const pendingDeactivateStaff = ref<OrgStaffListItem | null>(null)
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

const hasActiveFilters = computed(() =>
  q.value.trim() !== ''
  || filterOfficeId.value != null
  || filterUnitId.value != null,
)

const officeFilterModel = computed({
  get: () => (filterOfficeId.value == null ? 'all' : String(filterOfficeId.value)),
  set: (value: string | number | null) => {
    const next = value === 'all' || value == null || value === '' ? null : Number(value)
    filterOfficeId.value = next
    if (next != null && filterUnitId.value != null) {
      const unit = units.value.find(item => item.id === filterUnitId.value)
      if (unit && unit.org_office_id !== next)
        filterUnitId.value = null
    }
  },
})

const unitFilterModel = computed({
  get: () => (filterUnitId.value == null ? 'all' : String(filterUnitId.value)),
  set: (value: string | number | null) => {
    filterUnitId.value = value === 'all' || value == null || value === '' ? null : Number(value)
  },
})

function displayName(s: OrgStaffListItem): string {
  if (s.full_name)
    return s.full_name
  return [s.first_name, s.second_name, s.first_last_name, s.second_last_name].filter(Boolean).join(' ')
}

function displayDocument(s: OrgStaffListItem): string {
  if (!s.document_number) {
    return '—'
  }
  if (s.document_type) {
    return `${s.document_type} ${s.document_number}`
  }
  return s.document_number
}

function locationLabel(assignment: NonNullable<OrgStaffListItem['current_assignment']>): string {
  return [
    assignment.org_office?.name,
    assignment.org_unit?.name,
    assignment.org_position?.name,
  ].filter(Boolean).join(' · ')
}

async function loadLocationOptions() {
  try {
    const [officeRows, unitRows] = await Promise.all([
      orgApi.fetchOffices(),
      orgApi.fetchUnits({ activeOnly: false }),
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
  }
  catch {
    offices.value = []
    units.value = []
  }
}

async function fetchStaff() {
  loading.value = true
  try {
    const res = await $api<{
      data: OrgStaffListItem[]
      meta: { current_page: number, last_page: number, per_page: number, total: number }
    }>('/organizational-structure/org-staff', {
      query: {
        page: pagination.value.current_page,
        per_page: pagination.value.per_page,
        ...(q.value.trim() ? { q: q.value.trim() } : {}),
        ...(filterOfficeId.value != null ? { org_office_id: filterOfficeId.value } : {}),
        ...(filterUnitId.value != null ? { org_unit_id: filterUnitId.value } : {}),
      },
    })
    staff.value = res.data
    pagination.value = res.meta
  } catch {
    toast.error('Error al cargar funcionarios')
    staff.value = []
  } finally {
    loading.value = false
  }
}

function resetToFirstPageAndFetch() {
  pagination.value.current_page = 1
  void fetchStaff()
}

function clearFilters() {
  q.value = ''
  filterOfficeId.value = null
  filterUnitId.value = null
}

watch(q, () => {
  if (debounceTimer)
    clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => {
    resetToFirstPageAndFetch()
  }, 400)
})

watch([filterOfficeId, filterUnitId], () => {
  resetToFirstPageAndFetch()
})

function goToPage(page: number) {
  pagination.value.current_page = page
  void fetchStaff()
}

function changePerPage(size: number) {
  pagination.value.per_page = size
  pagination.value.current_page = 1
  void fetchStaff()
}

const pendingDeactivateName = computed(() => {
  const staff = pendingDeactivateStaff.value
  if (!staff)
    return 'este funcionario'

  return displayName(staff)
})

function askDeactivate(staff: OrgStaffListItem) {
  if (!hasPermission('estructura_org_desactivar') || deactivatingId.value != null)
    return
  pendingDeactivateStaff.value = staff
  deactivateDialogOpen.value = true
}

async function confirmDeactivate() {
  const staff = pendingDeactivateStaff.value
  if (!staff || !hasPermission('estructura_org_desactivar') || deactivatingId.value != null)
    return
  deactivatingId.value = staff.id
  try {
    await $api(`/organizational-structure/org-staff/${staff.id}/deactivate`, { method: 'PATCH' })
    toast.success('Funcionario inactivado')
    deactivateDialogOpen.value = false
    pendingDeactivateStaff.value = null
    await fetchStaff()
  } catch (e: any) {
    toast.error(e?.data?.message || 'No se pudo inactivar')
  } finally {
    deactivatingId.value = null
  }
}

onMounted(async () => {
  await loadLocationOptions()
  await fetchStaff()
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
            Funcionarios
          </h2>
        </div>
        <div class="flex shrink-0 flex-wrap items-center gap-2">
          <TalentPartyList
            kind="employee"
            manage-permission="estructura_org_editar"
            create-permission="estructura_org_crear"
            deactivate-permission="estructura_org_desactivar"
            :show-registry="false"
          />
          <PermissionGate permission="estructura_org_crear">
            <Button @click="router.push('/settings/organizational-structure/staff/create')">
              <Icon name="i-lucide-plus" class="mr-2 h-4 w-4" />
              Registrar funcionario
            </Button>
          </PermissionGate>
        </div>
      </div>

      <Card>
        <CardHeader class="gap-2">
          <CardTitle class="leading-snug">
            Listado de funcionarios
          </CardTitle>
          <CardDescription class="leading-relaxed">
            Personas institucionales, vínculo con usuario del sistema y ubicación organizacional vigente.
          </CardDescription>
        </CardHeader>
        <CardContent class="space-y-4">
          <div class="grid grid-cols-1 gap-3 rounded-lg border bg-muted/30 p-4 sm:grid-cols-2 xl:grid-cols-4">
            <div class="flex min-w-0 flex-col gap-1.5 sm:col-span-2 xl:col-span-1">
              <Label for="sq" class="text-xs text-muted-foreground">Buscar</Label>
              <Input
                id="sq"
                v-model="q"
                class="h-11"
                placeholder="Nombre, documento o usuario…"
                autocomplete="off"
              />
            </div>
            <div class="flex min-w-0 flex-col gap-1.5">
              <Label for="foffice" class="text-xs text-muted-foreground">Ubicación (agencia)</Label>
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
              <Label for="funit" class="text-xs text-muted-foreground">Área vigente</Label>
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
          <div v-else-if="staff.length === 0" class="py-12 text-center text-muted-foreground leading-relaxed">
            {{ hasActiveFilters ? 'Ningún funcionario coincide con los filtros.' : 'No hay funcionarios registrados.' }}
          </div>
          <div v-else class="border rounded-lg overflow-hidden">
            <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nombre</TableHead>
                <TableHead>Documento</TableHead>
                <TableHead>Usuario sistema</TableHead>
                <TableHead>Ubicación vigente</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead class="text-right">
                  Acciones
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow v-for="s in staff" :key="s.id">
                <TableCell class="font-medium">
                  {{ displayName(s) }}
                </TableCell>
                <TableCell>{{ displayDocument(s) }}</TableCell>
                <TableCell>{{ s.user?.email ?? '—' }}</TableCell>
                <TableCell class="max-w-xs whitespace-normal text-sm text-muted-foreground">
                  <div class="min-w-0 space-y-1">
                    <template v-if="s.current_assignment?.org_office || s.current_assignment?.org_unit">
                      <p class="break-words" :title="locationLabel(s.current_assignment)">
                        {{ locationLabel(s.current_assignment) }}
                      </p>
                    </template>
                    <p
                      v-else
                      class="text-amber-600 dark:text-amber-400"
                    >
                      Sin asignación vigente
                    </p>
                    <p
                      v-for="charge in (s.active_temporary_charges ?? [])"
                      :key="charge.id"
                      class="break-words text-xs text-primary"
                      :title="locationLabel(charge)"
                    >
                      Backup: {{ locationLabel(charge) }}
                    </p>
                  </div>
                </TableCell>
                <TableCell>
                  <Badge :variant="s.is_active ? 'default' : 'secondary'">
                    {{ s.is_active ? 'Activo' : 'Inactivo' }}
                  </Badge>
                </TableCell>
                <TableCell class="whitespace-normal text-right">
                  <div class="flex flex-wrap justify-end gap-1">
                    <Button
                      v-if="s.trd_file?.org_unit_id && s.trd_file.archival_file_id"
                      variant="outline"
                      size="sm"
                      class="h-8 gap-1.5 px-2 text-xs"
                      as-child
                    >
                      <NuxtLink :to="`/settings/organizational-structure/staff/${s.id}/archivo`">
                        Ver archivo
                      </NuxtLink>
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      class="h-8 gap-1.5 px-2 text-xs"
                      @click="router.push(`/settings/organizational-structure/staff/${s.id}`)"
                    >
                      Ver
                    </Button>
                    <PermissionGate permission="estructura_org_editar">
                      <Button
                        variant="warning"
                        size="sm"
                        class="h-8 gap-1.5 px-2 text-xs"
                        @click="router.push(`/settings/organizational-structure/staff/${s.id}/edit`)"
                      >
                        Editar
                      </Button>
                    </PermissionGate>
                    <PermissionGate permission="estructura_org_desactivar">
                      <Button
                        v-if="s.is_active"
                        type="button"
                        variant="destructive"
                        size="sm"
                        class="h-8 gap-1.5 px-2 text-xs"
                        :disabled="deactivatingId === s.id"
                        @click="askDeactivate(s)"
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
            item-label="funcionarios"
            :loading="loading"
            @update:page="goToPage"
            @update:per-page="changePerPage"
          />
        </CardContent>
      </Card>
    </div>

    <AlertDialog v-model:open="deactivateDialogOpen">
      <AlertDialogContent class="max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle>Desactivar funcionario</AlertDialogTitle>
          <AlertDialogDescription>
            ¿Está seguro de desactivar a {{ pendingDeactivateName }}? Su cargo, área y agencia se conservan.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel :disabled="deactivatingId != null">
            Cancelar
          </AlertDialogCancel>
          <Button
            type="button"
            variant="destructive"
            :disabled="deactivatingId != null"
            @click="confirmDeactivate"
          >
            Desactivar
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </SettingsLayout>
</template>
