<script setup lang="ts">
import { toast } from 'vue-sonner'
import type { ArchivalDocumentSelectionDecision, ArchivalFileAlertType, ArchivalFileTreeNode, ArchivalPhaseTarget } from '~/types/archival-file'
import { ARCHIVAL_PHASE_TARGET_LABELS } from '~/types/archival-file'
import type { ArchivalTransferDocumentSelectionRow } from '~/composables/useArchivalLifecycleApi'
import { formatIsoDateForDisplay } from '~/utils/dateInputValue'
import { messageFromFetchError } from '~/utils/http-error-message'

const props = defineProps<{
  open: boolean
  fileId: number
  orgUnitId?: number | null
  eligibleNextPhase?: ArchivalPhaseTarget | null
  canTransferToNextPhase?: boolean
  transferBlockedReason?: string | null
  suggestedPhase?: ArchivalPhaseTarget | null
  alertType?: ArchivalFileAlertType | string | null
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  transferred: []
}>()

const archivalApi = useArchivalFileApi()
const lifecycleApi = useArchivalLifecycleApi()
const router = useRouter()
const { hasPermission } = usePermissions()

const saving = ref(false)
const loadingDocuments = ref(false)
const missingTrdSetting = ref(false)
const targetPhase = ref<ArchivalPhaseTarget>('central')
const reason = ref('')
const exceptional = ref(false)
const selectionDocuments = ref<ArchivalTransferDocumentSelectionRow[]>([])
const selectionDecisions = ref<Record<number, ArchivalDocumentSelectionDecision>>({})

const phaseOptions = computed(() => {
  const phase = props.eligibleNextPhase
  if (!phase) {
    return []
  }

  return [{
    value: phase,
    label: ARCHIVAL_PHASE_TARGET_LABELS[phase],
  }]
})

const isDisposition = computed(() => targetPhase.value === 'disposed')

const pendingSelection = computed(() =>
  selectionDocuments.value.filter(document => document.requires_selection),
)

const missingSelection = computed(() =>
  pendingSelection.value.some(document => !selectionDecisions.value[document.id]),
)

const formattedTransferBlockedReason = computed(() => {
  const value = props.transferBlockedReason
  if (!value) {
    return ''
  }

  return value.replace(/\d{4}-\d{2}-\d{2}/g, match => formatIsoDateForDisplay(match))
})

const canConfigureTrd = computed(() =>
  hasPermission('trd_tablas_editar')
  || hasPermission('trd_tablas_ver')
  || hasPermission('trd_catalogo_ver'),
)

const trdFilingPath = computed(() => {
  const query = new URLSearchParams()
  if (props.orgUnitId != null) {
    query.set('org_unit_id', String(props.orgUnitId))
  }
  query.set('returnTo', `/expedientes/${props.fileId}`)

  return `/settings/archival/transfers/trd-filing?${query.toString()}`
})

const retentionPending = computed(() => props.canTransferToNextPhase === false)

const missingExceptionalReason = computed(() =>
  exceptional.value && reason.value.trim() === '',
)

const isSubmitDisabled = computed(() =>
  saving.value
  || loadingDocuments.value
  || !props.eligibleNextPhase
  || (retentionPending.value && !exceptional.value)
  || missingExceptionalReason.value
  || missingSelection.value
  || (!isDisposition.value && missingTrdSetting.value),
)

watch(() => props.open, async (isOpen) => {
  if (!isOpen) {
    selectionDocuments.value = []
    selectionDecisions.value = {}
    missingTrdSetting.value = false
    exceptional.value = false
    return
  }

  targetPhase.value = props.eligibleNextPhase
    ?? props.suggestedPhase
    ?? inferPhaseFromAlert(props.alertType)
    ?? 'central'
  reason.value = defaultReason(props.alertType)
  exceptional.value = false
  await Promise.all([loadSelectionDocuments(), loadTrdSetting()])
})

