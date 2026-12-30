<script setup lang="ts">
import { toast } from 'vue-sonner'
import TrdImportDialog from '~/components/archival/TrdImportDialog.vue'
import { TRD_VERSION_STATUS_LABELS } from '~/constants/archival-trd'
import { DEFAULT_LIST_PAGE_SIZE } from '~/constants/list-pagination'
import type { TrdTableRow, TrdVersionRow } from '~/types/archival-trd'
import { messageFromFetchError } from '~/utils/http-error-message'

definePageMeta({
  layout: 'default',
  middleware: 'permission',
  permissions: 'trd_tablas_ver',
})

const { $api } = useNuxtApp()
const router = useRouter()

const trdApi = useTrdApi()
const rows = ref<TrdTableRow[]>([])
const loading = ref(false)
const filterQuery = ref('')
const importFile = ref<File | null>(null)
const importPreview = ref<TrdImportPreview | null>(null)
const importPreviewing = ref(false)
let searchDebounce: ReturnType<typeof setTimeout> | null = null

const pagination = ref({
  current_page: 1,
  last_page: 1,
  per_page: DEFAULT_LIST_PAGE_SIZE,
  total: 0,
})

interface TrdImportPreview {
  producer_office_name: string
  producer_office_code: string
  approved_at: string
  series_count: number
  subseries_count: number
  document_types_count: number
  matching_org_unit_id: number | null
  offices: Array<{ id: number, name: string, code: string }>
  org_units: Array<{
    id: number
    name: string
    code: string
    org_office_id: number
    is_document_producer: boolean
    trd_state: 'draft' | 'published' | null
    has_draft: boolean
  }>
}

function latestVersion(row: TrdTableRow): Pick<TrdVersionRow, 'id' | 'trd_table_id' | 'version_number' | 'status'> | undefined {
  return row.latest_version ?? row.versions?.[0]
}

function versionStatusLabel(row: TrdTableRow): string {
  const status = latestVersion(row)?.status
  if (!status) {
    return 'Sin versiones'
  }
  return TRD_VERSION_STATUS_LABELS[status] ?? status
}

function versionStatusVariant(row: TrdTableRow): 'default' | 'secondary' | 'outline' {
  const status = latestVersion(row)?.status
  if (status === 'active') {
    return 'default'
  }
  if (status === 'draft') {
    return 'outline'
  }
  return 'secondary'
}

async function fetchTables() {
  loading.value = true
  try {
    const q: Record<string, string | number> = {
      page: pagination.value.current_page,
      per_page: pagination.value.per_page,
    }
    const search = filterQuery.value.trim()
    if (search) {
      q.q = search
    }
    const res = await $api<{
      data: TrdTableRow[]
      meta: { current_page: number, last_page: number, per_page: number, total: number }
    }>('/archival/trd-tables', { query: q })
    rows.value = res.data
    pagination.value = {
      current_page: res.meta.current_page,
      last_page: res.meta.last_page,
      per_page: res.meta.per_page,
      total: res.meta.total,
    }
  } catch {
    toast.error('No se pudieron cargar las tablas TRD')
    rows.value = []
  } finally {
    loading.value = false
  }
}

function resetToFirstPageAndFetch() {
  pagination.value.current_page = 1
  void fetchTables()
}

function goToPage(page: number) {
  pagination.value.current_page = page
  void fetchTables()
}

function changePerPage(size: number) {
  pagination.value.per_page = size
  pagination.value.current_page = 1
  void fetchTables()
}

function clearFilters() {
  filterQuery.value = ''
}

watch(filterQuery, () => {
  if (searchDebounce) {
    clearTimeout(searchDebounce)
  }
  searchDebounce = setTimeout(() => {
    resetToFirstPageAndFetch()
  }, 400)
})

async function onImportFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0] ?? null
  input.value = ''

  if (!file) {
    toast.error('No se pudo leer el archivo seleccionado.')
    return
  }

  if (!file.name.toLowerCase().endsWith('.xlsx')) {
    toast.error('Use el Excel de la TRD en formato .xlsx (ADM-GD-FO-01).')
    return
  }

  importFile.value = file
  importPreview.value = null
  importPreviewing.value = true

  const body = new FormData()
  body.append('file', file)

  try {
    const res = await $api<{ data: TrdImportPreview }>('/archival/trd-tables/import-preview', {
      method: 'POST',
      body,
    })
    importPreview.value = res.data
  } catch (error: unknown) {
    importFile.value = null
    toast.error(messageFromFetchError(error, 'No se pudo leer el Excel'))
  } finally {
    importPreviewing.value = false
  }
}

function clearImport() {
  importFile.value = null
  importPreview.value = null
}

