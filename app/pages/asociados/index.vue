<script setup lang="ts">
import { toast } from 'vue-sonner'
import type { Applicant, PaginatedApplicants } from '~/types/applicant'
import { appendFileToFormData } from '~/utils/safe-upload-file-name'

definePageMeta({
  layout: 'default',
  middleware: 'permission',
  permissions: 'asociados_ver',
})

const { $api } = useNuxtApp()
const router = useRouter()
const { hasModule, hasPermission } = usePermissions()
const { ensureArchivalFileConfiguredForCreate } = useCreditArchivalLink()
const showTrdSettings = computed(() => hasModule('gestion_documental'))
const { downloadReportFile } = useReportExport()

const applicants = ref<Applicant[]>([])
const loading = ref(false)
const searchQuery = ref('')
const downloadingTemplate = ref(false)
const importingApplicants = ref(false)
const importInputRef = ref<HTMLInputElement | null>(null)
const importModalOpen = ref(false)
const importZoneHover = ref(false)
const deleteWithReason = useApiDeleteWithReason()
const deleteApplicantDialogOpen = ref(false)
const applicantIdPendingDelete = ref<number | null>(null)
const deletingApplicant = ref(false)

const pagination = ref({
  current_page: 1,
  last_page: 1,
  per_page: 15,
  total: 0,
})
const folderStats = ref({ ready: 0, pending: 0 })
const onlyWithFolder = ref(false)
const talentSettings = ref<{ resumeFolderSync: () => Promise<void> } | null>(null)

