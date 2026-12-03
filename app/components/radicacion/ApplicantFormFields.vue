<script setup lang="ts">
import { toast } from 'vue-sonner'
import Multiselect from '@vueform/multiselect'
import type { ApplicantForm, ApplicantDocumentForm, FinancialInfoForm } from '~/types/credit-application'
import { normalizeStoredActivityType } from '~/constants/auxiliary-documents-checklist'
import {
  compareYmd,
  expeditionBeforeEighteenthBirthday,
  isAtLeastAgeYears,
  maxBirthYmdForMinAge,
  MIN_APPLICANT_AGE_YEARS,
  ymdAddCalendarYears,
  ymdLocalToday,
} from '~/utils/applicant-dates'
import { documentNumberLengthHint, validateColombianDocumentNumber } from '~/utils/colombian-document-number'
import {
  PASTED_PLAIN_TEXT_MAX_LENGTH,
  clampPastedPlainText,
  pastedPlainTextFromClipboardEvent,
} from '~/utils/sanitize-pasted-plain-text'
import {
  RADICACION_JOB_POSITION_OPTIONS_FALLBACK,
  RADICACION_OCCUPATION_OPTIONS_FALLBACK,
} from '~/constants/radicacion-form-catalog-fallbacks'
/** Import explícito: Nuxt auto-importa como `RadicacionAuxiliaryDocumentsSection`, no como `AuxiliaryDocumentsSection`. */
import AuxiliaryDocumentsSection from '~/components/radicacion/AuxiliaryDocumentsSection.vue'
import DocumentInlinePreviewDialog from '~/components/radicacion/DocumentInlinePreviewDialog.vue'
import { coerceApplicantId, documentsForApplicant } from '~/utils/radicacion-document-upload'

const props = withDefaults(
  defineProps<{
    modelValue: ApplicantForm
    /** Solicitud de crédito (para sincronizar título / borrado de documentos ya persistidos). */
    creditApplicationId?: number | null
    showSearch?: boolean
    loadingSearch?: boolean
    /** Muestra campo "Concepto" (ej. Codeudor bien raíz) para codeudores */
    showCoDebtorConcept?: boolean
    /** Oculta la sección Datos financieros (ej. cuando está en paso separado) */
    hideFinancialSection?: boolean
    /** Muestra solo la sección Datos financieros (para paso dedicado) */
    showOnlyFinancial?: boolean
    /** Modo solo lectura (sin edición) */
    readOnlyForm?: boolean
    /**
     * Solo permite editar la sección de documentos adjuntos (p. ej. devolución por revisión documental).
     * El resto del formulario queda como solo lectura.
     */
    documentsEditableOnly?: boolean
    /** Oculta «Documentos adjuntos» (p. ej. vista detalle con lista de archivos fuera del formulario) */
    hideDocumentsSection?: boolean
    /** Checklist documentos módulo auxiliar (según actividad económica); típico solo deudor en radicación. */
    showDocumentosAuxiliarChecklist?: boolean
    /** Texto para archivos pendientes en checklist auxiliar (`immediate` en detalle con subida automática). */
    auxiliaryPendingUploadHint?: 'draftSave' | 'immediate'
    /** `full` en alta/edición; `uploadOnly` / `viewOnly` en revisión documental (detalle). */
    auxiliaryInteractionMode?: 'full' | 'uploadOnly' | 'viewOnly'
    /** Checkbox y comentario de revisión por ítem del checklist (documentos ya vinculados). */
    showAuxiliaryDocumentReview?: boolean
    /** Documentos de la solicitud (enlaces de archivos ya subidos en checklist auxiliar). */
    creditApplicationDocuments?: Array<{
      id: number
      applicant_id?: number
      title?: string
      original_name?: string
      download_url?: string
      is_reviewed?: boolean
      review_comment?: string | null
    }>
    /**
     * Si true, «Ingreso cultivos/negocio» no se edita a mano: lo calculan las plantillas de actividad económica.
     */
    incomeBusinessReadonly?: boolean
    /** Área productora (paso solicitud) para clasificación TRD en adjuntos */
    documentProducerOrgUnitId?: number | null
    /** Tipos documentales permitidos en la TRD vigente del área */
    trdDocumentTypeOptions?: Array<{ id: number, label: string }>
    /** Si el área tiene TRD vigente, el tipo documental es obligatorio en adjuntos libres */
    trdClassificationRequired?: boolean
    onSearch?: () => void
  }>(),
  {
    readOnlyForm: false,
    documentsEditableOnly: false,
    incomeBusinessReadonly: true,
    hideDocumentsSection: false,
    creditApplicationId: null,
    showDocumentosAuxiliarChecklist: false,
    auxiliaryPendingUploadHint: 'draftSave',
    auxiliaryInteractionMode: 'full',
    showAuxiliaryDocumentReview: false,
    creditApplicationDocuments: () => [],
    documentProducerOrgUnitId: null,
    trdDocumentTypeOptions: () => [],
    trdClassificationRequired: false,
  },
)

const { hasAnyPermission } = usePermissions()

const personalReadOnly = computed(() => props.readOnlyForm || props.documentsEditableOnly)

/** Permite cambiar tipo de actividad en modo solo documentos (checklist auxiliar en revisión documental). */
const activityTypeReadOnly = computed(() => {
  if (!personalReadOnly.value) {
    return false
  }
  return !(props.documentsEditableOnly && docCanSubir.value)
})

/** Alta/edición de documentos (título, archivo, quitar, agregar). */
const docActionsEnabled = computed(() => !props.readOnlyForm || props.documentsEditableOnly)

const docCanSubir = computed(
  () => docActionsEnabled.value && hasAnyPermission(['radicacion_documentos_subir']),
)
const docCanEditar = computed(
  () => docActionsEnabled.value && hasAnyPermission(['radicacion_documentos_editar']),
)
const docCanEliminar = computed(
  () => docActionsEnabled.value && hasAnyPermission(['radicacion_documentos_eliminar']),
)

/** Bloquea subida en checklist auxiliar si no hay permiso de subida (p. ej. solo «decidir» en revisión documental). */
const auxiliaryUploadBlockedByPermissions = computed(
  () => (personalReadOnly.value && !props.documentsEditableOnly) || !docCanSubir.value,
)

function canEditDocumentTitle(doc: ApplicantDocumentForm): boolean {
  if (!docActionsEnabled.value) return false
  if (!doc.id) return docCanSubir.value
  return docCanEditar.value
}

function canPickDocumentFile(doc: ApplicantDocumentForm): boolean {
  if (!docActionsEnabled.value) return false
  if (!doc.id) return docCanSubir.value
  return docCanSubir.value
}

function canRemoveDocumentRow(doc: ApplicantDocumentForm): boolean {
  if (!docActionsEnabled.value) return false
  if (doc.id) return docCanEliminar.value
  return docCanSubir.value
}

const { $api, $csrf } = useNuxtApp()
const {
  open: inlinePreviewOpen,
  loading: inlinePreviewLoading,
  title: inlinePreviewTitle,
  previewUrl: inlinePreviewUrl,
  previewKind: inlinePreviewKind,
  previewLocalFile,
  previewApplicationDocument,
} = useDocumentInlinePreview()

const emit = defineEmits<{
  'update:modelValue': [ApplicantForm]
  /** Clic/Enter en «Buscar» (los padres suelen vincular con @search) */
  search: []
}>()

function runSearch() {
  emit('search')
  props.onSearch?.()
}

const local = computed({
  get: () => props.modelValue,
  set: (v: ApplicantForm) => emit('update:modelValue', v),
})

/** Actualiza un campo del solicitante y emite al padre (evita problemas de mutación/reactividad). */
function updateField<K extends keyof ApplicantForm>(key: K, value: ApplicantForm[K] | string | number | unknown) {
  emit('update:modelValue', { ...props.modelValue, [key]: value as ApplicantForm[K] })
}

const financial = computed({
  get: () => (props.modelValue.financial_info || {}) as FinancialInfoForm,
  set: (v: FinancialInfoForm) => emit('update:modelValue', { ...props.modelValue, financial_info: v }),
})

function setFinancial<K extends keyof FinancialInfoForm>(key: K, value: FinancialInfoForm[K]) {
  financial.value = { ...financial.value, [key]: value }
}

function setIncomeDescription(value: string) {
  setFinancial('income', { ...(financial.value.income || {}), description: value })
}

function setExpensesDescription(value: string) {
  setFinancial('expenses', { ...(financial.value.expenses || {}), description: value })
}

function financialDescriptionDisplay(value: unknown): string {
  return typeof value === 'string' && value.trim() !== '' ? value : '—'
}

function onPasteIncomeDescription(e: ClipboardEvent) {
  if (personalReadOnly.value) {
    return
  }
  e.preventDefault()
  setIncomeDescription(pastedPlainTextFromClipboardEvent(e, financial.value.income?.description ?? ''))
}

function onBlurIncomeDescription() {
  if (personalReadOnly.value) {
    return
  }
  setIncomeDescription(clampPastedPlainText(financial.value.income?.description ?? ''))
}

function onPasteExpensesDescription(e: ClipboardEvent) {
  if (personalReadOnly.value) {
    return
  }
  e.preventDefault()
  setExpensesDescription(pastedPlainTextFromClipboardEvent(e, financial.value.expenses?.description ?? ''))
}

function onBlurExpensesDescription() {
  if (personalReadOnly.value) {
    return
  }
  setExpensesDescription(clampPastedPlainText(financial.value.expenses?.description ?? ''))
}

/** Misma clave `value` que en parametrización (`actividad-economica` / checklist auxiliar). */
function setActivityTypeFromSelect(v: unknown): void {
  let raw: unknown = v
  if (Array.isArray(raw) && raw.length === 1) {
    raw = raw[0]
  }
  const t = normalizeStoredActivityType(raw)
  setFinancial('activity_type', t === '' ? undefined : t)
}

