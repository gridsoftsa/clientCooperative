<script setup lang="ts">
import type { ArchivalFileTreeNode } from '~/types/archival-file'
import type { ArchivalAreaFolderExpansion } from '~/utils/archival-area-repository'
import {
  archivalAreaDocumentRecordId,
  archivalAreaNodeHasOverdueTransfer,
  archivalAreaNodeIcon,
  archivalAreaNodeTypeLabel,
  archivalAreaRelativePathLabel,
  canOpenArchivalAreaDocument,
  canViewArchivalAreaDocument,
  collectArchivalAreaDescendantSearchHits,
  countArchivalAreaDescendants,
  filterArchivalAreaChildrenByUploadedDate,
  filterArchivalAreaTrdNavTree,
  findArchivalTreeNode,
  findArchivalTreeNodeByArchivalFileId,
  findArchivalTreePath,
  formatArchivalRetentionPreview,
  archivalAreaManualFolderAcceptsUploads,
  archivalAreaNodeIsFeaturedInLibrary,
  archivalAreaNodeIsPublishedToLibrary,
  isArchivalAreaManualFolder,
  partitionArchivalAreaChildren,
} from '~/utils/archival-area-repository'
import { toast } from 'vue-sonner'
import { formatIsoDateForDisplay } from '~/utils/dateInputValue'
import DocumentInlinePreviewDialog from '~/components/radicacion/DocumentInlinePreviewDialog.vue'

const props = withDefaults(defineProps<{
  tree: ArchivalFileTreeNode | null
  orgUnitId: number
  loading?: boolean
  allowUpload?: boolean
  navTitle?: string
  emptyTreeMessage?: string
  emptyIsRestricted?: boolean
  focusArchivalFileId?: number | null
  talentPartyId?: number | null
  contained?: boolean
}>(), {
  loading: false,
  allowUpload: true,
  navTitle: 'Carpetas TRD',
  emptyTreeMessage: 'Seleccione un área para consultar su documentación.',
  emptyIsRestricted: false,
  focusArchivalFileId: null,
  talentPartyId: null,
  contained: false,
})

const emit = defineEmits<{
  uploaded: []
}>()

const router = useRouter()
const { hasPermission } = usePermissions()
const { fetchDocumentViewBlob, fetchAuthenticatedBlob } = useArchivalDocumentBlob()
const {
  open: inlinePreviewOpen,
  title: inlinePreviewTitle,
  previewUrl: inlinePreviewUrl,
  previewKind: inlinePreviewKind,
  presentBlob,
} = useInlineFilePreview()
const viewingDocumentId = ref<string | null>(null)
const shareTarget = ref<ArchivalFileTreeNode | null>(null)
const sharedWithTarget = ref<ArchivalFileTreeNode | null>(null)
const originTarget = ref<ArchivalFileTreeNode | null>(null)

const selectedNodeId = ref('')
const folderHistory = ref<string[]>([])
const selectedDocument = ref<ArchivalFileTreeNode | null>(null)
const searchQuery = ref('')
const classificationQuery = ref('')
const filterDateFrom = ref('')
const filterDateTo = ref('')
const navCollapsed = ref(false)
const folderExpansion = ref<ArchivalAreaFolderExpansion>('default')
const folderExpansionTick = ref(0)
const manualFolderOpen = ref(false)
const pendingSelectFileId = ref<number | null>(null)

const canDownload = computed(() =>
  hasPermission('expedientes_documentos_descargar') || hasPermission('documentacion_ver'),
)
const canOpenExpediente = computed(() => hasPermission('expedientes_ver'))
const canUpload = computed(() =>
  props.allowUpload
  && (hasPermission('expedientes_editar') || hasPermission('expedientes_documentos_adjuntar')),
)

const currentNode = computed(() => {
  if (!props.tree) {
    return null
  }

  const targetId = selectedNodeId.value || props.tree.id

  return findArchivalTreeNode(props.tree, targetId) ?? props.tree
})

const breadcrumb = computed(() => {
  if (!props.tree || !currentNode.value) {
    return []
  }

  return findArchivalTreePath(props.tree, currentNode.value.id) ?? [props.tree]
})

const currentTypeAllowsSharing = computed(() =>
  breadcrumb.value.some(node => node.type === 'document_type' && node.allow_sharing === true)
  || currentNode.value?.allow_sharing === true,
)

const isSearchingFolderTree = computed(() => searchQuery.value.trim().length > 0)

