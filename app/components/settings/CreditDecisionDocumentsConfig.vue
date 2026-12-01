<script setup lang="ts">
import type { CatalogTreeSeries } from '~/types/archival-trd'
import type { TalentTrdSeries } from '~/types/talent-party'
import {
  CREDIT_DECISION_DOCUMENT_ITEMS,
  type CreditDecisionDocumentItem,
} from '~/constants/credit-decision-documents'

const props = defineProps<{
  editedData: Record<string, unknown>
  editing: boolean
  canEdit: boolean
}>()

const emit = defineEmits<{
  'update:field': [payload: { key: string, value: unknown }]
}>()

const { canConfigureApplicantTrd } = usePermissions()
const showApplicantTrdAssignment = computed(() => canConfigureApplicantTrd())
const talentApi = useTalentPartyApi()
const applicantTrdLabel = ref('')
const applicantTrdReady = ref(false)
const applicantTrdSeries = ref<TalentTrdSeries[]>([])
const loadingApplicantTrd = ref(true)

const rows = computed((): CreditDecisionDocumentItem[] => {
  const saved = Array.isArray(props.editedData.items) ? props.editedData.items : []
  const byKey = new Map<string, CreditDecisionDocumentItem>()
  for (const row of saved) {
    if (!row || typeof row !== 'object') {
      continue
    }
    const item = row as CreditDecisionDocumentItem
    if (typeof item.key === 'string' && item.key !== '') {
      byKey.set(item.key, item)
    }
  }

  return CREDIT_DECISION_DOCUMENT_ITEMS.map((item) => {
    const current = byKey.get(item.key)
    const typeId = Number(current?.docDocumentTypeId ?? 0)

    return {
      key: item.key,
      label: item.label,
      docDocumentTypeId: typeId > 0 ? typeId : null,
    }
  })
})

async function loadApplicantTrdCatalog(): Promise<void> {
  if (!showApplicantTrdAssignment.value) {
    loadingApplicantTrd.value = false
    return
  }
  loadingApplicantTrd.value = true
  try {
    const settings = await talentApi.settings()
    const tableId = settings.data.applicant_trd_table_id
    applicantTrdLabel.value = settings.data.applicant_trd?.label ?? ''
    const allowedSubseries = new Set(settings.data.applicant_doc_subseries_ids ?? [])
    if (tableId == null || tableId < 1) {
      applicantTrdReady.value = false
      applicantTrdSeries.value = []
      return
    }
    const tree = await talentApi.trdSubseries(tableId)
    applicantTrdSeries.value = (tree.data ?? [])
      .map(series => ({
        ...series,
        subseries: (series.subseries ?? []).filter(subseries => allowedSubseries.size === 0 || allowedSubseries.has(subseries.id)),
      }))
      .filter(series => series.subseries.length > 0)
    applicantTrdReady.value = applicantTrdSeries.value.length > 0
  } catch {
    applicantTrdReady.value = false
    applicantTrdSeries.value = []
    applicantTrdLabel.value = ''
  } finally {
    loadingApplicantTrd.value = false
  }
}

const applicantTrdCatalogTree = computed((): CatalogTreeSeries[] =>
  applicantTrdSeries.value.map(series => ({
    id: series.id,
    code: series.code,
    name: series.name,
    is_active: true,
    subseries: series.subseries.map(subseries => ({
      id: subseries.id,
      doc_series_id: series.id,
      code: subseries.code,
      name: subseries.name,
      is_active: true,
      document_types: subseries.document_types.map(type => ({
        id: type.id,
        doc_subseries_id: subseries.id,
        code: type.code,
        name: type.name,
        is_active: true,
      })),
    })),
  })),
) as CatalogTreeSeries[]

function setDocumentType(key: string, typeId: number | null): void {
  const next = rows.value.map(row => (
    row.key === key
      ? { ...row, docDocumentTypeId: typeId != null && typeId > 0 ? typeId : null }
      : row
  ))
  emit('update:field', { key: 'items', value: next })
}

onMounted(() => {
  void loadApplicantTrdCatalog()
})
</script>

<template>
  <div class="space-y-3">
    <p class="text-sm text-muted-foreground">
      <template v-if="showApplicantTrdAssignment">
        Cada decisión aprobada se guarda como PDF en el expediente del asociado, en la carpeta Aprobación.
        El rechazo solo se archiva cuando lo decide el director de crédito.
        La serie, subserie y tipo no son obligatorios: si una fila queda vacía, el PDF no se clasifica en la TRD.
        <template v-if="applicantTrdLabel">
          Los tipos se toman de la TRD de asociados ({{ applicantTrdLabel }}).
        </template>
      </template>
      <template v-else>
        Gestión documental no está activa: no hay que configurar serie, subserie ni tipo. Estas decisiones no se archivan en el expediente.
      </template>
    </p>
    <p
      v-if="showApplicantTrdAssignment && !loadingApplicantTrd && !applicantTrdReady"
      class="text-sm text-amber-700 dark:text-amber-400"
    >
      Gestión documental está activa, pero no hay TRD de asociados configurada (o sin subseries).
    </p>
    <div class="divide-y rounded-md border">
      <div
        v-for="row in rows"
        :key="row.key"
        class="space-y-2 px-3 py-3"
      >
        <p class="text-sm font-medium">
          {{ row.label }}
        </p>
        <ArchivalTrdCascadePicker
          v-if="showApplicantTrdAssignment"
          :model-value="row.docDocumentTypeId ?? null"
          inline
          :catalog-tree="applicantTrdCatalogTree"
          :disabled="!editing || !canEdit || !applicantTrdReady"
          @update:model-value="setDocumentType(row.key, $event)"
        />
      </div>
    </div>
  </div>
</template>