const { multiselectOptionsByLabel } = useMunicipalities()
/** Municipio de expedición fuera de Colombia (cédula colombiana expedida o registrada en otro país). */
const EXPEDITION_PLACE_NOT_APPLICABLE = 'No aplica'
const expeditionPlaceOptions = computed(() => [
  { value: EXPEDITION_PLACE_NOT_APPLICABLE, label: EXPEDITION_PLACE_NOT_APPLICABLE },
  ...multiselectOptionsByLabel.value,
])
const { options: genderOptions, fetchOptions: fetchGenderOptions } = useGenderCatalogOptions()
const { options: documentTypeOptions, fetchOptions: fetchDocumentTypeOptions } = useTemplateFlatCatalogOptions('tipo-documento', [
  { value: 'CC', label: 'Cédula de Ciudadanía' },
  { value: 'CE', label: 'Cédula de Extranjería' },
  { value: 'NIT', label: 'NIT' },
])
const { options: residenceTypeOptions, fetchOptions: fetchResidenceTypeOptions } = useTemplateFlatCatalogOptions('tipo-vivienda', [
  { value: 'Propia', label: 'Propia' },
  { value: 'Familiar', label: 'Familiar' },
  { value: 'Arriendo', label: 'Arriendo' },
])
const { options: maritalStatusOptions, fetchOptions: fetchMaritalStatusOptions } = useTemplateFlatCatalogOptions('estado-civil', [
  { value: 'Soltero', label: 'Soltero(a)' },
  { value: 'Casado', label: 'Casado(a)' },
  { value: 'Union Libre', label: 'Unión Libre' },
  { value: 'Divorciado', label: 'Divorciado(a)' },
  { value: 'Viudo', label: 'Viudo(a)' },
])
const { options: economicActivityOptions, fetchOptions: fetchEconomicActivityOptions } = useTemplateFlatCatalogOptions('actividad-economica', [
  { value: 'Empleado formal', label: 'Empleado formal' },
  { value: 'Independiente', label: 'Independiente' },
  { value: 'Pensionado', label: 'Pensionado' },
  { value: 'agropecuario', label: 'Agropecuario' },
])
const { options: occupationOptions, fetchOptions: fetchOccupationOptions } = useTemplateFlatCatalogOptions(
  'occupation',
  RADICACION_OCCUPATION_OPTIONS_FALLBACK,
)
const { options: jobPositionOptions, fetchOptions: fetchJobPositionOptions } = useTemplateFlatCatalogOptions(
  'job-position',
  RADICACION_JOB_POSITION_OPTIONS_FALLBACK,
)

onMounted(() => {
  void Promise.all([
    fetchGenderOptions(),
    fetchDocumentTypeOptions(),
    fetchResidenceTypeOptions(),
    fetchMaritalStatusOptions(),
    fetchEconomicActivityOptions(),
    fetchOccupationOptions(),
    fetchJobPositionOptions(),
  ])
})

const coDebtorConcepts = [
  { value: 'Bien raíz', label: 'Codeudor bien raíz' },
  { value: 'Solidario', label: 'Solidario' },
  { value: 'Otro', label: 'Otro' },
]

const sectionClass = 'space-y-4'
const sectionTitleClass = 'text-sm font-semibold text-foreground border-b pb-2 mb-1'
const fieldClass = 'space-y-1.5'

/**
 * Checklist auxiliar (deudor): visible si puede subir, si el padre activa revisión documental,
 * o en consulta (`viewOnly`) para que los adjuntos ya cargados se vean al abrir la radicación.
 */
const auxiliaryChecklistVisible = computed(
  () =>
    !props.hideDocumentsSection
    && props.showDocumentosAuxiliarChecklist
    && (
      docCanSubir.value
      || props.showAuxiliaryDocumentReview
      || props.auxiliaryInteractionMode === 'viewOnly'
    ),
)

/** Documentos libres (sin checklist): flujo de codeudor u otros formularios. */
const freeAttachmentsVisible = computed(
  () =>
    !props.hideDocumentsSection
    && !props.showDocumentosAuxiliarChecklist
    && !props.showOnlyFinancial
    && (props.showSearch || props.showCoDebtorConcept),
)

const freeAttachmentStats = computed(() => {
  const rows = documents.value ?? []
  const withFile = rows.filter(d =>
    (d.file instanceof File) || Boolean(d.original_name?.trim()),
  ).length
  const withTitle = rows.filter(d => d.title?.trim()).length
  return {
    total: rows.length,
    withFile,
    withTitle,
    percent: rows.length ? Math.round((withFile / rows.length) * 100) : 0,
  }
})

type AuxiliaryDocumentsSectionExpose = {
  validateRequiredAuxiliaryUploads: (opts?: { silent?: boolean }) => boolean
}

const auxiliaryDocumentsSectionRef = ref<AuxiliaryDocumentsSectionExpose | null>(null)

/** Checklist auxiliar: solo archivos de este solicitante (no reutilizar el CTL de otro codeudor). */
const auxiliaryDocumentsForThisApplicant = computed(() => {
  const docs = props.creditApplicationDocuments ?? []
  const aid = coerceApplicantId(props.modelValue.id)
  if (aid == null) {
    return []
  }
  return documentsForApplicant(docs, aid, !props.showCoDebtorConcept)
})
const submitValidationAttempted = ref(false)
/** Tras cualquier cambio en fecha de nacimiento o expedición: validación en vivo (sin esperar blur ni envío). */
const liveApplicantDateCheckRequested = ref(false)

const requiredFieldIds = {
  document_type: 'doc_type',
  document_number: 'search_doc',
  first_name: 'first_name',
  first_last_name: 'first_last',
  expedition_date: 'exp_date',
  expedition_place: 'exp_place',
  birth_date: 'birth_date',
  gender: 'gender',
  mobile_phone: 'mobile',
  residence_address: 'address',
  activity_type: 'activity_type',
  occupation: 'occupation',
  position: 'position',
} as const

type RequiredFieldKey = keyof typeof requiredFieldIds

function hasValue(value: unknown): boolean {
  return typeof value === 'string' ? value.trim().length > 0 : value != null
}

function isRequiredFieldMissing(field: RequiredFieldKey): boolean {
  if (field === 'activity_type') {
    return !hasValue(financial.value.activity_type)
  }
  return !hasValue(local.value[field as keyof ApplicantForm])
}

function documentNumberFormatInvalid(): boolean {
  const num = local.value.document_number?.trim() ?? ''
  if (!num) {
    return false
  }
  return validateColombianDocumentNumber(local.value.document_type ?? '', num) !== null
}

function firstMissingRequiredField(): RequiredFieldKey | null {
  const ordered: RequiredFieldKey[] = [
    'document_type',
    'document_number',
    'first_name',
    'first_last_name',
    'expedition_date',
    'expedition_place',
    'birth_date',
    'gender',
    'mobile_phone',
    'residence_address',
    'activity_type',
    'occupation',
    'position',
  ]
  return ordered.find(field => isRequiredFieldMissing(field)) ?? null
}

/** Expedición anterior al nacimiento o sin al menos 18 años calendario entre ambas fechas. */
function expeditionVersusBirthRulesInvalid(): boolean {
  const exp = local.value.expedition_date?.trim() ?? ''
  const birth = local.value.birth_date?.trim() ?? ''
  if (!hasValue(exp) || !hasValue(birth)) {
    return false
  }
  const order = compareYmd(exp, birth)
  if (order !== null && order < 0) {
    return true
  }
  return expeditionBeforeEighteenthBirthday(exp, birth)
}

/** Menor de edad respecto a la fecha actual (segunda validación; solo si la primera ya cumple). */
function birthUnder18VersusToday(): boolean {
  const b = local.value.birth_date?.trim() ?? ''
  if (!hasValue(b)) {
    return false
  }
  return !isAtLeastAgeYears(b, MIN_APPLICANT_AGE_YEARS, ymdLocalToday())
}

function applicantDateRulesBroken(): boolean {
  return expeditionVersusBirthRulesInvalid() || birthUnder18VersusToday()
}

function showApplicantDateRuleFeedback(): boolean {
  return submitValidationAttempted.value || liveApplicantDateCheckRequested.value
}

function allStepOneValid(): boolean {
  if (firstMissingRequiredField()) {
    return false
  }
  if (documentNumberFormatInvalid()) {
    return false
  }
  if (expeditionVersusBirthRulesInvalid()) {
    return false
  }
  if (birthUnder18VersusToday()) {
    return false
  }
  return true
}

function focusField(field: RequiredFieldKey): void {
  const id = requiredFieldIds[field]
  const root = document.getElementById(id)
  if (!root) return
  if (root instanceof HTMLInputElement || root instanceof HTMLTextAreaElement || root instanceof HTMLSelectElement) {
    root.focus()
    return
  }
  const focusable = root.querySelector('input,button,[tabindex]:not([tabindex="-1"])') as HTMLElement | null
  focusable?.focus()
}

function validateRequiredStepOneFields(): boolean {
  submitValidationAttempted.value = true
  const firstMissing = firstMissingRequiredField()
  if (firstMissing) {
    nextTick(() => focusField(firstMissing))
    return false
  }
  if (documentNumberFormatInvalid()) {
    nextTick(() => focusField('document_number'))
    toast.error(
      validateColombianDocumentNumber(local.value.document_type ?? '', local.value.document_number ?? '')
        ?? 'Revise el número de documento según el tipo.',
    )
    return false
  }
  if (expeditionVersusBirthRulesInvalid()) {
    nextTick(() => focusField('expedition_date'))
    const exp = local.value.expedition_date?.trim() ?? ''
    const birth = local.value.birth_date?.trim() ?? ''
    if (hasValue(exp) && hasValue(birth)) {
      const order = compareYmd(exp, birth)
      if (order !== null && order < 0) {
        toast.error('La fecha de expedición no puede ser anterior a la fecha de nacimiento.')
      } else {
        toast.error('Entre la fecha de expedición y la de nacimiento debe haber al menos 18 años (documento de mayor de edad). Revise si hubo error de digitación.')
      }
    }
    return false
  }
  if (birthUnder18VersusToday()) {
    nextTick(() => focusField('birth_date'))
    toast.error('El solicitante debe tener al menos 18 años cumplidos hoy (revise la fecha de nacimiento).')
    return false
  }
  return true
}

