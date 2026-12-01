<script setup lang="ts">
import { watchDebounced } from '@vueuse/core'
import { toast } from 'vue-sonner'
import { DEFAULT_LIST_PAGE_SIZE, LIST_PAGE_SIZE_OPTIONS } from '~/constants/list-pagination'
import { messageFromFetchError } from '~/utils/http-error-message'

definePageMeta({
  layout: 'default',
  middleware: 'permission',
  permissions: [
    'auditoria_ver',
    'trd_auditoria_ver',
    'expedientes_ver',
    'ventanilla_ver',
    'workflow_ver',
    'estructura_org_ver',
    'comunicados_ver',
  ],
})

type AuditArea = {
  value: string
  label: string
}

type AuditRow = {
  id: string
  area: string
  area_label: string
  action: string
  action_label: string
  subject: string
  description: string
  actor_name: string | null
  created_at: string | null
}

type AuditMeta = {
  current_page: number
  last_page: number
  per_page: number
  total: number
  area: string
  area_label: string
}

const route = useRoute()
const { $api } = useNuxtApp()

const areas = ref<AuditArea[]>([])
const rows = ref<AuditRow[]>([])
const loading = ref(false)
const loadingAreas = ref(true)
const area = ref('all')
const search = ref('')
const dateFrom = ref('')
const dateTo = ref('')
const pagination = ref<AuditMeta>({
  current_page: 1,
  last_page: 1,
  per_page: DEFAULT_LIST_PAGE_SIZE,
  total: 0,
  area: 'all',
  area_label: 'Toda la gestión documental',
})

const perPageOptions = LIST_PAGE_SIZE_OPTIONS

const tabs = computed(() => {
  const specific = areas.value.map(item => ({ value: item.value, label: item.label }))
  if (specific.length <= 1) {
    return specific
  }

  return [{ value: 'all', label: 'Todo' }, ...specific]
})

function actionBadgeVariant(action: string): 'default' | 'secondary' | 'destructive' | 'outline' {
  if (action.includes('delet') || action.includes('anul') || action.includes('cancel') || action.includes('reject')) {
    return 'destructive'
  }
  if (action === 'updated' || action.includes('updat') || action.includes('edit')) {
    return 'secondary'
  }
  if (action === 'created' || action.includes('creat') || action.includes('archiv')) {
    return 'default'
  }

  return 'outline'
}

function formatWhen(iso: string | null): string {
  if (!iso) {
    return '—'
  }
  try {
    return new Date(iso).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' })
  } catch {
    return iso
  }
}

async function loadAreas(): Promise<void> {
  loadingAreas.value = true
  try {
    const response = await $api<{ data: AuditArea[] }>('/gestion-documental/audit/areas')
    areas.value = response.data ?? []
    const requested = typeof route.query.area === 'string' ? route.query.area : ''
    const available = new Set(tabs.value.map(item => item.value))
    area.value = available.has(requested) ? requested : (tabs.value[0]?.value ?? 'all')
  } catch (error: unknown) {
    toast.error(messageFromFetchError(error, 'No se pudieron cargar las áreas de auditoría.'))
    areas.value = []
  } finally {
    loadingAreas.value = false
  }
}

async function loadRows(page = 1): Promise<void> {
  if (dateFrom.value && dateTo.value && dateFrom.value > dateTo.value) {
    toast.error('La fecha inicial no puede ser posterior a la final.')
    return
  }

  loading.value = true
  try {
    const query: Record<string, string | number> = {
      area: area.value,
      page,
      per_page: pagination.value.per_page,
    }
    if (search.value.trim()) {
      query.search = search.value.trim()
    }
    if (dateFrom.value) {
      query.date_from = dateFrom.value
    }
    if (dateTo.value) {
      query.date_to = dateTo.value
    }
    const response = await $api<{ data: AuditRow[], meta: AuditMeta }>('/gestion-documental/audit', { query })
    rows.value = response.data ?? []
    pagination.value = response.meta
  } catch (error: unknown) {
    toast.error(messageFromFetchError(error, 'No se pudo cargar la auditoría.'))
    rows.value = []
  } finally {
    loading.value = false
  }
}