const partitionedChildren = computed(() => {
  const node = currentNode.value
  if (!node) {
    return partitionArchivalAreaChildren([])
  }

  const candidates = isSearchingFolderTree.value
    ? collectArchivalAreaDescendantSearchHits(node, searchQuery.value)
    : (node.children ?? [])

  const byDate = filterArchivalAreaChildrenByUploadedDate(
    candidates,
    filterDateFrom.value,
    filterDateTo.value,
  )

  return partitionArchivalAreaChildren(byDate)
})

function searchHitPathLabel(node: ArchivalFileTreeNode): string {
  if (!isSearchingFolderTree.value || !currentNode.value) {
    return ''
  }

  return archivalAreaRelativePathLabel(props.tree, currentNode.value.id, node.id)
}

const visibleChildrenCount = computed(() =>
  partitionedChildren.value.folders.length
  + partitionedChildren.value.documents.length
  + partitionedChildren.value.files.length,
)

const hasDateFilter = computed(() =>
  Boolean(filterDateFrom.value?.trim() || filterDateTo.value?.trim()),
)

function clearDateFilter() {
  filterDateFrom.value = ''
  filterDateTo.value = ''
}

watch([filterDateFrom, filterDateTo], ([from, to]) => {
  if (from?.trim() && to?.trim() && from > to) {
    toast.error('La fecha inicial no puede ser posterior a la fecha final')
  }
})

const currentDocTypeId = computed(() => {
  if (currentNode.value?.type === 'document_type' || currentNode.value?.type === 'filing' || currentNode.value?.type === 'folder') {
    return currentNode.value.doc_document_type_id
  }

  if (selectedDocument.value?.doc_document_type_id) {
    return selectedDocument.value.doc_document_type_id
  }

  return undefined
})

const selectedFileId = computed(() =>
  selectedDocument.value?.archival_file_id
  ?? (isArchivalAreaManualFolder(currentNode.value) ? currentNode.value?.archival_file_id ?? null : null),
)

const isDocumentTypeContext = computed(() => currentNode.value?.type === 'document_type')

const talentPartyNode = computed(() =>
  breadcrumb.value.find(node => node.source === 'talent_party') ?? null,
)

const activeTalentPartyId = computed(() => props.talentPartyId ?? talentPartyNode.value?.talent_party_id ?? null)

const canUploadTalentFile = computed(() =>
  props.allowUpload && (
    canUpload.value
    || hasPermission('estructura_org_editar')
    || hasPermission('talento_gestionar')
  ),
)

const canCreateManualFolder = computed(() =>
  (canUpload.value || canUploadTalentFile.value)
  && isDocumentTypeContext.value
  && currentNode.value?.doc_document_type_id != null,
)

const talentParentArchivalFileId = computed(() => {
  if (activeTalentPartyId.value == null) {
    return null
  }

  return currentNode.value?.archival_file_id ?? null
})

const targetUploadFileId = computed(() => {
  if (isArchivalAreaManualFolder(currentNode.value)) {
    return currentNode.value?.archival_file_id ?? null
  }

  return selectedFileId.value
})

const currentManualFolderAcceptsUploads = computed(() =>
  archivalAreaManualFolderAcceptsUploads(currentNode.value),
)

const currentManualFolderClosedMessage = computed(() => {
  const statusLabel = currentNode.value?.status_label?.trim()

  if (statusLabel) {
    return `Este expediente está ${statusLabel.toLowerCase()} y no admite nuevas cargas documentales.`
  }

  return 'Este expediente no admite nuevas cargas documentales.'
})

const trdNavTree = computed(() => {
  if (!props.tree) {
    return null
  }

  return filterArchivalAreaTrdNavTree(props.tree, classificationQuery.value)
})

const trdNavExpansion = computed<ArchivalAreaFolderExpansion>(() =>
  classificationQuery.value.trim() ? 'all' : folderExpansion.value,
)

const retentionPreviewText = computed(() =>
  formatArchivalRetentionPreview(currentNode.value?.retention ?? null),
)

watch(
  () => props.tree,
  (tree) => {
    const pendingFileId = pendingSelectFileId.value ?? props.focusArchivalFileId
    if (tree && pendingFileId != null) {
      const created = findArchivalTreeNodeByArchivalFileId(tree, pendingFileId)
      if (created) {
        selectedNodeId.value = created.id
        pendingSelectFileId.value = null
        selectedDocument.value = null
        return
      }
    }

    if (tree && selectedNodeId.value && findArchivalTreeNode(tree, selectedNodeId.value)) {
      return
    }

    selectedNodeId.value = tree?.id ?? ''
    folderHistory.value = []
    selectedDocument.value = null
    folderExpansion.value = 'default'
    folderExpansionTick.value = 0
  },
  { immediate: true },
)