const documentNumberHintDisplay = computed(() => documentNumberLengthHint(local.value.document_type ?? ''))

/** Con dígitos pero longitud inválida para CC/CE/NIT: feedback en vivo (como fechas). */
const documentNumberRuleFeedbackVisible = computed(
  () => documentNumberFormatInvalid() && hasValue(local.value.document_number),
)

const documentNumberErrorDisplay = computed(() => {
  if (documentNumberRuleFeedbackVisible.value) {
    return validateColombianDocumentNumber(local.value.document_type ?? '', local.value.document_number ?? '') ?? ''
  }
  if (submitValidationAttempted.value && documentNumberFormatInvalid()) {
    return validateColombianDocumentNumber(local.value.document_type ?? '', local.value.document_number ?? '') ?? ''
  }
  return ''
})

function fieldErrorClass(field: RequiredFieldKey): string {
  const destructive = 'border-destructive focus-visible:ring-destructive'
  if (
    (field === 'birth_date' || field === 'expedition_date')
    && showApplicantDateRuleFeedback()
    && applicantDateRulesBroken()
  ) {
    return destructive
  }
  if (field === 'document_number' && documentNumberRuleFeedbackVisible.value) {
    return destructive
  }
  if (!submitValidationAttempted.value) {
    return ''
  }
  if (field === 'document_number' && documentNumberFormatInvalid()) {
    return destructive
  }
  if (isRequiredFieldMissing(field)) {
    return destructive
  }
  return ''
}

function multiselectErrorClass(field: RequiredFieldKey): string {
  if (field === 'document_type' && documentNumberRuleFeedbackVisible.value) {
    return 'multiselect-municipality multiselect-danger'
  }
  if (!submitValidationAttempted.value || !isRequiredFieldMissing(field)) {
    return 'multiselect-municipality'
  }
  return 'multiselect-municipality multiselect-danger'
}

const maxBirthDateYmd = computed(() => maxBirthYmdForMinAge(MIN_APPLICANT_AGE_YEARS, ymdLocalToday()) ?? undefined)

const todayYmdMax = computed(() => ymdLocalToday())

const minExpeditionDateInput = computed(() => {
  const b = local.value.birth_date?.trim()
  if (!b) {
    return undefined
  }
  return ymdAddCalendarYears(b, MIN_APPLICANT_AGE_YEARS) ?? undefined
})

const expeditionDateFeedbackMessage = computed(() => {
  if (!(submitValidationAttempted.value || liveApplicantDateCheckRequested.value)) {
    return ''
  }
  if (!expeditionVersusBirthRulesInvalid()) {
    return ''
  }
  const exp = local.value.expedition_date?.trim() ?? ''
  const birth = local.value.birth_date?.trim() ?? ''
  if (!hasValue(exp) || !hasValue(birth)) {
    return ''
  }
  const order = compareYmd(exp, birth)
  if (order !== null && order < 0) {
    return 'No puede ser anterior a la fecha de nacimiento.'
  }
  return 'Entre expedición y nacimiento debe haber al menos 18 años (mayor de edad). Revise digitación.'
})

const showBirthMinimumAgeError = computed(
  () =>
    (submitValidationAttempted.value || liveApplicantDateCheckRequested.value)
    && birthUnder18VersusToday()
    && !expeditionVersusBirthRulesInvalid(),
)

watch(
  () => [local.value.birth_date, local.value.expedition_date],
  () => {
    if (personalReadOnly.value) {
      return
    }
    liveApplicantDateCheckRequested.value = true
    nextTick(() => {
      if (!applicantDateRulesBroken()) {
        liveApplicantDateCheckRequested.value = false
      }
    })
  },
)

watch(local, () => {
  if (allStepOneValid()) {
    submitValidationAttempted.value = false
    liveApplicantDateCheckRequested.value = false
  }
}, { deep: true })

watch(financial, () => {
  if (allStepOneValid()) {
    submitValidationAttempted.value = false
    liveApplicantDateCheckRequested.value = false
  }
}, { deep: true })

function validateAuxiliaryDocumentsRequired(opts?: { silent?: boolean }): boolean {
  if (!props.showDocumentosAuxiliarChecklist || !docCanSubir.value || props.auxiliaryInteractionMode === 'viewOnly') {
    return true
  }
  return auxiliaryDocumentsSectionRef.value?.validateRequiredAuxiliaryUploads(opts) ?? true
}

defineExpose({
  validateRequiredStepOneFields,
  validateAuxiliaryDocumentsRequired,
})

/** Restringe input a solo dígitos (documento, teléfonos). */
function onDigitsOnlyInput(e: Event, setValue: (v: string) => void) {
  const el = e.target as HTMLInputElement
  const filtered = el.value.replace(/\D/g, '')
  setValue(filtered)
  el.value = filtered
}

/** Evita teclas no numéricas en inputs type="number" (e, E, +, -). Opcional: bloquear punto para enteros. */
function onKeydownNumeric(e: KeyboardEvent, allowDecimal = false) {
  if (['e', 'E', '+', '-'].includes(e.key) || (!allowDecimal && e.key === '.')) {
    e.preventDefault()
  }
}

const { formatPesosConSimbolo, parsePesosInput } = usePesosFormat()