async function onImported(tableId: number) {
  clearImport()
  await fetchTables()
  await router.push(trdApi.tablePath(tableId))
}

onMounted(fetchTables)
</script>

<template>
  <SettingsLayout :wide="true" hide-intro>
    <div class="w-full flex flex-col gap-4">
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div class="space-y-1">
          <h2 class="text-2xl font-bold tracking-tight">
            Tablas de retención documental
          </h2>
        </div>
        <div class="flex shrink-0 flex-wrap gap-2">
          <Button variant="outline" @click="router.push('/settings/archival/trd/consult')">
            TRD vigente
          </Button>
          <PermissionGate :all-permissions="['trd_tablas_editar', 'trd_catalogo_editar']">
            <Button
              as="label"
              variant="outline"
              :class="importPreviewing ? 'pointer-events-none opacity-60' : 'cursor-pointer'"
            >
              <input
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                class="sr-only"
                :disabled="importPreviewing"
                @change="onImportFile"
              >
              <Icon v-if="importPreviewing" name="i-lucide-loader-2" class="mr-2 h-4 w-4 animate-spin" />
              <Icon v-else name="i-lucide-file-spreadsheet" class="mr-2 h-4 w-4" />
              Importar Excel
            </Button>
          </PermissionGate>
          <PermissionGate permission="trd_tablas_editar">
            <Button @click="router.push('/settings/archival/trd/create')">
              <Icon name="i-lucide-plus" class="mr-2 h-4 w-4" />
              Nueva tabla TRD
            </Button>
          </PermissionGate>
        </div>
      </div>

      <TrdImportDialog
        v-if="importFile && importPreview"
        :file="importFile"
        :preview="importPreview"
        @cancel="clearImport"
        @imported="onImported"
      />

      <Card>
        <CardHeader class="gap-2">
          <CardTitle class="leading-snug">
            Listado de tablas
          </CardTitle>
          <CardDescription class="leading-relaxed">
            Una tabla por área productora. Busque por área, código o agencia.
          </CardDescription>
        </CardHeader>
        <CardContent class="space-y-4">
          <div class="grid grid-cols-1 gap-3 rounded-lg border bg-muted/30 p-4 sm:grid-cols-[1fr_auto]">
            <div class="flex min-w-0 flex-col gap-1.5">
              <Label for="trd-search" class="text-xs text-muted-foreground">Buscar</Label>
              <Input
                id="trd-search"
                v-model="filterQuery"
                class="h-11"
                placeholder="Área, código o agencia…"
                autocomplete="off"
              />
            </div>
            <div class="flex min-w-0 flex-col gap-1.5">
              <Label class="text-xs text-transparent select-none" aria-hidden="true">Limpiar</Label>
              <Button
                type="button"
                variant="outline"
                class="h-11 w-full sm:w-auto"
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
            {{ filterQuery.trim()
              ? 'Ninguna tabla coincide con la búsqueda.'
              : 'No hay tablas TRD. Cree un área como productora documental y luego cree la tabla aquí.' }}
          </div>
          <div v-else class="border rounded-lg overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Área productora</TableHead>
                  <TableHead>Código</TableHead>
                  <TableHead>Agencia</TableHead>
                  <TableHead>Versiones</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead class="text-right">
                    Acciones
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow
                  v-for="r in rows"
                  :key="r.id"
                  class="cursor-pointer hover:bg-muted/50"
                  @click="router.push(trdApi.tablePath(r.id))"
                >
                  <TableCell class="font-medium">
                    {{ r.org_unit?.name ?? '—' }}
                  </TableCell>
                  <TableCell class="font-mono text-sm">
                    {{ r.org_unit?.code ?? '—' }}
                  </TableCell>
                  <TableCell class="text-sm text-muted-foreground max-w-[220px] truncate" :title="r.org_unit?.org_office?.name ?? ''">
                    {{ r.org_unit?.org_office?.name ?? '—' }}
                  </TableCell>
                  <TableCell class="tabular-nums">
                    {{ r.versions_count ?? 0 }}
                  </TableCell>
                  <TableCell>
                    <Badge :variant="versionStatusVariant(r)">
                      {{ versionStatusLabel(r) }}
                    </Badge>
                  </TableCell>
                  <TableCell class="text-right">
                    <Button variant="outline" size="sm" class="h-8 gap-1.5 px-2 text-xs" @click.stop="router.push(trdApi.tablePath(r.id))">
                      Ver versiones
                      <Icon name="i-lucide-chevron-right" class="h-4 w-4" />
                    </Button>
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
            item-label="tablas"
            :loading="loading"
            @update:page="goToPage"
            @update:per-page="changePerPage"
          />
        </CardContent>
      </Card>
    </div>
  </SettingsLayout>
</template>