async function loadTrdSetting() {
  missingTrdSetting.value = false
  if (targetPhase.value === 'disposed' || props.orgUnitId == null) {
    return
  }

  try {
    const rows = await lifecycleApi.fetchTransferActTrdSettings(props.orgUnitId)
    missingTrdSetting.value = rows.length === 0
  }
  catch {
    missingTrdSetting.value = false
  }
}

async function goConfigureTrd() {
  emit('update:open', false)
  await router.push(trdFilingPath.value)
}

function flattenTreeDocuments(node: ArchivalFileTreeNode | null): ArchivalFileTreeNode[] {
  if (!node) {
    return []
  }

  const self = node.type === 'document' || node.type === 'document_reference' ? [node] : []

  return [...self, ...(node.children ?? []).flatMap(child => flattenTreeDocuments(child))]
}

async function loadSelectionDocuments() {
  loadingDocuments.value = true
  try {
    const tree = await archivalApi.fetchTree(props.fileId)
    selectionDocuments.value = flattenTreeDocuments(tree).flatMap((node) => {
      if (node.archival_file_document_id == null) {
        return []
      }

      return [{
        id: node.archival_file_document_id,
        title: node.name,
        doc_document_type_name: node.doc_document_type_name ?? null,
        final_disposition: node.retention?.final_disposition ?? null,
        final_disposition_label: node.retention?.final_disposition_label ?? null,
        inherited_from_label: node.retention?.inherited_from_label ?? null,
        requires_selection: node.retention?.requires_selection === true,
        selection_decision: node.retention?.selection_decision ?? null,
      }]
    })
    selectionDecisions.value = Object.fromEntries(
      selectionDocuments.value
        .filter((document): document is ArchivalTransferDocumentSelectionRow & { selection_decision: ArchivalDocumentSelectionDecision } =>
          document.selection_decision === 'conservation' || document.selection_decision === 'elimination',
        )
        .map(document => [document.id, document.selection_decision]),
    )
  }
  catch {
    selectionDocuments.value = []
  }
  finally {
    loadingDocuments.value = false
  }
}

function inferPhaseFromAlert(alertType?: ArchivalFileAlertType | string | null): ArchivalPhaseTarget | null {
  switch (alertType) {
    case 'retention_management_overdue':
    case 'retention_management_upcoming':
      return 'central'
    case 'retention_central_overdue':
    case 'retention_central_upcoming':
      return 'historical'
    case 'retention_historical_overdue':
    case 'retention_historical_upcoming':
      return 'disposed'
    default:
      return null
  }
}

function defaultReason(alertType?: ArchivalFileAlertType | string | null): string {
  switch (alertType) {
    case 'retention_management_overdue':
      return 'Transferencia por vencimiento de retención en archivo de gestión.'
    case 'retention_central_overdue':
      return 'Transferencia por vencimiento de retención en archivo central.'
    case 'retention_historical_overdue':
      return 'Disposición final por vencimiento de retención histórica.'
    default:
      return ''
  }
}

async function handleSubmit() {
  saving.value = true

  try {
    const res = await archivalApi.transferFile(props.fileId, {
      target_phase: targetPhase.value,
      reason: reason.value.trim() || null,
      exceptional: exceptional.value || undefined,
      document_selection_decisions: pendingSelection.value.map(document => ({
        archival_file_document_id: document.id,
        decision: selectionDecisions.value[document.id],
      })).filter((row): row is { archival_file_document_id: number, decision: ArchivalDocumentSelectionDecision } => Boolean(row.decision)),
    })
    toast.success(res.message)
    emit('update:open', false)
    emit('transferred')
    const actId = res.transfer_act?.id
    const canOpenAct = hasPermission('trd_ciclo_vida_ver')
      || hasPermission('trd_tablas_ver')
      || hasPermission('trd_catalogo_ver')
    if (actId && canOpenAct) {
      await router.push(`/settings/archival/transfers/${actId}`)
    }
  }
  catch (error: unknown) {
    const message = messageFromFetchError(
      error,
      isDisposition.value ? 'No se pudo registrar la disposición final.' : 'No se pudo generar el acta de transferencia.',
    )
    if (!isDisposition.value && message.toLowerCase().includes('radicará el pdf del acta')) {
      missingTrdSetting.value = true
    }
    toast.error(message)
  }
  finally {
    saving.value = false
  }
}
</script>