/** En inputs de pesos: solo permite dígitos, punto y coma. Permite teclas de control (borrar, flechas, etc.). */
function onKeydownPesosOnly(e: KeyboardEvent) {
  if (e.ctrlKey || e.metaKey) return
  const key = e.key
  if (key == null || key === '' || ['Backspace', 'Delete', 'Tab', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) return
  if (key.length === 1 && !/[\d.,]/.test(key)) e.preventDefault()
}

/** Cultivos/negocio: solo lectura si el formulario es readonly o si viene fijado por plantillas. */
const incomeBusinessInputReadonly = computed(
  () => personalReadOnly.value || props.incomeBusinessReadonly,
)

/** Total ingresos = salario + pensión + cultivos/negocio + arriendos + otros (para mostrar en input readonly). */
const incomeTotalDisplay = computed(() => {
  const inc = financial.value.income
  return (inc?.salary ?? 0) + (inc?.pension ?? 0) + (inc?.business ?? 0) + (inc?.rental ?? 0) + (inc?.other ?? 0)
})

/** Total gastos = personales + alimentación + servicios/arriendo + salud + pensión + ARL + otros (para mostrar en input readonly). */
const expensesTotalDisplay = computed(() => {
  const exp = financial.value.expenses
  return (exp?.personal ?? 0) + (exp?.food ?? 0) + (exp?.rent ?? 0) + (exp?.health ?? 0) + (exp?.pension ?? 0) + (exp?.arl ?? 0) + (exp?.other ?? 0)
})

/** Lista de activos (permite agregar/remover). */
const assetsList = computed({
  get: () => financial.value.assets ?? [],
  set: (v) => setFinancial('assets', v),
})

/** Total de activos (suma de valores). */
const assetsTotalDisplay = computed(() => {
  const list = assetsList.value ?? []
  return list.reduce((sum, a) => sum + (a.value ?? 0), 0)
})

function addAsset() {
  assetsList.value = [...(assetsList.value ?? []), { name: '', value: undefined, matricula_inmobiliaria: '', garantia: false }]
}

function removeAsset(index: number) {
  const next = [...(assetsList.value ?? [])]
  next.splice(index, 1)
  assetsList.value = next
}

function updateAsset(index: number, field: 'name' | 'value' | 'matricula_inmobiliaria' | 'garantia', value: string | number | boolean | undefined) {
  const next = [...(assetsList.value ?? [])]
  const current = next[index] ?? {}
  next[index] = { ...current, [field]: value }
  assetsList.value = next
}

/** Nombre legado `description` en algunos datos; `as` en template rompe vue-tsc. */
function assetNameForInput(asset: { name?: string, description?: string }): string {
  return asset.name ?? asset.description ?? ''
}

/** Suma de activos marcados como garantía → Bien raíz (se muestra en el input y se sincroniza a solvency). */
const bienRaizFromGarantias = computed(() => {
  const list = assetsList.value ?? []
  return list.reduce((sum, a) => (a.garantia ? sum + (a.value ?? 0) : sum), 0)
})

watch(bienRaizFromGarantias, (v) => {
  setFinancial('solvency', { ...(financial.value.solvency || {}), real_estate: v })
}, { immediate: true })

const documents = computed({
  get: () => props.modelValue.documents ?? [],
  set: (v: ApplicantDocumentForm[]) => emit('update:modelValue', { ...props.modelValue, documents: v }),
})

function addDocument() {
  if (!docCanSubir.value) return
  documents.value = [...(documents.value || []), { title: '', file: undefined, doc_document_type_id: null, metadata_values: {} }]
}

async function removeDocument(index: number) {
  const list = documents.value ?? []
  const doc = list[index]
  if (!doc) return
  if (!canRemoveDocumentRow(doc)) return
  if (doc.id && props.creditApplicationId) {
    try {
      await $csrf()
      await $api(`/credit-applications/${props.creditApplicationId}/documents/${doc.id}`, { method: 'DELETE' })
    } catch (e: unknown) {
      const msg = e && typeof e === 'object' && 'data' in e && e.data && typeof e.data === 'object' && 'message' in e.data
        ? String((e.data as { message?: string }).message)
        : 'No se pudo eliminar el documento.'
      toast.error(msg)
      return
    }
  }
  documents.value = list.filter((_, i) => i !== index)
}

async function onDocumentTitleBlur(index: number) {
  const doc = documents.value?.[index]
  if (!doc?.id || !props.creditApplicationId || !docCanEditar.value) return
  const title = doc.title?.trim() ?? ''
  if (!title) return
  try {
    await $csrf()
    await $api(`/credit-applications/${props.creditApplicationId}/documents/${doc.id}`, {
      method: 'PATCH',
      body: { title },
    })
  } catch {
    toast.error('No se pudo guardar el título del documento.')
  }
}

function updateDocument(index: number, updates: Partial<ApplicantDocumentForm>) {
  const next = [...documents.value]
  const current = next[index] ?? { title: '', file: undefined }
  next[index] = { title: current.title ?? '', file: current.file, ...updates }
  documents.value = next
}

function onDocumentFileChange(index: number, e: Event) {
  const doc = documents.value[index]
  if (!doc || !canPickDocumentFile(doc)) return
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  const { valid, message } = validateDocumentFile(file)
  if (!valid) {
    toast.error(message)
    return
  }
  updateDocument(index, { file })
}

function onDocumentDrop(index: number, e: DragEvent) {
  e.preventDefault()
  const doc = documents.value[index]
  if (!doc || !canPickDocumentFile(doc)) return
  const file = e.dataTransfer?.files?.[0]
  if (!file) return
  const { valid, message } = validateDocumentFile(file)
  if (!valid) {
    toast.error(message)
    return
  }
  updateDocument(index, { file })
}

function onDocumentDragOver(e: DragEvent) {
  e.preventDefault()
  e.dataTransfer!.dropEffect = 'copy'
}

function freeDocumentFileInputId(index: number): string {
  return `doc_file_${index}`
}

function triggerFreeDocumentFileInput(index: number): void {
  const doc = documents.value[index]
  if (!doc || !canPickDocumentFile(doc)) {
    return
  }
  const el = document.getElementById(freeDocumentFileInputId(index)) as HTMLInputElement | null
  el?.click()
}

function canPreviewFreeDocument(doc: ApplicantDocumentForm): boolean {
  return Boolean(doc.file || doc.id)
}

async function openFreeDocumentPreview(doc: ApplicantDocumentForm): Promise<void> {
  if (doc.file instanceof File) {
    previewLocalFile(doc.file)
    return
  }
  const appId = props.creditApplicationId
  if (!doc.id || !appId) {
    toast.error('No hay documento para previsualizar.')
    return
  }
  await previewApplicationDocument(appId, doc.id, doc.original_name || doc.title)
}

/** Misma razón que AuxiliaryDocumentsSection: evitar `<label>` envolviendo controles interactivos (iOS Safari). */
function onDocumentUploadZoneActivate(index: number, event?: MouseEvent | KeyboardEvent): void {
  const doc = documents.value[index]
  if (!doc || !canPickDocumentFile(doc)) {
    return
  }
  if (event && 'target' in event && event.target instanceof Element) {
    if (event.target.closest('a[href], button')) {
      return
    }
  }
  triggerFreeDocumentFileInput(index)
}

const MAX_FILE_SIZE = 10 * 1024 * 1024 // 10 MB
const VALID_MIMES = ['application/pdf', 'image/jpeg', 'image/png', 'image/jpg', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']

function validateDocumentFile(file: File): { valid: boolean; message: string } {
  if (file.size > MAX_FILE_SIZE) {
    return { valid: false, message: `El archivo "${file.name}" supera el límite de 10 MB. Por favor, sube uno más pequeño.` }
  }
  if (!VALID_MIMES.includes(file.type)) {
    return { valid: false, message: 'Archivo no válido. Use PDF, JPG, PNG o DOC.' }
  }
  return { valid: true, message: '' }
}

function isValidFile(file: File): boolean {
  return validateDocumentFile(file).valid
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
</script>

<template>
  <div class="flex flex-col gap-8">
    <!-- Búsqueda por cédula (solo para deudor) -->
    <section v-if="!showOnlyFinancial && showSearch && !personalReadOnly" :class="sectionClass">
      <h3 :class="sectionTitleClass">Buscar por documento</h3>
      <div class="rounded-lg border border-border bg-muted/30 p-4">
          <div class="flex flex-wrap items-end gap-3">
            <div :class="fieldClass" class="min-w-0 flex-1 sm:max-w-[280px]">
              <Label for="search_doc" class="text-foreground">Número de documento</Label>
              <Input
                id="search_doc"
                v-model="local.document_number"
                placeholder="Ej: 1234567890"
                inputmode="numeric"
                autocomplete="off"
                :class="['h-9 w-full', fieldErrorClass('document_number')]"
                :aria-invalid="!!documentNumberErrorDisplay"
                @input="onDigitsOnlyInput($event, v => (local.document_number = v))"
                @keyup.enter="runSearch"
              />
            </div>
            <Button
              type="button"
              variant="secondary"
              size="default"
              class="h-9 shrink-0"
              :disabled="loadingSearch || !local.document_number?.trim()"
              @click="runSearch"
            >
              <Icon v-if="loadingSearch" name="i-lucide-loader-2" class="mr-2 h-4 w-4 animate-spin" />
              <Icon v-else name="i-lucide-search" class="mr-2 h-4 w-4" />
              Buscar
            </Button>
          </div>
          <p v-if="documentNumberHintDisplay" class="mt-2 text-xs text-muted-foreground">
            {{ documentNumberHintDisplay }}
          </p>
          <p v-if="documentNumberErrorDisplay" class="mt-1 text-xs text-destructive">
            {{ documentNumberErrorDisplay }}
          </p>
      </div>
    </section>

    <!-- Documento de identidad -->
    <section v-if="!showOnlyFinancial" :class="sectionClass">
      <h3 :class="sectionTitleClass">Documento de identidad</h3>
      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div :class="fieldClass">
          <Label for="doc_type">Tipo documento *</Label>
          <Multiselect
            id="doc_type"
            :model-value="local.document_type ? local.document_type : null"
            :options="documentTypeOptions"
            :disabled="personalReadOnly"
            mode="single"
            value-prop="value"
            label="label"
            :searchable="true"
            :can-clear="false"
            placeholder="Seleccionar"
            no-options-text="Sin opciones. Configura «Tipo de documento» en Parametrización → Radicación."
            no-results-text="Sin coincidencias"
            :class="multiselectErrorClass('document_type')"
            @update:model-value="updateField('document_type', ($event != null && $event !== '') ? String($event) : '')"
          />
        </div>
        <div :class="fieldClass">
          <Label for="doc_number">Número documento *</Label>
          <Input
            id="doc_number"
            :model-value="local.document_number"
            placeholder="Ej: 1234567890"
            inputmode="numeric"
            :disabled="personalReadOnly"
            :readonly="personalReadOnly"
            :class="fieldErrorClass('document_number')"
            :aria-invalid="!!documentNumberErrorDisplay"
            @input="onDigitsOnlyInput($event, v => updateField('document_number', v))"
          />
          <p v-if="documentNumberHintDisplay" class="text-xs text-muted-foreground">
            {{ documentNumberHintDisplay }}
          </p>
          <p v-if="documentNumberErrorDisplay" class="text-xs text-destructive">
            {{ documentNumberErrorDisplay }}
          </p>
        </div>
        <div :class="fieldClass">
          <Label for="exp_date">Fecha expedición *</Label>
          <Input
            id="exp_date"
            :model-value="local.expedition_date"
            type="date"
            :disabled="personalReadOnly"
            :min="minExpeditionDateInput"
            :max="todayYmdMax"
            :class="fieldErrorClass('expedition_date')"
            @update:model-value="updateField('expedition_date', $event ?? '')"
          />
          <p v-if="expeditionDateFeedbackMessage" class="text-xs text-destructive">
            {{ expeditionDateFeedbackMessage }}
          </p>
        </div>
        <div :class="fieldClass">
          <Label for="exp_place">Lugar de expedición *</Label>
          <Multiselect
            id="exp_place"
            :model-value="local.expedition_place ?? null"
            :options="expeditionPlaceOptions"
            :disabled="personalReadOnly"
            value-prop="value"
            label="label"
            :searchable="true"
            :strict="false"
            placeholder="Municipio o No aplica"
            no-options-text="No hay municipios"
            no-results-text="No hay resultados. Escribe para filtrar o elige No aplica."
            :class="multiselectErrorClass('expedition_place')"
            @update:model-value="updateField('expedition_place', ($event as string) ?? '')"
          />
          <p class="text-xs text-muted-foreground">
            Si el municipio no es de Colombia, elija No aplica. El tipo de documento sigue siendo la cédula.
          </p>
        </div>
      </div>
    </section>

    <!-- Nombres y datos personales -->
    <section v-if="!showOnlyFinancial" :class="sectionClass">
      <h3 :class="sectionTitleClass">Datos personales</h3>
      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div :class="fieldClass">
          <Label for="first_name">Primer nombre *</Label>
          <Input
            id="first_name"
            :model-value="local.first_name"
            placeholder="Ej: Juan"
            :disabled="personalReadOnly"
            :class="fieldErrorClass('first_name')"
            @update:model-value="updateField('first_name', String($event ?? ''))"
          />
        </div>
        <div :class="fieldClass">
          <Label for="second_name">Segundo nombre</Label>
          <Input
            id="second_name"
            :model-value="local.second_name"
            placeholder="Ej: Carlos"
            :disabled="personalReadOnly"
            @update:model-value="updateField('second_name', String($event ?? ''))"
          />
        </div>
        <div :class="fieldClass">
          <Label for="first_last">Primer apellido *</Label>
          <Input
            id="first_last"
            :model-value="local.first_last_name"
            placeholder="Ej: Pérez"
            :disabled="personalReadOnly"
            :class="fieldErrorClass('first_last_name')"
            @update:model-value="updateField('first_last_name', String($event ?? ''))"
          />
        </div>
        <div :class="fieldClass">
          <Label for="second_last">Segundo apellido</Label>
          <Input
            id="second_last"
            :model-value="local.second_last_name"
            placeholder="Ej: Gómez"
            :disabled="personalReadOnly"
            @update:model-value="updateField('second_last_name', String($event ?? ''))"
          />
        </div>
        <div :class="fieldClass">
          <Label for="birth_date">Fecha nacimiento *</Label>
          <Input
            id="birth_date"
            :model-value="local.birth_date"
            type="date"
            :disabled="personalReadOnly"
            :max="maxBirthDateYmd"
            :class="fieldErrorClass('birth_date')"
            @update:model-value="updateField('birth_date', String($event ?? ''))"
          />
          <p v-if="showBirthMinimumAgeError" class="text-xs text-destructive">
            Debe tener al menos 18 años cumplidos.
          </p>
        </div>
        <div :class="fieldClass">
          <Label for="gender">Género *</Label>
          <Multiselect
            id="gender"
            :model-value="local.gender ? local.gender : null"
            :options="genderOptions"
            :disabled="personalReadOnly"
            mode="single"
            value-prop="value"
            label="label"
            :searchable="true"
            :can-clear="true"
            placeholder="Seleccionar"
            no-options-text="Sin opciones. Configura «Género» en Parametrización → Radicación."
            no-results-text="Sin coincidencias"
            :class="multiselectErrorClass('gender')"
            @update:model-value="updateField('gender', ($event != null && $event !== '') ? String($event) : '')"
          />
        </div>
        <div :class="fieldClass">
          <Label for="marital">Estado civil</Label>
          <Multiselect
            id="marital"
            :model-value="local.marital_status ? local.marital_status : null"
            :options="maritalStatusOptions"
            :disabled="personalReadOnly"
            mode="single"
            value-prop="value"
            label="label"
            :searchable="true"
            :can-clear="true"
            placeholder="Seleccionar"
            no-options-text="Sin opciones. Configura «Estado civil» en Parametrización → Radicación."
            no-results-text="Sin coincidencias"
            class="multiselect-municipality"
            @update:model-value="updateField('marital_status', ($event != null && $event !== '') ? String($event) : '')"
          />
        </div>
        <div :class="fieldClass">
          <Label for="dependents">Personas a cargo</Label>
          <Input
            id="dependents"
            :model-value="local.dependents"
            type="number"
            min="0"
            inputmode="numeric"
            :disabled="personalReadOnly"
            @keydown="onKeydownNumeric($event, false)"
            @update:model-value="updateField('dependents', Number($event) ?? 0)"
          />
        </div>
      </div>
    </section>

    <!-- Contacto -->
    <section v-if="!showOnlyFinancial" :class="sectionClass">
      <h3 :class="sectionTitleClass">Contacto</h3>
      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div :class="fieldClass">
          <Label for="mobile">Celular *</Label>
          <Input
            id="mobile"
            :model-value="local.mobile_phone"
            placeholder="3001234567"
            inputmode="numeric"
            :disabled="personalReadOnly"
            :class="fieldErrorClass('mobile_phone')"
            @input="onDigitsOnlyInput($event, v => updateField('mobile_phone', v))"
          />
        </div>
        <div :class="fieldClass">
          <Label for="landline">Teléfono fijo</Label>
          <Input
            id="landline"
            :model-value="local.landline"
            placeholder="6011234567"
            inputmode="numeric"
            :disabled="personalReadOnly"
            @input="onDigitsOnlyInput($event, v => updateField('landline', v))"
          />
        </div>
        <div class="sm:col-span-2 lg:col-span-1" :class="fieldClass">
          <Label for="email">Email</Label>
          <Input
            id="email"
            :model-value="local.email"
            type="email"
            placeholder="correo@ejemplo.com"
            :disabled="personalReadOnly"
            @update:model-value="updateField('email', String($event ?? ''))"
          />
        </div>
      </div>
    </section>

    <!-- Dirección y residencia -->
    <section v-if="!showOnlyFinancial" :class="sectionClass">
      <h3 :class="sectionTitleClass">Dirección y residencia</h3>
      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div class="sm:col-span-2 lg:col-span-3" :class="fieldClass">
          <Label for="address">Dirección de residencia *</Label>
          <Input
            id="address"
            :model-value="local.residence_address"
            placeholder="Calle 123 #45-67, barrio..."
            :disabled="personalReadOnly"
            :class="fieldErrorClass('residence_address')"
            @update:model-value="updateField('residence_address', String($event ?? ''))"
          />
        </div>
        <div :class="fieldClass">
          <Label for="residence_city">Ciudad / Municipio de residencia</Label>
          <Multiselect
            :model-value="local.residence_city_name ?? null"
            :options="multiselectOptionsByLabel"
            :disabled="personalReadOnly"
            value-prop="value"
            label="label"
            :searchable="true"
            :strict="false"
            placeholder="Municipio"
            no-options-text="No hay municipios"
            no-results-text="No hay resultados. Escribe para filtrar."
            class="multiselect-municipality"
            @update:model-value="updateField('residence_city_name', ($event as string) ?? '')"
          />
        </div>
        <div :class="fieldClass">
          <Label for="residence_type">Tipo vivienda</Label>
          <Multiselect
            id="residence_type"
            :model-value="local.residence_type ? local.residence_type : null"
            :options="residenceTypeOptions"
            :disabled="personalReadOnly"
            mode="single"
            value-prop="value"
            label="label"
            :searchable="true"
            :can-clear="true"
            placeholder="Seleccionar"
            no-options-text="Sin opciones. Configura «Tipo de vivienda» en Parametrización → Radicación."
            no-results-text="Sin coincidencias"
            class="multiselect-municipality"
            @update:model-value="updateField('residence_type', ($event != null && $event !== '') ? String($event) : '')"
          />
        </div>
        <div :class="fieldClass">
          <Label for="time_residence">Tiempo en residencia</Label>
          <Input
            id="time_residence"
            :model-value="local.time_in_residence"
            placeholder="Ej: 2 años"
            :disabled="personalReadOnly"
            @update:model-value="updateField('time_in_residence', String($event ?? ''))"
          />
        </div>
      </div>
    </section>

    <!-- Actividad económica -->
    <section v-if="!showOnlyFinancial" :class="sectionClass">
      <h3 :class="sectionTitleClass">Actividad económica</h3>
      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div :class="fieldClass">
          <Label for="activity_type">Tipo de actividad económica *</Label>
          <Multiselect
            id="activity_type"
            :model-value="financial.activity_type ? financial.activity_type : null"
            :options="economicActivityOptions"
            :disabled="activityTypeReadOnly"
            mode="single"
            value-prop="value"
            label="label"
            :searchable="true"
            :can-clear="true"
            placeholder="Seleccionar (ej. Empleado formal)"
            no-options-text="Sin opciones. Configura «Tipo de actividad económica» en Parametrización → Radicación."
            no-results-text="Sin coincidencias"
            :class="multiselectErrorClass('activity_type')"
            @update:model-value="setActivityTypeFromSelect($event)"
          />
        </div>
        <div :class="fieldClass">
          <Label for="occupation">Ocupación *</Label>
          <Multiselect
            id="occupation"
            :model-value="local.occupation ? local.occupation : null"
            :options="occupationOptions"
            :disabled="personalReadOnly"
            mode="single"
            value-prop="value"
            label="label"
            :searchable="true"
            :can-clear="false"
            placeholder="Seleccionar"
            no-options-text="Sin opciones. Configure «Ocupación» en Parametrización → Radicación."
            no-results-text="Sin coincidencias"
            :class="multiselectErrorClass('occupation')"
            @update:model-value="updateField('occupation', ($event != null && $event !== '') ? String($event) : '')"
          />
        </div>
        <div :class="fieldClass">
          <Label for="company">Empresa</Label>
          <Input
            id="company"
            :model-value="local.company_name"
            placeholder="Nombre empresa"
            :disabled="personalReadOnly"
            @update:model-value="updateField('company_name', String($event ?? ''))"
          />
        </div>
        <div :class="fieldClass">
          <Label for="position">Cargo *</Label>
          <Multiselect
            id="position"
            :model-value="local.position ? local.position : null"
            :options="jobPositionOptions"
            :disabled="personalReadOnly"
            mode="single"
            value-prop="value"
            label="label"
            :searchable="true"
            :can-clear="false"
            placeholder="Seleccionar"
            no-options-text="Sin opciones. Configure «Cargo» en Parametrización → Radicación."
            no-results-text="Sin coincidencias"
            :class="multiselectErrorClass('position')"
            @update:model-value="updateField('position', ($event != null && $event !== '') ? String($event) : '')"
          />
        </div>
        <div :class="fieldClass">
          <Label for="contract">Tipo contrato</Label>
          <Input
            id="contract"
            :model-value="local.contract_type"
            placeholder="Indefinido, Término fijo..."
            :disabled="personalReadOnly"
            @update:model-value="updateField('contract_type', String($event ?? ''))"
          />
        </div>
        <div :class="fieldClass">
          <Label for="time_job">Tiempo en el trabajo</Label>
          <Input
            id="time_job"
            :model-value="local.time_in_job"
            placeholder="Ej: 3 años"
            :disabled="personalReadOnly"
            @update:model-value="updateField('time_in_job', String($event ?? ''))"
          />
        </div>
      </div>
    </section>

    <!-- Documentos auxiliares: justo después del tipo de actividad (misma pantalla en radicación / nueva) -->
    <section
      v-if="auxiliaryChecklistVisible"
      :class="sectionClass"
    >
      <div class="space-y-3 rounded-lg border border-border bg-muted/20 p-3 sm:p-4">
        <div class="space-y-0.5">
          <h3 class="text-sm font-semibold text-foreground">
            Documentos adjuntos
          </h3>
          <p class="text-xs text-muted-foreground leading-snug">
            Checklist según actividad económica. Use los filtros para ver pendientes o listos.
          </p>
        </div>
        <AuxiliaryDocumentsSection
          ref="auxiliaryDocumentsSectionRef"
          :applicant="modelValue"
          :credit-application-id="creditApplicationId ?? undefined"
          :application-documents="auxiliaryDocumentsForThisApplicant"
          :allow-unscoped-applicant-documents="!showCoDebtorConcept"
          :economic-activity-options="economicActivityOptions"
          :auxiliary-pending-upload-hint="auxiliaryPendingUploadHint"
          :interaction-mode="auxiliaryInteractionMode"
          :show-document-review-controls="showAuxiliaryDocumentReview"
          :disabled="auxiliaryUploadBlockedByPermissions"
          @update:applicant="emit('update:modelValue', $event)"
        />
      </div>
    </section>

    <!-- Concepto codeudor (solo cuando aplica) -->
    <section v-if="showCoDebtorConcept" :class="sectionClass">
      <h3 :class="sectionTitleClass">Concepto del codeudor</h3>
      <div class="grid gap-4 sm:grid-cols-2">
        <div :class="fieldClass">
          <Label for="co_debtor_concept">Concepto</Label>
          <Select
            :model-value="financial.concept ?? null"
            :disabled="personalReadOnly"
            @update:model-value="setFinancial('concept', $event != null ? String($event) : undefined)"
          >
            <SelectTrigger id="co_debtor_concept">
              <SelectValue placeholder="Ej. Codeudor bien raíz" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem
                v-for="opt in coDebtorConcepts"
                :key="opt.value"
                :value="opt.value"
              >
                {{ opt.label }}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
    </section>

    <!-- Datos financieros (ingresos, gastos, solvencia) -->
    <section v-if="showOnlyFinancial || !hideFinancialSection" :class="sectionClass">
      <h3 :class="sectionTitleClass">Datos financieros</h3>

      <div class="mb-6 flex flex-col items-center gap-6 sm:flex-row sm:items-stretch sm:justify-center">
        <!-- Ingresos (tabla) -->
        <div class="flex flex-col">
          <h4 class="mb-2 text-sm font-semibold text-foreground">Ingresos</h4>
          <div class="flex-1 overflow-visible rounded-lg border border-border sm:w-fit sm:max-w-sm">
        <table class="w-full table-fixed text-sm">
          <thead>
            <tr class="border-b border-border bg-muted/40">
              <th class="w-44 px-3 py-2.5 text-left font-medium text-foreground">Concepto</th>
              <th class="w-36 px-3 py-2.5 text-right font-medium text-foreground">Valor (COP)</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-border">
            <tr>
              <td class="px-3 py-2.5 text-muted-foreground">Ingreso salario</td>
              <td class="px-3 py-2 text-right">
                <Input
                  :model-value="formatPesosConSimbolo(financial.income?.salary)"
                  type="text"
                  inputmode="decimal"
                  placeholder="0"
                  class="h-8 w-full text-right"
                  @keydown="onKeydownPesosOnly"
                  @update:model-value="(v) => { const inc = financial.income || {}; const n = parsePesosInput(String(v)); const next = { ...inc, salary: n, total: (n ?? 0) + (inc.pension ?? 0) + (inc.business ?? 0) + (inc.rental ?? 0) + (inc.other ?? 0) }; setFinancial('income', next); }"
                />
              </td>
            </tr>
            <tr>
              <td class="px-3 py-2.5 text-muted-foreground">Ingreso pensión</td>
              <td class="px-3 py-2 text-right">
                <Input
                  :model-value="formatPesosConSimbolo(financial.income?.pension)"
                  type="text"
                  inputmode="decimal"
                  placeholder="0"
                  class="h-8 w-full text-right"
                  @keydown="onKeydownPesosOnly"
                  @update:model-value="(v) => { const inc = financial.income || {}; const n = parsePesosInput(String(v)); const next = { ...inc, pension: n, total: (inc.salary ?? 0) + (n ?? 0) + (inc.business ?? 0) + (inc.rental ?? 0) + (inc.other ?? 0) }; setFinancial('income', next); }"
                />
              </td>
            </tr>
            <tr>
              <td class="px-3 py-2.5 text-muted-foreground">
                Ingreso cultivos/negocio
                <span
                  v-if="incomeBusinessInputReadonly && !personalReadOnly"
                  class="mt-0.5 block text-[10px] font-normal leading-tight text-muted-foreground/90"
                >
                  Calculado desde actividad económica
                </span>
              </td>
              <td class="px-3 py-2 text-right">
                <Input
                  :model-value="formatPesosConSimbolo(financial.income?.business)"
                  type="text"
                  inputmode="decimal"
                  placeholder="0"
                  title="Valor calculado a partir de las plantillas de actividad económica"
                  :readonly="incomeBusinessInputReadonly"
                  :class="[
                    'h-8 w-full text-right',
                    incomeBusinessInputReadonly ? 'cursor-default bg-muted/50' : '',
                  ]"
                  @keydown="(e: KeyboardEvent) => { if (!incomeBusinessInputReadonly) onKeydownPesosOnly(e) }"
                  @update:model-value="(v) => {
                    if (incomeBusinessInputReadonly) return
                    const inc = financial.income || {}
                    const n = parsePesosInput(String(v))
                    const next = {
                      ...inc,
                      business: n,
                      total: (inc.salary ?? 0) + (inc.pension ?? 0) + (n ?? 0) + (inc.rental ?? 0) + (inc.other ?? 0),
                    }
                    setFinancial('income', next)
                  }"
                />
              </td>
            </tr>
            <tr>
              <td class="px-3 py-2.5 text-muted-foreground">Ingreso arriendos</td>
              <td class="px-3 py-2 text-right">
                <Input
                  :model-value="formatPesosConSimbolo(financial.income?.rental)"
                  type="text"
                  inputmode="decimal"
                  placeholder="0"
                  class="h-8 w-full text-right"
                  @keydown="onKeydownPesosOnly"
                  @update:model-value="(v) => { const inc = financial.income || {}; const n = parsePesosInput(String(v)); const next = { ...inc, rental: n, total: (inc.salary ?? 0) + (inc.pension ?? 0) + (inc.business ?? 0) + (n ?? 0) + (inc.other ?? 0) }; setFinancial('income', next); }"
                />
              </td>
            </tr>
            <tr>
              <td class="px-3 py-2.5 text-muted-foreground">Ingresos otros</td>
              <td class="px-3 py-2 text-right">
                <Input
                  :model-value="formatPesosConSimbolo(financial.income?.other)"
                  type="text"
                  inputmode="decimal"
                  placeholder="0"
                  class="h-8 w-full text-right"
                  @keydown="onKeydownPesosOnly"
                  @update:model-value="(v) => { const inc = financial.income || {}; const n = parsePesosInput(String(v)); const next = { ...inc, other: n, total: (inc.salary ?? 0) + (inc.pension ?? 0) + (inc.business ?? 0) + (inc.rental ?? 0) + (n ?? 0) }; setFinancial('income', next); }"
                />
              </td>
            </tr>
            <tr class="border-t-2 border-border bg-muted/30 font-semibold">
              <td class="px-3 py-3 text-foreground">Total ingresos</td>
              <td class="px-3 py-3 text-right">
                <Input
                  :model-value="formatPesosConSimbolo(incomeTotalDisplay)"
                  type="text"
                  placeholder="0"
                  readonly
                  class="h-8 w-full text-right font-medium bg-muted/50 cursor-default"
                />
              </td>
            </tr>
          </tbody>
        </table>
        <div class="border-t border-border px-3 py-2" :class="fieldClass">
          <Label class="text-xs">Descripción ingresos</Label>
          <p
            v-if="personalReadOnly"
            class="mt-1 min-h-[60px] whitespace-pre-wrap rounded-md border border-input bg-muted/50 px-3 py-2 text-sm text-foreground"
          >
            {{ financialDescriptionDisplay(financial.income?.description) }}
          </p>
          <textarea
            v-else
            :value="financial.income?.description"
            class="mt-1 flex min-h-[60px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            placeholder="Detalle de ingresos (negocio, cultivos, etc.)"
            rows="2"
            :maxlength="PASTED_PLAIN_TEXT_MAX_LENGTH"
            @paste="onPasteIncomeDescription"
            @blur="onBlurIncomeDescription"
            @input="setIncomeDescription(($event.target as HTMLTextAreaElement).value)"
          />
          <p v-if="!personalReadOnly" class="mt-1 text-[11px] text-muted-foreground">
            Al pegar desde Word se limpian espacios extra y caracteres especiales.
            {{ (financial.income?.description ?? '').length }}/{{ PASTED_PLAIN_TEXT_MAX_LENGTH }}
          </p>
        </div>
          </div>
        </div>

        <!-- Gastos (tabla) -->
        <div class="flex flex-col">
          <h4 class="mb-2 text-sm font-semibold text-foreground">Gastos</h4>
          <div class="flex-1 overflow-visible rounded-lg border border-border sm:w-fit sm:max-w-sm">
        <table class="w-full table-fixed text-sm">
          <thead>
            <tr class="border-b border-border bg-muted/40">
              <th class="w-44 px-3 py-2.5 text-left font-medium text-foreground">Concepto</th>
              <th class="w-36 px-3 py-2.5 text-right font-medium text-foreground">Valor (COP)</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-border">
            <tr>
              <td class="px-3 py-2.5 text-muted-foreground">Gastos personales</td>
              <td class="px-3 py-2 text-right">
                <Input
                  :model-value="formatPesosConSimbolo(financial.expenses?.personal)"
                  type="text"
                  inputmode="decimal"
                  placeholder="0"
                  class="h-8 w-full text-right"
                  @keydown="onKeydownPesosOnly"
                  @update:model-value="(v) => { const exp = financial.expenses || {}; const n = parsePesosInput(String(v)); const next = { ...exp, personal: n, total: (n ?? 0) + (exp.food ?? 0) + (exp.rent ?? 0) + (exp.health ?? 0) + (exp.pension ?? 0) + (exp.arl ?? 0) + (exp.other ?? 0) }; setFinancial('expenses', next); }"
                />
              </td>
            </tr>
            <tr>
              <td class="px-3 py-2.5 text-muted-foreground">Gastos alimentación</td>
              <td class="px-3 py-2 text-right">
                <Input
                  :model-value="formatPesosConSimbolo(financial.expenses?.food)"
                  type="text"
                  inputmode="decimal"
                  placeholder="0"
                  class="h-8 w-full text-right"
                  @keydown="onKeydownPesosOnly"
                  @update:model-value="(v) => { const exp = financial.expenses || {}; const n = parsePesosInput(String(v)); const next = { ...exp, food: n, total: (exp.personal ?? 0) + (n ?? 0) + (exp.rent ?? 0) + (exp.health ?? 0) + (exp.pension ?? 0) + (exp.arl ?? 0) + (exp.other ?? 0) }; setFinancial('expenses', next); }"
                />
              </td>
            </tr>
            <tr>
              <td class="px-3 py-2.5 text-muted-foreground">Gastos servicios/arriendo</td>
              <td class="px-3 py-2 text-right">
                <Input
                  :model-value="formatPesosConSimbolo(financial.expenses?.rent)"
                  type="text"
                  inputmode="decimal"
                  placeholder="0"
                  class="h-8 w-full text-right"
                  @keydown="onKeydownPesosOnly"
                  @update:model-value="(v) => { const exp = financial.expenses || {}; const n = parsePesosInput(String(v)); const next = { ...exp, rent: n, total: (exp.personal ?? 0) + (exp.food ?? 0) + (n ?? 0) + (exp.health ?? 0) + (exp.pension ?? 0) + (exp.arl ?? 0) + (exp.other ?? 0) }; setFinancial('expenses', next); }"
                />
              </td>
            </tr>
            <tr>
              <td class="px-3 py-2.5 text-muted-foreground">Salud</td>
              <td class="px-3 py-2 text-right">
                <Input
                  :model-value="formatPesosConSimbolo(financial.expenses?.health)"
                  type="text"
                  inputmode="decimal"
                  placeholder="0"
                  class="h-8 w-full text-right"
                  @keydown="onKeydownPesosOnly"
                  @update:model-value="(v) => { const exp = financial.expenses || {}; const n = parsePesosInput(String(v)); const next = { ...exp, health: n, total: (exp.personal ?? 0) + (exp.food ?? 0) + (exp.rent ?? 0) + (n ?? 0) + (exp.pension ?? 0) + (exp.arl ?? 0) + (exp.other ?? 0) }; setFinancial('expenses', next); }"
                />
              </td>
            </tr>
            <tr>
              <td class="px-3 py-2.5 text-muted-foreground">Pensión</td>
              <td class="px-3 py-2 text-right">
                <Input
                  :model-value="formatPesosConSimbolo(financial.expenses?.pension)"
                  type="text"
                  inputmode="decimal"
                  placeholder="0"
                  class="h-8 w-full text-right"
                  @keydown="onKeydownPesosOnly"
                  @update:model-value="(v) => { const exp = financial.expenses || {}; const n = parsePesosInput(String(v)); const next = { ...exp, pension: n, total: (exp.personal ?? 0) + (exp.food ?? 0) + (exp.rent ?? 0) + (exp.health ?? 0) + (n ?? 0) + (exp.arl ?? 0) + (exp.other ?? 0) }; setFinancial('expenses', next); }"
                />
              </td>
            </tr>
            <tr>
              <td class="px-3 py-2.5 text-muted-foreground">ARL</td>
              <td class="px-3 py-2 text-right">
                <Input
                  :model-value="formatPesosConSimbolo(financial.expenses?.arl)"
                  type="text"
                  inputmode="decimal"
                  placeholder="0"
                  class="h-8 w-full text-right"
                  @keydown="onKeydownPesosOnly"
                  @update:model-value="(v) => { const exp = financial.expenses || {}; const n = parsePesosInput(String(v)); const next = { ...exp, arl: n, total: (exp.personal ?? 0) + (exp.food ?? 0) + (exp.rent ?? 0) + (exp.health ?? 0) + (exp.pension ?? 0) + (n ?? 0) + (exp.other ?? 0) }; setFinancial('expenses', next); }"
                />
              </td>
            </tr>
            <tr>
              <td class="px-3 py-2.5 text-muted-foreground">Otros</td>
              <td class="px-3 py-2 text-right">
                <Input
                  :model-value="formatPesosConSimbolo(financial.expenses?.other)"
                  type="text"
                  inputmode="decimal"
                  placeholder="0"
                  class="h-8 w-full text-right"
                  @keydown="onKeydownPesosOnly"
                  @update:model-value="(v) => { const exp = financial.expenses || {}; const n = parsePesosInput(String(v)); const next = { ...exp, other: n, total: (exp.personal ?? 0) + (exp.food ?? 0) + (exp.rent ?? 0) + (exp.health ?? 0) + (exp.pension ?? 0) + (exp.arl ?? 0) + (n ?? 0) }; setFinancial('expenses', next); }"
                />
              </td>
            </tr>
            <tr class="border-t-2 border-border bg-muted/30 font-semibold">
              <td class="px-3 py-3 text-foreground">Total gastos</td>
              <td class="px-3 py-3 text-right">
                <Input
                  :model-value="formatPesosConSimbolo(expensesTotalDisplay)"
                  type="text"
                  placeholder="0"
                  readonly
                  class="h-8 w-full text-right font-medium bg-muted/50 cursor-default"
                />
              </td>
            </tr>
          </tbody>
        </table>
        <div class="border-t border-border px-3 py-2" :class="fieldClass">
          <Label class="text-xs">Descripción gastos</Label>
          <p
            v-if="personalReadOnly"
            class="mt-1 min-h-[60px] whitespace-pre-wrap rounded-md border border-input bg-muted/50 px-3 py-2 text-sm text-foreground"
          >
            {{ financialDescriptionDisplay(financial.expenses?.description) }}
          </p>
          <textarea
            v-else
            :value="financial.expenses?.description"
            class="mt-1 flex min-h-[60px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            placeholder="Detalle de gastos del hogar"
            rows="2"
            :maxlength="PASTED_PLAIN_TEXT_MAX_LENGTH"
            @paste="onPasteExpensesDescription"
            @blur="onBlurExpensesDescription"
            @input="setExpensesDescription(($event.target as HTMLTextAreaElement).value)"
          />
          <p v-if="!personalReadOnly" class="mt-1 text-[11px] text-muted-foreground">
            Al pegar desde Word se limpian espacios extra y caracteres especiales.
            {{ (financial.expenses?.description ?? '').length }}/{{ PASTED_PLAIN_TEXT_MAX_LENGTH }}
          </p>
        </div>
          </div>
        </div>
      </div>

      <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div :class="fieldClass" class="sm:col-span-2 lg:col-span-4">
          <Label>Total activos (COP)</Label>
          <Input
            :model-value="formatPesosConSimbolo(assetsTotalDisplay)"
            type="text"
            placeholder="0"
            readonly
            class="bg-muted/50 cursor-default"
          />
        </div>
        <div :class="fieldClass">
          <Label>Pasivos totales (COP)</Label>
          <Input
            :model-value="formatPesosConSimbolo(financial.solvency?.liabilities)"
            type="text"
            inputmode="decimal"
            placeholder="0"
            @keydown="onKeydownPesosOnly"
            @update:model-value="(v) => setFinancial('solvency', { ...(financial.solvency || {}), liabilities: parsePesosInput(String(v)) })"
          />
        </div>
        <div :class="fieldClass">
          <Label>Bien raíz (COP)</Label>
          <Input
            :model-value="formatPesosConSimbolo(bienRaizFromGarantias)"
            type="text"
            placeholder="0"
            readonly
            class="bg-muted/50 cursor-default"
            title="Suma de valores de activos marcados como garantía para pagar el crédito"
          />
          <p class="text-[10px] text-muted-foreground">
            Suma de activos marcados como garantía para el crédito
          </p>
        </div>
        <div class="sm:col-span-2 lg:col-span-4 flex flex-col gap-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <Label>Activos reportados</Label>
              <p class="text-[10px] text-muted-foreground">
                Marca "Garantía" en los activos que se darán en garantía para el crédito
              </p>
            </div>
            <div class="flex items-center gap-2">
              <span class="text-xs text-muted-foreground">Bien raíz:</span>
              <span class="font-semibold">{{ formatPesosConSimbolo(bienRaizFromGarantias ?? 0) }}</span>
            </div>
            <Button v-if="!personalReadOnly" type="button" variant="outline" size="sm" @click="addAsset">
              <Icon name="i-lucide-plus" class="mr-2 h-4 w-4" />
              Agregar activo
            </Button>
          </div>
          <div v-if="!(assetsList?.length)" class="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            No hay activos. Haz clic en "Agregar activo" para registrar propiedades, inversiones, etc.
          </div>
          <div v-else class="space-y-3">
            <div
              v-for="(asset, idx) in assetsList"
              :key="idx"
              class="flex flex-col gap-3 rounded-lg border border-border bg-muted/20 p-4 sm:flex-row sm:flex-wrap sm:items-start sm:gap-4"
            >
              <div :class="fieldClass" class="min-w-0 flex-1 sm:min-w-[200px]">
                <Label :for="`asset_name_${idx}`">Nombre del activo</Label>
                <Input
                  :id="`asset_name_${idx}`"
                  :model-value="assetNameForInput(asset)"
                  placeholder="Ej: Casa, Lote, Vehículo..."
                  @update:model-value="updateAsset(idx, 'name', $event ?? '')"
                />
              </div>
              <div :class="fieldClass" class="min-w-0 flex-1 sm:max-w-[180px]">
                <Label :for="`asset_value_${idx}`">Valor (COP)</Label>
                <Input
                  :id="`asset_value_${idx}`"
                  :model-value="formatPesosConSimbolo(asset.value)"
                  type="text"
                  inputmode="decimal"
                  placeholder="0"
                  @keydown="onKeydownPesosOnly"
                  @update:model-value="(v) => updateAsset(idx, 'value', parsePesosInput(String(v)))"
                />
              </div>
              <div :class="fieldClass" class="min-w-0 flex-1 sm:max-w-[200px]">
                <Label :for="`asset_matricula_${idx}`">Matrícula inmobiliaria</Label>
                <Input
                  :id="`asset_matricula_${idx}`"
                  :model-value="asset.matricula_inmobiliaria ?? ''"
                  placeholder="Ej: 001-123456"
                  @update:model-value="updateAsset(idx, 'matricula_inmobiliaria', $event ?? '')"
                />
              </div>
              <div :class="fieldClass" class="flex min-w-0 flex-1 flex-col items-center sm:max-w-[140px]">
                <Label :for="`asset_garantia_${idx}`" class="cursor-pointer text-sm font-medium">
                  Garantía
                </Label>
                <div class="flex w-full justify-center pt-1">
                  <Checkbox
                    :id="`asset_garantia_${idx}`"
                    bare
                    :model-value="!!asset.garantia"
                    @update:model-value="updateAsset(idx, 'garantia', !!$event)"
                  />
                </div>
                <p class="text-[10px] text-muted-foreground text-center">
                  Marcar si se dará en garantía
                </p>
              </div>
              <Button
                v-if="!personalReadOnly"
                type="button"
                variant="destructive"
                size="sm"
                class="h-9 shrink-0 gap-1.5 px-2.5"
                title="Eliminar activo"
                @click="removeAsset(idx)"
              >
                <Icon name="i-lucide-trash" class="h-4 w-4 shrink-0" />
                Eliminar
              </Button>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- Documentos adjuntos (filas libres; el checklist auxiliar va junto a «Actividad económica» arriba) -->
    <section v-if="freeAttachmentsVisible" :class="sectionClass">
      <Collapsible
        v-model:open="documentosAdjuntosOpen"
      >
        <CollapsibleTrigger as-child>
          <button
            type="button"
            class="flex w-full items-center gap-3 rounded-lg border border-border bg-muted/30 px-4 py-3 text-left transition-colors hover:bg-muted/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <div class="min-w-0 flex-1 space-y-1">
              <h3 class="text-sm font-semibold text-foreground">
                Documentos adjuntos
              </h3>
              <p class="text-xs text-muted-foreground leading-snug">
                Adjunte documentos con título descriptivo. Formatos: PDF, JPG, PNG, DOC, DOCX. Máx. 10 MB cada uno.
              </p>
            </div>
            <Badge variant="outline" class="shrink-0 tabular-nums">
              {{ freeAttachmentStats.withFile }}/{{ freeAttachmentStats.total }}
            </Badge>
            <Icon
              name="i-lucide-chevron-down"
              class="h-5 w-5 shrink-0 text-muted-foreground transition-transform duration-200"
              :class="documentosAdjuntosOpen ? 'rotate-180' : ''"
            />
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent class="space-y-3 pt-3">
          <template v-if="!showOnlyFinancial && (showSearch || showCoDebtorConcept)">
            <div class="space-y-3">
              <div
                v-for="(doc, idx) in documents"
                :key="idx"
                class="overflow-hidden rounded-xl border border-border bg-card shadow-sm"
              >
                <div class="border-b border-border bg-muted/40 px-4 py-3">
                  <p class="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                    Documento adjunto {{ idx + 1 }}
                  </p>
                  <div :class="fieldClass" class="mt-2">
                    <Label :for="`doc_title_${idx}`" class="text-xs">Título del documento *</Label>
                    <Input
                      :id="`doc_title_${idx}`"
                      :model-value="doc.title"
                      placeholder="Ej: Cédula, Certificado laboral..."
                      :readonly="!canEditDocumentTitle(doc)"
                      @update:model-value="updateDocument(idx, { title: String($event ?? '') })"
                      @blur="onDocumentTitleBlur(idx)"
                    />
                  </div>
                  <div
                    v-if="trdClassificationRequired && trdDocumentTypeOptions.length"
                    :class="fieldClass"
                    class="mt-2"
                  >
                    <Label :for="`doc_type_${idx}`" class="text-xs">Tipo documental (TRD) *</Label>
                    <Select
                      :model-value="doc.doc_document_type_id ?? undefined"
                      :disabled="!canPickDocumentFile(doc)"
                      @update:model-value="updateDocument(idx, { doc_document_type_id: $event != null ? Number($event) : null })"
                    >
                      <SelectTrigger :id="`doc_type_${idx}`">
                        <SelectValue placeholder="Seleccione tipo del catálogo TRD…" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem
                          v-for="opt in trdDocumentTypeOptions"
                          :key="opt.id"
                          :value="opt.id"
                        >
                          {{ opt.label }}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <RadicacionArchivalMetadataFields
                    v-if="doc.doc_document_type_id"
                    :doc-document-type-id="doc.doc_document_type_id"
                    :model-value="doc.metadata_values ?? {}"
                    :disabled="!canPickDocumentFile(doc)"
                    @update:model-value="updateDocument(idx, { metadata_values: $event })"
                  />
                  <p
                    v-else-if="!documentProducerOrgUnitId"
                    class="text-xs text-muted-foreground mt-2 leading-relaxed"
                  >
                    Indique el área productora documental en el paso «Datos de la solicitud» para clasificar adjuntos con la TRD.
                  </p>
                </div>
                <div class="flex flex-wrap items-center gap-2 p-3">
                  <input
                    :id="freeDocumentFileInputId(idx)"
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,.doc,.docx"
                    class="sr-only"
                    @change="onDocumentFileChange(idx, $event)"
                  >
                  <div class="min-w-0 max-w-[14rem]">
                    <p
                      v-if="doc.file || doc.original_name"
                      class="truncate text-xs text-muted-foreground"
                      :title="doc.file?.name ?? doc.original_name ?? ''"
                    >
                      {{ doc.file?.name ?? doc.original_name }}
                      <span v-if="doc.file" class="text-foreground/70">· {{ formatFileSize(doc.file.size) }}</span>
                    </p>
                    <ArchivalDocumentShareFields
                      v-if="doc.file"
                      class="mt-2"
                      :track-file="doc.file"
                    />
                  </div>
                  <Button
                    v-if="canPreviewFreeDocument(doc)"
                    type="button"
                    variant="outline"
                    size="sm"
                    class="h-9 gap-1.5"
                    @click="void openFreeDocumentPreview(doc)"
                  >
                    <Icon name="i-lucide-eye" class="size-3.5" />
                    Ver
                  </Button>
                  <Button
                    v-if="canPickDocumentFile(doc)"
                    type="button"
                    size="sm"
                    :variant="doc.file || doc.original_name ? 'outline' : 'default'"
                    class="h-9 gap-1.5"
                    @click="triggerFreeDocumentFileInput(idx)"
                  >
                    <Icon :name="doc.file || doc.original_name ? 'i-lucide-refresh-cw' : 'i-lucide-upload'" class="size-3.5" />
                    {{ doc.file || doc.original_name ? 'Cambiar' : 'Adjuntar' }}
                  </Button>
                  <Button
                    v-if="canRemoveDocumentRow(doc)"
                    type="button"
                    variant="ghost"
                    size="sm"
                    class="h-9 text-destructive hover:text-destructive"
                    @click="removeDocument(idx)"
                  >
                    <Icon name="i-lucide-trash" class="size-4" />
                  </Button>
                </div>
              </div>
              <Button v-if="docCanSubir" type="button" variant="outline" size="sm" class="w-full sm:w-auto" @click="addDocument">
                <Icon name="i-lucide-plus" class="mr-2 h-4 w-4" />
                Agregar otro documento
              </Button>
            </div>
          </template>
        </CollapsibleContent>
      </Collapsible>
    </section>

    <DocumentInlinePreviewDialog
      v-model:open="inlinePreviewOpen"
      :title="inlinePreviewTitle"
      :loading="inlinePreviewLoading"
      :preview-url="inlinePreviewUrl"
      :preview-kind="inlinePreviewKind"
    />
  </div>
</template>

<style src="@vueform/multiselect/themes/default.css"></style>
<style scoped>
.multiselect-municipality {
  --ms-font-size: 0.875rem;
  --ms-line-height: 1.25rem;
  --ms-radius: 0.375rem;
  --ms-border-color: var(--border);
  --ms-bg: var(--background);
  --ms-py: 0.5rem;
  min-height: 2.25rem; /* h-9: igual que Input y Select del formulario */
  width: 100%;
  min-width: 0;
}

/* El root del Multiselect es a la vez .multiselect y recibe .multiselect-danger por class merge (no es padre→hijo). */
.multiselect-municipality.multiselect-danger {
  --ms-border-color: hsl(var(--destructive));
  --ms-border-color-active: hsl(var(--destructive));
}
</style>
