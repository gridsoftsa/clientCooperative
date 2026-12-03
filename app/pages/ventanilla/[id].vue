<script setup lang="ts">
import {
  VENTANILLA_FILING_STATUS_LABELS,
  VENTANILLA_FILING_TYPE_LABELS,
  VENTANILLA_INFORMATIVE_FUNCTIONAL_TYPE_KEY,
  VENTANILLA_NOTIFICATION_CHANNEL_LABELS,
  VENTANILLA_NOTIFICATION_EVENT_LABELS,
} from '~/constants/ventanilla'
import type { ArchivalMetadataFieldRow } from '~/composables/useArchivalMetadataApi'
import { formatArchivalMetadataValue } from '~/utils/archival-metadata-display'
import {
  appendDocumentFoliosToFormData,
  createDocumentAttachmentRow,
  type DocumentAttachmentRow,
  validateDocumentAttachmentFolios,
} from '~/utils/document-attachment-folio'
import { appendRememberedIndexedTrdShares } from '~/utils/trd-document-shares'
import { VENTANILLA_FILING_UPLOAD_CONSTRAINTS } from '~/utils/document-upload-constraints'
import { canPreviewDocumentInline } from '~/utils/document-preview'
import type { VentanillaCatalogData, VentanillaFilingDetail, VentanillaFilingFileRow } from '~/types/ventanilla'
import DocumentInlinePreviewDialog from '~/components/radicacion/DocumentInlinePreviewDialog.vue'

definePageMeta({
  layout: 'default',
  middleware: 'permission',
  permissions: 'ventanilla_ver',
})

const route = useRoute()
const ventanillaApi = useVentanillaApi()
const { hasPermission } = usePermissions()
const { user: authUser } = useAuth()
const {
  responsibleUsers,
  loadingResponsibleUsers,
  loadResponsibleUsers,
} = useVentanillaResponsibleUsers()

const filing = ref<VentanillaFilingDetail | null>(null)
const catalog = ref<VentanillaCatalogData | null>(null)
const loading = ref(true)
const errorMessage = ref('')
const actionMessage = ref('')
const actionLoading = ref('')
const openingFileId = ref<number | null>(null)
const openingReceipt = ref(false)
const openingSticker = ref(false)
const {
  open: inlinePreviewOpen,
  title: inlinePreviewTitle,
  previewUrl: inlinePreviewUrl,
  previewKind: inlinePreviewKind,
  presentBlob,
} = useInlineFilePreview()
const selectedAssignedUserId = ref<number | null>(null)
const assignmentNote = ref('')
const responseText = ref('')
const responseCopyEmails = ref<string[]>([])
const copyEmailsHydrating = ref(false)
const copyEmailsSaving = ref(false)
const closeReason = ref('')
const voidReason = ref('')
const voidDialogOpen = ref(false)
const voidAttempted = ref(false)
const workflowAttachment = ref<DocumentAttachmentRow>(createDocumentAttachmentRow())
const workflowAttachmentAttempted = ref(false)
const workflowAttachmentLoading = ref(false)

type VentanillaDetailSection =
  | 'resumen'
  | 'gestion'
  | 'workflow'
  | 'colaboracion'
  | 'archivos'
  | 'trd'
  | 'metadatos'
  | 'trazabilidad'
  | 'notificaciones'
  | 'alertas'
  | 'escalamiento'

const activeSection = ref<VentanillaDetailSection>('resumen')

const id = computed(() => Number(route.params.id))
const isTerminal = computed(() => filing.value?.status === 'closed' || filing.value?.status === 'voided')
const latestSenderNotification = computed(() =>
  filing.value?.events?.find(event => event.event_type === 'sender_notified') ?? null,
)
const responseCopyDeliveries = computed(() =>
  (filing.value?.notification_deliveries ?? []).filter(delivery => delivery.recipient_role === 'response_copy'),
)
const storedResponseCopyEmails = computed(() => filing.value?.response_copy_emails ?? [])
const visibleResponseCopyEmails = computed(() => {
  if (storedResponseCopyEmails.value.length) {
    return storedResponseCopyEmails.value
  }

  return responseCopyDeliveries.value
    .map(delivery => delivery.recipient_address)
    .filter((address): address is string => Boolean(address))
})
const responseCopyRows = computed(() =>
  visibleResponseCopyEmails.value.map(email => ({
    email,
    delivery: responseCopyDeliveries.value.find(delivery => delivery.recipient_address === email) ?? null,
  })),
)
const canAssign = computed(() => hasPermission('ventanilla_asignar') && !isTerminal.value)
const canManage = computed(() => hasPermission('ventanilla_gestionar') && !isTerminal.value)
const canVoid = computed(() => hasPermission('ventanilla_anular') && !isTerminal.value)
const canRefreshSla = computed(() => hasPermission('ventanilla_sla_configurar'))
const workflowOpenTask = computed(() => filing.value?.workflow?.open_task ?? null)
const workflowAdvanceGuidance = computed(() => filing.value?.workflow?.advance_guidance ?? null)
const awaitsWorkflowAssignment = computed(() =>
  filing.value?.workflow?.current_stage_key === 'assign'
  && !filing.value?.assigned_user?.id,
)
const isMyWorkflowTask = computed(() =>
  workflowOpenTask.value?.assignee?.id != null
  && workflowOpenTask.value.assignee.id === authUser.value?.id,
)
const canAttachWorkflowFiles = computed(() =>
  canManage.value
  && workflowOpenTask.value != null,
)
const metadataRows = computed(() => {
  const fields = filing.value?.archival_metadata_schema?.fields ?? []
  const values = filing.value?.metadata_values ?? {}

  return fields
    .slice()
    .sort((a: ArchivalMetadataFieldRow, b: ArchivalMetadataFieldRow) => a.sort_order - b.sort_order)
    .map((field: ArchivalMetadataFieldRow) => ({
      code: field.code,
      label: field.name,
      dataType: field.data_type,
      value: values[field.code],
    }))
    .filter((row: { code: string; label: string; value: unknown }) => row.value !== null && row.value !== undefined && row.value !== '')
})

