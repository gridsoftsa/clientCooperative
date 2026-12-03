<script setup lang="ts">
import { toast } from 'vue-sonner'
import Multiselect from '@vueform/multiselect'
import ApplicantFormFields from '~/components/radicacion/ApplicantFormFields.vue'
import FngDocumentsSection from '~/components/radicacion/FngDocumentsSection.vue'
import {
  sumUtilidadMensualFromTemplates,
  validateAllActivityTemplates,
  validateDestinationReferenceActivityTemplates,
} from '~/constants/credits-financial-templates'
import {
  clearLocalDraft,
  useAutoSaveCreditApplication,
} from '~/composables/useAutoSaveCreditApplication'
import type { ActivityTemplateData, ApplicantForm, CreditApplicationForm } from '~/types/credit-application'
import {
  extractItemsByActivityFromCatalogResponse,
  resolveAuxiliaryChecklistRows,
  titleForAuxiliaryDocumentUpload,
} from '~/constants/auxiliary-documents-checklist'
import {
  extractFngItemsFromCatalogResponse,
  titleForFngDocumentUpload,
} from '~/constants/documentation-fng-checklist'
import { mergeApplicantFromApi } from '~/utils/merge-applicant-search'
import { cloneApplicantForm } from '~/utils/clone-applicant-form'
import { messageFromFetchError } from '~/utils/http-error-message'
import {
  findDocumentIdByTitle,
  hasPendingRadicacionDocumentUploads,
  readDocumentIdMap,
  resolveCodeudorApplicantId,
  runDocumentUpload,
} from '~/utils/radicacion-document-upload'
import { isAuxiliaryChecklistLabelUnique } from '~/utils/auxiliary-documents-validation'
import CreditsFinancialActivityFormList from '~/components/credits/FinancialActivityFormList.vue'
import { validateColombianDocumentNumber } from '~/utils/colombian-document-number'
import { validateApplicantMinimalIdentityForDraftSave } from '~/utils/radicacion-debtor-draft-minimal'
import {
  PASTED_PLAIN_TEXT_MAX_LENGTH,
  clampPastedPlainText,
  pastedPlainTextFromClipboardEvent,
  sanitizeApplicantPlainTextFields,
} from '~/utils/sanitize-pasted-plain-text'
import {
  isDebtorWithoutActivityTemplate,
  setDebtorWithoutActivityTemplateFlag,
} from '~/utils/radicacion-debtor-activity-template'
import { RADICACION_CREDIT_DESTINATION_OPTIONS_FALLBACK } from '~/constants/radicacion-form-catalog-fallbacks'
import {
  RADICACION_CREDITO_GARANTIA_FNG_OPTIONS,
  creditoGarantiaFngBooleanToSelectValue,
  selectValueToCreditoGarantiaFngBoolean,
} from '~/constants/radicacion-credito-fng-yes-no'
import { appendFileToFormData } from '~/utils/safe-upload-file-name'
import { appendRememberedTrdShares } from '~/utils/trd-document-shares'

definePageMeta({
  layout: 'default',
  middleware: 'permission',
  permissions: 'radicacion_crear',
  key: route => route.path,
})

const { $api, $csrf } = useNuxtApp()
const router = useRouter()
const { hasPermission } = usePermissions()
const { user: authUser } = useAuth()

const { options: creditDestinationOptions, fetchOptions: fetchCreditDestinationOptions } = useTemplateFlatCatalogOptions(
  'credit-destination',
  RADICACION_CREDIT_DESTINATION_OPTIONS_FALLBACK,
)

/** Siempre inicia en deudor; 'codeudor' solo al agregar codeudor a solicitud existente por URL */
const mode = ref<'deudor' | 'codeudor'>('deudor')
const currentStep = ref(1)
/** Paso 1 deudor: validación checklist auxiliar antes de «Siguiente». */
const debtorStepOneFormRef = ref<{
  validateRequiredStepOneFields: () => boolean
  validateAuxiliaryDocumentsRequired: () => boolean
} | null>(null)
/** Asistente codeudor paso 1: mismas validaciones que deudor (incl. checklist auxiliar). */
const codeudorWizardStepOneFormRef = ref<{
  validateRequiredStepOneFields: () => boolean
  validateAuxiliaryDocumentsRequired: () => boolean
} | null>(null)
const debtorActivityTemplatesListRef = ref<InstanceType<typeof CreditsFinancialActivityFormList> | null>(null)
const destinationActivityTemplatesListRef = ref<InstanceType<typeof CreditsFinancialActivityFormList> | null>(null)
const codeudorActivityTemplatesListRef = ref<InstanceType<typeof CreditsFinancialActivityFormList> | null>(null)
const saving = ref(false)
const loadingSearch = ref(false)
const loadingApplication = ref(false)
const submitDirectorDialogOpen = ref(false)
const agencies = ref<Array<{ id: number; sucursal_id: number; name: string; code?: string }>>([])
/** Error visual al enviar al director sin radicado externo (solo flujo deudor). */
const radicadoExternoDirectorError = ref(false)
/** Solicitud existente cargada para agregar codeudor (por numero_radicado_externo) */
const existingApplication = ref<Record<string, unknown> | null>(null)

/** Documentos ya persistidos en la solicitud (para checklist auxiliar codeudor tras buscar por radicado). */
const codeudorApplicationDocuments = computed((): Array<{
  id: number
  applicant_id?: number
  title?: string
  original_name?: string
  download_url?: string
}> => {
  if (mode.value !== 'codeudor') {
    return []
  }
  const raw = existingApplication.value as { documents?: unknown } | null | undefined
  const docs = raw?.documents
  return Array.isArray(docs)
    ? docs as Array<{
        id: number
        applicant_id?: number
        title?: string
        original_name?: string
        download_url?: string
      }>
    : []
})
/** Dentro del paso Codeudores del deudor: mostrando el flujo de 3 pasos para agregar uno */
const addingCodeudor = ref(false)
const codeudorStep = ref(1)
const codeudorBeingAdded = ref<ApplicantForm>({
  document_type: 'CC',
  document_number: '',
  first_name: '',
  first_last_name: '',
  dependents: 0,
  documents: [],
})

/** Si no es null, el asistente edita `form.co_debtors[index]`; si es null, crea uno nuevo. El wizard siempre trabaja sobre un borrador clonado. */
const codeudorEditIndex = ref<number | null>(null)
const codeudorWizardSession = ref(0)

const codeudorWizardApplicant = computed({
  get(): ApplicantForm {
    return codeudorBeingAdded.value
  },
  set(v: ApplicantForm) {
    codeudorBeingAdded.value = v
  },
})

const form = ref<CreditApplicationForm>({
  debtor: {
    document_type: 'CC',
    document_number: '',
    first_name: '',
    first_last_name: '',
    dependents: 0,
    documents: [],
  },
  amount_requested: 0,
  term_months: 12,
  destination: '',
  destination_description: '',
  credito_garantia_fng: false,
  destination_activity_templates: [],
  agency_id: 0,
  status: 'Draft',
  co_debtors: [],
  numero_radicado_externo: '',
  document_producer_org_unit_id: null,
  link_to_archival: false,
  is_privileged: false,
  privileged_justification: '',
})

const {
  producerUnits,
  trdTypeOptions,
  trdRequired,
  loadProducerUnits,
  loadTrdTypesForUnit,
} = useRadicacionTrd()

const {
  loadCreditArchivalLinkForRadicacion,
  ensureArchivalFileConfiguredForCreate,
} = useCreditArchivalLink()
const creditLinkGlobalEnabled = ref(false)
const userProducerOrgUnitId = ref<number | null>(null)

watch(
  () => form.value.document_producer_org_unit_id,
  (id) => {
    loadTrdTypesForUnit(id ?? null)
  },
)

function applyAutomaticCreditArchivalLink(): void {
  form.value.link_to_archival = creditLinkGlobalEnabled.value
}

function appendRadicacionTrdToFormData(fd: FormData, doc: {
  doc_document_type_id?: number | null
  metadata_values?: Record<string, unknown>
}): void {
  if (doc.doc_document_type_id != null && doc.doc_document_type_id > 0) {
    fd.append('doc_document_type_id', String(doc.doc_document_type_id))
  }
  if (doc.metadata_values && Object.keys(doc.metadata_values).length > 0) {
    fd.append('metadata_values', JSON.stringify(doc.metadata_values))
  }
}

function validateTrdOnFreeDocuments(): string | null {
  if (!trdRequired.value) {
    return null
  }
  const check = (docs: Array<{ file?: File, doc_document_type_id?: number | null }> | undefined) => {
    for (const doc of docs ?? []) {
      if (doc.file && !doc.doc_document_type_id) {
        return true
      }
    }
    return false
  }
  if (check(form.value.debtor.documents)) {
    return 'Seleccione el tipo documental (TRD) en cada documento adjunto del deudor.'
  }
  for (const co of form.value.co_debtors ?? []) {
    if (check(co.documents)) {
      return 'Seleccione el tipo documental (TRD) en cada documento adjunto de codeudores.'
    }
  }

  return null
}

watch(
  () => form.value.numero_radicado_externo,
  (v) => {
    if (radicadoExternoDirectorError.value && typeof v === 'string' && v.trim() !== '') {
      radicadoExternoDirectorError.value = false
    }
  },
)

