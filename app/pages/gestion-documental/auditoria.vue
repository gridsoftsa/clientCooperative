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
  area.value = value
  pagination.value.current_page = 1
  void loadRows(1)
}

function clearFilters(): void {
  search.value = ''
  dateFrom.value = ''
  dateTo.value = ''
  pagination.value.current_page = 1
  void loadRows(1)
}

watchDebounced([search, dateFrom, dateTo], () => {
  pagination.value.current_page = 1
  void loadRows(1)
}, { debounce: 400 })

onMounted(async () => {
  await loadAreas()
  await loadRows(1)
})
</script>

<template>
  <div class="space-y-6">
    <div class="space-y-1">
      <h1 class="text-2xl font-semibold tracking-tight">
        Auditoría de gestión documental
      </h1>
      <p class="max-w-3xl text-sm text-muted-foreground">
        Un solo registro para ventanilla, workflow, expedientes, estructura, TRD y comunicados.
        Elija el área y filtre por fecha o texto. Los registros son de solo lectura.
      </p>
    </div>

    <div v-if="tabs.length > 1" class="flex flex-wrap gap-2">
      <Button
        v-for="tab in tabs"
        :key="tab.value"
        size="sm"
        :variant="area === tab.value ? 'default' : 'outline'"
        @click="selectArea(tab.value)"
      >
        {{ tab.label }}
      </Button>
    </div>

    <Card>
      <CardHeader class="pb-3">
        <CardTitle class="text-lg">
          {{ pagination.area_label || 'Registros' }}
        </CardTitle>
        <CardDescription>
          {{ pagination.total }} registro{{ pagination.total === 1 ? '' : 's' }}
        </CardDescription>
      </CardHeader>
      <CardContent class="space-y-4">
        <div class="grid gap-4 rounded-lg border bg-muted/30 p-4 lg:grid-cols-12 lg:items-end">
          <div class="grid gap-1.5 lg:col-span-4">
            <Label for="gd-audit-search">Buscar</Label>
            <Input
              id="gd-audit-search"
              v-model="search"
              placeholder="Radicado, expediente, descripción o tipo"
            />
          </div>
          <div class="lg:col-span-5">
            <DateRangeStringPicker
              id="gd-audit-dates"
              label="Rango de fechas"
              v-model:from="dateFrom"
              v-model:to="dateTo"
            />
          </div>
          <div class="flex gap-2 lg:col-span-3">
            <Button variant="outline" class="w-full" @click="clearFilters">
              Limpiar
            </Button>
            <Button class="w-full" :disabled="loading" @click="loadRows(pagination.current_page)">
              Actualizar
            </Button>
          </div>
        </div>

        <div v-if="loading || loadingAreas" class="py-10 text-center text-sm text-muted-foreground">
          Cargando auditoría…
        </div>
        <div v-else-if="rows.length === 0" class="py-10 text-center text-sm text-muted-foreground">
          No hay registros para este filtro.
        </div>
        <div v-else class="overflow-x-auto rounded-md border">
          <table class="w-full min-w-[52rem] text-sm">
            <thead class="bg-muted/40 text-left">
              <tr>
                <th class="px-3 py-2 font-medium">Fecha</th>
                <th class="px-3 py-2 font-medium">Área</th>
                <th class="px-3 py-2 font-medium">Acción</th>
                <th class="px-3 py-2 font-medium">Registro</th>
                <th class="px-3 py-2 font-medium">Detalle</th>
                <th class="px-3 py-2 font-medium">Quién</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in rows" :key="row.id" class="border-t">
                <td class="whitespace-nowrap px-3 py-2">{{ formatWhen(row.created_at) }}</td>
                <td class="px-3 py-2">{{ row.area_label }}</td>
                <td class="px-3 py-2">{{ row.action_label }}</td>
                <td class="px-3 py-2">{{ row.subject }}</td>
                <td class="px-3 py-2">{{ row.description }}</td>
                <td class="px-3 py-2">{{ row.actor_name || '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div v-if="pagination.last_page > 1" class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-2 text-sm text-muted-foreground">
            <span>Por página</span>
            <Select
              :model-value="String(pagination.per_page)"
              @update:model-value="pagination.per_page = Number($event); loadRows(1)"
            >
              <SelectTrigger class="h-9 w-24">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem v-for="size in perPageOptions" :key="size" :value="String(size)">
                  {{ size }}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div class="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              :disabled="pagination.current_page <= 1"
              @click="loadRows(pagination.current_page - 1)"
            >
              Anterior
            </Button>
            <span class="text-sm text-muted-foreground">
              {{ pagination.current_page }} / {{ pagination.last_page }}
            </span>
            <Button
              variant="outline"
              size="sm"
              :disabled="pagination.current_page >= pagination.last_page"
              @click="loadRows(pagination.current_page + 1)"
            >
              Siguiente
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  </div>
</template>