const detailSections = computed(() => {
  const currentFiling = filing.value
  if (!currentFiling) {
    return [] as Array<{ id: VentanillaDetailSection, label: string, icon: string }>
  }

  const sections: Array<{ id: VentanillaDetailSection, label: string, icon: string }> = [
    { id: 'resumen', label: 'Resumen', icon: 'i-lucide-layout-list' },
  ]

  if (canAssign.value || canManage.value || canVoid.value) {
    sections.push({ id: 'gestion', label: 'Gestión', icon: 'i-lucide-settings-2' })
  }

  if (hasPermission('workflow_ver')) {
    sections.push({ id: 'workflow', label: 'Workflow', icon: 'i-lucide-git-branch' })
    sections.push({ id: 'colaboracion', label: 'Colaboración', icon: 'i-lucide-users' })
  }

    sections.push(
      { id: 'archivos', label: 'Archivos', icon: 'i-lucide-paperclip' },
      { id: 'trd', label: 'Clasificación TRD', icon: 'i-lucide-folders' },
      { id: 'metadatos', label: 'Metadatos', icon: 'i-lucide-tags' },
      { id: 'trazabilidad', label: 'Trazabilidad', icon: 'i-lucide-history' },
      { id: 'notificaciones', label: 'Notificaciones', icon: 'i-lucide-bell' },
    )

  sections.push({ id: 'alertas', label: 'Alertas SLA', icon: 'i-lucide-triangle-alert' })

  if (currentFiling.escalation) {
    sections.push({ id: 'escalamiento', label: 'Escalamiento', icon: 'i-lucide-arrow-up-right' })
  }

  return sections
})

watch(detailSections, (sections) => {
  if (!sections.some(section => section.id === activeSection.value)) {
    activeSection.value = sections[0]?.id ?? 'resumen'
  }
})

async function load() {
  loading.value = true
  errorMessage.value = ''
  try {
    catalog.value = await ventanillaApi.fetchCatalog()
    filing.value = await ventanillaApi.fetchFiling(id.value)
    selectedAssignedUserId.value = filing.value.assigned_user?.id ?? null
    hydrateResponseCopyEmails(filing.value.response_copy_emails ?? [])
    await loadResponsibleUsers(
      filing.value.org_unit_responsible?.id ?? null,
      filing.value.assigned_user?.id ?? null,
    )
  } catch {
    errorMessage.value = 'No se pudo cargar el radicado'
  } finally {
    loading.value = false
  }
}

function applySectionFromQuery() {
  const section = route.query.section
  if (typeof section === 'string' && detailSections.value.some(item => item.id === section)) {
    activeSection.value = section as VentanillaDetailSection
  }
}

function sameCopyEmails(left: string[], right: string[]): boolean {
  if (left.length !== right.length) {
    return false
  }

  return left.every((email, index) => email === right[index])
}

function hydrateResponseCopyEmails(emails: string[]): void {
  copyEmailsHydrating.value = true
  responseCopyEmails.value = [...emails]
  nextTick(() => {
    copyEmailsHydrating.value = false
  })
}

async function persistResponseCopyEmails(emails: string[]): Promise<void> {
  if (!canManage.value || !filing.value) {
    return
  }

  copyEmailsSaving.value = true
  errorMessage.value = ''
  try {
    const data = await ventanillaApi.updateFilingResponseCopyEmails(id.value, emails)
    if (filing.value) {
      filing.value.response_copy_emails = data.response_copy_emails ?? emails
    }
  }
  catch (e: unknown) {
    const err = e as { data?: { message?: string; errors?: Record<string, string[]> } }
    const first = err.data?.errors ? Object.values(err.data.errors)[0]?.[0] : null
    errorMessage.value = first ?? err.data?.message ?? 'No se pudieron guardar las copias de la respuesta'
  }
  finally {
    copyEmailsSaving.value = false
  }
}

watch(responseCopyEmails, (emails) => {
  if (copyEmailsHydrating.value || loading.value || !filing.value) {
    return
  }

  const stored = filing.value.response_copy_emails ?? []
  if (sameCopyEmails(emails, stored)) {
    return
  }

  void persistResponseCopyEmails(emails)
})

onMounted(async () => {
  await load()
  applySectionFromQuery()
})

watch(() => route.query.section, () => applySectionFromQuery())

function formatDate(iso: string | null | undefined): string {
  if (!iso) {
    return '—'
  }

  return new Date(iso).toLocaleString('es-CO')
}

function statusLabel(status: string): string {
  return VENTANILLA_FILING_STATUS_LABELS[status as keyof typeof VENTANILLA_FILING_STATUS_LABELS] ?? status
}

function closureResultLabel(result: string | null | undefined): string {
  const labels: Record<string, string> = {
    closed_on_time: 'Cerrado en término',
    closed_late: 'Cerrado fuera de término',
    closed_no_response_required: 'Cerrado sin obligación de respuesta',
    closed_without_deadline: 'Cerrado sin fecha límite',
  }

  return result ? (labels[result] ?? result) : '—'
}

const responseFiles = computed(() =>
  (filing.value?.files ?? []).filter(file => file.is_response_document),
)

function traceMetadata(metadata: Record<string, unknown> | null) {
  if (!metadata || !Array.isArray(metadata.files)) {
    return null
  }

  const files = metadata.files.flatMap((item) => {
    if (!item || typeof item !== 'object') {
      return []
    }

    const file = item as Record<string, unknown>
    if (typeof file.id !== 'number') {
      return []
    }

    return [{
      id: file.id,
      title: typeof file.title === 'string' ? file.title : 'Documento',
      original_name: typeof file.original_name === 'string' ? file.original_name : 'documento',
      mime_type: typeof file.mime_type === 'string' ? file.mime_type : null,
      source: typeof file.source === 'string' ? file.source : 'assignee',
      filing_id: typeof file.filing_id === 'number' ? file.filing_id : undefined,
    }]
  })

  if (files.length === 0) {
    return null
  }

  return {
    filing_id: typeof metadata.filing_id === 'number' ? metadata.filing_id : undefined,
    files,
  }
}

const traceEvents = computed(() => (filing.value?.events ?? []).map(event => ({
  id: event.id,
  event_type: event.event_type,
  description: event.description,
  created_at: event.created_at,
  created_by: event.created_by ?? null,
  status_change: event.from_status || event.to_status
    ? `${event.from_status ? statusLabel(event.from_status) : '—'} → ${event.to_status ? statusLabel(event.to_status) : '—'}`
    : null,
  metadata: traceMetadata(event.metadata),
})))