function selectArea(value: string): void {
  if (value === area.value) {
    return
  }
  area.value = value
  pagination.value.current_page = 1
  void loadRows(1)
}

function goPage(page: number): void {
  void loadRows(page)
}

function clearFilters(): void {
  search.value = ''
  dateFrom.value = ''
  dateTo.value = ''
  area.value = tabs.value[0]?.value ?? 'all'
  pagination.value.current_page = 1
  pagination.value.per_page = DEFAULT_LIST_PAGE_SIZE
  void loadRows(1)
}

watchDebounced([search, dateFrom, dateTo], () => {
  pagination.value.current_page = 1
  void loadRows(1)
}, { debounce: 400 })

watch(
  () => pagination.value.per_page,
  (next, prev) => {
    if (prev === undefined || next === prev) {
      return
    }
    pagination.value.current_page = 1
    void loadRows(1)
  },
)

onMounted(async () => {
  await loadAreas()
  await loadRows(1)
})
</script>

<template>
  <div class="mx-auto flex w-full max-w-[1600px] flex-col gap-6 px-4 pb-16 pt-2 sm:px-6 lg:px-8">
    <div class="flex flex-wrap items-start justify-between gap-4 border-b border-border/80 pb-6">
      <div class="max-w-3xl space-y-2">
        <div class="flex items-center gap-2 text-sm text-muted-foreground">
          <Icon name="i-lucide-scroll-text" class="h-4 w-4 shrink-0" />
          <span>Traza de actividad</span>
        </div>
        <h1 class="text-2xl font-bold tracking-tight sm:text-3xl">
          Auditoría
        </h1>
        <p class="text-sm leading-relaxed text-muted-foreground sm:text-base">
          Consulte quién hizo qué en gestión documental y cuándo. Filtre por área, fechas o texto.
          El registro cubre ventanilla, workflow, expedientes, estructura, TRD y comunicados.
        </p>
      </div>
      <Button variant="outline" size="sm" class="shrink-0" :disabled="loading" @click="loadRows(pagination.current_page)">
        <Icon name="i-lucide-refresh-cw" :class="['mr-2 h-4 w-4', loading && 'animate-spin']" />
        Actualizar
      </Button>
    </div>

    <Card class="shadow-sm">
      <CardHeader class="gap-1 pb-2">
        <CardTitle class="text-lg">
          Historial de eventos
        </CardTitle>
        <CardDescription class="leading-relaxed">
          {{ pagination.area_label || 'Toda la gestión documental' }}. Acciones de solo lectura sobre los módulos que tiene habilitados.
        </CardDescription>
      </CardHeader>
      <CardContent class="space-y-6">
        <div class="flex flex-col gap-4 rounded-lg border bg-muted/30 p-4 sm:p-5">
          <div class="grid gap-4 lg:grid-cols-12 lg:items-end">
            <div class="grid min-w-0 gap-1.5 lg:col-span-4">
              <Label for="gd-audit-search" class="leading-snug">Buscar</Label>
              <Input
                id="gd-audit-search"
                v-model="search"
                placeholder="Radicado, expediente, descripción o tipo"
              />
            </div>
            <div class="min-w-0 lg:col-span-4">
              <DateRangeStringPicker
                id="gd-audit-dates"
                label="Rango de fechas"
                v-model:from="dateFrom"
                v-model:to="dateTo"
                placeholder-text="Cualquier fecha"
                compact
              />
            </div>
            <div class="grid min-w-0 gap-1.5 lg:col-span-2">
              <Label for="gd-audit-area" class="leading-snug">Área</Label>
              <Select :model-value="area" :disabled="loadingAreas || tabs.length === 0" @update:model-value="selectArea(String($event))">
                <SelectTrigger id="gd-audit-area" class="w-full min-w-0">
                  <SelectValue placeholder="Todas" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem
                    v-for="tab in tabs"
                    :key="tab.value"
                    :value="tab.value"
                  >
                    {{ tab.label }}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div class="grid min-w-0 gap-1.5 lg:col-span-2">
              <Label for="gd-audit-per-page" class="leading-snug">Por página</Label>
              <Select
                :model-value="String(pagination.per_page)"
                @update:model-value="(value) => { pagination.per_page = Number(value) }"
              >
                <SelectTrigger id="gd-audit-per-page" class="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem
                    v-for="size in perPageOptions"
                    :key="size"
                    :value="String(size)"
                  >
                    {{ size }} filas
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div class="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" size="sm" @click="clearFilters">
              <Icon name="i-lucide-filter-x" class="mr-2 h-4 w-4" />
              Limpiar filtros
            </Button>
          </div>
        </div>

        <div
          v-if="!loading && pagination.total > 0"
          class="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground"
        >
          <span>
            <span class="font-medium text-foreground">{{ pagination.total }}</span>
            evento(s) · página
            <span class="font-medium text-foreground">{{ pagination.current_page }}</span>
            de
            <span class="font-medium text-foreground">{{ pagination.last_page }}</span>
          </span>
        </div>

        <div v-if="loading || loadingAreas" class="flex items-center justify-center py-16">
          <Icon name="i-lucide-loader-2" class="h-9 w-9 animate-spin text-muted-foreground" />
        </div>
        <div v-else-if="rows.length === 0" class="rounded-lg border border-dashed py-14 text-center">
          <Icon name="i-lucide-inbox" class="mx-auto mb-3 h-10 w-10 text-muted-foreground/70" />
          <p class="font-medium text-foreground">
            Sin resultados
          </p>
          <p class="mx-auto mt-1 max-w-md text-sm leading-relaxed text-muted-foreground">
            No hay eventos con los filtros actuales. Amplíe fechas o quite filtros para ver más registros.
          </p>
        </div>
        <div v-else class="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow class="hover:bg-transparent">
                <TableHead class="min-w-[9rem] whitespace-nowrap">
                  Fecha
                </TableHead>
                <TableHead class="w-[10rem] whitespace-nowrap">
                  Acción
                </TableHead>
                <TableHead class="min-w-[8rem]">
                  Área
                </TableHead>
                <TableHead class="min-w-[12rem]">
                  Registro
                </TableHead>
                <TableHead class="min-w-[10rem]">
                  Usuario
                </TableHead>
                <TableHead class="min-w-[14rem]">
                  Resumen
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow
                v-for="row in rows"
                :key="row.id"
                class="transition-colors hover:bg-muted/40"
              >
                <TableCell class="align-top text-sm tabular-nums text-muted-foreground">
                  <time :title="row.created_at ?? undefined">{{ formatWhen(row.created_at) }}</time>
                </TableCell>
                <TableCell class="align-top">
                  <Badge :variant="actionBadgeVariant(row.action)" class="whitespace-nowrap font-normal">
                    {{ row.action_label }}
                  </Badge>
                </TableCell>
                <TableCell class="align-top text-sm text-foreground">
                  {{ row.area_label }}
                </TableCell>
                <TableCell class="align-top text-sm font-medium text-foreground">
                  {{ row.subject || '—' }}
                </TableCell>
                <TableCell class="align-top text-sm">
                  <span v-if="row.actor_name" class="text-foreground">{{ row.actor_name }}</span>
                  <span v-else class="text-muted-foreground">Sistema / no resuelto</span>
                </TableCell>
                <TableCell class="max-w-md align-top text-sm leading-snug text-muted-foreground">
                  {{ row.description || '—' }}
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
          item-label="eventos"
          :loading="loading"
          @update:page="goPage"
          @update:per-page="(size) => { pagination.per_page = size }"
        />
      </CardContent>
    </Card>
  </div>
</template>
