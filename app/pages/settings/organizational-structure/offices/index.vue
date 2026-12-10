<script setup lang="ts">
import { toast } from 'vue-sonner'
import { DEFAULT_LIST_PAGE_SIZE } from '~/constants/list-pagination'
import { ORG_OFFICE_TYPE_OPTIONS } from '~/constants/org-structure'
import type { OrgOffice } from '~/types/org-structure'

definePageMeta({
  layout: 'default',
  middleware: 'permission',
  permissions: ['estructura_org_ver', 'sucursales_ver'],
})

const { $api } = useNuxtApp()
const router = useRouter()
const { hasAnyPermission } = usePermissions()

function officeTypeLabel(type: string): string {
  return ORG_OFFICE_TYPE_OPTIONS.find(o => o.value === type)?.label ?? type
}

const offices = ref<OrgOffice[]>([])
const cityOptions = ref<string[]>([])
const loading = ref(false)
const filterQuery = ref('')
const filterType = ref<'all' | OrgOffice['office_type']>('all')
const filterCity = ref('all')
const filterStatus = ref<'all' | 'active' | 'inactive'>('all')
const deactivatingId = ref<number | null>(null)
const deactivateDialogOpen = ref(false)
const pendingDeactivateOffice = ref<OrgOffice | null>(null)
let searchDebounce: ReturnType<typeof setTimeout> | null = null
const pagination = ref({
  current_page: 1,
  last_page: 1,
  per_page: DEFAULT_LIST_PAGE_SIZE,
  total: 0,
})

const typeFilterOptions = [
  { value: 'all', label: 'Todos' },
  ...ORG_OFFICE_TYPE_OPTIONS.map(option => ({ value: option.value, label: option.label })),
]

const statusFilterOptions = [
  { value: 'all', label: 'Todas' },
  { value: 'active', label: 'Activas' },
  { value: 'inactive', label: 'Inactivas' },
]

const cityFilterOptions = computed(() => [
  { value: 'all', label: 'Todas' },
  ...cityOptions.value.map(city => ({ value: city, label: city })),
])

const hasActiveFilters = computed(() =>
  filterQuery.value.trim() !== ''
  || filterType.value !== 'all'
  || filterCity.value !== 'all'
  || filterStatus.value !== 'all',
)

async function fetchOffices() {
  loading.value = true
  try {
    const query: Record<string, string | number> = {
      page: pagination.value.current_page,
      per_page: pagination.value.per_page,
    }
    const search = filterQuery.value.trim()
    if (search !== '')
      query.q = search
    if (filterType.value !== 'all')
      query.office_type = filterType.value
    if (filterCity.value !== 'all')
      query.city = filterCity.value
    if (filterStatus.value === 'active')
      query.is_active = 1
    if (filterStatus.value === 'inactive')
      query.is_active = 0
    const res = await $api<{
      data: OrgOffice[]
      meta: {
        current_page: number
        last_page: number
        per_page: number
        total: number
        cities?: string[]
      }
    }>(
      '/organizational-structure/org-offices',
      { query },
    )
    offices.value = res.data
    pagination.value = {
      current_page: res.meta.current_page,
      last_page: res.meta.last_page,
      per_page: res.meta.per_page,
      total: res.meta.total,
    }
    if (Array.isArray(res.meta.cities))
      cityOptions.value = res.meta.cities
  } catch {
    toast.error('Error al cargar agencias')
    offices.value = []
    pagination.value = { ...pagination.value, current_page: 1, last_page: 1, total: 0 }
  } finally {
    loading.value = false
  }
}

function resetToFirstPageAndFetch() {
  pagination.value.current_page = 1
  void fetchOffices()
}

function clearFilters() {
  filterQuery.value = ''
  filterType.value = 'all'
  filterCity.value = 'all'
  filterStatus.value = 'all'
}

watch(filterQuery, () => {
  if (searchDebounce)
    clearTimeout(searchDebounce)
  searchDebounce = setTimeout(() => {
    resetToFirstPageAndFetch()
  }, 400)
})

watch([filterType, filterCity, filterStatus], () => {
  resetToFirstPageAndFetch()
})

function goToPage(page: number) {
  pagination.value.current_page = page
  void fetchOffices()
}

function changePerPage(size: number) {
  pagination.value.per_page = size
  pagination.value.current_page = 1
  void fetchOffices()
}

function askDeactivateOffice(office: OrgOffice) {
  if (!hasAnyPermission(['estructura_org_desactivar', 'sucursales_eliminar', 'sucursales_editar']) || deactivatingId.value != null)
    return
  pendingDeactivateOffice.value = office
  deactivateDialogOpen.value = true
}

async function confirmDeactivateOffice(reason: string) {
  const office = pendingDeactivateOffice.value
  if (!office || !hasAnyPermission(['estructura_org_desactivar', 'sucursales_eliminar', 'sucursales_editar']) || deactivatingId.value != null)
    return
  deactivatingId.value = office.id
  try {
    await $api(`/organizational-structure/org-offices/${office.id}/deactivate`, {
      method: 'PATCH',
      body: {
        deactivation_reason: reason.trim() === '' ? null : reason.trim(),
      },
    })
    toast.success('Agencia inactivada')
    deactivateDialogOpen.value = false
    pendingDeactivateOffice.value = null
    await fetchOffices()
  } catch (e: any) {
    toast.error(e?.data?.message || 'No se pudo inactivar')
  } finally {
    deactivatingId.value = null
  }
}