function alertRecipientRoleLabel(role: string): string {
  const labels: Record<string, string> = {
    assignee: 'responsable',
    immediate_supervisor: 'jefe inmediato',
    sender: 'interesado',
    response_copy: 'copia',
  }

  return labels[role] ?? role
}

function responseCopyStatusLabel(status: string): string {
  if (status === 'sent') {
    return 'Enviado'
  }

  if (status === 'failed') {
    return 'No se pudo enviar'
  }

  return 'No enviado'
}

function responseCopyFailureReason(errorMessage: string | null | undefined): string | null {
  if (!errorMessage) {
    return null
  }

  if (errorMessage.toLowerCase().includes('too many emails per second')) {
    return 'Mailtrap rechazó el envío por límite de mensajes por segundo'
  }

  return errorMessage
}

function notificationChannelLabel(channel: string): string {
  return VENTANILLA_NOTIFICATION_CHANNEL_LABELS[channel] ?? channel
}

function notificationEventLabel(eventType: string): string {
  return VENTANILLA_NOTIFICATION_EVENT_LABELS[eventType] ?? eventType
}

function formatMetadataValue(dataType: string, value: unknown): string {
  if (Array.isArray(value) || (value && typeof value === 'object' && typeof value !== 'boolean')) {
    return JSON.stringify(value)
  }

  return formatArchivalMetadataValue(dataType, value)
}

async function runAction(
  action: string,
  callback: () => Promise<VentanillaFilingDetail>,
  successMessage = 'Acción registrada correctamente',
) {
  actionLoading.value = action
  errorMessage.value = ''
  actionMessage.value = ''
  try {
    filing.value = await callback()
    selectedAssignedUserId.value = filing.value.assigned_user?.id ?? selectedAssignedUserId.value
    hydrateResponseCopyEmails(filing.value.response_copy_emails ?? [])
    actionMessage.value = successMessage
  } catch (e: unknown) {
    const err = e as { data?: { message?: string; errors?: Record<string, string[]> } }
    const first = err.data?.errors ? Object.values(err.data.errors)[0]?.[0] : null
    errorMessage.value = first ?? err.data?.message ?? 'No se pudo ejecutar la acción'
  } finally {
    actionLoading.value = ''
  }
}

async function attachWorkflowFile() {
  workflowAttachmentAttempted.value = true
  errorMessage.value = ''

  if (!workflowAttachment.value.file) {
    errorMessage.value = 'Seleccione un archivo para adjuntar.'

    return
  }

  const folioError = validateDocumentAttachmentFolios(
    workflowAttachment.value.folioStart,
    workflowAttachment.value.folioEnd,
  )

  if (folioError) {
    errorMessage.value = folioError

    return
  }

  const fd = new FormData()
  fd.append('files[0][file]', workflowAttachment.value.file)
  fd.append('files[0][title]', workflowAttachment.value.title.trim() || workflowAttachment.value.file.name)
  appendDocumentFoliosToFormData(fd, 0, workflowAttachment.value.folioStart, workflowAttachment.value.folioEnd)
  appendRememberedIndexedTrdShares(fd, 0, workflowAttachment.value.file)

  workflowAttachmentLoading.value = true

  try {
    filing.value = await ventanillaApi.attachFilingFiles(id.value, fd)
    workflowAttachment.value = createDocumentAttachmentRow()
    workflowAttachmentAttempted.value = false
    actionMessage.value = 'Archivo adjuntado correctamente.'
  }
  catch (e: unknown) {
    const err = e as { data?: { message?: string; errors?: Record<string, string[]> } }
    const first = err.data?.errors ? Object.values(err.data.errors)[0]?.[0] : null
    errorMessage.value = first ?? err.data?.message ?? 'No se pudo adjuntar el archivo'
  }
  finally {
    workflowAttachmentLoading.value = false
  }
}

async function assignResponsible() {
  if (!selectedAssignedUserId.value) {
    errorMessage.value = 'Seleccione un responsable'
    return
  }

  await runAction('assign', () => ventanillaApi.assignFiling(id.value, {
    assigned_user_id: selectedAssignedUserId.value!,
    note: assignmentNote.value.trim() || undefined,
  }))
  assignmentNote.value = ''
}

async function startManagement() {
  await runAction('start', () => ventanillaApi.startFiling(id.value))
}

async function respondAndClose() {
  if (!responseText.value.trim()) {
    errorMessage.value = 'Ingrese la respuesta'
    return
  }

  actionLoading.value = 'respond'
  errorMessage.value = ''
  actionMessage.value = ''
  try {
    const res = await ventanillaApi.respondFiling(id.value, responseText.value.trim(), responseCopyEmails.value)
    filing.value = res.data
    selectedAssignedUserId.value = filing.value.assigned_user?.id ?? selectedAssignedUserId.value
    actionMessage.value = res.message
    responseText.value = ''
    hydrateResponseCopyEmails(filing.value.response_copy_emails ?? [])
  }
  catch (e: unknown) {
    const err = e as { data?: { message?: string; errors?: Record<string, string[]> } }
    const first = err.data?.errors ? Object.values(err.data.errors)[0]?.[0] : null
    errorMessage.value = first ?? err.data?.message ?? 'No se pudo ejecutar la acción'
  }
  finally {
    actionLoading.value = ''
  }
}

async function closeFiling() {
  await runAction('close', () => ventanillaApi.closeFiling(id.value, closeReason.value.trim() || undefined))
  closeReason.value = ''
}

async function voidCurrentFiling() {
  voidAttempted.value = true

  if (!voidReason.value.trim()) {
    errorMessage.value = 'Ingrese el motivo de anulación'
    return
  }

  await runAction('void', () => ventanillaApi.voidFiling(id.value, voidReason.value.trim()))
  voidReason.value = ''
  voidAttempted.value = false
  voidDialogOpen.value = false
}

function openVoidDialog() {
  voidReason.value = ''
  voidAttempted.value = false
  voidDialogOpen.value = true
}

async function refreshSla() {
  await runAction('sla', async () => {
    await ventanillaApi.refreshSla()

    return await ventanillaApi.fetchFiling(id.value)
  })
}