<template>
  <Dialog :open="open" @update:open="emit('update:open', $event)">
    <DialogContent class="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{{ isDisposition ? 'Disposición final' : 'Solicitar transferencia' }}</DialogTitle>
        <DialogDescription>
          <template v-if="isDisposition">
            Registre la disposición final del expediente según la TRD.
          </template>
          <template v-else>
            Se generará el acta de transferencia. El expediente permanece en la fase actual hasta aprobar y ejecutar el acta.
          </template>
        </DialogDescription>
      </DialogHeader>

      <div class="space-y-4">
        <div
          v-if="!isDisposition && missingTrdSetting"
          class="space-y-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-950 dark:text-amber-100"
        >
          <p>
            Esta área no tiene ubicación TRD del acta. Configure serie, subserie y tipo documental antes de generar el acta. El expediente permanece en la fase actual.
          </p>
          <Button
            v-if="canConfigureTrd"
            type="button"
            variant="outline"
            size="sm"
            class="h-8"
            @click="goConfigureTrd"
          >
            Configurar ubicación y volver
          </Button>
          <p v-else class="text-xs">
            Solicite a quien administra la TRD que configure la ubicación del acta para esta área.
          </p>
        </div>

        <div
          v-if="formattedTransferBlockedReason"
          class="space-y-3 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-900 dark:text-amber-100"
        >
          <p>{{ formattedTransferBlockedReason }}</p>
          <label class="flex items-start gap-2 text-foreground">
            <Checkbox
              bare
              :checked="exceptional"
              @update:checked="exceptional = $event === true"
            />
            <span>
              Transferencia fortuita
              <span class="mt-0.5 block text-xs text-muted-foreground">
                Permite generar el acta antes de vencer la retención. El motivo es obligatorio.
              </span>
            </span>
          </label>
        </div>

        <div
          v-else-if="!eligibleNextPhase"
          class="rounded-md border border-muted bg-muted/30 px-3 py-2 text-sm text-muted-foreground"
        >
          Este expediente no admite más transferencias archivísticas.
        </div>

        <div v-else class="space-y-2">
          <Label for="transfer-phase">Fase destino</Label>
          <Select v-model="targetPhase">
            <SelectTrigger id="transfer-phase">
              <SelectValue placeholder="Seleccione fase" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem
                v-for="option in phaseOptions"
                :key="option.value"
                :value="option.value"
              >
                {{ option.label }}
              </SelectItem>
            </SelectContent>
          </Select>
          <p class="text-xs text-muted-foreground">
            Solo se muestra la fase siguiente válida para este expediente.
          </p>
        </div>

        <p v-if="loadingDocuments" class="text-xs text-muted-foreground">
          Cargando documentos del expediente…
        </p>
        <ArchivalDocumentSelectionChoices
          v-else
          v-model="selectionDecisions"
          :documents="selectionDocuments"
        />

        <div class="space-y-2">
          <Label for="transfer-reason">{{ exceptional ? 'Motivo de la transferencia fortuita' : 'Motivo (opcional)' }}</Label>
          <Textarea
            id="transfer-reason"
            v-model="reason"
            rows="3"
            :placeholder="exceptional ? 'Explique el caso fortuito' : 'Motivo de la transferencia'"
          />
        </div>
      </div>

      <DialogFooter>
        <Button variant="outline" type="button" @click="emit('update:open', false)">
          Cancelar
        </Button>
        <Button type="button" :disabled="isSubmitDisabled" @click="handleSubmit">
          {{ saving
            ? (isDisposition ? 'Registrando…' : 'Generando acta…')
            : (isDisposition ? 'Disponer' : 'Generar acta') }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