onMounted(() => {
  fetchOffices()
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
            Agencias
          </h2>
        </div>
        <div class="shrink-0">
          <PermissionGate :any-permission="['estructura_org_crear', 'sucursales_crear']">
            <Button @click="router.push('/settings/organizational-structure/offices/create')">
              <Icon name="i-lucide-plus" class="mr-2 h-4 w-4" />
              Nueva agencia
            </Button>
          </PermissionGate>
        </div>
      </div>

      <Card>
        <CardHeader class="gap-2">
          <CardTitle class="leading-snug">
            Listado de agencias
          </CardTitle>
          <CardDescription class="leading-relaxed">
            Misma sede operativa que en Configuración → Sucursales (nombre, código, ciudad y estado activo se mantienen alineados).
          </CardDescription>
        </CardHeader>
        <CardContent class="space-y-4">
          <div class="grid grid-cols-1 gap-3 rounded-lg border bg-muted/30 p-4 sm:grid-cols-2 xl:grid-cols-5">
            <div class="flex min-w-0 flex-col gap-1.5 sm:col-span-2 xl:col-span-1">
              <Label for="fsearch" class="text-xs text-muted-foreground">Buscar</Label>
              <Input
                id="fsearch"
                v-model="filterQuery"
                class="h-11"
                placeholder="Nombre o código…"
                autocomplete="off"
              />
            </div>
            <div class="flex min-w-0 flex-col gap-1.5">
              <Label for="ftype" class="text-xs text-muted-foreground">Tipo</Label>
              <ArchivalSingleMultiselect
                id="ftype"
                v-model="filterType"
                :can-clear="false"
                :searchable="false"
                :options="typeFilterOptions"
                placeholder="Todos"
              />
            </div>
            <div class="flex min-w-0 flex-col gap-1.5">
              <Label for="fcity" class="text-xs text-muted-foreground">Ciudad</Label>
              <ArchivalSingleMultiselect
                id="fcity"
                v-model="filterCity"
                :can-clear="false"
                :options="cityFilterOptions"
                placeholder="Todas"
                no-options-text="No hay ciudades"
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
                placeholder="Todas"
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
          <div v-else-if="offices.length === 0" class="py-12 text-center text-muted-foreground leading-relaxed">
            {{ hasActiveFilters ? 'Ninguna agencia coincide con los filtros.' : 'No hay agencias registradas.' }}
          </div>
          <div v-else class="border rounded-lg overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nombre</TableHead>
                  <TableHead>Código</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead>Ciudad</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead class="text-right">
                    Acciones
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow v-for="o in offices" :key="o.id">
                  <TableCell class="font-medium">
                    {{ o.name }}
                  </TableCell>
                  <TableCell>{{ o.code }}</TableCell>
                  <TableCell>{{ officeTypeLabel(o.office_type) }}</TableCell>
                  <TableCell>{{ o.city ?? '—' }}</TableCell>
                  <TableCell>
                    <Badge :variant="o.is_active ? 'default' : 'secondary'">
                      {{ o.is_active ? 'Activa' : 'Inactiva' }}
                    </Badge>
                  </TableCell>
                  <TableCell class="text-right">
                    <div class="flex flex-wrap justify-end gap-1">
                      <PermissionGate :any-permission="['estructura_org_editar', 'sucursales_editar']">
                        <Button
                          variant="outline"
                          size="sm"
                          class="h-8 gap-1.5 px-2 text-xs"
                          @click="router.push(`/settings/organizational-structure/offices/${o.id}/edit`)"
                        >
                          Editar
                        </Button>
                      </PermissionGate>
                      <PermissionGate :any-permission="['estructura_org_desactivar', 'sucursales_eliminar', 'sucursales_editar']">
                        <Button
                          v-if="o.is_active"
                          type="button"
                          variant="destructive"
                          size="sm"
                          class="h-8 gap-1.5 px-2 text-xs"
                          :disabled="deactivatingId === o.id"
                          @click="askDeactivateOffice(o)"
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
            item-label="agencias"
            :loading="loading"
            @update:page="goToPage"
            @update:per-page="changePerPage"
          />
        </CardContent>
      </Card>
    </div>
    <ConfirmWithReasonDialog
      v-model:open="deactivateDialogOpen"
      title="Desactivar agencia"
      :description="`¿Está seguro de desactivar la agencia ${pendingDeactivateOffice?.name ?? ''}?`"
      reason-label="Motivo"
      reason-placeholder="Puede indicar por qué se desactiva"
      confirm-text="Desactivar"
      cancel-text="Cancelar"
      :min-length="0"
      :loading="deactivatingId != null"
      @confirm="confirmDeactivateOffice"
    />
  </SettingsLayout>
</template>