function fileCanPreview(file: Pick<VentanillaFilingFileRow, 'original_name' | 'title' | 'mime_type'>): boolean {
  return canPreviewDocumentInline(file.original_name || file.title, file.mime_type ?? '')
}

function viewResponseFile(fileId: number) {
  const file = filing.value?.files?.find(item => item.id === fileId)

  if (file) {
    void viewFile(file)
  }
}

async function viewFile(file: VentanillaFilingFileRow) {
  if (!hasPermission('ventanilla_archivos_ver')) {
    return
  }
  openingFileId.value = file.id
  try {
    const blob = await ventanillaApi.fetchFilingFileBlob(id.value, file.id)
    presentBlob(blob, file.original_name || file.title || 'documento', file.mime_type)
  } catch (err) {
    errorMessage.value = err instanceof Error && err.message
      ? err.message
      : 'No se pudo abrir el archivo'
  } finally {
    openingFileId.value = null
  }
}

async function viewReceipt() {
  if (!filing.value) {
    return
  }

  openingReceipt.value = true
  try {
    const blob = await ventanillaApi.fetchReceiptBlob(filing.value.id)
    presentBlob(blob, `comprobante-${filing.value.filing_number || filing.value.id}.pdf`, 'application/pdf')
  } catch {
    errorMessage.value = 'No se pudo abrir el comprobante'
  } finally {
    openingReceipt.value = false
  }
}

async function viewSticker() {
  if (!filing.value) {
    return
  }

  openingSticker.value = true
  try {
    const blob = await ventanillaApi.fetchStickerBlob(filing.value.id)
    presentBlob(blob, `etiqueta-${filing.value.filing_number || filing.value.id}.pdf`, 'application/pdf')
  } catch {
    errorMessage.value = 'No se pudo abrir la etiqueta'
  } finally {
    openingSticker.value = false
  }
}
</script>