function focusNumeroRadicadoExternoInput(): void {
  nextTick(() => {
    const el = document.getElementById('numero_radicado_externo')
    if (el instanceof HTMLElement) {
      el.focus()
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  })
}

/** Obligatorio al enviar al director de agencia (flujo deudor en esta página). */
function validateNumeroRadicadoExternoForDirectorSubmit(): boolean {
  if (!form.value.numero_radicado_externo?.trim()) {
    radicadoExternoDirectorError.value = true
    toast.error('Indique el número de radicado externo para enviar al director de agencia.')
    focusNumeroRadicadoExternoInput()
    return false
  }
  radicadoExternoDirectorError.value = false
  return true
}

const stepsDeudor = [
  { num: 1, title: 'Datos del Deudor' },
  { num: 2, title: 'Actividad económica' },
  { num: 3, title: 'Datos financieros' },
  { num: 4, title: 'Datos de la Solicitud' },
  { num: 5, title: 'Codeudores' },
]

const stepsCodeudor = [
  { num: 1, title: 'Datos del Codeudor' },
  { num: 2, title: 'Actividad económica' },
  { num: 3, title: 'Datos financieros' },
]

const steps = computed(() => (mode.value === 'codeudor' ? stepsCodeudor : stepsDeudor))
const maxStep = computed(() => steps.value.length)
const userSucursalId = computed<number | null>(() => authUser.value?.sucursal_id ?? null)
useRouteSyncedStep(currentStep, maxStep)
const { goBack } = useNavigationBack('/radicacion')

async function fetchCatalogs() {
  try {
    await $csrf()
    const agenciesRes = await $api<{ data: typeof agencies.value }>('/catalogs/agencies')
    const list = agenciesRes.data
    agencies.value = Array.isArray(list) ? list : []
    const agencyForUserSucursal = userSucursalId.value
      ? agencies.value.find(a => a.sucursal_id === userSucursalId.value)
      : undefined
    if (agencyForUserSucursal) {
      form.value.agency_id = agencyForUserSucursal.id
    }
    else if (agencies.value.length && !form.value.agency_id) {
      form.value.agency_id = agencies.value[0]?.id ?? 0
    }
  } catch (e: unknown) {
    console.error('Error cargando agencias (catálogo):', e)
    agencies.value = []
    toast.error(
      messageFromFetchError(e, 'No se pudieron cargar las agencias. Revise la conexión con el servidor o su sesión.'),
    )
  }
}


function onIsPrivilegedSelectUpdate(value: unknown): void {
  form.value.is_privileged = value === 'yes'
  if (value !== 'yes') {
    form.value.privileged_justification = ''
  }
}

function validatePrivilegedFieldsForSave(): boolean {
  if (!hasPermission('radicacion_marcar_privilegiado')) {
    return true
  }
  if (form.value.is_privileged !== true) {
    return true
  }
  const j = String(form.value.privileged_justification ?? '').trim()
  if (j.length < 10) {
    toast.error('Indique la justificación por la cual la solicitud es privilegiada (mínimo 10 caracteres).')
    return false
  }
  return true
}

async function searchApplicant() {
  const doc = form.value.debtor.document_number?.trim()
  if (!doc) {
    toast.error('Ingresa el número de documento')
    return
  }
  loadingSearch.value = true
  try {
    const res = await $api<{ data: ApplicantForm | null; found: boolean }>(
      '/credit-applications/applicants/find',
      { query: { document_number: doc } },
    )
    if (res.found && res.data) {
      mergeApplicantFromApi(form.value.debtor, res.data)
      toast.success('Solicitante encontrado. Revisa y completa los datos.')
    } else {
      toast.info('No encontrado. Completa el formulario con los datos del solicitante.')
    }
  } catch (e) {
    console.error('Error buscando:', e)
    toast.error('Error al buscar')
  } finally {
    loadingSearch.value = false
  }
}

async function searchApplicantForCodeudor() {
  const doc = codeudorBeingAdded.value.document_number?.trim()
  if (!doc) {
    toast.error('Ingresa el número de documento del codeudor')
    return
  }
  loadingSearch.value = true
  try {
    const res = await $api<{ data: ApplicantForm | null; found: boolean }>(
      '/credit-applications/applicants/find',
      { query: { document_number: doc } },
    )
    if (res.found && res.data) {
      mergeApplicantFromApi(codeudorBeingAdded.value, res.data)
      toast.success('Codeudor encontrado. Revisa y completa los datos.')
    } else {
      toast.info('No encontrado. Completa el formulario con los datos del codeudor.')
    }
  } catch (e) {
    console.error('Error buscando codeudor:', e)
    toast.error('Error al buscar')
  } finally {
    loadingSearch.value = false
  }
}

const emptyCodeudor = (): ApplicantForm => cloneApplicantForm({
  document_type: 'CC',
  document_number: '',
  first_name: '',
  first_last_name: '',
  dependents: 0,
  documents: [],
  financial_info: {},
})

function addCoDebtor() {
  form.value.co_debtors.push(emptyCodeudor())
}

function startAddingCodeudor() {
  addingCodeudor.value = true
  codeudorEditIndex.value = null
  codeudorStep.value = 1
  codeudorBeingAdded.value = emptyCodeudor()
  codeudorWizardSession.value += 1
}

function startEditingCodeudor(idx: number) {
  const current = form.value.co_debtors[idx]
  if (!current) {
    return
  }
  addingCodeudor.value = true
  codeudorEditIndex.value = idx
  codeudorStep.value = 1
  codeudorBeingAdded.value = cloneApplicantForm(current)
  codeudorWizardSession.value += 1
}

function cancelAddingCodeudor() {
  addingCodeudor.value = false
  codeudorEditIndex.value = null
  codeudorStep.value = 1
  codeudorBeingAdded.value = emptyCodeudor()
}

function searchApplicantForWizard() {
  searchApplicantForCodeudor()
}

async function finalizeCodeudorWizard() {
  const app = codeudorWizardApplicant.value
  if (!app.document_number?.trim()
    || !app.first_name?.trim()
    || !app.first_last_name?.trim()) {
    toast.error('Completa documento, primer nombre y primer apellido del codeudor')
    return
  }
  const docErr = validateColombianDocumentNumber(app.document_type ?? '', app.document_number ?? '')
  if (docErr) {
    toast.error(docErr)
    return
  }
  await nextTick()
  const stepRef = codeudorWizardStepOneFormRef.value
  if (!stepRef?.validateRequiredStepOneFields()) {
    toast.error('Completa los campos obligatorios del codeudor')
    codeudorStep.value = 1
    return
  }
  if (!stepRef.validateAuxiliaryDocumentsRequired()) {
    codeudorStep.value = 1
    return
  }
  const rTemplates = validateAllActivityTemplates(getActivityTemplatesFor(app), { requireAtLeastOne: false })
  if (!rTemplates.valid) {
    toast.error(rTemplates.errors.join('. '))
    return
  }
  if (hasDocumentsWithoutTitleInApplicant(app)) {
    toast.error('Todos los documentos adjuntos deben tener un título')
    return
  }
  if (codeudorEditIndex.value == null) {
    form.value.co_debtors.push(cloneApplicantForm(codeudorBeingAdded.value))
    toast.success('Codeudor agregado')
  } else {
    form.value.co_debtors[codeudorEditIndex.value] = cloneApplicantForm(codeudorBeingAdded.value)
    toast.success('Cambios del codeudor guardados')
  }
  cancelAddingCodeudor()
}

function hasDocumentsWithoutTitleInApplicant(app: ApplicantForm): boolean {
  for (const d of app.documents ?? []) {
    if (d.file && !d.title?.trim()) return true
  }
  return false
}

async function nextCodeudorStep() {
  await nextTick()
  if (codeudorStep.value === 1) {
    const ref = codeudorWizardStepOneFormRef.value
    if (!ref?.validateRequiredStepOneFields()) {
      toast.error('Completa los campos obligatorios del codeudor')
      return
    }
    if (!ref.validateAuxiliaryDocumentsRequired()) {
      return
    }
  }
  if (codeudorStep.value === 2) {
    const templates = getActivityTemplatesFor(codeudorWizardApplicant.value)
    const r = validateAllActivityTemplates(templates, { requireAtLeastOne: false })
    if (!r.valid) {
      toast.error(r.errors.join('. '))
      nextTick(() => codeudorActivityTemplatesListRef.value?.highlightFirstInvalidFromList(templates))
      return
    }
  }
  if (codeudorStep.value < 3) codeudorStep.value++
}

function prevCodeudorStep() {
  if (codeudorStep.value > 1) codeudorStep.value--
}

function removeCoDebtor(index: number) {
  if (addingCodeudor.value && codeudorEditIndex.value === index) {
    cancelAddingCodeudor()
  } else if (addingCodeudor.value && codeudorEditIndex.value != null && codeudorEditIndex.value > index) {
    codeudorEditIndex.value = codeudorEditIndex.value - 1
  }
  form.value.co_debtors.splice(index, 1)
}

const { formatPesosConSimbolo, parsePesosInput, onKeydownPesosOnly } = usePesosFormat()

function formatTimeAgo(date: Date): string {
  const sec = Math.floor((Date.now() - date.getTime()) / 1000)
  if (sec < 60) return 'hace un momento'
  if (sec < 120) return 'hace 1 min'
  if (sec < 3600) return `hace ${Math.floor(sec / 60)} min`
  if (sec < 7200) return 'hace 1 h'
  return `hace ${Math.floor(sec / 3600)} h`
}

/** Sincroniza activity_templates en financial_info desde el formulario de actividad económica. */
function setActivityTemplates(val: ActivityTemplateData[]): void {
  setActivityTemplatesFor(form.value.debtor, val)
}

function ensureFinancialInfo() {
  const d = form.value.debtor
  if (!d.financial_info || typeof d.financial_info !== 'object') {
    d.financial_info = {}
  }
}

/** Obtiene la lista de plantillas; migra activity_template (antiguo) si existe. */
function getActivityTemplates(): ActivityTemplateData[] {
  return getActivityTemplatesFor(form.value.debtor)
}

function getActivityTemplatesFor(app: ApplicantForm): ActivityTemplateData[] {
  const fi = app.financial_info as Record<string, unknown> | undefined
  if (!fi) return []
  const templates = fi.activity_templates
  if (Array.isArray(templates)) {
    return templates.filter(
      (t): t is ActivityTemplateData =>
        t && typeof t === 'object' && 'sector' in t && 'template' in t && 'data' in t,
    )
  }
  const legacy = fi.activity_template
  if (legacy && typeof legacy === 'object' && 'sector' in legacy && 'template' in legacy && 'data' in legacy) {
    return [legacy as ActivityTemplateData]
  }
  return []
}

function setActivityTemplatesFor(app: ApplicantForm, val: ActivityTemplateData[]): void {
  const prev = (app.financial_info && typeof app.financial_info === 'object')
    ? { ...(app.financial_info as Record<string, unknown>) }
    : {}
  let clonedTemplates: ActivityTemplateData[] = []
  try {
    clonedTemplates = JSON.parse(JSON.stringify(val)) as ActivityTemplateData[]
  } catch {
    clonedTemplates = val.map(t => ({ ...t, data: { ...(t.data ?? {}) } }))
  }
  const income = { ...((prev.income ?? {}) as Record<string, unknown>) }
  app.financial_info = {
    ...prev,
    activity_templates: clonedTemplates,
    activity_templates_count: clonedTemplates.length,
    income: { ...income, business: sumUtilidadMensualFromTemplates(clonedTemplates) },
  }
}

/** Mismas reglas que «Siguiente» en paso 1: obligatorios + checklist auxiliar (deudor o codeudor en URL dedicada). Requiere paso 1 montado (v-show). */
async function validateDebtorStepOneForRadicacion(): Promise<boolean> {
  if (mode.value !== 'deudor' && mode.value !== 'codeudor') {
    return true
  }
  await nextTick()
  const formRef = debtorStepOneFormRef.value
  const label = mode.value === 'codeudor' ? 'codeudor' : 'deudor'
  if (!formRef) {
    toast.error(`No se pudo validar los datos del ${label}. Vuelva al paso 1 e intente de nuevo.`)
    return false
  }
  if (!formRef.validateRequiredStepOneFields()) {
    toast.error(`Completa los campos obligatorios del ${label}`)
    return false
  }
  if (!formRef.validateAuxiliaryDocumentsRequired()) {
    return false
  }
  return true
}

/** Valida plantillas de actividad (deudor y codeudores) antes de guardar o enviar solicitud. */
const debtorWithoutActivityTemplate = ref(false)

watch(
  () => (form.value.debtor.financial_info as Record<string, unknown> | undefined)?.withoutActivityTemplate,
  () => {
    debtorWithoutActivityTemplate.value = isDebtorWithoutActivityTemplate(form.value.debtor)
  },
  { immediate: true },
)

watch(debtorWithoutActivityTemplate, (checked, wasChecked) => {
  if (checked === wasChecked) {
    return
  }
  setDebtorWithoutActivityTemplateFlag(form.value.debtor, checked)
  if (checked) {
    setActivityTemplates([])
  }
})

function debtorSkipsActivityTemplateStep(): boolean {
  return debtorWithoutActivityTemplate.value || isDebtorWithoutActivityTemplate(form.value.debtor)
}

function validateActivityTemplatesBeforeSave(): string | null {
  const debtorT = getActivityTemplates()
  let r = debtorSkipsActivityTemplateStep()
    ? { valid: true, errors: [], invalidFieldKeys: [] as string[] }
    : validateAllActivityTemplates(debtorT, { requireAtLeastOne: true })
  if (!r.valid) {
    return r.errors.join(' ')
  }
  const cos = form.value.co_debtors ?? []
  for (let i = 0; i < cos.length; i++) {
    const co = cos[i]
    if (!co) continue
    r = validateAllActivityTemplates(getActivityTemplatesFor(co), { requireAtLeastOne: false })
    if (!r.valid) {
      return `Codeudor ${i + 1}: ${r.errors.join(' ')}`
    }
  }
  const destT = form.value.destination_activity_templates ?? []
  r = validateDestinationReferenceActivityTemplates(destT)
  if (!r.valid) {
    return `Destino del crédito (actividades de referencia): ${r.errors.join(' ')}`
  }
  return null
}

/** Asegura que financial_info.solvency exista y devuelve referencia. */
function ensureSolvency() {
  const d = applicantForFinancialSummary.value
  if (!d.financial_info || typeof d.financial_info !== 'object') {
    d.financial_info = {}
  }
  const fi = d.financial_info as Record<string, unknown>
  if (!fi.solvency || typeof fi.solvency !== 'object') {
    fi.solvency = {}
  }
  return fi.solvency as Record<string, number | undefined>
}

function getSolvencyField(key: string): number | undefined {
  return ensureSolvency()[key]
}

function setSolvencyField(key: string, value: number | undefined) {
  ensureSolvency()[key] = value
}

/** Aplicante actual para resumen financiero (asistente codeudor crear/editar o deudor) */
const applicantForFinancialSummary = computed(() => {
  if (addingCodeudor.value) {
    return codeudorWizardApplicant.value
  }
  return form.value.debtor
})

/** Total de activos (suma de todos los valores en la lista) */
const totalActivosFromAssets = computed(() => {
  const assets = (applicantForFinancialSummary.value.financial_info as any)?.assets ?? []
  return assets.reduce((sum: number, a: { value?: number }) => sum + (a.value ?? 0), 0)
})

/** Bien raíz (suma de activos marcados como garantía) */
const bienRaizFromGarantias = computed(() => {
  const assets = (applicantForFinancialSummary.value.financial_info as any)?.assets ?? []
  return assets.reduce((sum: number, a: { garantia?: boolean; value?: number }) =>
    (a.garantia ? sum + (a.value ?? 0) : sum), 0)
})

/** Sincroniza Activos y Bien raíz en el resumen desde la lista de activos */
watch([totalActivosFromAssets, bienRaizFromGarantias], ([total, bienRaiz]) => {
  const s = ensureSolvency()
  s.assets = total as number
  s.real_estate = bienRaiz as number
}, { immediate: true })

/** Monto solicitado para cálculo de solvencia (en codeudor viene de la solicitud existente) */
const amountForSolvencia = computed(() => {
  if (mode.value === 'codeudor' && existingApplication.value) {
    return Number((existingApplication.value as any).amount_requested) || 0
  }
  return form.value.amount_requested
})

/** Solvencia % = ((Pasivos + monto solicitado) ÷ Activos) × 100. Menor % = mejor cobertura de activos. */
const solvenciaPercentage = computed(() => {
  const pasivos = getSolvencyField('liabilities') ?? 0
  const activos = totalActivosFromAssets.value
  const monto = amountForSolvencia.value
  if (!activos || activos <= 0 || !monto || monto <= 0) return null
  const pct = ((pasivos + monto) / activos) * 100
  return Math.round(pct * 100) / 100
})

/** Endeudamiento % = ((Pasivos + monto solicitado) ÷ Bien raíz) × 100. Menor % = mejor. */
const endeudamientoPercentage = computed(() => {
  const pasivos = getSolvencyField('liabilities') ?? 0
  const bienRaiz = bienRaizFromGarantias.value
  const monto = amountForSolvencia.value
  if (!bienRaiz || bienRaiz <= 0 || !monto || monto <= 0) return null
  const pct = ((pasivos + monto) / bienRaiz) * 100
  return Math.round(pct * 100) / 100
})

/** Color según ratio de apalancamiento (menor % = mejor): <50 verde, 50-100 ámbar, ≥100 rojo */
function solvenciaColorClass(pct: number | null): string {
  if (pct == null) return 'bg-muted text-muted-foreground'
  if (pct < 50) return 'bg-green-600/20 text-green-700 dark:text-green-400 border-green-600/40'
  if (pct < 100) return 'bg-amber-500/20 text-amber-700 dark:text-amber-400 border-amber-500/40'
  return 'bg-destructive/20 text-destructive border-destructive/40'
}

/** Sincroniza solvencia y endeudamiento calculados para persistir al guardar */
watch([solvenciaPercentage, endeudamientoPercentage], () => {
  setSolvencyField('solvency', solvenciaPercentage.value ?? undefined)
  setSolvencyField('endeudamiento', endeudamientoPercentage.value ?? undefined)
}, { immediate: true })

/** Evita teclas no numéricas en inputs type="number". allowDecimal: permitir punto. */
function onKeydownNumeric(e: KeyboardEvent, allowDecimal = false) {
  if (['e', 'E', '+', '-'].includes(e.key) || (!allowDecimal && e.key === '.')) {
    e.preventDefault()
  }
}

function canProceedStep1(): boolean {
  const d = form.value.debtor
  if (!d.document_number?.trim() || !d.first_name?.trim() || !d.first_last_name?.trim()) {
    return false
  }
  return validateColombianDocumentNumber(d.document_type ?? '', d.document_number ?? '') === null
}

function canProceedStep2(): boolean {
  if (mode.value === 'codeudor') {
    return !!(form.value.numero_radicado_externo?.trim())
  }
  if (
    form.value.amount_requested <= 0
    || form.value.term_months <= 0
    || form.value.agency_id <= 0
    || !form.value.destination?.trim()
  ) {
    return false
  }
  const destR = validateDestinationReferenceActivityTemplates(form.value.destination_activity_templates ?? [])
  return destR.valid
}

/** Carga la solicitud existente por numero_radicado_externo o código (para flujo codeudor) */
async function fetchApplicationByRadicado(): Promise<boolean> {
  const search = form.value.numero_radicado_externo?.trim()
  if (!search) return false
  loadingApplication.value = true
  try {
    const isCode = /^RAD-\d{4}-\d+$/i.test(search)
    const res = await $api<{ data: any[] }>('/credit-applications', {
      query: isCode ? { code: search, per_page: 1 } : { numero_radicado_externo: search, per_page: 1 },
    })
    const app = res.data?.[0]
    if (!app) {
      toast.error(isCode
        ? 'No se encontró ninguna solicitud con ese código'
        : 'No se encontró ninguna solicitud con ese número de radicado externo')
      return false
    }
    const full = await $api<{ data: any }>(`/credit-applications/${app.id}`)
    existingApplication.value = full.data
    form.value.document_producer_org_unit_id = full.data?.document_producer_org_unit_id ?? null
    return true
  } catch (e) {
    console.error('Error buscando solicitud:', e)
    toast.error('Error al buscar la solicitud')
    return false
  } finally {
    loadingApplication.value = false
  }
}

/** Documentos con archivo deben tener título (deudor y codeudores). */
function hasDocumentsWithoutTitle(): boolean {
  const debtorDocs = form.value.debtor.documents ?? []
  for (const d of debtorDocs) {
    if (d.file && !d.title?.trim()) return true
  }
  for (const co of form.value.co_debtors ?? []) {
    const docs = co.documents ?? []
    for (const d of docs) {
      if (d.file && !d.title?.trim()) return true
    }
  }
  return false
}

function payloadWithoutDocuments(status: 'Draft' | 'Submitted') {
  const { debtor, co_debtors, ...rest } = form.value
  const { documents: _d, auxiliaryDocumentFiles: _aux, ...debtorWithoutDocs } = debtor
  const coDebtorsWithoutDocs = (co_debtors ?? []).map(
    ({ documents: _doc, auxiliaryDocumentFiles: _auxCo, ...co }) => co,
  )
  const radicado = form.value.numero_radicado_externo?.trim() || null
  const privileged = form.value.is_privileged === true
  return {
    ...rest,
    destination_description: clampPastedPlainText(form.value.destination_description ?? ''),
    debtor: sanitizeApplicantPlainTextFields(debtorWithoutDocs),
    co_debtors: coDebtorsWithoutDocs.map(co => sanitizeApplicantPlainTextFields(co)),
    numero_radicado_externo: radicado,
    status,
    privileged_justification: privileged ? String(form.value.privileged_justification ?? '').trim() : null,
  }
}

function onPasteDestinationDescription(e: ClipboardEvent) {
  e.preventDefault()
  form.value.destination_description = pastedPlainTextFromClipboardEvent(
    e,
    form.value.destination_description ?? '',
  )
}

function onBlurDestinationDescription() {
  form.value.destination_description = clampPastedPlainText(form.value.destination_description ?? '')
}

/** Payload para auto-guardado: usa valores por defecto si faltan (permite crear borrador temprano) */
function payloadForAutoSave(): Record<string, unknown> {
  const base = payloadWithoutDocuments('Draft')
  const agencyId = form.value.agency_id > 0
    ? form.value.agency_id
    : (agencies.value[0]?.id ?? 0)
  return {
    ...base,
    amount_requested: form.value.amount_requested > 0 ? form.value.amount_requested : 1,
    term_months: form.value.term_months > 0 ? form.value.term_months : 12,
    agency_id: agencyId,
  }
}

/** Puede crear borrador para auto-guardado (mínimo: deudor básico + agencias cargadas). Radicado externo es opcional. */
function canCreateDraft(): boolean {
  if (mode.value !== 'deudor' || addingCodeudor.value) return false
  if (!canProceedStep1()) return false
  if (form.value.agency_id <= 0) return false
  return true
}

const autoSaveEnabled = computed(() => mode.value === 'deudor' && !addingCodeudor.value)

const {
  draftId,
  saveStatus,
  lastSavedAt,
  hasLocalDraft,
  flushSave,
} = useAutoSaveCreditApplication(form, {
  canCreate: canCreateDraft,
  payloadWithoutDocuments: payloadForAutoSave,
  api: $api as (url: string, opts: { method: string; body?: unknown }) => Promise<{ data: { id: number } }>,
  csrf: async () => { await $csrf() },
  enabled: autoSaveEnabled,
})

const MAX_DOCUMENT_SIZE = 10 * 1024 * 1024 // 10 MB

function validateAllDocumentsBeforeUpload(): string | null {
  const trdErr = validateTrdOnFreeDocuments()
  if (trdErr) {
    return trdErr
  }
  const check = (docs: Array<{ title?: string; file?: File }>) => {
    for (const doc of docs) {
      if (doc.file && doc.file.size > MAX_DOCUMENT_SIZE) {
        return `"${doc.file.name}" supera el límite de 10 MB. Por favor, sube uno más pequeño.`
      }
    }
    return null
  }
  const debtorErr = check(form.value.debtor.documents ?? [])
  if (debtorErr) return debtorErr
  for (const co of form.value.co_debtors ?? []) {
    const err = check(co.documents ?? [])
    if (err) return err
  }
  for (const f of Object.values(form.value.debtor.auxiliaryDocumentFiles ?? {})) {
    if (f instanceof File && f.size > MAX_DOCUMENT_SIZE) {
      return `"${f.name}" supera el límite de 10 MB. Por favor, sube uno más pequeño.`
    }
  }
  for (const co of form.value.co_debtors ?? []) {
    for (const f of Object.values(co.auxiliaryDocumentFiles ?? {})) {
      if (f instanceof File && f.size > MAX_DOCUMENT_SIZE) {
        return `"${f.name}" supera el límite de 10 MB. Por favor, sube uno más pequeño.`
      }
    }
  }
  for (const f of Object.values(form.value.debtor.fngDocumentFiles ?? {})) {
    if (f instanceof File && f.size > MAX_DOCUMENT_SIZE) {
      return `"${f.name}" supera el límite de 10 MB. Por favor, sube uno más pequeño.`
    }
  }
  return null
}

async function uploadAllDocuments(
  applicationId: number,
  application: {
    application_applicants?: Array<{ applicant_id: number; role: string }>
    co_debtors?: Array<{ applicant_id: number }>
  },
) {
  if (!hasPendingRadicacionDocumentUploads(form.value)) {
    return
  }

  const sizeErr = validateAllDocumentsBeforeUpload()
  if (sizeErr) throw new Error(sizeErr)

  let serverDocuments: Array<{ id?: number; title?: string | null; applicant_id?: number | null }> = []
  try {
    const fresh = await $api<{ data?: { documents?: typeof serverDocuments } }>(`/credit-applications/${applicationId}`)
    const data = (fresh as { data?: { documents?: typeof serverDocuments } })?.data ?? fresh
    serverDocuments = Array.isArray((data as { documents?: typeof serverDocuments }).documents)
      ? (data as { documents: typeof serverDocuments }).documents
      : []
  } catch {
    serverDocuments = []
  }

  const pivots = application.application_applicants ?? []
  const debtorPivot = pivots.find((p: { role: string }) => p.role === 'DEUDOR')
  const codeudorRows = application.co_debtors ?? []
  const debtorApplicantId = debtorPivot
    ? Number((debtorPivot as { applicant_id?: number }).applicant_id ?? 0) || null
    : null

  async function deleteDocIfPresent(docId: number | null | undefined) {
    if (typeof docId === 'number' && docId > 0) {
      await $api(`/credit-applications/${applicationId}/documents/${docId}`, { method: 'DELETE' })
    }
  }

  // Deudor
  if (debtorPivot) {
    const docs = form.value.debtor.documents ?? []
    for (const doc of docs) {
      if (!doc.file || !doc.title?.trim()) continue
      await deleteDocIfPresent(doc.id)
      const fd = new FormData()
      fd.append('title', doc.title.trim())
      appendFileToFormData(fd, doc.file, 'adjunto')
      appendRememberedTrdShares(fd, doc.file)
      appendRadicacionTrdToFormData(fd, doc)
      const res = await runDocumentUpload(
        `Deudor — adjunto: ${doc.title.trim()}`,
        doc.file,
        () => $api<{ data: { id: number; original_name?: string } }>(
          `/credit-applications/${applicationId}/documents`,
          { method: 'POST', body: fd },
        ),
      )
      doc.id = res.data.id
      doc.original_name = res.data.original_name ?? doc.file.name
      doc.file = undefined
    }

    let labelByKey: Record<string, string> = {}
    const auxFiles = form.value.debtor.auxiliaryDocumentFiles
    const fiRaw = form.value.debtor.financial_info
    const activityType = fiRaw && typeof fiRaw === 'object'
      ? String((fiRaw as { activity_type?: string }).activity_type ?? '').trim()
      : ''
    if (auxFiles && Object.keys(auxFiles).length > 0 && activityType) {
      try {
        const cfg = await $api<unknown>('/catalogs/template-flat-data/auxiliary-documents')
        const iba = extractItemsByActivityFromCatalogResponse(cfg)
        const rows = resolveAuxiliaryChecklistRows(iba, activityType)
        labelByKey = Object.fromEntries(rows.map(r => [r.key, r.label]))
      } catch {
        labelByKey = {}
      }
    }

    let didAuxiliarUpload = false
    if (auxFiles && debtorPivot) {
      const fi = { ...(typeof fiRaw === 'object' && fiRaw ? fiRaw : {}) } as Record<string, unknown>
      const docMap = readDocumentIdMap(fi, 'auxiliaryDocuments')

      for (const [key, file] of Object.entries(auxFiles)) {
        if (!(file instanceof File)) {
          continue
        }
        if (file.size < 1) {
          throw new Error(`El documento auxiliar «${labelByKey[key] ?? key}» está vacío. Vuelva a seleccionarlo.`)
        }
        const label = labelByKey[key] ?? key
        const uploadTitle = titleForAuxiliaryDocumentUpload(label)
        const labelRows = Object.entries(labelByKey).map(([k, lab]) => ({ key: k, label: lab }))
        const prevId = docMap[key]
          ?? (isAuxiliaryChecklistLabelUnique(labelRows, label)
            ? findDocumentIdByTitle(serverDocuments, uploadTitle, debtorApplicantId, true)
            : null)
        await deleteDocIfPresent(prevId)
        const fd = new FormData()
        fd.append('title', uploadTitle)
        appendFileToFormData(fd, file, 'auxiliar')
        appendRememberedTrdShares(fd, file)
        fd.append('auxiliary_checklist', '1')
        fd.append('checklist_key', key)
        if (debtorApplicantId) {
          fd.append('applicant_id', String(debtorApplicantId))
        }
        const res = await runDocumentUpload(
          `Deudor — documento auxiliar: ${label}`,
          file,
          () => $api<{ data: { id: number } }>(
            `/credit-applications/${applicationId}/documents`,
            { method: 'POST', body: fd },
          ),
        )
        docMap[key] = res.data.id
        serverDocuments = serverDocuments.filter(d => d.id !== prevId)
        serverDocuments.push({ id: res.data.id, title: uploadTitle, applicant_id: debtorApplicantId })
        didAuxiliarUpload = true
      }

      if (didAuxiliarUpload) {
        form.value.debtor.financial_info = { ...fi, auxiliaryDocuments: docMap }
        form.value.debtor.auxiliaryDocumentFiles = {}
        await $csrf()
        await $api(`/credit-applications/${applicationId}`, {
          method: 'PUT',
          body: payloadWithoutDocuments('Draft'),
        })
      }
    }

    let didFngUpload = false
    if (form.value.credito_garantia_fng) {
      const fngFiles = form.value.debtor.fngDocumentFiles
      if (fngFiles && Object.keys(fngFiles).length > 0) {
        let labelByKeyFng: Record<string, string> = {}
        try {
          const cfgFng = await $api<unknown>('/catalogs/template-flat-data/documentation-fng-documents')
          const rowsFng = extractFngItemsFromCatalogResponse(cfgFng)
          labelByKeyFng = Object.fromEntries(rowsFng.map(r => [r.key, r.label]))
        } catch {
          labelByKeyFng = {}
        }
        const fiFng = { ...(typeof fiRaw === 'object' && fiRaw ? fiRaw : {}) } as Record<string, unknown>
        const fngDocMap = readDocumentIdMap(fiFng, 'fngDocuments')

        for (const [key, file] of Object.entries(fngFiles)) {
          if (!(file instanceof File)) {
            continue
          }
          const labelFng = labelByKeyFng[key] ?? key
          const uploadTitleFng = titleForFngDocumentUpload(labelFng)
          const prevIdFng = fngDocMap[key]
            ?? findDocumentIdByTitle(serverDocuments, uploadTitleFng, debtorApplicantId, true)
          await deleteDocIfPresent(prevIdFng)
          const fdFng = new FormData()
          fdFng.append('title', uploadTitleFng)
          appendFileToFormData(fdFng, file, 'fng')
          appendRememberedTrdShares(fdFng, file)
          fdFng.append('fng_checklist', '1')
          const resFng = await runDocumentUpload(
            `Deudor — documento FNG: ${labelFng}`,
            file,
            () => $api<{ data: { id: number } }>(
              `/credit-applications/${applicationId}/documents`,
              { method: 'POST', body: fdFng },
            ),
          )
          fngDocMap[key] = resFng.data.id
          serverDocuments = serverDocuments.filter(d => d.id !== prevIdFng)
          serverDocuments.push({ id: resFng.data.id, title: uploadTitleFng, applicant_id: debtorApplicantId })
          didFngUpload = true
        }

        if (didFngUpload) {
          form.value.debtor.financial_info = { ...fiFng, fngDocuments: fngDocMap }
          form.value.debtor.fngDocumentFiles = {}
          await $csrf()
          await $api(`/credit-applications/${applicationId}`, {
            method: 'PUT',
            body: payloadWithoutDocuments('Draft'),
          })
        }
      }
    }
  }

  // Codeudores (desde tabla co_debtors)
  const coDebtors = form.value.co_debtors ?? []
  for (let i = 0; i < coDebtors.length; i++) {
    const co = coDebtors[i]
    const applicantId = co ? resolveCodeudorApplicantId(co, i, codeudorRows) : null
    if (!co || !applicantId) continue
    const docs = co.documents ?? []
    for (const doc of docs) {
      if (!doc.file || !doc.title?.trim()) continue
      await deleteDocIfPresent(doc.id)
      const fd = new FormData()
      fd.append('title', doc.title.trim())
      appendFileToFormData(fd, doc.file, 'adjunto')
      appendRememberedTrdShares(fd, doc.file)
      fd.append('applicant_id', String(applicantId))
      appendRadicacionTrdToFormData(fd, doc)
      const res = await runDocumentUpload(
        `Codeudor ${i + 1} — adjunto: ${doc.title.trim()}`,
        doc.file,
        () => $api<{ data: { id: number; original_name?: string } }>(
          `/credit-applications/${applicationId}/documents`,
          { method: 'POST', body: fd },
        ),
      )
      doc.id = res.data.id
      doc.original_name = res.data.original_name ?? doc.file.name
      doc.file = undefined
    }

    let labelByKeyCo: Record<string, string> = {}
    const auxFilesCo = co.auxiliaryDocumentFiles
    const fiRawCo = co.financial_info
    const activityTypeCo = fiRawCo && typeof fiRawCo === 'object'
      ? String((fiRawCo as { activity_type?: string }).activity_type ?? '').trim()
      : ''
    if (auxFilesCo && Object.keys(auxFilesCo).length > 0 && activityTypeCo) {
      try {
        const cfgCo = await $api<unknown>('/catalogs/template-flat-data/auxiliary-documents')
        const ibaCo = extractItemsByActivityFromCatalogResponse(cfgCo)
        const rowsCo = resolveAuxiliaryChecklistRows(ibaCo, activityTypeCo)
        labelByKeyCo = Object.fromEntries(rowsCo.map(r => [r.key, r.label]))
      } catch {
        labelByKeyCo = {}
      }
    }

    let didAuxCo = false
    if (auxFilesCo) {
      const fiCo = { ...(typeof fiRawCo === 'object' && fiRawCo ? fiRawCo : {}) } as Record<string, unknown>
      const docMapCo = readDocumentIdMap(fiCo, 'auxiliaryDocuments')

      for (const [key, file] of Object.entries(auxFilesCo)) {
        if (!(file instanceof File)) continue
        const labelCo = labelByKeyCo[key] ?? key
        const uploadTitleCo = titleForAuxiliaryDocumentUpload(labelCo)
        const labelRowsCo = Object.entries(labelByKeyCo).map(([k, lab]) => ({ key: k, label: lab }))
        const prevId = docMapCo[key]
          ?? (isAuxiliaryChecklistLabelUnique(labelRowsCo, labelCo)
            ? findDocumentIdByTitle(serverDocuments, uploadTitleCo, applicantId)
            : null)
        await deleteDocIfPresent(prevId)
        const fdAux = new FormData()
        fdAux.append('title', uploadTitleCo)
        appendFileToFormData(fdAux, file, 'auxiliar-codeudor')
        appendRememberedTrdShares(fdAux, file)
        fdAux.append('auxiliary_checklist', '1')
        fdAux.append('checklist_key', key)
        fdAux.append('applicant_id', String(applicantId))
        const resCo = await runDocumentUpload(
          `Codeudor ${i + 1} — documento auxiliar: ${labelCo}`,
          file,
          () => $api<{ data: { id: number } }>(
            `/credit-applications/${applicationId}/documents`,
            { method: 'POST', body: fdAux },
          ),
        )
        docMapCo[key] = resCo.data.id
        serverDocuments = serverDocuments.filter(d => d.id !== prevId)
        serverDocuments.push({ id: resCo.data.id, title: uploadTitleCo, applicant_id: applicantId })
        didAuxCo = true
      }

      if (didAuxCo) {
        const cos = form.value.co_debtors ?? []
        const rowCo = cos[i]
        if (rowCo) {
          rowCo.financial_info = { ...fiCo, auxiliaryDocuments: docMapCo }
          rowCo.auxiliaryDocumentFiles = {}
        }
        await $csrf()
        await $api(`/credit-applications/${applicationId}`, {
          method: 'PUT',
          body: payloadWithoutDocuments('Draft'),
        })
      }
    }
  }
}

async function saveCodeudor() {
  if (!(await ensureArchivalFileConfiguredForCreate())) {
    return
  }
  if (!form.value.numero_radicado_externo?.trim()) {
    toast.error('Ingresa el código (RAD-XXX) o radicado externo para vincular el codeudor')
    return
  }
  if (!canProceedStep1()) {
    toast.error('Completa documento, primer nombre y primer apellido del codeudor')
    return
  }
  await nextTick()
  if (!debtorStepOneFormRef.value?.validateRequiredStepOneFields()) {
    toast.error('Completa los campos obligatorios del codeudor')
    return
  }
  if (!debtorStepOneFormRef.value?.validateAuxiliaryDocumentsRequired()) {
    return
  }
  if (hasDocumentsWithoutTitle()) {
    toast.error('Todos los documentos adjuntos deben tener un título')
    return
  }
  if (!existingApplication.value) {
    const ok = await fetchApplicationByRadicado()
    if (!ok) return
  }
  const app = existingApplication.value as any
  if (!app?.id) {
    toast.error('No se encontró la solicitud')
    return
  }
  if (app.status !== 'Draft') {
    toast.error('Solo se pueden agregar codeudores a solicitudes en borrador')
    return
  }

  saving.value = true
  try {
    await $csrf()
    const existingCoDebtors = (app.co_debtors ?? []).map((c: any) => {
      const { documents: _d, auxiliaryDocumentFiles: _auxE, ...rest } = c
      return rest
    })
    const codeudorFormData = form.value.debtor
    const { documents: _dd, auxiliaryDocumentFiles: _auxDraft, ...coWithoutDocs } = codeudorFormData
    const payload = {
      debtor: app.debtor,
      co_debtors: [...existingCoDebtors, coWithoutDocs],
      amount_requested: app.amount_requested,
      term_months: app.term_months,
      agency_id: app.agency_id,
      destination: app.destination ?? '',
      destination_description: app.destination_description ?? '',
      destination_activity_templates: Array.isArray(app.destination_activity_templates)
        ? app.destination_activity_templates
        : [],
      numero_radicado_externo: app.numero_radicado_externo ?? form.value.numero_radicado_externo,
      status: 'Draft',
    }
    const { data: updated } = await $api<{ data: { id: number; co_debtors?: Array<{ applicant_id: number }> } }>(
      `/credit-applications/${app.id}`,
      { method: 'PUT', body: payload },
    )
    const coDebtorsList = (updated.co_debtors ?? []) as Array<{ applicant_id: number }>
    const createdCoDebtor = coDebtorsList[coDebtorsList.length - 1]
    if (createdCoDebtor) {
      const docs = form.value.debtor.documents ?? []
      for (const d of docs) {
        if (d.file && d.file.size > MAX_DOCUMENT_SIZE) {
          throw new Error(`"${d.file.name}" supera el límite de 10 MB. Por favor, sube uno más pequeño.`)
        }
      }
      for (const doc of docs) {
        if (!doc.file || !doc.title?.trim()) continue
        const fd = new FormData()
        fd.append('title', doc.title.trim())
        appendFileToFormData(fd, doc.file, 'adjunto')
        appendRememberedTrdShares(fd, doc.file)
        fd.append('applicant_id', String(createdCoDebtor.applicant_id))
        appendRadicacionTrdToFormData(fd, doc)
        await runDocumentUpload(
          `Codeudor nuevo — adjunto: ${doc.title.trim()}`,
          doc.file,
          () => $api(`/credit-applications/${updated.id}/documents`, { method: 'POST', body: fd }),
        )
      }

      const debtorAsCo = form.value.debtor
      let labelBySave: Record<string, string> = {}
      const auxSave = debtorAsCo.auxiliaryDocumentFiles
      const fiSave = debtorAsCo.financial_info
      const actSave = fiSave && typeof fiSave === 'object'
        ? String((fiSave as { activity_type?: string }).activity_type ?? '').trim()
        : ''
      if (auxSave && Object.keys(auxSave).length > 0 && actSave) {
        try {
          const cfgS = await $api<unknown>('/catalogs/template-flat-data/auxiliary-documents')
          const ibaS = extractItemsByActivityFromCatalogResponse(cfgS)
          const rowsS = resolveAuxiliaryChecklistRows(ibaS, actSave)
          labelBySave = Object.fromEntries(rowsS.map(r => [r.key, r.label]))
        } catch {
          labelBySave = {}
        }
      }
      let didAuxSave = false
      if (auxSave) {
        const fiObj = { ...(typeof fiSave === 'object' && fiSave ? fiSave : {}) } as Record<string, unknown>
        const docMapS = { ...(typeof fiObj.auxiliaryDocuments === 'object' && fiObj.auxiliaryDocuments
          ? fiObj.auxiliaryDocuments as Record<string, number | null>
          : {}) }
        for (const [key, file] of Object.entries(auxSave)) {
          if (!(file instanceof File)) continue
          const prevId = docMapS[key]
          if (typeof prevId === 'number' && prevId > 0) {
            await $api(`/credit-applications/${updated.id}/documents/${prevId}`, { method: 'DELETE' })
          }
          const lbl = labelBySave[key] ?? key
          const fdAux = new FormData()
          fdAux.append('title', titleForAuxiliaryDocumentUpload(lbl))
          appendFileToFormData(fdAux, file, 'auxiliar-codeudor')
          appendRememberedTrdShares(fdAux, file)
          fdAux.append('auxiliary_checklist', '1')
          fdAux.append('checklist_key', key)
          fdAux.append('applicant_id', String(createdCoDebtor.applicant_id))
          const resS = await runDocumentUpload(
            `Codeudor nuevo — documento auxiliar: ${lbl}`,
            file,
            () => $api<{ data: { id: number } }>(
              `/credit-applications/${updated.id}/documents`,
              { method: 'POST', body: fdAux },
            ),
          )
          docMapS[key] = resS.data.id
          didAuxSave = true
        }
        if (didAuxSave) {
          form.value.debtor.financial_info = { ...fiObj, auxiliaryDocuments: docMapS }
          form.value.debtor.auxiliaryDocumentFiles = {}
          const { documents: _docsUpdated, auxiliaryDocumentFiles: _auxUpdated, ...coUpdated } = form.value.debtor
          payload.co_debtors = [...existingCoDebtors, coUpdated]
          await $csrf()
          await $api(`/credit-applications/${updated.id}`, {
            method: 'PUT',
            body: payload,
          })
        }
      }
    }
    toast.success('Codeudor agregado correctamente')
    router.push('/radicacion')
  } catch (e: any) {
    console.error('Error guardando codeudor:', e)
    let msg = 'Error al guardar'
    if (e?.status === 413 || e?.statusCode === 413 || e?.response?.status === 413 || String(e?.message || '').includes('413')) {
      msg = 'Uno o más archivos superan el límite de 10 MB. Por favor, sube documentos más pequeños.'
    } else if (e?.data?.errors && typeof e.data.errors === 'object') {
      msg = Object.values(e.data.errors as Record<string, string[]>).flat().join(', ')
    } else if (e?.data?.message) {
      msg = e.data.message
    } else if (e?.message) {
      msg = e.message
    }
    toast.error(msg)
  } finally {
    saving.value = false
  }
}

async function saveDraft() {
  if (saving.value) {
    return
  }
  if (!(await ensureArchivalFileConfiguredForCreate())) {
    return
  }
  if (mode.value === 'codeudor') {
    const identityErrCo = validateApplicantMinimalIdentityForDraftSave(form.value.debtor, 'co_debtor')
    if (identityErrCo) {
      toast.error(identityErrCo)
      return
    }
    await saveCodeudor()
    return
  }
  const identityErr = validateApplicantMinimalIdentityForDraftSave(form.value.debtor, 'debtor')
  if (identityErr) {
    toast.error(identityErr)
    return
  }
  if (form.value.agency_id <= 0) {
    toast.error('Seleccione la sucursal')
    return
  }
  if (!validatePrivilegedFieldsForSave()) {
    return
  }

  saving.value = true
  try {
    await flushSave()
    await $csrf()
    const body = payloadForAutoSave()
    let application: { id: number; application_applicants?: Array<{ applicant_id: number; role: string }>; co_debtors?: Array<{ applicant_id: number }> }
    if (draftId.value) {
      const { data } = await $api<{ data: typeof application }>(`/credit-applications/${draftId.value}`, {
        method: 'PUT',
        body,
      })
      application = data
    } else {
      const { data } = await $api<{ data: typeof application }>('/credit-applications', {
        method: 'POST',
        body,
      })
      application = data
    }
    if (application?.id) {
      draftId.value = application.id
    }
    await uploadAllDocuments(application.id, application)
    clearLocalDraft()
    toast.success('Borrador guardado. Puedes retomarlo más tarde.')
    await navigateTo(`/radicacion/editar/${application.id}`)
  } catch (e: unknown) {
    console.error('Error guardando:', e)
    let msg = messageFromFetchError(e, 'Error al guardar')
    if (e && typeof e === 'object') {
      const err = e as Record<string, unknown>
      if (err.status === 413 || err.statusCode === 413) {
        msg = 'Uno o más archivos superan el límite de 10 MB. Por favor, sube documentos más pequeños.'
      }
    }
    toast.error(msg)
  } finally {
    saving.value = false
  }
}

/** Guarda borrador, sube documentos y pasa la solicitud a revisión del director de agencia. */
async function submitApplication() {
  if (saving.value) {
    return
  }
  if (!(await ensureArchivalFileConfiguredForCreate())) {
    return
  }
  if (mode.value === 'codeudor') {
    await saveCodeudor()
    return
  }
  if (!validateNumeroRadicadoExternoForDirectorSubmit()) {
    return
  }
  if (!(await validateDebtorStepOneForRadicacion())) {
    return
  }
  if (!canProceedStep1()) {
    toast.error('Completa los datos obligatorios del deudor')
    return
  }
  if (!canProceedStep2()) {
    toast.error('Completa monto, plazo, sucursal y destino del crédito')
    return
  }
  if (hasDocumentsWithoutTitle()) {
    toast.error('Todos los documentos adjuntos deben tener un título')
    return
  }
  const errTemplatesSubmit = validateActivityTemplatesBeforeSave()
  if (errTemplatesSubmit) {
    toast.error(errTemplatesSubmit)
    return
  }
  if (!validatePrivilegedFieldsForSave()) {
    return
  }

  saving.value = true
  try {
    await flushSave()
    await $csrf()
    let application: { id: number; code?: string; application_applicants?: Array<{ applicant_id: number; role: string }>; co_debtors?: Array<{ applicant_id: number }> }
    if (draftId.value) {
      const { data } = await $api<{ data: typeof application }>(`/credit-applications/${draftId.value}`, {
        method: 'PUT',
        body: payloadWithoutDocuments('Draft'),
      })
      application = data
    } else {
      const { data } = await $api<{ data: typeof application }>('/credit-applications', {
        method: 'POST',
        body: payloadWithoutDocuments('Draft'),
      })
      application = data
    }
    if (application?.id) {
      draftId.value = application.id
    }
    await uploadAllDocuments(application.id, application)
    await $api(`/credit-applications/${application.id}/submit-to-director-review`, { method: 'PATCH' })
    clearLocalDraft()
    toast.success('Solicitud enviada al director de agencia.')
    await navigateTo('/radicacion')
  } catch (e: unknown) {
    console.error('Error enviando:', e)
    toast.error(messageFromFetchError(e, 'Error al enviar'))
  } finally {
    saving.value = false
  }
}

function openSubmitDirectorDialog() {
  if (saving.value) return
  submitDirectorDialogOpen.value = true
}

async function confirmSubmitToDirector() {
  if (saving.value) return
  submitDirectorDialogOpen.value = false
  await submitApplication()
}

async function nextStep() {
  if (mode.value === 'codeudor' && currentStep.value === 1) {
    if (!form.value.numero_radicado_externo?.trim()) {
      toast.error('Ingresa el código (RAD-XXX) o radicado externo para buscar la solicitud')
      return
    }
    const okFetch = await fetchApplicationByRadicado()
    if (!okFetch) return
    await nextTick()
    const stepOneRef = debtorStepOneFormRef.value
    if (!stepOneRef?.validateRequiredStepOneFields()) {
      toast.error('Completa los campos obligatorios del codeudor')
      return
    }
    if (!stepOneRef.validateAuxiliaryDocumentsRequired()) {
      return
    }
  }
  if (mode.value === 'deudor' && currentStep.value === 1) {
    const okRequired = debtorStepOneFormRef.value?.validateRequiredStepOneFields() ?? true
    if (!okRequired) {
      toast.error('Completa los campos obligatorios del deudor')
      return
    }
    const okAux = debtorStepOneFormRef.value?.validateAuxiliaryDocumentsRequired() ?? true
    if (!okAux) {
      return
    }
    if (!validatePrivilegedFieldsForSave()) {
      return
    }
  }
  if (mode.value === 'deudor' && currentStep.value === 2) {
    await nextTick()
    if (!debtorSkipsActivityTemplateStep()) {
      const templates = getActivityTemplates()
      const r = validateAllActivityTemplates(templates, { requireAtLeastOne: true })
      if (!r.valid) {
        toast.error(r.errors.join('. '))
        nextTick(() => debtorActivityTemplatesListRef.value?.highlightFirstInvalidFromList(templates))
        return
      }
    }
  }
  if (mode.value === 'codeudor' && currentStep.value === 2) {
    const templates = getActivityTemplates()
    const r = validateAllActivityTemplates(templates, { requireAtLeastOne: false })
    if (!r.valid) {
      toast.error(r.errors.join('. '))
      nextTick(() => debtorActivityTemplatesListRef.value?.highlightFirstInvalidFromList(templates))
      return
    }
  }
  if (mode.value === 'deudor' && currentStep.value === 4) {
    if (form.value.amount_requested <= 0) {
      toast.error('Indique el monto solicitado')
      return
    }
    if (form.value.term_months <= 0) {
      toast.error('Indique el plazo en meses')
      return
    }
    if (form.value.agency_id <= 0) {
      toast.error('Seleccione la sucursal')
      return
    }
    if (!form.value.destination?.trim()) {
      toast.error('Indique el destino del crédito')
      return
    }
    const destT = form.value.destination_activity_templates ?? []
    const rDest = validateDestinationReferenceActivityTemplates(destT)
    if (!rDest.valid) {
      toast.error(rDest.errors.join('. '))
      nextTick(() => destinationActivityTemplatesListRef.value?.highlightFirstInvalidFromList(destT))
      return
    }
  }
  if (currentStep.value < maxStep.value) currentStep.value++
}

function prevStep() {
  if (currentStep.value > 1) currentStep.value--
}

function selectMode(m: 'deudor' | 'codeudor') {
  mode.value = m
  currentStep.value = 1
  existingApplication.value = null
  if (m === 'codeudor') {
    form.value.co_debtors = []
    form.value.debtor = {
      document_type: 'CC',
      document_number: '',
      first_name: '',
      first_last_name: '',
      dependents: 0,
      documents: [],
    }
  }
}


onMounted(() => {
  void fetchCatalogs()
  void loadProducerUnits()
  void fetchCreditDestinationOptions()
  void loadCreditArchivalLinkForRadicacion()
    .then((data) => {
      if (!data) {
        creditLinkGlobalEnabled.value = false
        return
      }
      creditLinkGlobalEnabled.value = data.enabled
      userProducerOrgUnitId.value = data.user_producer_org_unit?.id ?? null
      applyAutomaticCreditArchivalLink()
    })
})
</script>

<template>
  <div class="w-full max-w-6xl mx-auto flex flex-col gap-4 px-0">
    <div class="flex items-center justify-between">
      <div>
        <h2 class="text-2xl font-bold tracking-tight">
          Nueva Entrevista de Crédito
        </h2>
        <p class="text-muted-foreground">
          Radicación - Módulo 1
        </p>
      </div>
      <div class="flex items-center gap-3">
        <!-- Indicador de auto-guardado (solo flujo deudor) -->
        <div
          v-if="mode === 'deudor' && !addingCodeudor"
          class="flex items-center gap-2 text-sm"
          :class="{
            'text-muted-foreground': saveStatus === 'idle' || saveStatus === 'saved',
            'text-amber-600 dark:text-amber-400': saveStatus === 'saving',
            'text-destructive': saveStatus === 'error',
          }"
        >
          <Icon
            v-if="saveStatus === 'saving'"
            name="i-lucide-loader-2"
            class="h-4 w-4 animate-spin"
          />
          <Icon
            v-else-if="saveStatus === 'saved'"
            name="i-lucide-check-circle"
            class="h-4 w-4 text-green-600 dark:text-green-400"
          />
          <Icon
            v-else-if="saveStatus === 'error'"
            name="i-lucide-alert-circle"
            class="h-4 w-4"
          />
          <span v-if="saveStatus === 'saving'">Guardando...</span>
          <span v-else-if="saveStatus === 'saved'">
            Guardado {{ lastSavedAt ? `hace ${formatTimeAgo(lastSavedAt)}` : '' }}
          </span>
          <span v-else-if="saveStatus === 'error'">Error al guardar (datos en copia local)</span>
        </div>
        <Button variant="outline" @click="goBack">
          <Icon name="i-lucide-arrow-left" class="mr-2 h-4 w-4" />
          Volver
        </Button>
      </div>
    </div>

    <!-- Formulario Deudor (o Codeudor si se llegó por query/estado) -->
    <!-- Número de radicado externo: siempre visible (deudor y codeudor) -->
    <div class="rounded-xl border bg-card p-4">
      <div class="space-y-1.5 max-w-2xl">
        <Label for="numero_radicado_externo" class="text-sm font-semibold">
          {{ mode === 'codeudor' ? 'Código o radicado externo *' : 'Número de radicado externo *' }}
        </Label>
        <Input
          id="numero_radicado_externo"
          v-model="form.numero_radicado_externo"
          type="text"
          maxlength="100"
          :placeholder="mode === 'codeudor' ? 'Ej: RAD-2026-000001 o RAD-EXT-2025-001234' : 'Ej: RAD-EXT-2025-001234'"
          :required="mode === 'codeudor'"
          :aria-invalid="mode === 'deudor' && radicadoExternoDirectorError ? true : undefined"
          class="max-w-2xl font-mono"
          :class="
            mode === 'deudor' && radicadoExternoDirectorError
              ? 'border-destructive ring-2 ring-destructive/30 focus-visible:ring-destructive'
              : ''
          "
        />
        <p
          v-if="mode === 'deudor' && radicadoExternoDirectorError"
          class="text-sm text-destructive"
          role="alert"
        >
          Indique el número de radicado externo para enviar al director de agencia.
        </p>
        <p class="text-xs text-muted-foreground">
          {{ mode === 'codeudor'
            ? 'Código interno (RAD-XXX) o radicado externo para vincular este codeudor a la solicitud.'
            : 'Obligatorio para enviar la solicitud al director de agencia.' }}
        </p>
      </div>
    </div>

    <!-- Resumen financiero del deudor o codeudor (oculto p. ej. para rol asesor: sin permiso radicacion_ver_resumen_financiero) -->
    <template v-if="mode">
      <PermissionGate permission="radicacion_ver_resumen_financiero" strict>
        <div
          class="rounded-xl border-2 border-primary/30 bg-primary/5 p-4"
        >
      <p class="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        Resumen financiero {{ mode === 'codeudor' ? 'del codeudor' : 'del deudor' }}
      </p>
      <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <div class="space-y-1">
          <Label for="res_solvencia" class="text-sm font-bold uppercase">Solvencia</Label>
          <div
            id="res_solvencia"
            class="flex h-10 w-full items-center rounded-md border px-3 py-2 text-base font-semibold"
            :class="solvenciaColorClass(solvenciaPercentage)"
          >
            {{ solvenciaPercentage != null ? `${solvenciaPercentage.toFixed(2)} %` : '—' }}
          </div>
          <p class="text-[10px] text-muted-foreground">
            (Pasivos + monto solicitado) ÷ Activos
          </p>
        </div>
        <div class="space-y-1">
          <Label for="res_endeudamiento" class="text-sm font-bold uppercase">Endeudamiento</Label>
          <div
            id="res_endeudamiento"
            class="flex h-10 w-full items-center rounded-md border px-3 py-2 text-base font-semibold"
            :class="solvenciaColorClass(endeudamientoPercentage)"
          >
            {{ endeudamientoPercentage != null ? `${endeudamientoPercentage.toFixed(2)} %` : '—' }}
          </div>
          <p class="text-[10px] text-muted-foreground">
            (Pasivos + monto solicitado) ÷ Bien raíz
          </p>
        </div>
        <div class="space-y-1">
          <Label for="res_activos" class="text-sm font-bold uppercase">Activos</Label>
          <Input
            id="res_activos"
            :model-value="formatPesosConSimbolo(totalActivosFromAssets)"
            type="text"
            placeholder="0"
            readonly
            class="cursor-default bg-muted/50 font-semibold"
            title="Suma total de todos los activos reportados"
          />
          <p class="text-[10px] text-muted-foreground">
            Total de activos reportados
          </p>
        </div>
        <div class="space-y-1">
          <Label for="res_pasivos" class="text-sm font-bold uppercase">Pasivos</Label>
          <Input
            id="res_pasivos"
            :model-value="formatPesosConSimbolo(getSolvencyField('liabilities'))"
            type="text"
            inputmode="decimal"
            placeholder="0"
            class="font-semibold"
            @keydown="onKeydownPesosOnly"
            @update:model-value="setSolvencyField('liabilities', parsePesosInput(String($event)))"
          />
        </div>
        <div class="space-y-1">
          <Label for="res_bien_raiz" class="text-sm font-bold uppercase">Bien raíz</Label>
          <Input
            id="res_bien_raiz"
            :model-value="formatPesosConSimbolo(bienRaizFromGarantias)"
            type="text"
            placeholder="0"
            readonly
            class="cursor-default bg-muted/50 font-semibold"
            title="Se calcula con la suma de activos marcados como garantía"
          />
          <p class="text-[10px] text-muted-foreground">
            Suma de activos con Garantía
          </p>
        </div>
      </div>
        </div>
      </PermissionGate>
    </template>

    <!-- Stepper (cada paso es clickeable para navegar) - oculto al agregar codeudor -->
    <div v-if="!addingCodeudor" class="flex flex-wrap items-center gap-2">
      <template v-for="(step, idx) in steps" :key="step.num">
        <button
          type="button"
          class="flex items-center gap-2 rounded-lg px-2 py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          :class="[
            currentStep === step.num
              ? 'bg-primary text-primary-foreground cursor-default'
              : 'cursor-pointer hover:bg-muted',
          ]"
          :aria-current="currentStep === step.num ? 'step' : undefined"
          :aria-label="`Ir a paso ${step.num}: ${step.title}`"
          @click="currentStep = step.num"
        >
          <div
            class="flex items-center justify-center w-8 h-8 rounded-full text-sm font-semibold transition-colors shrink-0 ring-1 ring-border/50"
            :class="currentStep === step.num
              ? 'bg-primary text-primary-foreground ring-primary'
              : currentStep > step.num
                ? 'bg-primary/30 text-primary ring-primary/30'
                : 'bg-background text-foreground ring-muted-foreground/40'"
          >
            {{ step.num }}
          </div>
          <span
            class="text-sm font-semibold hidden sm:inline"
            :class="currentStep === step.num ? 'text-primary-foreground' : 'text-foreground'"
          >
            {{ step.title }}
          </span>
        </button>
        <Icon
          v-if="idx < steps.length - 1"
          name="i-lucide-chevron-right"
          class="h-4 w-4 shrink-0 text-muted-foreground"
          aria-hidden
        />
      </template>
    </div>

    <Card>
      <CardHeader>
        <CardTitle>
          {{ addingCodeudor
            ? `${codeudorEditIndex != null ? 'Editar' : 'Agregar'} Codeudor - ${stepsCodeudor[codeudorStep - 1]?.title ?? ''}`
            : (steps[currentStep - 1]?.title ?? '') }}
        </CardTitle>
        <CardDescription>
          {{ addingCodeudor
            ? (codeudorStep === 1
                ? 'Busca por cédula o completa el formulario (datos personales y concepto del codeudor)'
                : codeudorStep === 2
                  ? 'Opcional. Plantillas agropecuarias según la actividad económica del codeudor'
                  : 'Ingresos, gastos y solvencia del codeudor')
            : mode === 'codeudor'
              ? (currentStep === 1
                  ? 'Busca por cédula o completa el formulario del codeudor'
                  : currentStep === 2
                    ? 'Opcional. Plantillas agropecuarias según la actividad económica del codeudor'
                    : 'Ingresos, gastos y solvencia del codeudor')
              : (currentStep === 1
                ? 'Busca por cédula o completa el formulario del deudor principal'
                : currentStep === 2
                  ? (debtorWithoutActivityTemplate
                    ? 'Sin plantilla de actividad económica'
                    : 'Plantillas agropecuarias según la actividad económica del deudor')
                  : currentStep === 3
                    ? 'Ingresos, gastos y solvencia del deudor'
                    : currentStep === 4
                      ? 'Monto, plazo y destino del crédito'
                      : 'Agrega codeudores si aplica') }}
        </CardDescription>
      </CardHeader>
      <CardContent class="space-y-6">
        <!-- Paso 1: Datos del Deudor o Codeudor (v-show: ref disponible al guardar/enviar desde otros pasos) -->
        <div
          v-show="(mode === 'deudor' && currentStep === 1) || (mode === 'codeudor' && currentStep === 1)"
          class="space-y-4"
        >
          <ApplicantFormFields
            ref="debtorStepOneFormRef"
            v-model="form.debtor"
            :credit-application-id="draftId ?? undefined"
            :show-search="true"
            :loading-search="loadingSearch"
            :hide-financial-section="true"
            :show-co-debtor-concept="mode === 'codeudor'"
            :show-documentos-auxiliar-checklist="(mode === 'deudor' && !addingCodeudor) || mode === 'codeudor'"
            :credit-application-documents="codeudorApplicationDocuments"
            :document-producer-org-unit-id="form.document_producer_org_unit_id"
            :trd-document-type-options="trdTypeOptions"
            :trd-classification-required="trdRequired"
            @search="searchApplicant"
          />
          <div
            v-if="mode === 'deudor' && hasPermission('radicacion_marcar_privilegiado')"
            class="space-y-1.5 rounded-md border border-dashed border-muted-foreground/25 bg-muted/10 p-4"
          >
            <Label for="nueva_form_is_privileged_trigger">¿Es privilegiado? *</Label>
            <Select
              :model-value="form.is_privileged === true ? 'yes' : 'no'"
              @update:model-value="onIsPrivilegedSelectUpdate"
            >
              <SelectTrigger id="nueva_form_is_privileged_trigger">
                <SelectValue placeholder="Seleccionar" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="no">
                  No
                </SelectItem>
                <SelectItem value="yes">
                  Sí
                </SelectItem>
              </SelectContent>
            </Select>
            <div v-if="form.is_privileged === true" class="space-y-1.5">
              <Label for="nueva_form_privileged_justification">Justificación (privilegiado) *</Label>
              <textarea
                id="nueva_form_privileged_justification"
                v-model="form.privileged_justification"
                rows="4"
                class="flex min-h-[100px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                placeholder="Explique por qué esta solicitud se considera privilegiada."
              />
              <p class="text-xs text-muted-foreground">
                Mínimo 10 caracteres. Queda guardado con la solicitud para informes.
              </p>
            </div>
            <p class="text-xs text-muted-foreground">
              Queda guardado con la solicitud para informes. El director de crédito puede confirmarlo o cambiarlo al registrar la decisión final.
            </p>
          </div>
        </div>

        <!-- Paso 2: Actividad económica -->
        <div
          v-show="(mode === 'deudor' && currentStep === 2) || (mode === 'codeudor' && currentStep === 2)"
          class="space-y-4"
        >
          <label
            v-if="mode === 'deudor'"
            class="flex cursor-pointer items-center gap-2 rounded-md border border-border bg-muted/30 px-3 py-2.5"
          >
            <Checkbox
              id="debtor_without_activity_template"
              bare
              v-model:checked="debtorWithoutActivityTemplate"
            />
            <span class="text-sm">Sin plantilla de actividad</span>
          </label>
          <CreditsFinancialActivityFormList
            v-if="mode !== 'deudor' || !debtorWithoutActivityTemplate"
            ref="debtorActivityTemplatesListRef"
            :model-value="getActivityTemplates()"
            @update:model-value="setActivityTemplates"
          />
          <p
            v-else-if="mode === 'deudor'"
            class="text-sm text-muted-foreground"
          >
            No se requiere configurar plantillas agropecuarias para este deudor.
          </p>
        </div>

        <!-- Paso 3: Datos financieros -->
        <div
          v-show="(mode === 'deudor' && currentStep === 3) || (mode === 'codeudor' && currentStep === 3)"
          class="space-y-4"
        >
          <ApplicantFormFields
            v-model="form.debtor"
            :credit-application-id="draftId ?? undefined"
            :show-only-financial="true"
          />
        </div>

        <!-- Paso 4 Deudor: Solicitud (solo deudor) -->
        <div v-show="mode === 'deudor' && currentStep === 4" class="space-y-8">
          <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div class="space-y-1.5">
              <Label for="amount">Monto solicitado * (COP)</Label>
              <Input
                id="amount"
                :model-value="formatPesosConSimbolo(form.amount_requested)"
                type="text"
                inputmode="decimal"
                placeholder="Ej: 5.000.000"
                @keydown="onKeydownPesosOnly"
                @update:model-value="(v) => (form.amount_requested = parsePesosInput(String(v)) ?? 0)"
              />
            </div>
            <div class="space-y-1.5">
              <Label for="term">Plazo (meses) *</Label>
              <Input
                id="term"
                v-model.number="form.term_months"
                type="number"
                min="1"
                placeholder="Ej: 12"
                inputmode="numeric"
                @keydown="onKeydownNumeric($event, false)"
              />
            </div>
            <div class="space-y-1.5">
              <Label for="agency">Sucursal *</Label>
              <Select v-model="form.agency_id">
                <SelectTrigger id="agency">
                  <SelectValue placeholder="Seleccionar agencia" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem
                    v-for="a in agencies"
                    :key="a.id"
                    :value="a.id"
                  >
                    {{ a.name }}{{ a.code ? ` (${a.code})` : '' }}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div class="space-y-1.5 sm:col-span-2 lg:col-span-3">
              <Label for="destination">Destino del crédito *</Label>
              <Multiselect
                id="destination"
                :model-value="form.destination ? form.destination : null"
                :options="creditDestinationOptions"
                mode="single"
                value-prop="value"
                label="label"
                :searchable="true"
                :can-clear="false"
                placeholder="Seleccionar destino"
                no-options-text="Sin opciones. Configure «Destino del crédito» en Parametrización → Radicación."
                no-results-text="Sin coincidencias"
                class="multiselect-municipality"
                @update:model-value="form.destination = ($event != null && $event !== '') ? String($event) : ''"
              />
            </div>
            <div class="space-y-1.5 sm:col-span-2 lg:col-span-3">
              <Label for="destination_description">Descripción específica del destino del crédito</Label>
              <textarea
                id="destination_description"
                v-model="form.destination_description"
                class="flex min-h-[100px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                placeholder="Describa en detalle el uso que se le dará al crédito (inversión, gastos a cubrir, etc.)"
                rows="4"
                :maxlength="PASTED_PLAIN_TEXT_MAX_LENGTH"
                @paste="onPasteDestinationDescription"
                @blur="onBlurDestinationDescription"
              />
              <p class="text-[11px] text-muted-foreground">
                Al pegar desde Word se limpian espacios extra y caracteres especiales.
                {{ (form.destination_description ?? '').length }}/{{ PASTED_PLAIN_TEXT_MAX_LENGTH }}
              </p>
            </div>
            <div class="space-y-1.5 sm:col-span-2 lg:col-span-3">
              <div class="max-w-md space-y-1.5">
                <Label for="credito_garantia_fng">Créditos con garantía del Fondo Nacional de Garantías (FNG) *</Label>
                <Multiselect
                  id="credito_garantia_fng"
                  :model-value="creditoGarantiaFngBooleanToSelectValue(form.credito_garantia_fng)"
                  :options="RADICACION_CREDITO_GARANTIA_FNG_OPTIONS"
                  mode="single"
                  value-prop="value"
                  label="label"
                  :searchable="false"
                  :can-clear="false"
                  placeholder="Seleccionar"
                  no-results-text="Sin coincidencias"
                  class="multiselect-municipality w-full"
                  @update:model-value="form.credito_garantia_fng = selectValueToCreditoGarantiaFngBoolean($event)"
                />
                <p class="text-xs text-muted-foreground leading-relaxed">
                  Por defecto «No». Elija «Sí» solo si la operación cuenta con cobertura o garantía del FNG. Si marca «Sí», cargue el paquete FNG en el bloque siguiente; <span class="font-medium text-foreground">revisión de documentación</span> adjunta un único documento de respaldo al aprobar.
                </p>
              </div>
            </div>
            <div
              v-if="form.credito_garantia_fng"
              class="space-y-3 sm:col-span-2 lg:col-span-3"
            >
              <Card class="border-border/80">
                <CardHeader class="pb-2">
                  <CardTitle class="text-base">
                    Documentos FNG (Fondo Nacional de Garantías)
                  </CardTitle>
                  <CardDescription class="text-xs leading-relaxed">
                    Checklist según Parametrización → Radicación (plantilla «FNG — documentos»). Los archivos se suben cuando ya existe un borrador en el servidor.
                  </CardDescription>
                </CardHeader>
                <CardContent class="pt-0 space-y-3">
                  <p
                    v-if="!draftId"
                    class="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-950 dark:text-amber-100"
                  >
                    Para adjuntar el paquete FNG, primero debe existir el borrador: complete el paso 1 del deudor y espere el guardado automático, o pulse <span class="font-medium">Guardar borrador</span>. Cuando aparezca el checklist, elija archivos y guarde de nuevo para persistirlos.
                  </p>
                  <FngDocumentsSection
                    v-else
                    :applicant="form.debtor"
                    :credit-application-id="draftId"
                    :application-documents="[]"
                    :disabled="!hasPermission('radicacion_fng_documentos_subir') && !hasPermission('radicacion_documentos_subir')"
                    auxiliary-pending-upload-hint="draftSave"
                    interaction-mode="full"
                    checklist-scope="adviser_pack"
                    @update:applicant="(v) => { form.debtor = v }"
                  />
                </CardContent>
              </Card>
            </div>
          </div>
          <div class="space-y-4 border-t border-border pt-6">
            <div>
              <p class="text-sm font-medium">
                Actividades económicas del destino (referencia)
              </p>
              <p class="mt-1 text-xs text-muted-foreground">
                Opcional: puede añadir plantillas con la herramienta de abajo; los ingresos aquí son solo referencia y no alteran el perfil financiero del deudor.
              </p>
            </div>
            <CreditsFinancialActivityFormList
              ref="destinationActivityTemplatesListRef"
              v-model="form.destination_activity_templates"
              list-hint="Añade plantillas que ilustren cómo se invertirá o destinará el crédito. Valores referenciales: no se sincronizan con ingresos del paso 2 ni con el paso 3."
            />
          </div>
        </div>

        <!-- Paso 5 Deudor: Codeudores - subflujo agregar codeudor (3 pasos) -->
        <div
          v-if="mode === 'deudor' && currentStep === 5 && addingCodeudor"
          class="space-y-6"
        >
          <div class="flex flex-wrap items-center justify-between gap-4">
            <Button
              type="button"
              variant="outline"
              size="sm"
              @click="cancelAddingCodeudor"
            >
              <Icon name="i-lucide-arrow-left" class="mr-2 h-4 w-4" />
              Volver al deudor
            </Button>
            <div class="flex flex-wrap items-center gap-2">
            <template v-for="(s, idx) in stepsCodeudor" :key="s.num">
              <button
                type="button"
                class="flex items-center gap-2 rounded-lg px-2 py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                :class="[
                  codeudorStep === s.num
                    ? 'bg-primary text-primary-foreground cursor-default'
                    : 'cursor-pointer hover:bg-muted',
                ]"
                @click="codeudorStep = s.num"
              >
                <div
                  class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold ring-1 ring-border/50"
                  :class="codeudorStep === s.num ? 'bg-primary text-primary-foreground ring-primary' : 'bg-background'"
                >
                  {{ s.num }}
                </div>
                <span class="text-sm font-semibold hidden sm:inline">{{ s.title }}</span>
              </button>
              <Icon v-if="idx < stepsCodeudor.length - 1" name="i-lucide-chevron-right" class="h-4 w-4 shrink-0 text-muted-foreground" />
            </template>
            </div>
          </div>

          <!-- Paso 1: Datos del Codeudor -->
          <div v-show="codeudorStep === 1" class="space-y-4">
            <ApplicantFormFields
              :key="`codeudor-step1-${codeudorWizardSession}`"
              ref="codeudorWizardStepOneFormRef"
              v-model="codeudorWizardApplicant"
              :credit-application-id="draftId ?? undefined"
              :show-search="true"
              :loading-search="loadingSearch"
              :show-co-debtor-concept="true"
              :hide-financial-section="true"
              :document-producer-org-unit-id="form.document_producer_org_unit_id"
              :trd-document-type-options="trdTypeOptions"
              :trd-classification-required="trdRequired"
              :show-documentos-auxiliar-checklist="true"
              :credit-application-documents="[]"
              @search="searchApplicantForWizard"
            />
          </div>
          <!-- Paso 2: Actividad económica -->
          <div v-show="codeudorStep === 2" class="space-y-4">
            <CreditsFinancialActivityFormList
              :key="`codeudor-activity-${codeudorWizardSession}`"
              ref="codeudorActivityTemplatesListRef"
              :model-value="getActivityTemplatesFor(codeudorWizardApplicant)"
              :dom-id-scope="`codeudor-${codeudorWizardSession}`"
              @update:model-value="(v) => setActivityTemplatesFor(codeudorWizardApplicant, v)"
            />
          </div>
          <!-- Paso 3: Datos financieros -->
          <div v-show="codeudorStep === 3" class="space-y-4">
            <ApplicantFormFields
              :key="`codeudor-step3-${codeudorWizardSession}`"
              v-model="codeudorWizardApplicant"
              :credit-application-id="draftId ?? undefined"
              :show-only-financial="true"
            />
          </div>

          <div class="flex flex-wrap items-center justify-between gap-4 pt-4 border-t">
            <div class="flex gap-2">
              <Button
                v-if="codeudorStep > 1"
                type="button"
                variant="outline"
                @click="prevCodeudorStep"
              >
                Anterior
              </Button>
              <Button
                type="button"
                variant="outline"
                @click="cancelAddingCodeudor"
              >
                <Icon name="i-lucide-x" class="mr-2 h-4 w-4" />
                Volver al deudor
              </Button>
              <Button
                v-if="codeudorStep < 3"
                type="button"
                @click="nextCodeudorStep"
              >
                Siguiente
              </Button>
            </div>
            <Button
              v-if="codeudorStep === 3"
              type="button"
              @click="finalizeCodeudorWizard"
            >
              <Icon :name="codeudorEditIndex != null ? 'i-lucide-save' : 'i-lucide-plus'" class="mr-2 h-4 w-4" />
              {{ codeudorEditIndex != null ? 'Guardar cambios' : 'Agregar codeudor' }}
            </Button>
          </div>
        </div>

        <!-- Paso 5 Deudor: Codeudores - lista y botón -->
        <div v-show="mode === 'deudor' && currentStep === 5 && !addingCodeudor" class="space-y-6">
          <div class="flex items-center justify-between">
            <p class="text-sm text-muted-foreground">
              Agrega codeudores si el crédito lo requiere
            </p>
            <Button type="button" variant="outline" size="sm" @click="startAddingCodeudor">
              <Icon name="i-lucide-plus" class="mr-2 h-4 w-4" />
              Agregar Codeudor
            </Button>
          </div>

          <div v-if="form.co_debtors.length === 0" class="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
            No hay codeudores. Haz clic en "Agregar Codeudor" si aplica.
          </div>

          <div v-else class="space-y-2">
            <div
              v-for="(co, idx) in form.co_debtors"
              :key="`${idx}-${co.document_number || 'co'}`"
              class="flex w-full min-w-0 flex-wrap items-center gap-2 rounded-lg border border-border px-3 py-2.5 sm:gap-3"
            >
              <Button
                type="button"
                variant="destructive"
                size="sm"
                class="h-8 shrink-0 gap-1.5 px-2 text-xs"
                title="Eliminar codeudor"
                @click="removeCoDebtor(idx)"
              >
                <Icon name="i-lucide-trash" class="h-3.5 w-3.5 shrink-0" />
                Eliminar
              </Button>
              <div class="min-w-0 flex-1 font-medium">
                Codeudor {{ idx + 1 }}
                <span v-if="co.first_name || co.first_last_name" class="ml-2 text-muted-foreground font-normal">
                  ({{ [co.first_name, co.first_last_name].filter(Boolean).join(' ') || 'Sin nombre' }})
                </span>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                class="h-8 shrink-0 gap-1.5"
                @click="startEditingCodeudor(idx)"
              >
                <Icon name="i-lucide-pencil" class="h-3.5 w-3.5 shrink-0" />
                Editar
              </Button>
            </div>
          </div>
        </div>

        <!-- Navegación (oculta al agregar codeudor) -->
        <div v-if="!addingCodeudor" class="flex flex-wrap items-center justify-between gap-4 pt-4 border-t">
          <div class="flex gap-2">
            <Button
              v-if="currentStep > 1"
              type="button"
              variant="outline"
              @click="prevStep"
            >
              Anterior
            </Button>
            <Button
              v-if="currentStep < maxStep"
              type="button"
              @click="nextStep"
            >
              Siguiente
            </Button>
          </div>
          <div class="flex flex-wrap gap-2">
            <Button
              v-if="mode === 'codeudor'"
              type="button"
              variant="outline"
              :disabled="saving || saveStatus === 'saving'"
              @click="saveDraft"
            >
              <Icon v-if="saving || saveStatus === 'saving'" name="i-lucide-loader-2" class="mr-2 h-4 w-4 animate-spin" />
              Guardar codeudor
            </Button>
            <Button
              v-if="mode === 'deudor'"
              type="button"
              variant="outline"
              :disabled="saving || saveStatus === 'saving'"
              @click="saveDraft"
            >
              <Icon v-if="saving || saveStatus === 'saving'" name="i-lucide-loader-2" class="mr-2 h-4 w-4 animate-spin" />
              Guardar borrador
            </Button>
            <Button
              v-if="mode === 'deudor'"
              type="button"
              :disabled="saving || saveStatus === 'saving'"
              @click="openSubmitDirectorDialog"
            >
              <Icon v-if="saving || saveStatus === 'saving'" name="i-lucide-loader-2" class="mr-2 h-4 w-4 animate-spin" />
              Enviar al director
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>

    <AlertDialog v-model:open="submitDirectorDialogOpen">
      <AlertDialogContent class="max-w-sm">
        <AlertDialogHeader>
          <AlertDialogTitle>Confirmar envío al director</AlertDialogTitle>
          <AlertDialogDescription>
            Esta acción guarda la radicación y la enviará a revisión del director de agencia.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter class="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            :disabled="saving"
            @click="confirmSubmitToDirector"
          >
            <Icon v-if="saving" name="i-lucide-loader-2" class="mr-2 h-4 w-4 animate-spin" />
            Confirmar
          </Button>
          <AlertDialogCancel :disabled="saving">
            Cancelar
          </AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