function setFolderExpansion(mode: ArchivalAreaFolderExpansion) {
  folderExpansion.value = mode
  folderExpansionTick.value += 1
}

const canGoBack = computed(() => folderHistory.value.length > 0 || breadcrumb.value.length > 1)

function selectFolder(node: ArchivalFileTreeNode, options?: { recordHistory?: boolean }) {
  const currentId = currentNode.value?.id
  if (!currentId || node.id === currentId) {
    return
  }

  if (options?.recordHistory !== false) {
    folderHistory.value = [...folderHistory.value, currentId]
  }

  selectedNodeId.value = node.id
  selectedDocument.value = null
}

function goBack() {
  const previousId = folderHistory.value.at(-1)
  if (previousId && props.tree && findArchivalTreeNode(props.tree, previousId)) {
    folderHistory.value = folderHistory.value.slice(0, -1)
    selectedNodeId.value = previousId
    selectedDocument.value = null
    return
  }

  const parent = breadcrumb.value.at(-2)
  if (parent) {
    selectFolder(parent, { recordHistory: false })
  }
}

function openFolder(node: ArchivalFileTreeNode) {
  selectFolder(node)
}

function folderHasOverdueTransfer(folder: ArchivalFileTreeNode): boolean {
  return archivalAreaNodeHasOverdueTransfer(folder)
}

function folderCardClass(folder: ArchivalFileTreeNode): string {
  if (folderHasOverdueTransfer(folder)) {
    return 'border-rose-400/70 bg-rose-500/5 hover:border-rose-500/80 hover:bg-rose-500/10'
  }

  return 'bg-background hover:border-primary/40 hover:bg-muted/30'
}

function folderIconWrapClass(folder: ArchivalFileTreeNode): string {
  if (folderHasOverdueTransfer(folder)) {
    return 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
  }

  return 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
}

function folderOverdueHint(folder: ArchivalFileTreeNode): string | undefined {
  if (!folderHasOverdueTransfer(folder)) {
    return undefined
  }

  return 'Hay documentos con plazo de retención cumplido y sin transferencia.'
}

function selectDocument(node: ArchivalFileTreeNode) {
  selectedDocument.value = node
  if (node.archival_file_id) {
    // Keep upload context tied to the document's expediente.
  }
}

function openExpediente(fileId: number) {
  router.push(`/expedientes/${fileId}`)
}

async function openDocumentView(document: ArchivalFileTreeNode) {
  const documentId = archivalAreaDocumentRecordId(document)

  if (!document.archival_file_id || documentId == null) {
    toast.error('No se pudo abrir el documento.')
    return
  }

  if (!canViewArchivalAreaDocument(document)) {
    toast.error('Este documento está restringido. No tiene permiso para verlo.')
    return
  }

  viewingDocumentId.value = document.id

  try {
    const blob = document.view_url
      ? await fetchAuthenticatedBlob(document.view_url)
      : await fetchDocumentViewBlob(document.archival_file_id, documentId)
    presentBlob(blob, document.name || 'documento', document.mime_type)
  }
  catch (error) {
    toast.error(error instanceof Error ? error.message : 'No se pudo abrir el documento.')
  }
  finally {
    viewingDocumentId.value = null
  }
}

function clearTrdFolderSearch() {
  classificationQuery.value = ''
}

function onManualFolderCreated(archivalFileId: number) {
  pendingSelectFileId.value = archivalFileId
  emit('uploaded')
}

function formatBytes(size?: number): string {
  if (!size || size <= 0) {
    return '—'
  }

  if (size < 1024) {
    return `${size} B`
  }

  if (size < 1024 * 1024) {
    return `${(size / 1024).toFixed(1)} KB`
  }

  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}
</script>