function formatDate(dateStr: string) {
  return new Date(dateStr).toLocaleDateString('es-CO', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

async function fetchApplicants() {
  if (!hasPermission('asociados_ver')) {
    applicants.value = []
    return
  }

  loading.value = true
  try {
    const params: Record<string, string | number> = {
      per_page: pagination.value.per_page,
      page: pagination.value.current_page,
    }
    if (searchQuery.value) {
      params.search = searchQuery.value
    }
    if (onlyWithFolder.value) {
      params.with_trd_file = 1
    }
    const res = await $api<PaginatedApplicants>('/applicants', { query: params })
    applicants.value = res.data
    pagination.value = res.meta
    folderStats.value = {
      ready: res.meta.folders_ready ?? 0,
      pending: res.meta.folders_pending ?? 0,
    }
  } catch (error: unknown) {
    console.error('Error al cargar solicitantes:', error)
    const status = error && typeof error === 'object' && 'status' in error
      ? Number((error as { status?: number }).status)
      : 0
    toast.error(status === 403
      ? 'No tiene permiso para ver asociados. Cierre sesión y vuelva a entrar para refrescar permisos.'
      : 'Error al cargar asociados')
  } finally {
    loading.value = false
  }
}

function handleSearch() {
  pagination.value.current_page = 1
  fetchApplicants()
}

function formatFolderCount(value: number): string {
  return new Intl.NumberFormat('es-CO').format(value)
}

function showOnlyWithFolder(): void {
  onlyWithFolder.value = !onlyWithFolder.value
  pagination.value.current_page = 1
  void fetchApplicants()
}

function resumeFolderSync(): void {
  void talentSettings.value?.resumeFolderSync()
}

function handlePageChange(page: number) {
  pagination.value.current_page = page
  fetchApplicants()
}

function openDeleteApplicantDialog(id: number) {
  applicantIdPendingDelete.value = id
  deleteApplicantDialogOpen.value = true
}

async function onDeleteApplicantConfirm(reason: string) {
  const id = applicantIdPendingDelete.value
  if (id == null || deletingApplicant.value) {
    return
  }
  deletingApplicant.value = true
  try {
    await deleteWithReason(`/applicants/${id}`, reason)
    deleteApplicantDialogOpen.value = false
    applicantIdPendingDelete.value = null
    toast.success('Asociado desactivado correctamente')
    await fetchApplicants()
  } catch (error: unknown) {
    console.error('Error al desactivar solicitante:', error)
    const message = error && typeof error === 'object' && 'data' in error
      ? (error as { data?: { message?: string } }).data?.message
      : undefined
    toast.error(message ?? 'No se pudo desactivar el asociado')
  } finally {
    deletingApplicant.value = false
  }
}

onMounted(() => {
  fetchApplicants()
})

watch(searchQuery, () => {
  const timeout = setTimeout(() => handleSearch(), 500)
  return () => clearTimeout(timeout)
})

watch(deleteApplicantDialogOpen, (v) => {
  if (!v) {
    applicantIdPendingDelete.value = null
  }
})

watch(importModalOpen, (v) => {
  if (!v) {
    importZoneHover.value = false
  }
})

interface ApplicantImportSummary {
  created: number
  updated: number
  skipped_empty: number
  errors: Array<{ row: number, message: string }>
}

async function downloadImportTemplate() {
  if (downloadingTemplate.value) {
    return
  }
  downloadingTemplate.value = true
  try {
    await downloadReportFile(
      '/applicants/import-template',
      {},
      'plantilla-importacion-asociados.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    )
    toast.success('Plantilla descargada')
  } catch (e: unknown) {
    console.error(e)
    const msg = e instanceof Error ? e.message : 'No se pudo descargar la plantilla'
    toast.error(msg)
  } finally {
    downloadingTemplate.value = false
  }
}

function openApplicantImportModal() {
  importModalOpen.value = true
}

function setImportModalOpen(open: boolean) {
  if (!open && importingApplicants.value) {
    return
  }
  importModalOpen.value = open
}

function triggerApplicantImportPick() {
  importInputRef.value?.click()
}

async function applyApplicantImportFile(file: File) {
  if (!(await ensureArchivalFileConfiguredForCreate())) {
    return
  }
  const name = file.name.toLowerCase()
  if (!name.endsWith('.xlsx')) {
    toast.error('Seleccione un archivo Excel (.xlsx)')
    return
  }
  if (importingApplicants.value) {
    return
  }
  importingApplicants.value = true
  try {
    const fd = new FormData()
    appendFileToFormData(fd, file, 'importacion-solicitantes')
    const res = await $api<{ message: string, data: ApplicantImportSummary }>('/applicants/import', {
      method: 'POST',
      body: fd,
    })
    const d = res.data
    const errN = d.errors.length
    const detail = `${d.created} nuevos, ${d.updated} actualizados. Filas vacías omitidas: ${d.skipped_empty}.`
    if (errN > 0) {
      toast.message(res.message, { description: `${detail} Errores en ${errN} fila(s). Revise la consola para el detalle.` })
      console.warn('Errores importación solicitantes (fila / mensaje):', d.errors)
    } else {
      toast.success(res.message, { description: detail })
    }
    importModalOpen.value = false
    await fetchApplicants()
  } catch (err: unknown) {
    console.error(err)
    const msg = err && typeof err === 'object' && 'data' in err
      ? (err as { data?: { message?: string } }).data?.message
      : undefined
    toast.error(msg ?? 'No se pudo importar el archivo')
  } finally {
    importingApplicants.value = false
  }
}

function onApplicantImportFileChange(ev: Event) {
  const input = ev.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file) {
    void applyApplicantImportFile(file)
  }
}

function onApplicantImportDrop(ev: DragEvent) {
  ev.preventDefault()
  importZoneHover.value = false
  const file = ev.dataTransfer?.files?.[0]
  if (file) {
    void applyApplicantImportFile(file)
  }
}

function onApplicantImportDragOver(ev: DragEvent) {
  ev.preventDefault()
  if (ev.dataTransfer) {
    ev.dataTransfer.dropEffect = 'copy'
  }
  importZoneHover.value = true
}

function onApplicantImportDragLeave(ev: DragEvent) {
  const target = ev.currentTarget as HTMLElement | null
  const related = ev.relatedTarget as Node | null
  if (related && target?.contains(related)) {
    return
  }
  importZoneHover.value = false
}
</script>

<template>
  <div class="w-full flex flex-col gap-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="text-2xl font-bold tracking-tight">
          Asociados
        </h2>
        <div class="flex flex-wrap items-center gap-2">
          <TalentPartyList
            v-if="showTrdSettings"
            ref="talentSettings"
            kind="applicant"
            manage-permission="asociados_editar"
            :show-registry="false"
            :allow-manual-create="false"
            @folders-synced="fetchApplicants"
          />
          <PermissionGate permission="asociados_crear">
            <Button
              variant="default"
              size="sm"
              class="gap-1.5"
              @click="router.push('/asociados/create')"
            >
              <Icon name="i-lucide-user-plus" class="h-3.5 w-3.5 shrink-0" />
              Nuevo asociado
            </Button>
          </PermissionGate>
          <PermissionGate permission="asociados_importar">
            <Button
              variant="outline"
              size="sm"
              class="gap-1.5"
              :disabled="downloadingTemplate"
              @click="downloadImportTemplate"
            >
              <Icon
                :name="downloadingTemplate ? 'i-lucide-loader-2' : 'i-lucide-download'"
                class="h-3.5 w-3.5 shrink-0"
                :class="{ 'animate-spin': downloadingTemplate }"
              />
              Plantilla Excel
            </Button>
            <Button
              variant="outline"
              size="sm"
              class="gap-1.5 border-primary/25 bg-primary/5 hover:bg-primary/10"
              :disabled="importingApplicants"
              @click="openApplicantImportModal"
            >
              <Icon
                :name="importingApplicants ? 'i-lucide-loader-2' : 'i-lucide-file-spreadsheet'"
                class="h-3.5 w-3.5 shrink-0"
                :class="{ 'animate-spin': importingApplicants }"
              />
              Importar Excel
            </Button>
          </PermissionGate>
        </div>
      </div>

      <div
        v-if="showTrdSettings && folderStats.pending > 0"
        class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950"
      >
        <p class="max-w-3xl leading-relaxed">
          La sincronización se detiene si sale de la pestaña. Lo que ya se guardó sigue ahí:
          <span class="font-semibold">{{ formatFolderCount(folderStats.ready) }}</span>
          con carpeta y
          <span class="font-semibold">{{ formatFolderCount(folderStats.pending) }}</span>
          sin carpeta. Este listado muestra primero los asociados más recientes, que suelen ser los que aún no tienen archivo.
        </p>
        <div class="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" @click="showOnlyWithFolder">
            {{ onlyWithFolder ? 'Ver todos' : 'Ver quienes ya tienen carpeta' }}
          </Button>
          <Button size="sm" @click="resumeFolderSync">
            Continuar sincronización
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Lista de asociados</CardTitle>
          <CardDescription>
            La importación masiva incluye identificación, nombres, celular (obligatorio en plantilla), dirección y correo opcionales; complete el resto en la ficha o en radicación.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div class="space-y-4">
            <div class="flex gap-2">
              <div class="relative flex-1">
                <Icon name="i-lucide-search" class="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  v-model="searchQuery"
                  placeholder="Buscar por documento, nombre o email..."
                  class="pl-9"
                />
              </div>
            </div>

            <div v-if="loading" class="flex items-center justify-center py-8">
              <Icon name="i-lucide-loader-2" class="h-6 w-6 animate-spin" />
            </div>

            <div v-else-if="applicants.length === 0" class="py-8 text-center text-muted-foreground">
              No hay asociados registrados
            </div>

            <div v-else class="overflow-hidden rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Documento</TableHead>
                    <TableHead>Nombre completo</TableHead>
                    <TableHead>Teléfono</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Ciudad</TableHead>
                    <TableHead>Tipo</TableHead>
                    <TableHead>Última solicitud</TableHead>
                    <TableHead class="text-right">
                      Acciones
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow v-for="a in applicants" :key="a.id">
                    <TableCell class="font-medium">
                      {{ a.document_type }} {{ a.document_number }}
                    </TableCell>
                    <TableCell>{{ a.full_name }}</TableCell>
                    <TableCell>{{ a.mobile_phone || a.landline || '—' }}</TableCell>
                    <TableCell>{{ a.email || '—' }}</TableCell>
                    <TableCell>
                      <span class="text-sm text-muted-foreground">
                        {{ a.residence_city_name || a.residence_city?.name || '—' }}
                      </span>
                    </TableCell>
                    <TableCell>
                      <Badge v-if="a.last_participation_type === 'deudor'" variant="default">
                        Deudor
                      </Badge>
                      <Badge v-else-if="a.last_participation_type === 'codeudor'" variant="secondary">
                        Codeudor
                      </Badge>
                      <span v-else class="text-sm text-muted-foreground">—</span>
                    </TableCell>
                    <TableCell>
                      <span class="text-sm text-muted-foreground">
                        {{ a.last_application_date ? formatDate(a.last_application_date) : '—' }}
                      </span>
                    </TableCell>
                    <TableCell class="text-right">
                      <div class="flex flex-wrap justify-end gap-2">
                        <Button
                          v-if="showTrdSettings && a.trd_file?.archival_file_id"
                          variant="outline"
                          size="sm"
                          class="gap-1.5"
                          as-child
                        >
                          <NuxtLink :to="`/asociados/${a.id}/archivo`">
                            Ver archivo
                          </NuxtLink>
                        </Button>
                        <PermissionGate permission="asociados_editar">
                          <Button
                            variant="warning"
                            size="sm"
                            class="gap-1.5"
                            @click="router.push(`/asociados/${a.id}/edit`)"
                          >
                            <Icon name="i-lucide-edit" class="h-4 w-4 shrink-0" />
                            Editar
                          </Button>
                        </PermissionGate>
                        <PermissionGate permission="asociados_eliminar">
                          <Button
                            variant="destructive"
                            size="sm"
                            class="gap-1.5"
                            title="Desactivar"
                            :disabled="deletingApplicant && applicantIdPendingDelete === a.id"
                            @click="() => openDeleteApplicantDialog(a.id)"
                          >
                            <Icon
                              :name="deletingApplicant && applicantIdPendingDelete === a.id ? 'i-lucide-loader-2' : 'i-lucide-ban'"
                              class="h-3.5 w-3.5 shrink-0"
                              :class="{ 'animate-spin': deletingApplicant && applicantIdPendingDelete === a.id }"
                            />
                            {{ deletingApplicant && applicantIdPendingDelete === a.id ? 'Desactivando...' : 'Desactivar' }}
                          </Button>
                        </PermissionGate>
                      </div>
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </div>

            <div v-if="pagination.last_page > 1" class="flex items-center justify-between">
              <div class="text-sm text-muted-foreground">
                Mostrando {{ ((pagination.current_page - 1) * pagination.per_page) + 1 }} a
                {{ Math.min(pagination.current_page * pagination.per_page, pagination.total) }} de
                {{ pagination.total }} asociados
              </div>
              <div class="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  :disabled="pagination.current_page === 1"
                  @click="handlePageChange(pagination.current_page - 1)"
                >
                  Anterior
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  :disabled="pagination.current_page === pagination.last_page"
                  @click="handlePageChange(pagination.current_page + 1)"
                >
                  Siguiente
                </Button>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

    <ConfirmWithReasonDialog
      v-model:open="deleteApplicantDialogOpen"
      title="Desactivar asociado"
      description="El registro se ocultará del catálogo pero se conservará en base de datos. No aplica si el asociado participa en una radicación activa. Indica el motivo."
      confirm-text="Aceptar"
      cancel-text="Cancelar"
      :loading="deletingApplicant"
      @confirm="onDeleteApplicantConfirm"
    />

    <Dialog
      :open="importModalOpen"
      @update:open="setImportModalOpen"
    >
      <DialogContent class="gap-0 overflow-hidden p-0 sm:max-w-lg">
        <div class="relative border-b border-border/80 bg-gradient-to-br from-emerald-600/[0.12] via-background to-sky-600/[0.08] px-6 pb-7 pt-8 dark:from-emerald-500/15 dark:to-sky-500/10">
          <div class="pointer-events-none absolute -right-12 -top-16 size-40 rounded-full bg-primary/15 blur-3xl" />
          <div class="pointer-events-none absolute -bottom-8 left-1/4 size-28 rounded-full bg-emerald-500/10 blur-2xl" />
          <div class="relative flex flex-col gap-4 sm:flex-row sm:items-start">
            <div class="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-background/80 text-emerald-700 shadow-sm ring-1 ring-emerald-600/20 dark:bg-background/60 dark:text-emerald-400 dark:ring-emerald-500/30">
              <Icon name="i-lucide-sheet" class="size-7" />
            </div>
            <div class="min-w-0 space-y-2">
              <DialogHeader class="space-y-2 text-left sm:pr-2">
                <DialogTitle class="text-xl font-semibold tracking-tight">
                  Importar asociados desde Excel
                </DialogTitle>
                <DialogDescription class="text-sm leading-relaxed text-muted-foreground">
                  Use la plantilla oficial, complete las columnas marcadas como obligatorias y cargue el archivo aquí. Los registros existentes se actualizan por tipo y número de documento.
                </DialogDescription>
              </DialogHeader>
            </div>
          </div>
        </div>

        <div class="space-y-5 px-6 py-6">
          <div class="flex gap-4 rounded-xl border border-border/80 bg-muted/30 p-4 dark:bg-muted/20">
            <div class="flex size-9 shrink-0 items-center justify-center rounded-full bg-emerald-600/15 text-sm font-bold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200">
              1
            </div>
            <div class="min-w-0 flex-1 space-y-2">
              <p class="text-sm font-medium text-foreground">
                Descargue la plantilla
              </p>
              <p class="text-xs leading-relaxed text-muted-foreground">
                Incluye cabeceras con colores (obligatorio / opcional) y el formato esperado por el sistema.
              </p>
              <Button
                variant="outline"
                size="sm"
                class="mt-1 w-full gap-2 border-emerald-600/30 bg-background hover:bg-emerald-600/5 sm:w-auto"
                :disabled="downloadingTemplate || importingApplicants"
                @click="downloadImportTemplate"
              >
                <Icon
                  :name="downloadingTemplate ? 'i-lucide-loader-2' : 'i-lucide-download'"
                  class="h-4 w-4 shrink-0"
                  :class="{ 'animate-spin': downloadingTemplate }"
                />
                Descargar plantilla .xlsx
              </Button>
            </div>
          </div>

          <div class="flex gap-4 rounded-xl border border-border/80 bg-muted/30 p-4 dark:bg-muted/20">
            <div class="flex size-9 shrink-0 items-center justify-center rounded-full bg-sky-600/15 text-sm font-bold text-sky-900 dark:bg-sky-500/20 dark:text-sky-100">
              2
            </div>
            <div class="min-w-0 flex-1 space-y-3">
              <div>
                <p class="text-sm font-medium text-foreground">
                  Suba el archivo completado
                </p>
                <p class="mt-1 text-xs leading-relaxed text-muted-foreground">
                  Solo archivos <span class="font-medium text-foreground">.xlsx</span> · máximo razonable por filas grandes
                </p>
              </div>
              <input
                id="applicant-import-file-input"
                ref="importInputRef"
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                class="sr-only"
                :disabled="importingApplicants"
                @change="onApplicantImportFileChange"
              >
              <label
                for="applicant-import-file-input"
                class="relative flex min-h-[9.5rem] cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-6 text-center transition-[border-color,box-shadow,background-color] focus-within:outline-none focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2"
                :class="[
                  importingApplicants ? 'pointer-events-none opacity-70' : '',
                  importZoneHover
                    ? 'border-primary/60 bg-primary/5 shadow-[0_0_0_1px_hsl(var(--primary)/0.15)]'
                    : 'border-muted-foreground/30 bg-background/50 hover:border-primary/35 hover:bg-muted/40',
                ]"
                @dragover="onApplicantImportDragOver"
                @dragleave="onApplicantImportDragLeave"
                @drop="onApplicantImportDrop"
              >
                <div class="pointer-events-none flex flex-col items-center gap-2">
                  <div
                    class="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary"
                  >
                    <Icon
                      :name="importingApplicants ? 'i-lucide-loader-2' : 'i-lucide-cloud-upload'"
                      class="size-6"
                      :class="{ 'animate-spin': importingApplicants }"
                    />
                  </div>
                  <span class="text-sm font-medium text-foreground">
                    {{ importingApplicants ? 'Procesando importación…' : 'Arrastre el Excel aquí' }}
                  </span>
                  <span v-if="!importingApplicants" class="text-xs text-muted-foreground">
                    o haga clic en esta zona para elegir el archivo en su equipo
                  </span>
                  <span class="text-[11px] text-muted-foreground">
                    Formato permitido: hoja de cálculo Excel (.xlsx)
                  </span>
                </div>
              </label>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                class="h-auto w-full py-2 text-xs text-muted-foreground hover:text-foreground"
                :disabled="importingApplicants"
                @click="triggerApplicantImportPick"
              >
                <Icon name="i-lucide-folder-open" class="mr-1.5 size-3.5" />
                Abrir explorador de archivos…
              </Button>
            </div>
          </div>
        </div>

        <DialogFooter class="gap-2 border-t border-border/80 bg-muted/25 px-6 py-4 sm:justify-between">
          <p class="hidden text-xs text-muted-foreground sm:block sm:max-w-[55%] sm:self-center">
            Tras importar, puede completar el resto de datos en la ficha del asociado o en radicación.
          </p>
          <Button
            variant="outline"
            type="button"
            class="sm:shrink-0"
            :disabled="importingApplicants"
            @click="setImportModalOpen(false)"
          >
            Cerrar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
</template>