<template>
  <div class="mx-auto max-w-6xl space-y-6 p-4 md:p-6">
    <div
      v-if="!loading && filing"
      class="sticky top-0 z-10 -mx-4 space-y-3 border-b bg-background/95 px-4 py-3 backdrop-blur supports-[backdrop-filter]:bg-background/80 md:-mx-6 md:px-6"
    >
      <div class="flex items-center gap-3">
        <Button variant="outline" size="icon" class="shrink-0" @click="navigateTo('/ventanilla')" aria-label="Volver">
          <Icon name="i-lucide-arrow-left" class="size-4" />
        </Button>
        <div class="flex-1">
          <h1 class="font-mono text-xl font-semibold">
            {{ filing.filing_number }}
          </h1>
          <p class="text-muted-foreground text-sm">
            {{ VENTANILLA_FILING_TYPE_LABELS[filing.filing_type] }} · {{ filing.subject }}
          </p>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <VentanillaTrafficLightBadge
          v-if="filing.status !== 'voided'"
          :status="filing.traffic_light_status"
          :requires-response="filing.requires_response"
          scope-label="SLA radicado"
        />
        <Badge
          v-if="filing.functional_type_key === VENTANILLA_INFORMATIVE_FUNCTIONAL_TYPE_KEY"
          variant="secondary"
        >
          Informativo
        </Badge>
        <Badge :variant="filing.status === 'voided' ? 'secondary' : 'outline'">
          {{ statusLabel(filing.status) }}
        </Badge>
        <Badge v-if="filing.status === 'voided'" variant="secondary">
          Proceso anulado
        </Badge>
        <Badge v-else-if="filing.workflow?.current_stage_name" variant="secondary">
          {{ filing.workflow.current_stage_name }}
        </Badge>
        <VentanillaTrafficLightBadge
          v-if="filing.status !== 'voided' && workflowOpenTask?.traffic_light_status"
          :status="workflowOpenTask.traffic_light_status"
          scope-label="SLA etapa"
        />
        <div class="ml-auto flex flex-wrap gap-2">
          <NuxtLink
            v-if="hasPermission('workflow_ver') && filing.workflow?.is_active"
            :to="{ path: '/workflow/bandeja', query: { ventanilla_filing_id: String(id) } }"
          >
            <Button variant="outline" size="sm">
              <Icon name="i-lucide-inbox" class="mr-1 size-4" />
              Bandeja workflow
            </Button>
          </NuxtLink>
          <Button
            variant="outline"
            size="sm"
            :disabled="openingSticker"
            @click="viewSticker"
          >
            <Icon name="i-lucide-tag" class="mr-1 size-4" />
            {{ openingSticker ? 'Abriendo…' : 'Imprimir etiqueta' }}
          </Button>
          <Button
            variant="outline"
            size="sm"
            :disabled="openingReceipt"
            @click="viewReceipt"
          >
            <Icon name="i-lucide-file-text" class="mr-1 size-4" />
            {{ openingReceipt ? 'Abriendo…' : 'Ver comprobante PDF' }}
          </Button>
        </div>
      </div>
      <p v-if="filing.status === 'voided'" class="text-sm text-muted-foreground">
        El radicado está anulado: el SLA dejó de contar el día de la anulación.
      </p>
      <VentanillaSlaProgressBar
        v-else-if="filing.requires_response && filing.sla_business_days"
        :sla-business-days="filing.sla_business_days"
        :elapsed-business-days="filing.sla_elapsed_business_days"
        :deadline="filing.response_deadline_at"
      />
    </div>

    <div v-if="loading" class="text-muted-foreground text-sm">
      Cargando…
    </div>
    <p v-if="!loading && errorMessage" class="text-destructive text-sm">
      {{ errorMessage }}
    </p>

    <template v-if="!loading && filing">
      <p v-if="actionMessage" class="text-sm text-emerald-600">
        {{ actionMessage }}
      </p>

      <div class="flex flex-col gap-4 lg:flex-row lg:gap-6">
        <div class="lg:hidden">
          <div class="-mx-1 overflow-x-auto pb-1">
            <div class="flex gap-1.5 px-1">
              <button
                v-for="section in detailSections"
                :key="section.id"
                type="button"
                class="shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors"
                :class="activeSection === section.id
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-background text-muted-foreground hover:bg-accent hover:text-accent-foreground'"
                @click="activeSection = section.id"
              >
                {{ section.label }}
              </button>
            </div>
          </div>
        </div>

        <nav class="hidden shrink-0 lg:block lg:w-56 xl:w-60 lg:sticky lg:top-36 lg:self-start">
          <div class="rounded-lg border bg-muted/30 p-2">
            <p class="mb-2 px-2 text-xs font-medium text-muted-foreground">
              Secciones
            </p>
            <div class="max-h-[calc(100vh-11rem)] space-y-0.5 overflow-y-auto">
              <button
                v-for="section in detailSections"
                :key="section.id"
                type="button"
                class="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm transition-colors hover:bg-accent"
                :class="activeSection === section.id ? 'bg-accent font-medium' : ''"
                @click="activeSection = section.id"
              >
                <Icon
                  :name="section.icon"
                  class="size-4 shrink-0 text-muted-foreground"
                />
                <span class="truncate">{{ section.label }}</span>
              </button>
            </div>
          </div>
        </nav>

        <div class="min-w-0 flex-1 space-y-6">
          <Card v-show="activeSection === 'resumen'">
            <CardHeader class="pb-3">
              <CardTitle>Resumen</CardTitle>
            </CardHeader>
            <CardContent class="space-y-4">
              <VentanillaOfficialResponse
                v-if="filing.response_text"
                :response-text="filing.response_text"
                :closed-at="filing.closed_at"
                :files="responseFiles"
                @view-file="viewResponseFile"
              />
              <dl class="grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-3">
            <div class="sm:col-span-2">
              <dt class="text-muted-foreground text-xs">
                Asunto
              </dt>
              <dd class="mt-1 font-medium">
                {{ filing.subject }}
              </dd>
            </div>
            <div>
              <dt class="text-muted-foreground text-xs">
                Radicado por
              </dt>
              <dd class="mt-1 font-medium">
                {{ filing.filed_by?.name ?? '—' }}
              </dd>
            </div>
            <div>
              <dt class="text-muted-foreground text-xs">
                Fecha
              </dt>
              <dd class="mt-1 font-medium">
                {{ formatDate(filing.filed_at) }}
              </dd>
            </div>
            <div>
              <dt class="text-muted-foreground text-xs">
                Área responsable
              </dt>
              <dd class="mt-1 font-medium">
                {{ filing.org_unit_responsible?.code }} — {{ filing.org_unit_responsible?.name }}
              </dd>
            </div>
            <div>
              <dt class="text-muted-foreground text-xs">
                Tipo funcional
              </dt>
              <dd class="mt-1 font-medium">
                {{ filing.functional_type_label ?? filing.functional_type_key }}
              </dd>
            </div>
            <div v-if="filing.requires_response">
              <dt class="text-muted-foreground text-xs">
                Fecha límite
              </dt>
              <dd class="mt-1 font-medium">
                {{ formatDate(filing.response_deadline_at) }}
              </dd>
            </div>
            <div v-if="filing.requires_response && filing.sla_business_days" class="sm:col-span-2 xl:col-span-3">
              <dt class="text-muted-foreground text-xs">
                SLA del radicado
              </dt>
              <dd class="mt-2">
                <VentanillaSlaProgressBar
                  :sla-business-days="filing.sla_business_days"
                  :elapsed-business-days="filing.sla_elapsed_business_days"
                  :deadline="filing.response_deadline_at"
                />
              </dd>
            </div>
            <div v-if="filing.workflow?.workflow_name">
              <dt class="text-muted-foreground text-xs">
                Flujo workflow
              </dt>
              <dd class="mt-1 font-medium">
                {{ filing.workflow.workflow_name }}
              </dd>
            </div>
            <div v-if="workflowOpenTask?.due_at">
              <dt class="text-muted-foreground text-xs">
                Vence etapa actual
              </dt>
              <dd class="mt-1 font-medium">
                {{ formatDate(workflowOpenTask.due_at) }}
                <span
                  v-if="workflowOpenTask.days_overdue"
                  class="text-destructive"
                >
                  ({{ workflowOpenTask.days_overdue }} día{{ workflowOpenTask.days_overdue === 1 ? '' : 's' }} de retraso)
                </span>
              </dd>
            </div>
            <div>
              <dt class="text-muted-foreground text-xs">
                Responsable
              </dt>
              <dd class="mt-1 font-medium">
                {{ filing.assigned_user?.name ?? 'Sin asignar' }}
              </dd>
            </div>
            <div v-if="filing.assigned_at">
              <dt class="text-muted-foreground text-xs">
                Asignado el
              </dt>
              <dd class="mt-1 font-medium">
                {{ formatDate(filing.assigned_at) }}
              </dd>
            </div>
            <div v-if="filing.closed_at">
              <dt class="text-muted-foreground text-xs">
                Cierre
              </dt>
              <dd class="mt-1 font-medium">
                {{ formatDate(filing.closed_at) }} — {{ closureResultLabel(filing.closure_result) }}
              </dd>
            </div>
            <div v-if="filing.voided_at">
              <dt class="text-muted-foreground text-xs">
                Anulación
              </dt>
              <dd class="mt-1 font-medium">
                {{ formatDate(filing.voided_at) }}
              </dd>
            </div>
            <div v-if="filing.sender_name" class="sm:col-span-2">
              <dt class="text-muted-foreground text-xs">
                Remitente
              </dt>
              <dd class="mt-1 font-medium">
                {{ filing.sender_name }}
                <span v-if="filing.sender_identifier" class="text-muted-foreground font-normal"> ({{ filing.sender_identifier }})</span>
              </dd>
            </div>
            <div v-if="filing.notes" class="sm:col-span-2">
              <dt class="text-muted-foreground text-xs">
                Observaciones
              </dt>
              <dd class="mt-1 font-medium whitespace-pre-wrap">
                {{ filing.notes }}
              </dd>
            </div>
            <div v-if="responseCopyRows.length" class="sm:col-span-2">
              <dt class="text-muted-foreground text-xs">
                Copias de la respuesta
              </dt>
              <dd class="mt-1 space-y-1 text-sm">
                <p v-for="row in responseCopyRows" :key="row.email">
                  <span class="font-medium">{{ row.email }}</span>
                  <span v-if="row.delivery" class="text-muted-foreground">
                    · {{ responseCopyStatusLabel(row.delivery.status) }}
                    <template v-if="row.delivery.sent_at">
                      · {{ formatDate(row.delivery.sent_at) }}
                    </template>
                    <template v-if="responseCopyFailureReason(row.delivery.error_message)">
                      · {{ responseCopyFailureReason(row.delivery.error_message) }}
                    </template>
                  </span>
                  <span v-else class="text-muted-foreground">
                    · Guardado, sin intento de envío
                  </span>
                </p>
              </dd>
            </div>
            <div v-if="latestSenderNotification" class="sm:col-span-2">
              <dt class="text-muted-foreground text-xs">
                Correo al interesado
              </dt>
              <dd class="mt-1 font-medium">
                {{ latestSenderNotification.description }}
              </dd>
            </div>
            <div v-if="filing.close_reason" class="sm:col-span-2">
              <dt class="text-muted-foreground text-xs">
                Motivo de cierre
              </dt>
              <dd class="mt-1 font-medium whitespace-pre-wrap">
                {{ filing.close_reason }}
              </dd>
            </div>
            <div v-if="filing.void_reason" class="sm:col-span-2">
              <dt class="text-muted-foreground text-xs">
                Motivo de anulación
              </dt>
              <dd class="mt-1 font-medium whitespace-pre-wrap">
                {{ filing.void_reason }}
              </dd>
            </div>
          </dl>
            </CardContent>
          </Card>

          <div v-show="activeSection === 'gestion'">
            <Card v-if="canAssign || canManage || canVoid">
              <CardHeader>
                <CardTitle>Gestión del radicado</CardTitle>
                <CardDescription>
                  Asignación, respuesta, cierre y anulación conservan trazabilidad.
                </CardDescription>
              </CardHeader>
              <CardContent class="space-y-6">
                <Button
                  v-if="canRefreshSla"
                  variant="outline"
                  :disabled="actionLoading === 'sla'"
                  @click="refreshSla"
                >
                  {{ actionLoading === 'sla' ? 'Actualizando…' : 'Actualizar semáforo SLA' }}
                </Button>

                <Alert
                  v-if="workflowAdvanceGuidance"
                  class="border-primary/40 bg-primary/5"
                >
                  <Icon name="i-lucide-info" class="size-4" />
                  <AlertTitle>Etapa final del workflow</AlertTitle>
                  <AlertDescription>
                    {{ workflowAdvanceGuidance }}
                  </AlertDescription>
                </Alert>

                <Alert
                  v-if="awaitsWorkflowAssignment"
                  class="border-primary/40 bg-primary/5"
                >
                  <Icon name="i-lucide-info" class="size-4" />
                  <AlertTitle>Asignación pendiente en el workflow</AlertTitle>
                  <AlertDescription>
                    Seleccione el responsable y pulse <strong>Asignar</strong>. Ese paso cierra la etapa
                    «{{ filing.workflow?.current_stage_name ?? 'Asignar revisor' }}» y avanza el flujo.
                    «Iniciar gestión» es un paso distinto y no guarda el responsable.
                  </AlertDescription>
                </Alert>

                <div v-if="canAssign" class="space-y-3">
                  <div class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end">
                    <div class="space-y-2">
                      <Label>Responsable</Label>
                      <Select
                        :model-value="selectedAssignedUserId != null ? String(selectedAssignedUserId) : undefined"
                        :disabled="loadingResponsibleUsers || !responsibleUsers.length"
                        @update:model-value="selectedAssignedUserId = $event ? Number($event) : null"
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Seleccione responsable" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem
                            v-for="user in responsibleUsers"
                            :key="user.id"
                            :value="String(user.id)"
                          >
                            {{ user.name }}
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div class="space-y-2">
                      <Label>Nota de asignación</Label>
                      <Input v-model="assignmentNote" placeholder="Opcional" />
                    </div>
                    <Button
                      class="w-full lg:w-auto"
                      :variant="awaitsWorkflowAssignment ? 'default' : 'outline'"
                      :disabled="actionLoading === 'assign' || !selectedAssignedUserId"
                      @click="assignResponsible"
                    >
                      {{ actionLoading === 'assign' ? 'Asignando…' : 'Asignar' }}
                    </Button>
                  </div>
                  <p
                    v-if="!loadingResponsibleUsers && !responsibleUsers.length"
                    class="text-muted-foreground text-xs"
                  >
                    No hay usuarios vinculados al área {{ filing.org_unit_responsible?.name ?? 'responsable' }}.
                  </p>
                  <p v-else class="text-muted-foreground text-xs">
                    Usuarios del área {{ filing.org_unit_responsible?.name ?? 'responsable' }}.
                  </p>
                </div>

                <div v-if="canManage" class="space-y-3">
                  <Button
                    v-if="filing.status === 'registered' && !awaitsWorkflowAssignment"
                    variant="secondary"
                    :disabled="actionLoading === 'start'"
                    @click="startManagement"
                  >
                    {{ actionLoading === 'start' ? 'Iniciando…' : 'Iniciar gestión' }}
                  </Button>

                  <div v-if="filing.requires_response" class="space-y-3">
                    <div class="space-y-2">
                      <Label>Respuesta</Label>
                      <Textarea v-model="responseText" rows="4" placeholder="Registre la respuesta dada al remitente…" />
                    </div>
                    <VentanillaResponseCopyEmails
                      v-model="responseCopyEmails"
                      :disabled="!canManage"
                      :saving="copyEmailsSaving"
                    />
                    <Button :disabled="actionLoading === 'respond'" @click="respondAndClose">
                      {{ actionLoading === 'respond' ? 'Cerrando…' : 'Registrar respuesta y cerrar' }}
                    </Button>
                  </div>

                  <div v-else class="space-y-2">
                    <Label>Motivo de cierre</Label>
                    <Textarea v-model="closeReason" rows="3" placeholder="Opcional" />
                    <Button :disabled="actionLoading === 'close'" @click="closeFiling">
                      {{ actionLoading === 'close' ? 'Cerrando…' : 'Cerrar radicado' }}
                    </Button>
                  </div>
                </div>

                <div v-if="canVoid" class="border-t pt-4">
                  <Button
                    type="button"
                    variant="outline"
                    class="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                    :disabled="actionLoading === 'void'"
                    @click="openVoidDialog"
                  >
                    Anular
                  </Button>
                </div>
              </CardContent>
            </Card>

            <Dialog v-model:open="voidDialogOpen">
              <DialogContent class="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle>Anular radicado</DialogTitle>
                  <DialogDescription>
                    El radicado quedará anulado y no podrá gestionarse. Indique el motivo para conservar trazabilidad.
                  </DialogDescription>
                </DialogHeader>

                <div class="space-y-2">
                  <Label for="ventanilla_void_reason">Motivo de anulación *</Label>
                  <Textarea
                    id="ventanilla_void_reason"
                    v-model="voidReason"
                    rows="4"
                    placeholder="Describa el motivo de la anulación"
                    :disabled="actionLoading === 'void'"
                    :class="voidAttempted && !voidReason.trim() ? 'border-destructive' : ''"
                  />
                  <p
                    v-if="voidAttempted && !voidReason.trim()"
                    class="text-destructive text-xs"
                  >
                    El motivo es obligatorio.
                  </p>
                </div>

                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    :disabled="actionLoading === 'void'"
                    @click="voidDialogOpen = false"
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    :disabled="actionLoading === 'void'"
                    @click="voidCurrentFiling"
                  >
                    {{ actionLoading === 'void' ? 'Anulando…' : 'Anular' }}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>

          <div v-show="activeSection === 'workflow'">
            <WorkflowFilingPanel :filing-id="id" @changed="load" />
          </div>

          <div v-show="activeSection === 'colaboracion'">
            <Card>
              <CardHeader>
                <CardTitle>Colaboración</CardTitle>
                <CardDescription>
                  Trazabilidad de invitaciones, notas y documentos aportados por colaboradores del workflow.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <WorkflowFilingPanel :filing-id="id" collaborations-only @changed="load" />
              </CardContent>
            </Card>
          </div>

          <Card v-show="activeSection === 'archivos'">
            <CardHeader>
              <CardTitle>Archivos</CardTitle>
            </CardHeader>
            <CardContent>
              <ul v-if="filing.files?.length" class="divide-y">
                <li
                  v-for="file in filing.files"
                  :key="file.id"
                  class="flex items-center justify-between py-3 text-sm"
                >
                  <div>
                    <p class="font-medium">
                      {{ file.title }}
                      <Badge v-if="file.is_primary" variant="secondary" class="ml-2">
                        Principal
                      </Badge>
                      <Badge v-else-if="file.is_response_document" variant="secondary" class="ml-2">
                        Respuesta
                      </Badge>
                    </p>
                    <p class="text-muted-foreground text-xs">
                      {{ file.original_name }}
                    </p>
                  </div>
                  <Button
                    v-if="hasPermission('ventanilla_archivos_ver')"
                    variant="outline"
                    size="sm"
                    :disabled="openingFileId === file.id"
                    @click="viewFile(file)"
                  >
                    <Icon
                      :name="openingFileId === file.id ? 'i-lucide-loader-2' : (fileCanPreview(file) ? 'i-lucide-eye' : 'i-lucide-download')"
                      class="mr-1 size-4"
                      :class="{ 'animate-spin': openingFileId === file.id }"
                    />
                    {{ openingFileId === file.id ? 'Abriendo…' : (fileCanPreview(file) ? 'Ver' : 'Descargar') }}
                  </Button>
                </li>
              </ul>
              <p v-else class="text-muted-foreground text-sm">
                Sin archivos adjuntos.
              </p>

              <div v-if="canAttachWorkflowFiles" class="mt-6 space-y-4 border-t pt-6">
                <div>
                  <p class="text-sm font-medium">
                    Adjuntar archivo al radicado
                  </p>
                  <p class="text-muted-foreground text-xs">
                    Disponible en cualquier etapa activa del workflow.
                  </p>
                </div>

                <DocumentsDocumentAttachmentUploadCard
                  v-model:title="workflowAttachment.title"
                  v-model:folio-start="workflowAttachment.folioStart"
                  v-model:folio-end="workflowAttachment.folioEnd"
                  v-model:file="workflowAttachment.file"
                  label="Documento"
                  :submit-attempted="workflowAttachmentAttempted"
                  :disabled="workflowAttachmentLoading"
                  :upload-constraints="VENTANILLA_FILING_UPLOAD_CONSTRAINTS"
                />

                <Button
                  class="w-full sm:w-auto"
                  :disabled="workflowAttachmentLoading"
                  @click="attachWorkflowFile"
                >
                  {{ workflowAttachmentLoading ? 'Subiendo…' : 'Adjuntar archivo' }}
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card v-show="activeSection === 'trd'">
            <CardHeader>
              <CardTitle>Clasificación TRD</CardTitle>
            </CardHeader>
            <CardContent>
              <dl class="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt class="text-muted-foreground text-xs">
                Serie
              </dt>
              <dd class="mt-1 font-medium">
                {{ filing.doc_series?.code }} — {{ filing.doc_series?.name }}
              </dd>
            </div>
            <div>
              <dt class="text-muted-foreground text-xs">
                Subserie
              </dt>
              <dd class="mt-1 font-medium">
                {{ filing.doc_subseries?.code }} — {{ filing.doc_subseries?.name }}
              </dd>
            </div>
            <div>
              <dt class="text-muted-foreground text-xs">
                Tipo documental
              </dt>
              <dd class="mt-1 font-medium">
                {{ filing.doc_document_type?.code }} — {{ filing.doc_document_type?.name }}
              </dd>
            </div>
            <div v-if="filing.trd_version">
              <dt class="text-muted-foreground text-xs">
                Versión TRD
              </dt>
              <dd class="mt-1 font-medium">
                v{{ filing.trd_version.version_number }}
              </dd>
            </div>
              </dl>
            </CardContent>
          </Card>

          <Card v-show="activeSection === 'metadatos'">
            <CardHeader>
              <CardTitle>Metadatos y verificación</CardTitle>
          <CardDescription>
            Datos dinámicos capturados y enlace público de verificación del comprobante.
          </CardDescription>
        </CardHeader>
        <CardContent class="space-y-4 text-sm">
          <div v-if="filing.archival_metadata_schema" class="space-y-3">
            <p class="font-medium">
              {{ filing.archival_metadata_schema.name }}
              <span class="text-muted-foreground font-normal">v{{ filing.archival_metadata_schema.version_number }}</span>
            </p>
            <dl v-if="metadataRows.length" class="grid gap-4 sm:grid-cols-2">
              <div
                v-for="row in metadataRows"
                :key="row.code"
              >
                <dt class="text-muted-foreground text-xs">
                  {{ row.label }}
                </dt>
                <dd class="mt-1 font-medium break-words">
                  {{ formatMetadataValue(row.dataType, row.value) }}
                </dd>
              </div>
            </dl>
            <p v-else class="text-muted-foreground">
              No se registraron valores para este esquema.
            </p>
          </div>
          <p v-else class="text-muted-foreground">
            No hay esquema de metadatos archivísticos aplicado a este radicado.
          </p>
          <div v-if="filing.verification_url" class="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted/40 p-3">
            <div class="min-w-0">
              <p class="text-muted-foreground text-xs">
                Verificación pública del comprobante
              </p>
              <p class="text-muted-foreground mt-1 break-all font-mono text-[11px]">
                {{ filing.verification_url }}
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              as-child
            >
              <a
                :href="filing.verification_url"
                target="_blank"
                rel="noopener noreferrer"
              >
                <Icon name="i-lucide-external-link" class="mr-1 size-4" />
                Abrir verificación
              </a>
            </Button>
          </div>
            </CardContent>
          </Card>

          <Card v-show="activeSection === 'trazabilidad'">
            <CardHeader>
              <CardTitle>Trazabilidad</CardTitle>
            </CardHeader>
            <CardContent>
              <WorkflowTaskHistoryTimeline
                :events="traceEvents"
                :filing-id="filing.id"
                title="Historial del radicado"
              />
            </CardContent>
          </Card>

          <Card v-show="activeSection === 'notificaciones'">
            <CardHeader>
              <CardTitle>Notificaciones</CardTitle>
              <CardDescription>
                Registro de envíos por correo, WhatsApp e interno, incluidos los que no se pudieron enviar.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ul v-if="filing.notification_deliveries?.length" class="space-y-2 text-sm">
                <li
                  v-for="delivery in filing.notification_deliveries"
                  :key="delivery.id"
                  class="rounded-lg border p-3"
                >
                  <div class="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">
                      {{ notificationChannelLabel(delivery.channel) }}
                    </Badge>
                    <span class="font-medium">{{ notificationEventLabel(delivery.event_type) }}</span>
                    <Badge v-if="delivery.status === 'failed'" variant="destructive">
                      Fallido
                    </Badge>
                    <Badge v-else-if="delivery.status === 'skipped'" variant="secondary">
                      No enviado
                    </Badge>
                    <Badge v-else-if="delivery.status === 'sent'" variant="outline">
                      Enviado
                    </Badge>
                  </div>
                  <p class="text-muted-foreground mt-1 text-xs">
                    {{ delivery.recipient_user?.name ?? delivery.recipient_address ?? 'Sin destinatario' }}
                    <template v-if="delivery.recipient_role">
                      ({{ alertRecipientRoleLabel(delivery.recipient_role) }})
                    </template>
                    <template v-if="delivery.sent_at">
                      · {{ formatDate(delivery.sent_at) }}
                    </template>
                  </p>
                  <p
                    v-if="delivery.error_message"
                    class="mt-1 text-xs"
                    :class="delivery.status === 'skipped' ? 'text-muted-foreground' : 'text-destructive'"
                  >
                    {{ responseCopyFailureReason(delivery.error_message) ?? delivery.error_message }}
                  </p>
                </li>
              </ul>
              <p v-else class="text-muted-foreground text-sm">
                Aún no hay notificaciones registradas para este radicado.
              </p>
            </CardContent>
          </Card>

          <Card v-show="activeSection === 'alertas'">
            <CardHeader>
              <CardTitle>Alertas SLA</CardTitle>
            </CardHeader>
        <CardContent>
          <ul v-if="filing.alerts?.length" class="space-y-3">
            <li
              v-for="alert in filing.alerts"
              :key="alert.id"
              class="rounded-lg border p-3 text-sm"
            >
              <div class="flex flex-wrap items-center gap-2">
                <VentanillaTrafficLightBadge :status="alert.traffic_light_status" />
                <span class="font-medium">{{ alert.message }}</span>
              </div>
              <p class="mt-1 text-muted-foreground text-xs">
                Generada: {{ formatDate(alert.triggered_at) }}
              </p>
              <ul v-if="alert.deliveries?.length" class="mt-2 space-y-1 text-xs text-muted-foreground">
                <li v-for="delivery in alert.deliveries" :key="delivery.id">
                  Correo a {{ delivery.recipient_user?.name ?? delivery.recipient_email }}
                  ({{ alertRecipientRoleLabel(delivery.recipient_role) }}) · {{ formatDate(delivery.sent_at) }}
                </li>
              </ul>
            </li>
          </ul>
              <p v-else class="text-muted-foreground text-sm">
                Sin alertas SLA registradas.
              </p>
            </CardContent>
          </Card>

          <Card v-if="filing.escalation" v-show="activeSection === 'escalamiento'">
        <CardHeader>
          <CardTitle>Escalamiento</CardTitle>
        </CardHeader>
        <CardContent class="space-y-2 text-sm">
          <p class="font-medium">
            {{ filing.escalation.message }}
          </p>
          <p class="text-muted-foreground text-xs">
            Escalado: {{ formatDate(filing.escalation.escalated_at) }}
            · {{ filing.escalation.business_days_overdue }} día(s) hábil(es) vencido(s)
          </p>
          <ul v-if="filing.escalation.deliveries?.length" class="space-y-1 text-xs text-muted-foreground">
            <li v-for="delivery in filing.escalation.deliveries" :key="delivery.id">
              Correo a {{ delivery.recipient_user?.name ?? delivery.recipient_email }}
              ({{ alertRecipientRoleLabel(delivery.recipient_role) }}) · {{ formatDate(delivery.sent_at) }}
            </li>
          </ul>
            </CardContent>
          </Card>
        </div>
      </div>
    </template>
    <DocumentInlinePreviewDialog
      v-model:open="inlinePreviewOpen"
      :title="inlinePreviewTitle"
      :preview-url="inlinePreviewUrl"
      :preview-kind="inlinePreviewKind"
    />
  </div>
</template>
