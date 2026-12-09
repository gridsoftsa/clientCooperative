<script setup lang="ts">
import { toast } from 'vue-sonner'
import { DEFAULT_LIST_PAGE_SIZE } from '~/constants/list-pagination'

definePageMeta({
  layout: 'default',
  middleware: 'permission',
  permissions: ['estructura_org_ver', 'grupos_trabajo_ver'],
})

const router = useRouter()
const { $api } = useNuxtApp()
const { hasAnyPermission } = usePermissions()

const kindOpts = useOrgWorkGroupKindOptions()

interface WorkGroupRow {
  id: number
  name: string
  code: string | null
  group_kind?: string | null
  description?: string | null
  is_active: boolean
  members_count?: number
}

const rows = ref<WorkGroupRow[]>([])
const loading = ref(true)
const q = ref('')
const filterKind = ref<string | null>(null)
const filterStatus = ref<'all' | 'active' | 'inactive'>('all')
let searchDebounce: ReturnType<typeof setTimeout> | null = null
const pagination = ref({
  current_page: 1,
  last_page: 1,
  per_page: DEFAULT_LIST_PAGE_SIZE,
  total: 0,
})

const kindFilterOptions = computed(() => [
  { value: 'all', label: 'Todos los tipos' },
  ...kindOpts.options.value.map(option => ({
    value: option.value,
    label: option.label,
  })),
])

const statusFilterOptions = [
  { value: 'all', label: 'Todos' },
  { value: 'active', label: 'Activos' },
  { value: 'inactive', label: 'Inactivos' },
]

const hasActiveFilters = computed(() =>
  q.value.trim() !== ''
  || filterKind.value != null
  || filterStatus.value !== 'all',
)

const kindFilterModel = computed({
  get: () => filterKind.value ?? 'all',
  set: (value: string | number | null) => {
    filterKind.value = value === 'all' || value == null || value === '' ? null : String(value)
  },
})

const statusFilterModel = computed({
  get: () => filterStatus.value,
  set: (value: string | number | null) => {
    filterStatus.value = value === 'inactive' ? 'inactive' : value === 'active' ? 'active' : 'all'
  },
})

function kindLabel(kind: string | null | undefined): string {
  if (!kind) {
    return '—'
  }
  return kindOpts.labelForValue(kind)
}

async function load() {
  loading.value = true
  try {
    const res = await $api<{
      data: WorkGroupRow[]
      meta: { current_page: number, last_page: number, per_page: number, total: number }
    }>('/organizational-structure/org-work-groups', {
      query: {
        page: pagination.value.current_page,
        per_page: pagination.value.per_page,
        ...(q.value.trim() ? { q: q.value.trim() } : {}),
        ...(filterKind.value ? { group_kind: filterKind.value } : {}),
        ...(filterStatus.value === 'active' ? { is_active: 1 } : {}),
        ...(filterStatus.value === 'inactive' ? { is_active: 0 } : {}),
      },
    })
    rows.value = res.data
    pagination.value = res.meta
  } catch {
    toast.error('No se pudieron cargar los grupos')
    rows.value = []
  } finally {
    loading.value = false
  }
}

async function softDeleteRow(id: number) {
  if (!hasAnyPermission(['grupos_trabajo_eliminar', 'estructura_org_editar'])) {
    toast.error('Sin permiso para eliminar')
    return
  }
  if (!confirm('¿Eliminar este grupo? (se conserva en historial)')) {
    return
  }
  try {
    await $api(`/organizational-structure/org-work-groups/${id}`, { method: 'DELETE' })
    toast.success('Grupo eliminado')
    await load()
  } catch (e: any) {
    toast.error(e?.data?.message || 'No se pudo eliminar')
  }
}

function resetToFirstPageAndLoad() {
  pagination.value.current_page = 1
  void load()
}

function clearFilters() {
  q.value = ''
  filterKind.value = null
  filterStatus.value = 'all'
}

watch(q, () => {
  if (searchDebounce)
    clearTimeout(searchDebounce)
  searchDebounce = setTimeout(() => {
    resetToFirstPageAndLoad()
  }, 400)
})