<template>
  <div
    class="overflow-hidden rounded-xl border bg-card"
    :class="contained ? 'flex h-full min-h-0 min-w-0 flex-1 flex-col' : ''"
  >
    <div v-if="loading" class="flex min-h-[28rem] items-center justify-center text-sm text-muted-foreground">
      Cargando repositorio...
    </div>

    <div
      v-else-if="!tree"
      class="flex min-h-[28rem] flex-col items-center justify-center gap-3 px-8 text-center"
    >
      <Icon
        :name="emptyIsRestricted ? 'i-lucide-lock' : 'i-lucide-folder-search'"
        class="size-8 text-muted-foreground"
      />
      <p
        class="max-w-lg text-sm"
        :class="emptyIsRestricted ? 'text-foreground' : 'text-muted-foreground'"
      >
        {{ emptyTreeMessage }}
      </p>
    </div>

    <div
      v-else
      class="flex min-h-0 min-w-0"
      :class="contained ? 'h-full min-h-0 flex-1 overflow-hidden' : 'h-[min(40rem,calc(100dvh-16rem))]'"
    >
      <aside
        v-if="navCollapsed"
        class="flex w-16 shrink-0 flex-col items-center border-r bg-muted/20 py-3"
      >
        <Button
          type="button"
          variant="outline"
          size="icon"
          class="size-12"
          :title="`Mostrar ${navTitle.toLowerCase()}`"
          :aria-label="`Mostrar ${navTitle.toLowerCase()}`"
          @click="navCollapsed = false"
        >
          <Icon name="i-lucide-panel-left-open" class="size-6" />
        </Button>
        <span
          class="mt-4 origin-center rotate-180 text-xs font-semibold uppercase tracking-wide text-muted-foreground [writing-mode:vertical-rl]"
        >
          {{ navTitle }}
        </span>
      </aside>

      <ResizablePanelGroup
        id="archival-area-repository"
        direction="horizontal"
        class="h-full min-h-0 min-w-0 flex-1 overflow-hidden"
      >
      <ResizablePanel
        v-if="!navCollapsed"
        id="archival-area-nav"
        :default-size="28"
        :min-size="20"
        :max-size="40"
        class="flex h-full min-h-0 flex-col overflow-hidden border-r bg-muted/20"
      >
        <div class="flex h-full min-h-0 flex-col overflow-hidden">
          <div class="shrink-0 border-b px-3 py-3">
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <p class="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {{ navTitle }}
                </p>
                <p class="mt-1 text-sm font-medium leading-snug break-words">
                  {{ tree.name }}
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="icon"
                class="size-11 shrink-0"
                title="Ocultar menú de carpetas"
                aria-label="Ocultar menú de carpetas"
                @click="navCollapsed = true"
              >
                <Icon name="i-lucide-panel-left-close" class="size-5" />
              </Button>
            </div>
            <div class="mt-2 flex flex-wrap gap-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                class="h-8 px-2.5 text-xs"
                title="Mostrar solo series"
                @click="setFolderExpansion('collapsed')"
              >
                <Icon name="i-lucide-chevrons-up-down" class="mr-1 size-4" />
                Contraer
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                class="h-8 px-2.5 text-xs"
                title="Abrir todas las carpetas"
                @click="setFolderExpansion('all')"
              >
                <Icon name="i-lucide-chevrons-down-up" class="mr-1 size-4" />
                Expandir
              </Button>
            </div>
            <div class="relative mt-2">
              <Icon name="i-lucide-search" class="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
              <Input
                v-model="classificationQuery"
                placeholder="Buscar serie, subserie o tipo…"
                class="h-9 pl-8 pr-8"
              />
              <Button
                v-if="classificationQuery.trim()"
                type="button"
                variant="ghost"
                size="icon"
                class="absolute right-0.5 top-0.5 size-8"
                title="Limpiar búsqueda"
                aria-label="Limpiar búsqueda"
                @click="clearTrdFolderSearch"
              >
                <Icon name="i-lucide-x" class="size-3.5" />
              </Button>
            </div>
          </div>

          <div class="relative min-h-0 flex-1">
            <div class="absolute inset-0 overflow-x-hidden overflow-y-auto overscroll-contain p-2">
            <ArchivalFileAreaFolderNav
              v-if="trdNavTree"
              :node="trdNavTree"
              :selected-id="currentNode?.id ?? tree.id"
              :expansion="trdNavExpansion"
              :expansion-tick="folderExpansionTick"
              @select="selectFolder"
            />
            <p
              v-else
              class="px-2 py-6 text-center text-xs leading-relaxed text-muted-foreground"
            >
              No hay series, subseries o tipos documentales que coincidan.
            </p>
            </div>
          </div>
        </div>
      </ResizablePanel>

      <ResizableHandle v-if="!navCollapsed" with-handle />

      <ResizablePanel id="archival-area-content" class="flex h-full min-h-0 flex-col overflow-hidden" :default-size="navCollapsed ? 100 : 72" :min-size="45">
        <div
          class="flex h-full min-h-0 flex-col overflow-hidden"
        >
          <div class="shrink-0 space-y-3 border-b px-4 py-3">
            <div class="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
              <Button
                type="button"
                variant="outline"
                size="icon"
                class="size-8 shrink-0"
                title="Volver a la carpeta anterior"
                aria-label="Volver a la carpeta anterior"
                :disabled="!canGoBack"
                @click="goBack"
              >
                <Icon name="i-lucide-arrow-left" class="size-4" />
              </Button>
              <div class="flex min-w-0 flex-wrap items-center gap-1">
              <template v-for="(crumb, index) in breadcrumb" :key="crumb.id">
                <button
                  type="button"
                  class="max-w-[14rem] truncate rounded px-1 hover:bg-muted hover:text-foreground"
                  :class="index === breadcrumb.length - 1 ? 'font-medium text-foreground' : ''"
                  @click="selectFolder(crumb)"
                >
                  {{ crumb.name }}
                </button>
                <Icon
                  v-if="index < breadcrumb.length - 1"
                  name="i-lucide-chevron-right"
                  class="size-3.5 shrink-0"
                />
                </template>
              </div>
            </div>

            <div class="flex min-w-0 items-start justify-between gap-3">
              <div class="min-w-0 space-y-1">
                <h2
                  class="truncate text-lg font-semibold tracking-tight"
                  :title="currentNode?.name"
                >
                  {{ currentNode?.name }}
                </h2>
                <p class="truncate text-sm text-muted-foreground">
                  {{ archivalAreaNodeTypeLabel(currentNode!) }}
                  · {{ visibleChildrenCount }} {{ isSearchingFolderTree ? (visibleChildrenCount === 1 ? 'coincidencia' : 'coincidencias') : 'elementos en esta carpeta' }}
                </p>
              </div>
              <Button
                v-if="canCreateManualFolder"
                type="button"
                class="h-9 shrink-0"
                @click="manualFolderOpen = true"
              >
                <Icon name="i-lucide-folder-plus" class="mr-1.5 size-4" />
                Nueva carpeta
              </Button>
            </div>

            <p
              v-if="isDocumentTypeContext && retentionPreviewText"
              class="rounded-md bg-muted/50 px-3 py-2 text-xs leading-relaxed text-muted-foreground"
            >
              {{ retentionPreviewText }}
            </p>

            <div class="flex min-w-0 flex-wrap items-center gap-2">
              <div class="min-w-[14rem] max-w-md flex-1">
                <DateRangeStringPicker
                  id="area-repo-date-range"
                  v-model:from="filterDateFrom"
                  v-model:to="filterDateTo"
                  placeholder-text="Fecha de carga"
                  compact
                  full-width
                />
              </div>
              <Button
                type="button"
                variant="outline"
                class="h-9 shrink-0"
                :disabled="!hasDateFilter"
                @click="clearDateFilter"
              >
                Limpiar fechas
              </Button>
              <div class="relative min-w-[12rem] max-w-xs flex-1">
                <Icon name="i-lucide-search" class="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
                <Input
                  v-model="searchQuery"
                  placeholder="Buscar en esta carpeta y subcarpetas..."
                  class="pl-8"
                />
              </div>
            </div>
            <p class="text-xs text-muted-foreground">
              La búsqueda recorre esta carpeta y todas sus subcarpetas. Las fechas usan la fecha de carga del documento.
            </p>
          </div>

          <div class="relative min-h-0 flex-1">
          <div class="absolute inset-0 overflow-x-hidden overflow-y-auto overscroll-contain p-4">
            <div
              v-if="partitionedChildren.folders.length === 0
                && partitionedChildren.documents.length === 0
                && partitionedChildren.files.length === 0"
              class="flex min-h-[12rem] flex-col items-center justify-center rounded-lg border border-dashed px-4 text-center text-sm text-muted-foreground"
            >
              <span>{{ isSearchingFolderTree
                ? 'No hay coincidencias en esta carpeta ni en sus subcarpetas.'
                : 'No hay elementos en esta carpeta con los filtros actuales.' }}</span>
              <Button
                v-if="canCreateManualFolder"
                type="button"
                class="mt-4"
                @click="manualFolderOpen = true"
              >
                Crear carpeta y cargar archivos
              </Button>
            </div>

            <div v-else class="space-y-6">
              <section v-if="partitionedChildren.folders.length > 0" class="space-y-3">
                <h3 class="text-sm font-semibold text-muted-foreground">
                  Carpetas
                </h3>
                <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  <button
                    v-for="folder in partitionedChildren.folders"
                    :key="folder.id"
                    type="button"
                    class="group min-w-0 overflow-hidden rounded-xl border p-4 text-left transition-colors"
                    :class="folderCardClass(folder)"
                    :title="folderOverdueHint(folder)"
                    @click="openFolder(folder)"
                    @dblclick="openFolder(folder)"
                  >
                    <div class="flex items-start gap-3">
                      <div
                        class="rounded-lg p-2"
                        :class="folderIconWrapClass(folder)"
                      >
                        <Icon :name="archivalAreaNodeIcon(folder)" class="size-5" />
                      </div>
                      <div class="min-w-0 flex-1">
                        <p class="truncate font-medium">
                          {{ folder.name }}
                        </p>
                        <p class="mt-1 text-xs text-muted-foreground">
                          {{ archivalAreaNodeTypeLabel(folder) }}
                          <span v-if="folder.file_number"> · {{ folder.file_number }}</span>
                        </p>
                        <p
                          v-if="searchHitPathLabel(folder)"
                          class="mt-1 truncate text-xs text-muted-foreground"
                        >
                          {{ searchHitPathLabel(folder) }}
                        </p>
                        <div
                          v-if="archivalAreaNodeIsPublishedToLibrary(folder)"
                          class="mt-2 flex flex-wrap gap-1"
                        >
                          <Badge variant="secondary" class="text-xs">
                            Publicado en biblioteca
                          </Badge>
                          <Badge
                            v-if="archivalAreaNodeIsFeaturedInLibrary(folder)"
                            variant="outline"
                            class="text-xs"
                          >
                            Destacado
                          </Badge>
                        </div>
                        <p class="mt-2 text-xs text-muted-foreground">
                          {{ folder.children?.length ?? 0 }} elementos
                          <span v-if="countArchivalAreaDescendants(folder) > (folder.children?.length ?? 0)">
                            · {{ countArchivalAreaDescendants(folder) }} en total
                          </span>
                        </p>
                        <p
                          v-if="folderHasOverdueTransfer(folder)"
                          class="mt-2 text-xs font-medium text-rose-700 dark:text-rose-300"
                        >
                          Transferencia pendiente
                        </p>
                      </div>
                      <Icon
                        name="i-lucide-chevron-right"
                        class="size-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100"
                      />
                    </div>
                  </button>
                </div>
              </section>

              <section v-if="partitionedChildren.documents.length > 0" class="space-y-3">
                <h3 class="text-sm font-semibold text-muted-foreground">
                  Documentos
                </h3>
                <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  <div
                    v-for="document in partitionedChildren.documents"
                    :key="document.id"
                    class="min-w-0 overflow-hidden rounded-xl border bg-background p-4 transition-colors"
                    :class="selectedDocument?.id === document.id ? 'border-primary ring-1 ring-primary/30' : 'hover:border-primary/30'"
                    @click="selectDocument(document)"
                  >
                    <div class="flex items-start gap-3">
                      <div class="rounded-lg bg-sky-500/10 p-2 text-sky-700 dark:text-sky-300">
                        <Icon :name="archivalAreaNodeIcon(document)" class="size-5" />
                      </div>
                      <div class="min-w-0 flex-1">
                        <p class="line-clamp-2 font-medium">
                          {{ document.name }}
                        </p>
                        <p class="mt-1 text-xs text-muted-foreground">
                          {{ document.doc_document_type_name || 'Documento' }}
                        </p>
                        <p
                          v-if="searchHitPathLabel(document)"
                          class="mt-1 truncate text-xs text-muted-foreground"
                        >
                          {{ searchHitPathLabel(document) }}
                        </p>
                        <div class="mt-2 flex flex-wrap gap-1">
                          <Badge v-if="document.is_reference" variant="secondary" class="text-xs">
                            Referencia
                          </Badge>
                          <Badge v-if="document.is_shortcut" variant="secondary" class="text-xs">
                            Acceso directo
                          </Badge>
                          <Badge
                            v-if="!document.is_shortcut && (document.shared_with?.length ?? 0) > 0"
                            variant="secondary"
                            class="text-xs"
                          >
                            Compartido
                          </Badge>
                          <Badge v-if="document.version_number" variant="outline" class="text-xs">
                            v{{ document.version_number }}
                          </Badge>
                          <Badge v-if="document.source_label" variant="outline" class="text-xs">
                            {{ document.source_label }}
                          </Badge>
                          <Badge v-if="!canViewArchivalAreaDocument(document)" variant="secondary" class="text-xs">
                            Restringido
                          </Badge>
                          <Badge
                            v-if="document.retention?.label"
                            :variant="document.retention.transfer_status === 'due' ? 'destructive' : 'secondary'"
                            class="text-xs"
                          >
                            {{ document.retention.label }}
                          </Badge>
                          <Badge
                            v-if="document.is_institutional_published"
                            variant="secondary"
                            class="text-xs"
                          >
                            Publicado en biblioteca
                          </Badge>
                          <Badge
                            v-if="document.is_institutional_published && document.is_featured"
                            variant="outline"
                            class="text-xs"
                          >
                            Destacado
                          </Badge>
                        </div>
                        <p
                          v-if="document.retention?.final_disposition_label"
                          class="mt-2 text-xs leading-snug text-muted-foreground wrap-break-word"
                        >
                          {{ document.retention.final_disposition_label }}
                          <template v-if="document.retention.inherited_from_label">
                            · {{ document.retention.inherited_from_label }}
                          </template>
                        </p>
                        <p class="mt-2 text-xs text-muted-foreground">
                          {{ formatBytes(document.size_bytes) }}
                          <span v-if="document.uploaded_at">
                            · {{ new Date(document.uploaded_at).toLocaleDateString('es-CO') }}
                          </span>
                        </p>
                        <p
                          v-if="document.retention?.management_ends_at"
                          class="mt-1 text-xs text-muted-foreground"
                        >
                          Archivo de gestión hasta {{ formatIsoDateForDisplay(document.retention.management_ends_at) }}
                        </p>
                      </div>
                    </div>

                    <div class="mt-3 space-y-2">
                      <div
                        v-if="(canOpenExpediente && document.archival_file_id) || (document.is_shortcut && document.original_location && document.can_view_content !== false) || (!document.is_shortcut && (document.shared_with?.length ?? 0) > 0)"
                        class="flex items-stretch gap-2"
                      >
                        <Button
                          v-if="canOpenExpediente && document.archival_file_id"
                          variant="outline"
                          size="sm"
                          class="h-auto min-h-8 flex-1 whitespace-normal px-2 py-1.5 text-center text-xs leading-snug"
                          @click.stop="openExpediente(document.archival_file_id)"
                        >
                          Ver expediente
                        </Button>
                        <Button
                          v-if="document.is_shortcut && document.original_location && document.can_view_content !== false"
                          variant="outline"
                          size="sm"
                          class="h-auto min-h-8 flex-1 whitespace-normal px-2 py-1.5 text-center text-xs leading-snug"
                          @click.stop="originTarget = document"
                        >
                          Ver ubicación original
                        </Button>
                        <Button
                          v-if="!document.is_shortcut && (document.shared_with?.length ?? 0) > 0"
                          variant="outline"
                          size="sm"
                          class="h-auto min-h-8 flex-1 whitespace-normal px-2 py-1.5 text-center text-xs leading-snug"
                          @click.stop="sharedWithTarget = document"
                        >
                          Ver con quién
                        </Button>
                      </div>
                      <div class="flex flex-wrap items-center gap-1.5">
                        <Button
                          v-if="canOpenArchivalAreaDocument(document) && canViewArchivalAreaDocument(document)"
                          variant="outline"
                          size="icon"
                          class="size-8"
                          :disabled="viewingDocumentId === document.id"
                          title="Ver documento"
                          aria-label="Ver documento"
                          @click.stop="openDocumentView(document)"
                        >
                          <Icon
                            :name="viewingDocumentId === document.id ? 'i-lucide-loader-2' : 'i-lucide-eye'"
                            class="size-4"
                            :class="{ 'animate-spin': viewingDocumentId === document.id }"
                          />
                        </Button>
                        <Button
                          v-else-if="canOpenArchivalAreaDocument(document)"
                          variant="outline"
                          size="icon"
                          class="size-8"
                          disabled
                          title="Documento restringido"
                          aria-label="Documento restringido"
                          @click.stop
                        >
                          <Icon name="i-lucide-lock" class="size-4" />
                        </Button>
                        <a
                          v-if="(canDownload || document.is_shortcut) && document.can_download_content !== false && document.download_url"
                          :href="document.download_url"
                          class="inline-flex"
                          title="Descargar"
                          aria-label="Descargar"
                          @click.stop
                        >
                          <Button variant="outline" size="icon" class="size-8">
                            <Icon name="i-lucide-download" class="size-4" />
                          </Button>
                        </a>
                        <Button
                          v-if="!document.is_shortcut && document.allow_sharing === true && document.archival_file_id && document.archival_file_document_id && (canUpload || canUploadTalentFile)"
                          variant="outline"
                          size="icon"
                          class="size-8"
                          title="Compartir con otras áreas"
                          aria-label="Compartir con otras áreas"
                          @click.stop="shareTarget = document"
                        >
                          <Icon name="i-lucide-share-2" class="size-4" />
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>
              </section>
            </div>

            <div
              v-if="targetUploadFileId && (canUpload || canUploadTalentFile) && isArchivalAreaManualFolder(currentNode)"
              class="mt-6 space-y-3"
            >
              <div class="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div class="min-w-0 space-y-1">
                  <p class="text-sm font-medium">
                    Carpeta / expediente #{{ targetUploadFileId }}
                  </p>
                  <p class="text-xs text-muted-foreground">
                    {{ currentNode?.name }}
                  </p>
                </div>
                <Button
                  v-if="canOpenExpediente"
                  variant="outline"
                  size="sm"
                  class="shrink-0 self-start"
                  @click="openExpediente(targetUploadFileId)"
                >
                  Abrir expediente completo
                </Button>
              </div>

              <ArchivalFileAreaDocumentUploadForm
                v-if="currentManualFolderAcceptsUploads"
                :org-unit-id="orgUnitId"
                :archival-file-id="targetUploadFileId"
                :default-doc-type-id="currentDocTypeId"
                :share-allowed="currentTypeAllowsSharing"
                @uploaded="emit('uploaded')"
              />
              <p
                v-else
                class="rounded-xl border bg-muted/40 px-4 py-3 text-sm text-muted-foreground"
              >
                {{ currentManualFolderClosedMessage }}
              </p>
            </div>
          </div>
          </div>
        </div>
      </ResizablePanel>
    </ResizablePanelGroup>
    </div>
    <DocumentInlinePreviewDialog
      v-model:open="inlinePreviewOpen"
      :title="inlinePreviewTitle"
      :preview-url="inlinePreviewUrl"
      :preview-kind="inlinePreviewKind"
    />
    <ArchivalFileAreaManualFolderDialog
      v-if="currentNode?.doc_document_type_id"
      :open="manualFolderOpen"
      :org-unit-id="orgUnitId"
      :doc-document-type-id="currentNode.doc_document_type_id"
      :document-type-name="currentNode.name"
      :retention="currentNode.retention"
      :publishable-to-library="Boolean(currentNode.doc_series_publishable_to_institutional_library)"
      :share-allowed="currentTypeAllowsSharing"
      :parent-archival-file-id="talentParentArchivalFileId"
      @update:open="manualFolderOpen = $event"
      @created="onManualFolderCreated"
    />
    <ArchivalDocumentSharedWithDialog
      :open="sharedWithTarget != null"
      :document-name="sharedWithTarget?.name"
      :shares="sharedWithTarget?.shared_with ?? []"
      @update:open="(value) => { if (!value) sharedWithTarget = null }"
    />
    <ArchivalDocumentShareDialog
      :open="shareTarget != null"
      :file-id="shareTarget?.archival_file_id ?? null"
      :document-id="shareTarget?.archival_file_document_id ?? null"
      :exclude-document-type-id="shareTarget?.doc_document_type_id"
      @update:open="(value) => { if (!value) shareTarget = null }"
      @shared="emit('uploaded')"
    />
    <Dialog :open="originTarget != null" @update:open="(value) => { if (!value) originTarget = null }">
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Ubicación original</DialogTitle>
          <DialogDescription>
            El acceso directo no copia el archivo. Esta es la tabla y el expediente donde está guardado.
          </DialogDescription>
        </DialogHeader>
        <div v-if="originTarget?.original_location" class="space-y-2 text-sm">
          <p><span class="text-muted-foreground">Área:</span> {{ originTarget.original_location.org_unit_name || 'Sin área' }}</p>
          <p><span class="text-muted-foreground">TRD:</span> {{ originTarget.original_location.trd_path || 'Sin ruta' }}</p>
          <p><span class="text-muted-foreground">Expediente:</span> {{ originTarget.original_location.file_number || originTarget.original_location.file_title }}</p>
          <Button
            v-if="originTarget.original_location.archival_file_id && canOpenExpediente"
            variant="outline"
            @click="openExpediente(originTarget.original_location.archival_file_id)"
          >
            Abrir expediente original
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  </div>
</template>