watch([filterKind, filterStatus], () => {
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

onMounted(async () => {
  await kindOpts.fetchOptions()
  await load()
})
</script>

<template>
  <SettingsLayout :wide="true">
    <div class="w-full flex flex-col gap-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="text-2xl font-bold tracking-tight">
          Grupos de trabajo y comités
        </h2>
        <div class="flex flex-wrap gap-2">
          <Button variant="outline" class="shrink-0" @click="router.push('/settings/organizational-structure')">
            <Icon name="i-lucide-arrow-left" class="mr-2 h-4 w-4" />
            Volver
          </Button>
          <PermissionGate :any-permission="['estructura_org_editar', 'grupos_trabajo_crear']">
            <Button class="shrink-0" @click="router.push('/settings/organizational-structure/work-groups/create')">
              <Icon name="i-lucide-plus" class="mr-2 h-4 w-4" />
              Nuevo grupo
            </Button>
          </PermissionGate>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Listado de grupos y comités</CardTitle>
          <CardDescription class="leading-relaxed">
            Equipos transversales (comités de archivo, crédito, riesgos, seguridad de la información, etc.) con integrantes de distintas áreas.
          </CardDescription>
        </CardHeader>
        <CardContent class="space-y-4">
          <div class="grid grid-cols-1 gap-3 rounded-lg border bg-muted/30 p-4 sm:grid-cols-2 xl:grid-cols-4">
            <div class="flex min-w-0 flex-col gap-1.5">
              <Label for="wg-q" class="text-xs text-muted-foreground">Buscar</Label>
              <Input
                id="wg-q"
                v-model="q"
                class="h-11"
                placeholder="Nombre o código…"
                autocomplete="off"
              />
            </div>
            <div class="flex min-w-0 flex-col gap-1.5">
              <Label for="wg-kind" class="text-xs text-muted-foreground">Tipo</Label>
              <ArchivalSingleMultiselect
                id="wg-kind"
                v-model="kindFilterModel"
                :can-clear="false"
                :options="kindFilterOptions"
                placeholder="Todos los tipos"
                no-options-text="No hay tipos"
                no-results-text="Sin coincidencias"
              />
            </div>
            <div class="flex min-w-0 flex-col gap-1.5">
              <Label for="wg-status" class="text-xs text-muted-foreground">Estado</Label>
              <ArchivalSingleMultiselect
                id="wg-status"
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
            {{ hasActiveFilters ? 'Ningún grupo coincide con los filtros.' : 'No hay grupos registrados.' }}
          </div>
          <div v-else class="border rounded-lg overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nombre</TableHead>
                  <TableHead>Código</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead class="text-center">
                    Miembros
                  </TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead class="text-right">
                    Acciones
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow v-for="g in rows" :key="g.id">
                  <TableCell class="font-medium">
                    {{ g.name }}
                  </TableCell>
                  <TableCell class="text-muted-foreground">
                    {{ g.code ?? '—' }}
                  </TableCell>
                  <TableCell class="text-sm">
                    {{ kindLabel(g.group_kind) }}
                  </TableCell>
                  <TableCell class="text-center tabular-nums">
                    {{ g.members_count ?? 0 }}
                  </TableCell>
                  <TableCell>
                    <Badge :variant="g.is_active ? 'default' : 'secondary'">
                      {{ g.is_active ? 'Activo' : 'Inactivo' }}
                    </Badge>
                  </TableCell>
                  <TableCell class="text-right">
                    <div class="flex justify-end gap-1">
                      <PermissionGate :any-permission="['estructura_org_editar', 'grupos_trabajo_editar']">
                        <Button
                          variant="warning"
                          size="sm"
                          class="h-8 gap-1.5 px-2 text-xs"
                          @click="router.push(`/settings/organizational-structure/work-groups/${g.id}/edit`)"
                        >
                          Editar
                        </Button>
                      </PermissionGate>
                      <PermissionGate :any-permission="['estructura_org_editar', 'grupos_trabajo_eliminar']">
                        <Button
                          variant="destructive"
                          size="sm"
                          class="h-8 gap-1.5 px-2 text-xs"
                          @click="softDeleteRow(g.id)"
                        >
                          Eliminar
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
            item-label="grupos"
            :loading="loading"
            @update:page="goToPage"
            @update:per-page="changePerPage"
          />
        </CardContent>
      </Card>
    </div>
  </SettingsLayout>
</template>
