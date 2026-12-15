<script setup lang="ts">
import { toast } from 'vue-sonner'
import Multiselect from '@vueform/multiselect'
import { ORG_ASSIGNMENT_CHANGE_KIND_OPTIONS } from '~/constants/org-structure-assignments'
import type { OrgOffice, OrgStaffListItem } from '~/types/org-structure'
import { dayAfterIsoDateString, formatIsoDateForDisplay, toDateInputValue } from '~/utils/dateInputValue'
import type { OrgUnitRow, OrgPositionRow } from '~/composables/useOrgStructureApi'
import type { User } from '~/types/user'
import {
  hasStaffPersonalInfoForUserPrefill,
  isOrgStaffEmailValid,
  orgStaffContactEmailErrorMessage,
  orgStaffContactPhoneErrorMessage,
  staffEditDraftKey,
  staffEditReturnPath,
  userCreatePrefillFromStaff,
  USER_CREATE_PREFILL_FROM_STAFF_KEY,
} from '~/utils/staff-user-create-bridge'
import { orgSelectId } from '~/utils/org-select-id'

const props = withDefaults(
  defineProps<{
    staffId: number
    /** Solo lectura: pestañas Datos y Ubicación sin acciones de guardado. */
    readOnly: boolean
    initialTab?: 'datos' | 'ubicacion'
  }>(),
  { initialTab: 'datos' },
)

const router = useRouter()
const route = useRoute()
const { $api } = useNuxtApp()
const orgApi = useOrgStructureApi()
const talentApi = useTalentPartyApi()
const trdConfigReady = ref(false)
const { hasPermission } = usePermissions()

function todayISO(): string {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

const activeTab = ref<'datos' | 'ubicacion'>(props.initialTab)

watch(
  () => props.initialTab,
  (v) => {
    if (v) {
      activeTab.value = v
    }
  },
)

const loading = ref(true)
const summary = ref<OrgStaffListItem | null>(null)
const hasTrdFile = computed(() => summary.value?.trd_file?.talent_party_id != null)

const datosForm = ref({
  user_id: null as number | null,
  first_name: '',
  second_name: '',
  first_last_name: '',
  second_last_name: '',
  email: '',
  phone: '',
  extension: '',
  document_type: 'CC',
  document_number: '',
  date_of_birth: '',
  is_active: true,
})

const userOptions = ref<Array<{ id: number; label: string }>>([])

const userSelectOptions = computed(() =>
  userOptions.value.map(u => ({
    value: u.id,
    label: u.label,
  })),
)

function restoreDraftFromStorage() {
  if (!import.meta.client) {
    return false
  }
  const raw = sessionStorage.getItem(staffEditDraftKey(props.staffId))
  if (!raw) {
    return false
  }
  try {
    const parsed = JSON.parse(raw) as typeof datosForm.value
    datosForm.value = { ...datosForm.value, ...parsed }
  } catch {
    // ignore corrupt draft
  } finally {
    sessionStorage.removeItem(staffEditDraftKey(props.staffId))
  }
  return true
}

function saveDraftAndGoCreateUser() {
  if (!import.meta.client) {
    return
  }
  sessionStorage.setItem(staffEditDraftKey(props.staffId), JSON.stringify(datosForm.value))
  if (hasStaffPersonalInfoForUserPrefill(datosForm.value)) {
    sessionStorage.setItem(
      USER_CREATE_PREFILL_FROM_STAFF_KEY,
      JSON.stringify(userCreatePrefillFromStaff(datosForm.value)),
    )
  } else {
    sessionStorage.removeItem(USER_CREATE_PREFILL_FROM_STAFF_KEY)
  }
  router.push({
    path: '/settings/users/create',
    query: { returnTo: staffEditReturnPath(props.staffId) },
  })
}

async function ensureSelectedUserInOptions(userId: number) {
  if (userOptions.value.some(u => u.id === userId)) {
    return
  }
  try {
    const res = await $api<{ data: User }>(`/users/${userId}`)
    const u = res.data
    if (u.org_staff_id == null || u.org_staff_id === props.staffId) {
      userOptions.value = [
        ...userOptions.value,
        { id: u.id, label: `${u.name || u.email} · ${u.email}` },
      ]
    }
  } catch {
    // ignore — multiselect may still show id if options load later
  }
}

function applyReturnedUserFromQuery() {
  const raw = route.query.user_id
  const userId = typeof raw === 'string' ? Number(raw) : null
  if (userId != null && Number.isFinite(userId) && userId > 0) {
    datosForm.value.user_id = userId
    void ensureSelectedUserInOptions(userId)
    const nextQuery = { ...route.query }
    delete nextQuery.user_id
    router.replace({ path: route.path, query: nextQuery })
  }
}

const offices = ref<OrgOffice[]>([])
const units = ref<OrgUnitRow[]>([])
const positions = ref<OrgPositionRow[]>([])
const supervisorUnitOptions = ref<Array<{ id: number; label: string }>>([])
const supervisorPositions = ref<Array<{ id: number; name: string; code: string }>>([])
const supervisorChoices = ref<Array<{ id: number; label: string }>>([])
const supervisorOrgUnitId = ref<number | null>(null)
const supervisorOrgPositionId = ref<number | null>(null)

const ubicacionForm = ref({
  org_office_id: null as number | null,
  org_unit_id: null as number | null,
  org_position_id: null as number | null,
  immediate_supervisor_staff_id: null as number | null,
  effective_from: todayISO(),
  effective_to: '',
  change_kind: 'assignment',
  notes: '',
})

const savingDatos = ref(false)
const deactivateDialogOpen = ref(false)
const deactivateConfirmed = ref(false)
const deactivationReason = ref('')
const savingUbicacion = ref(false)
const loadingCatalogs = ref(false)

/** Evita que los watchers de agencia/área borren unidad y cargo mientras rellenamos desde la asignación vigente. */
const ubicacionHydrating = ref(false)
/** Evita que los watchers del jefe borren selección mientras rellenamos desde la asignación vigente. */
const supervisorHydrating = ref(false)

const { options: documentTypeOptions, fetchOptions: fetchDocumentTypeOptions, labelForValue: documentTypeLabel } =
  useTemplateFlatCatalogOptions('tipo-documento', [
    { value: 'CC', label: 'Cédula de Ciudadanía' },
    { value: 'CE', label: 'Cédula de Extranjería' },
    { value: 'NIT', label: 'NIT' },
  ])

const officeSelectOptions = computed(() =>
  offices.value.map(o => ({ value: o.id, label: o.name })),
)

const unitSelectOptions = computed(() =>
  units.value.map((u) => {
    const count = u.org_positions_count
    const countLabel = typeof count === 'number'
      ? ` · ${count} ${count === 1 ? 'cargo' : 'cargos'}`
      : ''
    return { value: u.id, label: `${u.name} — ${u.code}${countLabel}` }
  }),
)

const positionSelectOptions = computed(() =>
  positions.value.map(p => ({ value: p.id, label: `${p.name} — ${p.code}` })),
)

const supervisorUnitSelectOptions = computed(() =>
  supervisorUnitOptions.value.map(u => ({ value: u.id, label: u.label })),
)

const supervisorPositionSelectOptions = computed(() =>
  supervisorPositions.value.map(p => ({ value: p.id, label: `${p.name} — ${p.code}` })),
)

const supervisorStaffSelectOptions = computed(() =>
  supervisorChoices.value.map(s => ({ value: s.id, label: s.label })),
)

const changeKindSelectOptions = computed(() =>
  ORG_ASSIGNMENT_CHANGE_KIND_OPTIONS.map(o => ({ value: o.value, label: o.label })),
)

function staffLabel(s: OrgStaffListItem): string {
  const n = [s.first_name, s.second_name, s.first_last_name, s.second_last_name].filter(Boolean).join(' ')
  return `${n}${s.document_number ? ` · ${s.document_number}` : ''}`
}

function onStaffActiveChange(value: boolean) {
  datosForm.value.is_active = value
}

function confirmStaffDeactivation(reason: string) {
  deactivationReason.value = reason
  deactivateConfirmed.value = true
  deactivateDialogOpen.value = false
  void handleSubmitDatos()
}

async function loadUsersIfAllowed() {
  if (!hasPermission('usuarios_ver')) {
    userOptions.value = []
    return
  }
  try {
    const res = await $api<{ data: Array<{ id: number, name: string | null, email: string }> }>(
      '/users/linkable-for-org-staff',
      { query: { limit: 500, for_staff_id: props.staffId } },
    )
    userOptions.value = res.data.map(u => ({
      id: u.id,
      label: `${u.name || u.email} · ${u.email}`,
    }))
  } catch {
    userOptions.value = []
  }
}

/**
 * Unifica asignación vigente sea snake_case (Eloquent) o camelCase (proxies / futuros recursos).
 */
function parseCurrentAssignmentFromApi(raw: unknown): OrgStaffListItem['current_assignment'] {
  if (raw === null || raw === undefined) {
    return null
  }
  if (typeof raw !== 'object') {
    return null
  }
  const a = raw as Record<string, unknown>
  const office = (a.org_office ?? a.orgOffice) as Record<string, unknown> | undefined
  const unit = (a.org_unit ?? a.orgUnit) as Record<string, unknown> | undefined
  const position = (a.org_position ?? a.orgPosition) as Record<string, unknown> | undefined
  if (office?.id == null || unit?.id == null || position?.id == null) {
    return null
  }
  const sup = (a.immediate_supervisor_staff ?? a.immediateSupervisorStaff) as Record<string, unknown> | undefined
  const effFromRaw = a.effective_from ?? a.effectiveFrom
  const effToRaw = a.effective_to ?? a.effectiveTo
  const effective_from
    = effFromRaw != null && effFromRaw !== '' ? toDateInputValue(String(effFromRaw)) : null
  const effective_to = effToRaw != null && effToRaw !== '' ? toDateInputValue(String(effToRaw)) : null

  return {
    effective_from,
    effective_to,
    change_kind: a.change_kind != null ? String(a.change_kind) : null,
    org_office: {
      id: Number(office.id),
      name: String(office.name ?? ''),
      code: String(office.code ?? ''),
    },
    org_unit: {
      id: Number(unit.id),
      name: String(unit.name ?? ''),
      code: String(unit.code ?? ''),
    },
    org_position: {
      id: Number(position.id),
      name: String(position.name ?? ''),
      code: String(position.code ?? ''),
    },
    immediate_supervisor_staff:
      sup && sup.id != null
        ? {
            id: Number(sup.id),
            first_name: String(sup.first_name ?? ''),
            first_last_name: String(sup.first_last_name ?? ''),
          }
        : null,
  }
}

function staffPersonName(person: {
  first_name?: string | null
  second_name?: string | null
  first_last_name?: string | null
  second_last_name?: string | null
} | null | undefined): string {
  if (!person) {
    return '—'
  }
  return [person.first_name, person.second_name, person.first_last_name, person.second_last_name]
    .filter(Boolean)
    .join(' ') || '—'
}

function parseAccessGrantsFromApi(raw: unknown): NonNullable<
  NonNullable<NonNullable<OrgStaffListItem['active_temporary_charges']>[number]['org_delegation']>['access_grants']
> {
  if (!Array.isArray(raw)) {
    return []
  }

  return raw.flatMap((item) => {
    if (item === null || typeof item !== 'object') {
      return []
    }
    const g = item as Record<string, unknown>
    const member = (g.org_work_group_member ?? g.orgWorkGroupMember ?? g.work_group_member ?? g.workGroupMember) as Record<string, unknown> | undefined
    const officer = (g.org_work_group_role_assignment ?? g.orgWorkGroupRoleAssignment ?? g.work_group_role_assignment ?? g.workGroupRoleAssignment) as Record<string, unknown> | undefined
    const memberGroup = (member?.work_group ?? member?.workGroup) as Record<string, unknown> | undefined
    const officerGroup = (officer?.work_group ?? officer?.workGroup) as Record<string, unknown> | undefined

    return [{
      id: Number(g.id),
      grant_type: String(g.grant_type ?? g.grantType ?? ''),
      role_id: g.role_id != null || g.roleId != null ? Number(g.role_id ?? g.roleId) : null,
      role_name: g.role_name != null || g.roleName != null ? String(g.role_name ?? g.roleName) : null,
      org_work_group_member: member && member.id != null
        ? {
            id: Number(member.id),
            work_group: memberGroup && memberGroup.id != null
              ? {
                  id: Number(memberGroup.id),
                  name: String(memberGroup.name ?? ''),
                  code: String(memberGroup.code ?? ''),
                  group_kind: memberGroup.group_kind != null || memberGroup.groupKind != null
                    ? String(memberGroup.group_kind ?? memberGroup.groupKind)
                    : null,
                }
              : null,
          }
        : null,
      org_work_group_role_assignment: officer && officer.id != null
        ? {
            id: Number(officer.id),
            office_role: officer.office_role != null || officer.officeRole != null
              ? String(officer.office_role ?? officer.officeRole)
              : null,
            work_group: officerGroup && officerGroup.id != null
              ? {
                  id: Number(officerGroup.id),
                  name: String(officerGroup.name ?? ''),
                  code: String(officerGroup.code ?? ''),
                  group_kind: officerGroup.group_kind != null || officerGroup.groupKind != null
                    ? String(officerGroup.group_kind ?? officerGroup.groupKind)
                    : null,
                }
              : null,
          }
        : null,
    }]
  })
}

function backupGrantedRoleNames(
  charge: NonNullable<OrgStaffListItem['active_temporary_charges']>[number],
): string[] {
  const fromSummary = charge.acting_access?.role_names ?? []
  if (fromSummary.length > 0) {
    return fromSummary
  }
  return (charge.org_delegation?.access_grants ?? [])
    .filter(g => g.grant_type === 'role' && g.role_name)
    .map(g => g.role_name!)
}

function backupGrantedGroupLabels(
  charge: NonNullable<OrgStaffListItem['active_temporary_charges']>[number],
): string[] {
  const fromSummary = charge.acting_access?.group_labels ?? []
  if (fromSummary.length > 0) {
    return fromSummary
  }
  const names = new Set<string>()
  for (const g of charge.org_delegation?.access_grants ?? []) {
    const memberName = g.org_work_group_member?.work_group?.name
    if (memberName) {
      names.add(memberName)
    }
    const officerName = g.org_work_group_role_assignment?.work_group?.name
    if (officerName) {
      const role = g.org_work_group_role_assignment?.office_role
      names.add(role ? `${officerName} (${role.replaceAll('_', ' ')})` : officerName)
    }
  }
  return [...names]
}

function parseActiveTemporaryChargesFromApi(raw: unknown): NonNullable<OrgStaffListItem['active_temporary_charges']> {
  if (!Array.isArray(raw)) {
    return []
  }

  return raw.flatMap((item) => {
    if (item === null || typeof item !== 'object') {
      return []
    }
    const a = item as Record<string, unknown>
    const base = parseCurrentAssignmentFromApi(a)
    if (!base) {
      return []
    }
    const delegationRaw = (a.org_delegation ?? a.orgDelegation) as Record<string, unknown> | undefined
    const assignor = (delegationRaw?.assignor_staff ?? delegationRaw?.assignorStaff) as Record<string, unknown> | undefined
    const assignorPos = (delegationRaw?.assignor_org_position ?? delegationRaw?.assignorOrgPosition) as Record<string, unknown> | undefined
    const delUnit = (delegationRaw?.org_unit ?? delegationRaw?.orgUnit) as Record<string, unknown> | undefined

    return [{
      id: Number(a.id),
      ...base,
      notes: a.notes != null ? String(a.notes) : null,
      org_delegation_id: a.org_delegation_id != null || a.orgDelegationId != null
        ? Number(a.org_delegation_id ?? a.orgDelegationId)
        : null,
      acting_access: (() => {
        const rawAccess = (a.acting_access ?? a.actingAccess) as Record<string, unknown> | undefined
        if (!rawAccess || typeof rawAccess !== 'object') {
          return undefined
        }
        const roleNames = rawAccess.role_names ?? rawAccess.roleNames
        const groupLabels = rawAccess.group_labels ?? rawAccess.groupLabels
        return {
          role_names: Array.isArray(roleNames) ? roleNames.map(String) : [],
          group_labels: Array.isArray(groupLabels) ? groupLabels.map(String) : [],
        }
      })(),
      org_delegation: delegationRaw && delegationRaw.id != null
        ? {
            id: Number(delegationRaw.id),
            starts_on: delegationRaw.starts_on != null || delegationRaw.startsOn != null
              ? String(delegationRaw.starts_on ?? delegationRaw.startsOn).slice(0, 10)
              : null,
            ends_on: delegationRaw.ends_on != null || delegationRaw.endsOn != null
              ? String(delegationRaw.ends_on ?? delegationRaw.endsOn).slice(0, 10)
              : null,
            reason: delegationRaw.reason != null ? String(delegationRaw.reason) : null,
            is_active: Boolean(delegationRaw.is_active ?? delegationRaw.isActive ?? true),
            org_unit: delUnit && delUnit.id != null
              ? {
                  id: Number(delUnit.id),
                  name: String(delUnit.name ?? ''),
                  code: String(delUnit.code ?? ''),
                }
              : null,
            assignor_org_position: assignorPos && assignorPos.id != null
              ? {
                  id: Number(assignorPos.id),
                  name: String(assignorPos.name ?? ''),
                  code: String(assignorPos.code ?? ''),
                }
              : null,
            assignor_staff: assignor && assignor.id != null
              ? {
                  id: Number(assignor.id),
                  first_name: String(assignor.first_name ?? ''),
                  second_name: assignor.second_name != null ? String(assignor.second_name) : null,
                  first_last_name: String(assignor.first_last_name ?? ''),
                  second_last_name: assignor.second_last_name != null ? String(assignor.second_last_name) : null,
                }
              : null,
            access_grants: parseAccessGrantsFromApi(
              delegationRaw.access_grants ?? delegationRaw.accessGrants,
            ),
          }
        : null,
    }]
  })
}

async function loadTrdConfig() {
  try {
    const response = await talentApi.settings()
    const settings = response.data
    trdConfigReady.value = settings.employee_trd_table_id != null && settings.employee_doc_subseries_ids.length > 0
  }
  catch {
    trdConfigReady.value = false
  }

}

async function loadStaffRecord() {
  const res = await $api<{ data: Record<string, unknown> }>(
    `/organizational-structure/org-staff/${props.staffId}`,
  )
  const raw = res.data
  const merged: OrgStaffListItem = {
    ...(raw as unknown as OrgStaffListItem),
    current_assignment: parseCurrentAssignmentFromApi(raw.current_assignment ?? raw.currentAssignment),
    active_temporary_charges: parseActiveTemporaryChargesFromApi(
      raw.active_temporary_charges ?? raw.activeTemporaryCharges,
    ),
  }
  summary.value = merged
  const s = merged
  datosForm.value = {
    user_id: s.user_id ?? s.user?.id ?? null,
    first_name: s.first_name,
    second_name: s.second_name ?? '',
    first_last_name: s.first_last_name,
    second_last_name: s.second_last_name ?? '',
    email: s.email ?? '',
    phone: s.phone ?? '',
    extension: s.extension ?? '',
    document_type: s.document_type ?? 'CC',
    document_number: s.document_number ?? '',
    date_of_birth: s.date_of_birth ? String(s.date_of_birth).slice(0, 10) : '',
    is_active: Boolean(s.is_active),
  }
}

async function loadEditCatalogs() {
  if (props.readOnly) {
    return
  }
  loadingCatalogs.value = true
  try {
    offices.value = await orgApi.fetchOffices({ activeOnly: false })
    const allUnits = await orgApi.fetchUnits({ activeOnly: true })
    supervisorUnitOptions.value = allUnits.map((u: OrgUnitRow) => ({
      id: u.id,
      label: `${u.name} (${u.org_office?.name ?? '—'})`,
    }))
  } catch {
    offices.value = []
    supervisorUnitOptions.value = []
    toast.error('No se pudieron cargar catálogos de ubicación')
  } finally {
    loadingCatalogs.value = false
  }
}

async function reloadPositionsIfUnitSelected(): Promise<void> {
  const unitId = orgSelectId(ubicacionForm.value.org_unit_id)
  if (unitId == null) {
    return
  }
  await loadPositionsForUnit(unitId)
}

const showEmptyPositionsHint = computed(() =>
  !props.readOnly
  && orgSelectId(ubicacionForm.value.org_unit_id) != null
  && positions.value.length === 0,
)

const selectedUnitPositionsHref = computed(() => {
  const unitId = orgSelectId(ubicacionForm.value.org_unit_id)
  if (unitId == null) {
    return undefined
  }
  return `/settings/organizational-structure/units/${unitId}/positions`
})

async function loadPositionsForUnit(unitId: number, opts?: { activeOnly?: boolean }): Promise<void> {
  try {
    positions.value = await orgApi.fetchPositions({
      activeOnly: opts?.activeOnly ?? true,
      orgUnitId: unitId,
    })
  }
  catch {
    positions.value = []
    toast.error('No se pudieron cargar los cargos de esta área')
  }
}

async function loadSupervisorPositions(orgUnitId: number): Promise<void> {
  try {
    supervisorPositions.value = (await orgApi.fetchPositions({
      activeOnly: true,
      orgUnitId,
    })).map(p => ({ id: p.id, name: p.name, code: p.code }))
  }
  catch {
    supervisorPositions.value = []
    toast.error('No se pudieron cargar los cargos del jefe')
  }
}

async function loadSupervisorChoices(orgUnitId: number, orgPositionId: number): Promise<void> {
  const staff = await orgApi.fetchStaff({
    activeOnly: true,
    orgUnitIds: [orgUnitId],
    orgPositionIds: [orgPositionId],
  })
  supervisorChoices.value = staff
    .filter(s => s.id !== props.staffId)
    .map(s => ({ id: s.id, label: staffLabel(s) }))
}

function resetSupervisorSelection(): void {
  supervisorOrgUnitId.value = null
  supervisorOrgPositionId.value = null
  supervisorPositions.value = []
  supervisorChoices.value = []
  ubicacionForm.value.immediate_supervisor_staff_id = null
}

async function hydrateSupervisorFromSaved(supervisorId: number | null): Promise<void> {
  if (supervisorId == null) {
    resetSupervisorSelection()
    return
  }

  supervisorHydrating.value = true
  try {
    const res = await $api<{ data: Record<string, unknown> }>(
      `/organizational-structure/org-staff/${supervisorId}`,
    )
    const assignment = parseCurrentAssignmentFromApi(
      res.data.current_assignment ?? res.data.currentAssignment,
    )
    const unitId = assignment?.org_unit?.id
    const positionId = assignment?.org_position?.id

    if (unitId == null || positionId == null) {
      ubicacionForm.value.immediate_supervisor_staff_id = supervisorId
      supervisorOrgUnitId.value = null
      supervisorOrgPositionId.value = null
      supervisorPositions.value = []
      supervisorChoices.value = [{
        id: supervisorId,
        label: staffLabel({
          ...(res.data as unknown as OrgStaffListItem),
          current_assignment: assignment,
        }),
      }]
      return
    }

    supervisorOrgUnitId.value = unitId
    await loadSupervisorPositions(unitId)
    supervisorOrgPositionId.value = positionId
    await loadSupervisorChoices(unitId, positionId)
    ubicacionForm.value.immediate_supervisor_staff_id = supervisorId
  } catch {
    ubicacionForm.value.immediate_supervisor_staff_id = supervisorId
    toast.error('No se pudo cargar el jefe inmediato guardado')
  } finally {
    supervisorHydrating.value = false
  }
}

function suggestedOfficeIdFromLinkedUser(): number | null {
  const fromApi = summary.value?.suggested_org_office_id
  if (fromApi != null && Number.isFinite(Number(fromApi))) {
    return Number(fromApi)
  }

  const sucursalId = summary.value?.user?.sucursal_id
  if (sucursalId == null) {
    return null
  }

  const match = offices.value.find(office => Number(office.sucursal_id) === Number(sucursalId))

  return match?.id ?? null
}

async function hydrateUbicacionFormFromCurrentAssignment(): Promise<void> {
  if (props.readOnly) {
    return
  }
  const ca = summary.value?.current_assignment
  const assignmentOfficeId = ca?.org_office?.id ?? null
  const unitId = ca?.org_unit?.id ?? null
  const positionId = ca?.org_position?.id ?? null
  const assignmentIsComplete = assignmentOfficeId != null && unitId != null && positionId != null
  if (!assignmentIsComplete || ca == null) {
    const suggestedOfficeId = assignmentOfficeId ?? suggestedOfficeIdFromLinkedUser()
    ubicacionForm.value = {
      org_office_id: suggestedOfficeId,
      org_unit_id: null,
      org_position_id: null,
      immediate_supervisor_staff_id: null,
      effective_from: todayISO(),
      effective_to: '',
      change_kind: 'assignment',
      notes: '',
    }
    units.value = []
    positions.value = []
    resetSupervisorSelection()
    if (suggestedOfficeId != null) {
      ubicacionHydrating.value = true
      try {
        units.value = await orgApi.fetchUnits({ activeOnly: true, orgOfficeId: suggestedOfficeId })
      } catch {
        units.value = []
      } finally {
        ubicacionHydrating.value = false
        await reloadPositionsIfUnitSelected()
      }
    }
    return
  }
  const officeId = assignmentOfficeId

  ubicacionHydrating.value = true
  try {
    ubicacionForm.value.org_office_id = officeId
    ubicacionForm.value.org_unit_id = null
    ubicacionForm.value.org_position_id = null
    units.value = await orgApi.fetchUnits({ activeOnly: false, orgOfficeId: officeId })
    ubicacionForm.value.org_unit_id = unitId
    await loadPositionsForUnit(unitId, { activeOnly: false })
    ubicacionForm.value.org_position_id = positionId
    ubicacionForm.value.effective_from = ca.effective_from ?? todayISO()
    ubicacionForm.value.effective_to = ''
    ubicacionForm.value.change_kind = 'assignment'
    ubicacionForm.value.notes = ''
    await hydrateSupervisorFromSaved(ca.immediate_supervisor_staff?.id ?? null)
  } catch {
    toast.error('No se pudo cargar la ubicación vigente en el formulario')
  } finally {
    ubicacionHydrating.value = false
    if (positions.value.length === 0) {
      await reloadPositionsIfUnitSelected()
    }
  }
}

watch(
  () => ubicacionForm.value.org_office_id,
  async (id: number | null) => {
    if (props.readOnly || ubicacionHydrating.value) {
      return
    }
    const officeId = orgSelectId(id)
    if (officeId != null && officeId !== id) {
      ubicacionForm.value.org_office_id = officeId
      return
    }
    ubicacionForm.value.org_unit_id = null
    ubicacionForm.value.org_position_id = null
    positions.value = []
    if (officeId == null) {
      units.value = []
      return
    }
    try {
      units.value = await orgApi.fetchUnits({ activeOnly: true, orgOfficeId: officeId })
    }
    catch {
      units.value = []
      toast.error('No se pudieron cargar las áreas de esta agencia')
    }
  },
)

watch(
  () => ubicacionForm.value.org_unit_id,
  async (id: number | null) => {
    if (props.readOnly || ubicacionHydrating.value) {
      return
    }
    const unitId = orgSelectId(id)
    if (unitId != null && unitId !== id) {
      ubicacionForm.value.org_unit_id = unitId
      return
    }
    ubicacionForm.value.org_position_id = null
    if (unitId == null) {
      positions.value = []
      return
    }
    await loadPositionsForUnit(unitId)
  },
)

watch(supervisorOrgUnitId, async (id: number | null) => {
  if (props.readOnly || supervisorHydrating.value) {
    return
  }
  const unitId = orgSelectId(id)
  if (unitId != null && unitId !== id) {
    supervisorOrgUnitId.value = unitId
    return
  }
  supervisorOrgPositionId.value = null
  ubicacionForm.value.immediate_supervisor_staff_id = null
  supervisorChoices.value = []
  if (unitId == null) {
    supervisorPositions.value = []
    return
  }
  await loadSupervisorPositions(unitId)
})

watch(supervisorOrgPositionId, async (id: number | null) => {
  if (props.readOnly || supervisorHydrating.value) {
    return
  }
  ubicacionForm.value.immediate_supervisor_staff_id = null
  if (id == null || supervisorOrgUnitId.value == null) {
    supervisorChoices.value = []
    return
  }
  await loadSupervisorChoices(supervisorOrgUnitId.value, id)
})

async function loadAll() {
  loading.value = true
  try {
    if (!props.readOnly) {
      await Promise.all([loadUsersIfAllowed(), fetchDocumentTypeOptions(), loadTrdConfig()])
    } else {
      await fetchDocumentTypeOptions()
    }
    await loadStaffRecord()
    restoreDraftFromStorage()
    applyReturnedUserFromQuery()
    await loadEditCatalogs()
    await hydrateUbicacionFormFromCurrentAssignment()
  } catch {
    toast.error('No se encontró el funcionario')
    router.push('/settings/organizational-structure/staff')
  } finally {
    loading.value = false
  }
}

type DatosRequiredField = 'first_name' | 'first_last_name' | 'email' | 'phone' | 'date_of_birth' | 'user_id' | 'document_pair'
type UbicacionRequiredField = 'org_office_id' | 'org_unit_id' | 'org_position_id' | 'effective_from'

const datosSubmitAttempted = ref(false)
const ubicacionSubmitAttempted = ref(false)

const datosRequiredFieldIds: Record<Exclude<DatosRequiredField, 'document_pair'>, string> = {
  first_name: 'fn_p',
  first_last_name: 'fl_p',
  email: 'em_p',
  phone: 'ph_p',
  date_of_birth: 'dob_p',
  user_id: 'usr_panel',
}

const ubicacionRequiredFieldIds: Record<UbicacionRequiredField, string> = {
  org_office_id: 'of_p',
  org_unit_id: 'un_p',
  org_position_id: 'pos_p',
  effective_from: 'eff_p',
}

function isDatosFieldMissing(field: DatosRequiredField): boolean {
  if (field === 'first_name') {
    return !datosForm.value.first_name.trim()
  }
  if (field === 'first_last_name') {
    return !datosForm.value.first_last_name.trim()
  }
  if (field === 'email') {
    return !isOrgStaffEmailValid(datosForm.value.email)
  }
  if (field === 'phone') {
    return !datosForm.value.phone.trim()
  }
  if (field === 'date_of_birth') {
    return !datosForm.value.date_of_birth.trim()
  }
  if (field === 'user_id') {
    return datosForm.value.user_id == null
  }
  const docNumber = datosForm.value.document_number.trim()
  const docType = datosForm.value.document_type.trim()
  return (docNumber !== '' && docType === '') || (docType !== '' && docNumber === '')
}

function firstMissingDatosField(): DatosRequiredField | null {
  const order: DatosRequiredField[] = ['first_name', 'first_last_name', 'email', 'phone', 'date_of_birth', 'user_id', 'document_pair']
  return order.find(field => isDatosFieldMissing(field)) ?? null
}

function isUbicacionFieldMissing(field: UbicacionRequiredField): boolean {
  if (field === 'effective_from') {
    return !ubicacionForm.value.effective_from.trim()
  }
  return ubicacionForm.value[field] == null
}

function firstMissingUbicacionField(): UbicacionRequiredField | null {
  const order: UbicacionRequiredField[] = ['org_office_id', 'org_unit_id', 'org_position_id', 'effective_from']
  return order.find(field => isUbicacionFieldMissing(field)) ?? null
}

function focusByElementId(id: string): void {
  const root = document.getElementById(id)
  if (!root) {
    return
  }
  if (root instanceof HTMLInputElement || root instanceof HTMLTextAreaElement || root instanceof HTMLSelectElement) {
    root.focus()
    root.scrollIntoView({ behavior: 'smooth', block: 'center' })
    return
  }
  const focusable = root.querySelector('input,button,[tabindex]:not([tabindex="-1"])') as HTMLElement | null
  focusable?.focus()
  root.scrollIntoView({ behavior: 'smooth', block: 'center' })
}

function fieldErrorClass(missing: boolean): string {
  return missing ? 'border-destructive focus-visible:border-destructive focus-visible:ring-destructive/40' : ''
}

function multiselectErrorClass(missing: boolean): string {
  return missing ? 'multiselect-roles multiselect-danger' : 'multiselect-roles'
}

function datosContactEmailErrorClass(): string {
  return fieldErrorClass(datosSubmitAttempted.value && isDatosFieldMissing('email'))
}

function datosContactPhoneErrorClass(): string {
  return fieldErrorClass(datosSubmitAttempted.value && isDatosFieldMissing('phone'))
}

function datosDobErrorClass(): string {
  return fieldErrorClass(datosSubmitAttempted.value && isDatosFieldMissing('date_of_birth'))
}

function datosFieldErrorClass(field: Exclude<DatosRequiredField, 'document_pair' | 'email' | 'phone' | 'date_of_birth'>): string {
  return fieldErrorClass(datosSubmitAttempted.value && isDatosFieldMissing(field))
}

function datosMultiselectErrorClass(field: 'user_id' | 'document_type'): string {
  if (field === 'user_id') {
    return multiselectErrorClass(datosSubmitAttempted.value && isDatosFieldMissing('user_id'))
  }
  return multiselectErrorClass(datosSubmitAttempted.value && isDatosFieldMissing('document_pair') && !datosForm.value.document_type.trim())
}

function documentNumberErrorClass(): string {
  return fieldErrorClass(
    datosSubmitAttempted.value
    && isDatosFieldMissing('document_pair')
    && !datosForm.value.document_number.trim(),
  )
}

function ubicacionMultiselectErrorClass(field: Exclude<UbicacionRequiredField, 'effective_from'>): string {
  return multiselectErrorClass(ubicacionSubmitAttempted.value && isUbicacionFieldMissing(field))
}

function ubicacionEffectiveFromHasError(): boolean {
  return ubicacionSubmitAttempted.value
    && (isUbicacionFieldMissing('effective_from') || ubicacionEffectiveFromIssue() != null)
}

function ubicacionFieldErrorClass(field: 'effective_from'): string {
  if (field === 'effective_from') {
    return fieldErrorClass(
      ubicacionEffectiveFromHasError() || ubicacionEffectiveFromServerError.value != null,
    )
  }

  return fieldErrorClass(ubicacionSubmitAttempted.value && isUbicacionFieldMissing(field))
}

watch(datosForm, () => {
  if (!datosSubmitAttempted.value) {
    return
  }
  if (!firstMissingDatosField()) {
    datosSubmitAttempted.value = false
  }
}, { deep: true })

watch(ubicacionForm, () => {
  ubicacionEffectiveFromServerError.value = null

  if (!ubicacionSubmitAttempted.value) {
    return
  }
  if (!firstMissingUbicacionField() && !ubicacionEffectiveFromIssue()) {
    ubicacionSubmitAttempted.value = false
  }
}, { deep: true })

async function handleSubmitDatos() {
  if (props.readOnly) {
    return
  }

  datosSubmitAttempted.value = true
  const firstMissing = firstMissingDatosField()
  if (firstMissing) {
    const messages: Record<DatosRequiredField, string> = {
      first_name: 'El primer nombre es obligatorio',
      first_last_name: 'El primer apellido es obligatorio',
      email: orgStaffContactEmailErrorMessage(datosForm.value.email),
      phone: orgStaffContactPhoneErrorMessage(),
      date_of_birth: 'La fecha de nacimiento es obligatoria',
      user_id: 'El vínculo con el usuario del sistema es obligatorio',
      document_pair: 'Indique tipo y número de documento',
    }
    toast.error(messages[firstMissing])
    await nextTick()
    if (firstMissing === 'document_pair') {
      focusByElementId(datosForm.value.document_type.trim() ? 'doc_p' : 'doc_type_p')
    } else {
      focusByElementId(datosRequiredFieldIds[firstMissing])
    }
    return
  }

  savingDatos.value = true
  try {
    const turningOff = Boolean(summary.value?.is_active) && datosForm.value.is_active === false
    if (turningOff && !deactivateConfirmed.value) {
      deactivateDialogOpen.value = true
      return
    }
    const reason = deactivationReason.value
    deactivateConfirmed.value = false
    deactivationReason.value = ''
    await $api(`/organizational-structure/org-staff/${props.staffId}`, {
      method: 'PUT',
      body: {
        user_id: datosForm.value.user_id,
        first_name: datosForm.value.first_name.trim(),
        second_name: datosForm.value.second_name.trim() || null,
        first_last_name: datosForm.value.first_last_name.trim(),
        second_last_name: datosForm.value.second_last_name.trim() || null,
        email: datosForm.value.email.trim(),
        phone: datosForm.value.phone.trim(),
        extension: datosForm.value.extension.trim() || null,
        document_type: datosForm.value.document_type.trim() || null,
        document_number: datosForm.value.document_number.trim() || null,
        date_of_birth: datosForm.value.date_of_birth.trim(),
        is_active: datosForm.value.is_active,
        ...(turningOff ? { deactivation_reason: reason.trim() === '' ? null : reason.trim() } : {}),
      },
    })
    toast.success('Datos actualizados')
    router.push('/settings/organizational-structure/staff')
  } catch (e: any) {
    const err = e?.data?.errors
    const first = err
      ? Object.values(err as Record<string, string[]>)[0]?.[0]
      : null
    toast.error(first ?? e?.data?.message ?? e?.data?.errors?.user_id?.[0] ?? 'Error al guardar')
  } finally {
    savingDatos.value = false
  }
}

const minUbicacionEffectiveFrom = computed(() => {
  const from = summary.value?.current_assignment?.effective_from
  if (!from) {
    return undefined
  }

  return dayAfterIsoDateString(from)
})

function ubicacionSamePlacementAsCurrent(): boolean {
  const ca = summary.value?.current_assignment
  if (!ca) {
    return false
  }

  return ubicacionForm.value.org_office_id === ca.org_office?.id
    && ubicacionForm.value.org_unit_id === ca.org_unit?.id
    && ubicacionForm.value.org_position_id === ca.org_position?.id
}

const ubicacionEffectiveFromServerError = ref<string | null>(null)

function ubicacionEffectiveFromIssue(): { message: string, suggestedDate?: string } | null {
  const currentFrom = summary.value?.current_assignment?.effective_from
  const chosen = ubicacionForm.value.effective_from.trim()
  if (!currentFrom || !chosen) {
    return null
  }

  if (ubicacionSamePlacementAsCurrent()) {
    if (chosen < currentFrom) {
      return {
        message: `La vigencia no puede ser anterior al inicio de la asignación vigente (${formatIsoDateForDisplay(currentFrom)}).`,
        suggestedDate: currentFrom,
      }
    }

    return null
  }

  const min = minUbicacionEffectiveFrom.value
  if (min && chosen < min) {
    return {
      message: `La asignación vigente inició el ${formatIsoDateForDisplay(currentFrom)}. Para cambiar agencia, área o cargo use «Vigencia desde» el ${formatIsoDateForDisplay(min)} o posterior.`,
      suggestedDate: min,
    }
  }

  return null
}

const ubicacionEffectiveFromError = computed(() => {
  return ubicacionEffectiveFromServerError.value ?? ubicacionEffectiveFromIssue()?.message ?? null
})

const suggestedUbicacionEffectiveFrom = computed(() => {
  return ubicacionEffectiveFromIssue()?.suggestedDate
    ?? ubicacionEffectiveFromServerErrorSuggestedDate.value
    ?? null
})

const ubicacionEffectiveFromServerErrorSuggestedDate = ref<string | null>(null)

function applySuggestedUbicacionEffectiveFrom(): void {
  const suggested = suggestedUbicacionEffectiveFrom.value
  if (!suggested) {
    return
  }

  ubicacionForm.value.effective_from = suggested
  ubicacionEffectiveFromServerError.value = null
  ubicacionEffectiveFromServerErrorSuggestedDate.value = null
}

function parseSuggestedDateFromAssignmentError(message: string): string | null {
  const match = message.match(/desde el (\d{2}\/\d{2}\/\d{4})/i)
  if (!match?.[1]) {
    return null
  }

  const [day, month, year] = match[1].split('/')
  if (!day || !month || !year) {
    return null
  }

  return `${year}-${month}-${day}`
}

async function submitAssignment() {
  if (props.readOnly) {
    return
  }

  ubicacionSubmitAttempted.value = true
  const firstMissing = firstMissingUbicacionField()
  if (firstMissing) {
    const messages: Record<UbicacionRequiredField, string> = {
      org_office_id: 'La agencia principal es obligatoria',
      org_unit_id: 'El área principal es obligatoria',
      org_position_id: 'El cargo principal es obligatorio',
      effective_from: 'La vigencia desde es obligatoria',
    }
    toast.error(messages[firstMissing])
    await nextTick()
    focusByElementId(ubicacionRequiredFieldIds[firstMissing])
    return
  }

  const effectiveFromIssue = ubicacionEffectiveFromIssue()
  if (effectiveFromIssue) {
    ubicacionEffectiveFromServerError.value = effectiveFromIssue.message
    ubicacionEffectiveFromServerErrorSuggestedDate.value = effectiveFromIssue.suggestedDate ?? null
    toast.error(effectiveFromIssue.message)
    await nextTick()
    focusByElementId(ubicacionRequiredFieldIds.effective_from)
    return
  }

  ubicacionEffectiveFromServerError.value = null
  ubicacionEffectiveFromServerErrorSuggestedDate.value = null

  savingUbicacion.value = true
  try {
    await $api(`/organizational-structure/org-staff/${props.staffId}/assignments`, {
      method: 'POST',
      body: {
        org_office_id: ubicacionForm.value.org_office_id,
        org_unit_id: ubicacionForm.value.org_unit_id,
        org_position_id: ubicacionForm.value.org_position_id,
        immediate_supervisor_staff_id: ubicacionForm.value.immediate_supervisor_staff_id ?? undefined,
        effective_from: ubicacionForm.value.effective_from,
        effective_to: ubicacionForm.value.effective_to.trim() || undefined,
        change_kind: ubicacionForm.value.change_kind,
        notes: ubicacionForm.value.notes.trim() || undefined,
      },
    })
    toast.success('Ubicación principal registrada (historial actualizado)')
    router.push('/settings/organizational-structure/staff')
  } catch (e: any) {
    const message = e?.data?.message || 'No se pudo guardar la asignación'
    ubicacionEffectiveFromServerError.value = message
    ubicacionEffectiveFromServerErrorSuggestedDate.value = parseSuggestedDateFromAssignmentError(message)
    toast.error(message)
    await nextTick()
    focusByElementId(ubicacionRequiredFieldIds.effective_from)
  } finally {
    savingUbicacion.value = false
  }
}

function assignmentVigenciaLabel(iso: string | null | undefined): string {
  if (iso == null || iso === '') {
    return '—'
  }

  return String(iso).slice(0, 10)
}

function supervisorDisplayName(): string {
  const sup = summary.value?.current_assignment?.immediate_supervisor_staff
  if (!sup) {
    return '—'
  }
  return [sup.first_name, sup.first_last_name].filter(Boolean).join(' ')
}

watch(
  () => props.staffId,
  (id) => {
    if (!Number.isFinite(id) || id <= 0) {
      return
    }
    loadAll()
  },
  { immediate: true },
)
</script>

<template>
  <div class="w-full flex flex-col gap-4">
    <p v-if="summary" class="text-muted-foreground leading-relaxed">
      <span class="font-medium text-foreground">{{ staffLabel(summary) }}</span>
    </p>

    <div v-if="loading" class="flex justify-center py-12">
      <Icon name="i-lucide-loader-2" class="h-8 w-8 animate-spin text-muted-foreground" />
    </div>

    <Tabs v-else v-model="activeTab" class="w-full gap-4">
      <TabsList class="grid w-full max-w-md grid-cols-2">
        <TabsTrigger value="datos">
          Datos
        </TabsTrigger>
        <TabsTrigger value="ubicacion">
          Ubicación
        </TabsTrigger>
      </TabsList>

      <TabsContent value="datos" class="mt-4">
        <form @submit.prevent="handleSubmitDatos">
          <div class="grid gap-6">
            <Card>
              <CardHeader class="gap-2">
                <CardTitle class="leading-snug">Información personal y contacto</CardTitle>
                <CardDescription v-if="!readOnly" class="leading-relaxed">
                  Mantenga coherentes nombre y datos de contacto con los registros institucionales.
                </CardDescription>
              </CardHeader>
              <CardContent class="space-y-8">
                <section class="space-y-4">
                  <p class="text-sm font-medium text-foreground">
                    Identificación
                  </p>
                  <div class="grid grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-3 md:gap-x-6 md:gap-y-5">
                    <div class="staff-field-doc-type space-y-2 min-w-0">
                      <Label for="doc_type_p" class="leading-snug">Tipo de documento</Label>
                      <p v-if="readOnly" class="text-sm leading-relaxed">
                        {{ documentTypeLabel(datosForm.document_type) }}
                      </p>
                      <Multiselect
                        v-else
                        id="doc_type_p"
                        v-model="datosForm.document_type"
                        mode="single"
                        :object="false"
                        :options="documentTypeOptions"
                        value-prop="value"
                        label="label"
                        :searchable="true"
                        :can-clear="false"
                        placeholder="Seleccione…"
                        no-options-text="Sin opciones"
                        no-results-text="Sin coincidencias"
                        :class="datosMultiselectErrorClass('document_type')"
                      />
                    </div>
                    <div class="staff-field-doc space-y-2 min-w-0">
                      <Label for="doc_p" class="leading-snug">Número de documento</Label>
                      <Input
                        id="doc_p"
                        v-model="datosForm.document_number"
                        inputmode="numeric"
                        :readonly="readOnly"
                        :class="documentNumberErrorClass()"
                      />
                    </div>
                    <div class="staff-field-doc space-y-2 min-w-0">
                      <Label for="dob_p" class="leading-snug">Fecha de nacimiento <span v-if="!readOnly">*</span></Label>
                      <Input
                        id="dob_p"
                        v-model="datosForm.date_of_birth"
                        type="date"
                        :readonly="readOnly"
                        :required="!readOnly"
                        :class="datosDobErrorClass()"
                      />
                    </div>
                  </div>
                </section>

                <Separator v-if="!readOnly || datosForm.document_number" />

                <section class="space-y-4">
                  <p class="text-sm font-medium text-foreground">
                    Nombres y apellidos
                  </p>
                  <div class="grid grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-4 md:gap-x-6 md:gap-y-5">
                    <div class="staff-field space-y-2 min-w-0">
                      <Label for="fn_p" class="leading-snug">Primer nombre <span v-if="!readOnly">*</span></Label>
                      <Input
                        id="fn_p"
                        v-model="datosForm.first_name"
                        proper-name
                        :readonly="readOnly"
                        :required="!readOnly"
                        :class="datosFieldErrorClass('first_name')"
                      />
                    </div>
                    <div class="staff-field space-y-2 min-w-0">
                      <Label for="sn_p" class="leading-snug">Segundo nombre</Label>
                      <Input id="sn_p" v-model="datosForm.second_name" proper-name :readonly="readOnly" />
                    </div>
                    <div class="staff-field space-y-2 min-w-0">
                      <Label for="fl_p" class="leading-snug">Primer apellido <span v-if="!readOnly">*</span></Label>
                      <Input
                        id="fl_p"
                        v-model="datosForm.first_last_name"
                        proper-name
                        :readonly="readOnly"
                        :required="!readOnly"
                        :class="datosFieldErrorClass('first_last_name')"
                      />
                    </div>
                    <div class="staff-field space-y-2 min-w-0">
                      <Label for="sl_p" class="leading-snug">Segundo apellido</Label>
                      <Input id="sl_p" v-model="datosForm.second_last_name" proper-name :readonly="readOnly" />
                    </div>
                  </div>
                </section>

                <Separator />

                <section class="space-y-4">
                  <p class="text-sm font-medium text-foreground">
                    Contacto
                  </p>
                  <div class="grid grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-3 md:gap-x-6 md:gap-y-5">
                    <div class="staff-field-email space-y-2 min-w-0">
                      <Label for="em_p" class="leading-snug">Correo <span v-if="!readOnly">*</span></Label>
                      <Input
                        id="em_p"
                        v-model="datosForm.email"
                        type="email"
                        autocomplete="email"
                        :readonly="readOnly"
                        :class="datosContactEmailErrorClass()"
                      />
                      <p
                        v-if="!readOnly && datosSubmitAttempted && isDatosFieldMissing('email')"
                        class="text-sm text-destructive"
                      >
                        {{ orgStaffContactEmailErrorMessage(datosForm.email) }}
                      </p>
                    </div>
                    <div class="staff-field-phone space-y-2 min-w-0">
                      <Label for="ph_p" class="leading-snug">Teléfono <span v-if="!readOnly">*</span></Label>
                      <Input
                        id="ph_p"
                        v-model="datosForm.phone"
                        type="tel"
                        autocomplete="tel"
                        :readonly="readOnly"
                        :class="datosContactPhoneErrorClass()"
                      />
                      <p
                        v-if="!readOnly && datosSubmitAttempted && isDatosFieldMissing('phone')"
                        class="text-sm text-destructive"
                      >
                        {{ orgStaffContactPhoneErrorMessage() }}
                      </p>
                    </div>
                    <div class="staff-field-extension space-y-2 min-w-0 sm:max-w-[10rem]">
                      <Label for="ex_p" class="leading-snug">Extensión</Label>
                      <Input id="ex_p" v-model="datosForm.extension" :readonly="readOnly" />
                    </div>
                  </div>
                </section>

                <template v-if="hasPermission('usuarios_ver') && !readOnly">
                  <Separator />
                  <section class="space-y-4">
                    <div class="space-y-1">
                      <p class="text-sm font-medium text-foreground">
                        Vínculo con usuario del sistema *
                      </p>
                      <p class="text-sm text-muted-foreground leading-relaxed">
                        Obligatorio: asocie una cuenta existente sin funcionario vinculado o cree una nueva.
                      </p>
                    </div>
                    <div class="space-y-2">
                      <Label for="usr_panel" class="leading-snug">Usuario *</Label>
                      <div class="flex flex-col gap-3 lg:grid lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end lg:gap-3">
                        <div class="staff-field-user min-w-0">
                          <Multiselect
                            id="usr_panel"
                            v-model="datosForm.user_id"
                            mode="single"
                            :object="false"
                            :options="userSelectOptions"
                            value-prop="value"
                            label="label"
                            :searchable="true"
                            :can-clear="false"
                            placeholder="Seleccione usuario…"
                            no-options-text="No hay usuarios sin funcionario vinculado"
                            no-results-text="Sin coincidencias"
                            :class="datosMultiselectErrorClass('user_id')"
                          />
                        </div>
                        <PermissionGate permission="usuarios_crear">
                          <Button
                            type="button"
                            variant="outline"
                            class="shrink-0"
                            @click="saveDraftAndGoCreateUser"
                          >
                            <Icon name="i-lucide-plus" class="mr-2 h-4 w-4" />
                            Crear usuario
                          </Button>
                        </PermissionGate>
                      </div>
                      <p
                        v-if="datosSubmitAttempted && isDatosFieldMissing('user_id')"
                        class="text-sm text-destructive"
                      >
                        Seleccione o cree un usuario del sistema.
                      </p>
                    </div>
                  </section>
                </template>

                <template v-else-if="readOnly">
                  <Separator />
                  <section class="space-y-4">
                    <p class="text-sm font-medium text-foreground">
                      Usuario del sistema
                    </p>
                    <p v-if="summary?.user?.email" class="text-sm leading-relaxed text-foreground">
                      {{ summary.user.email }}
                    </p>
                    <p v-else class="text-sm text-muted-foreground leading-relaxed">
                      Sin vínculo con cuenta de usuario.
                    </p>
                  </section>
                </template>

                <p
                  v-else-if="!readOnly"
                  class="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground leading-relaxed"
                >
                  No tiene permiso para listar usuarios; el vínculo con usuario del sistema es obligatorio para guardar.
                </p>
              </CardContent>
            </Card>

            <Card v-if="!hasTrdFile">
              <CardHeader class="gap-2">
                <CardTitle class="leading-snug">Archivo en TRD</CardTitle>
                <CardDescription v-if="!readOnly" class="leading-relaxed">
                  {{ trdConfigReady
                    ? 'Al guardar se crea sola la carpeta del funcionario con la TRD y las subseries configuradas en Funcionarios.'
                    : 'No hay configuración de archivo. Guárdela en Funcionarios para que la carpeta se cree al guardar.' }}
                </CardDescription>
              </CardHeader>
            </Card>

            <Card>
              <CardHeader class="gap-2">
                <CardTitle class="leading-snug">Estado del registro</CardTitle>
                <CardDescription v-if="!readOnly" class="leading-relaxed">
                  Al inactivar se pide confirmación. El motivo es opcional y queda guardado. El cargo, el área y la agencia se conservan.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <OrgStructureActiveMultiselect
                  :model-value="datosForm.is_active"
                  gender="masculine"
                  input-id="staff_panel_active_ms"
                  :show-label="false"
                  :disabled="readOnly"
                  @update:model-value="onStaffActiveChange"
                />
                <p
                  v-if="!datosForm.is_active && summary?.deactivation_reason"
                  class="mt-3 text-sm leading-relaxed text-muted-foreground"
                >
                  Motivo registrado: {{ summary.deactivation_reason }}
                </p>
              </CardContent>
            </Card>

            <div v-if="!readOnly" class="flex justify-end gap-4">
              <Button type="button" variant="outline" @click="router.back()">
                Cancelar
              </Button>
              <Button type="submit" :disabled="savingDatos">
                <Icon v-if="savingDatos" name="i-lucide-loader-2" class="mr-2 h-4 w-4 animate-spin" />
                {{ savingDatos ? 'Guardando...' : 'Guardar datos' }}
              </Button>
            </div>
          </div>
        </form>
      </TabsContent>

      <TabsContent value="ubicacion" class="mt-4">
        <div class="grid gap-6">
          <Card v-if="summary?.current_assignment" class="border-dashed">
            <CardHeader class="gap-2">
              <CardTitle class="leading-snug">
                Asignación vigente
              </CardTitle>
              <CardDescription class="leading-relaxed">
                <template v-if="!readOnly">
                  Al registrar una nueva ubicación se cierra la anterior en el histórico.
                </template>
                <template v-else>
                  Ubicación organizacional actual del funcionario.
                </template>
              </CardDescription>
            </CardHeader>
            <CardContent class="space-y-3 text-sm text-muted-foreground leading-relaxed pb-6">
              <p>
                {{ summary.current_assignment.org_office?.name ?? '—' }}
                → {{ summary.current_assignment.org_unit?.name ?? '—' }}
                → {{ summary.current_assignment.org_position?.name ?? '—' }}
              </p>
              <p>
                <span class="font-medium text-foreground">Vigencia de la asignación:</span>
                desde {{ assignmentVigenciaLabel(summary.current_assignment.effective_from) }}
                <template v-if="summary.current_assignment.effective_to">
                  · hasta {{ assignmentVigenciaLabel(summary.current_assignment.effective_to) }}
                </template>
                <template v-else>
                  · en curso
                </template>
              </p>
              <p v-if="readOnly">
                <span class="font-medium text-foreground">Jefe inmediato:</span>
                {{ supervisorDisplayName() }}
              </p>
            </CardContent>
          </Card>

          <Card v-else-if="readOnly" class="border-dashed">
            <CardContent class="py-8 text-center text-muted-foreground leading-relaxed">
              Sin asignación vigente registrada.
            </CardContent>
          </Card>

          <Card
            v-if="(summary?.active_temporary_charges?.length ?? 0) > 0"
            class="border-primary/30 bg-primary/5"
          >
            <CardHeader class="gap-2">
              <CardTitle class="leading-snug">
                Backup vigente
              </CardTitle>
              <CardDescription class="leading-relaxed">
                Encargos temporales activos: cargo del titular, roles adicionales y acceso a los mismos grupos/comités durante la vigencia.
              </CardDescription>
            </CardHeader>
            <CardContent class="space-y-4 pb-6">
              <div
                v-for="charge in summary?.active_temporary_charges ?? []"
                :key="charge.id"
                class="rounded-lg border bg-background p-4 space-y-2 text-sm leading-relaxed"
              >
                <p class="font-medium text-foreground">
                  {{ charge.org_office?.name ?? '—' }}
                  → {{ charge.org_unit?.name ?? '—' }}
                  → {{ charge.org_position?.name ?? '—' }}
                </p>
                <p class="text-muted-foreground">
                  <span class="font-medium text-foreground">Titular:</span>
                  {{ staffPersonName(charge.org_delegation?.assignor_staff) }}
                  <template v-if="charge.org_delegation?.assignor_org_position">
                    · {{ charge.org_delegation.assignor_org_position.code
                      ? `${charge.org_delegation.assignor_org_position.code} — `
                      : '' }}{{ charge.org_delegation.assignor_org_position.name }}
                  </template>
                </p>
                <p class="text-muted-foreground">
                  <span class="font-medium text-foreground">Vigencia del Backup:</span>
                  desde {{ assignmentVigenciaLabel(charge.org_delegation?.starts_on ?? charge.effective_from) }}
                  · hasta {{ assignmentVigenciaLabel(charge.org_delegation?.ends_on ?? charge.effective_to) }}
                </p>
                <p
                  v-if="charge.org_delegation?.reason?.trim()"
                  class="text-muted-foreground"
                >
                  <span class="font-medium text-foreground">Motivo:</span>
                  {{ charge.org_delegation.reason }}
                </p>
                <div class="rounded-md border border-dashed bg-muted/30 p-3 space-y-2">
                  <p class="text-sm text-muted-foreground">
                    <span class="font-medium text-foreground">Roles adicionales (mismo rol del titular):</span>
                    <template v-if="backupGrantedRoleNames(charge).length > 0">
                      {{ backupGrantedRoleNames(charge).join(', ') }}
                    </template>
                    <template v-else>
                      Sin roles adicionales otorgados (el titular no tiene roles distintos a los del Backup, o aún no hay usuario vinculado).
                    </template>
                  </p>
                  <p class="text-sm text-muted-foreground">
                    <span class="font-medium text-foreground">Grupos y comités ingresados:</span>
                    <template v-if="backupGrantedGroupLabels(charge).length > 0">
                      {{ backupGrantedGroupLabels(charge).join('; ') }}
                    </template>
                    <template v-else>
                      El titular no pertenece a grupos ni comités, o no hay ingresos adicionales por este Backup.
                    </template>
                  </p>
                </div>
                <div
                  v-if="charge.org_delegation_id"
                  class="pt-1"
                >
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    class="h-8"
                    @click="router.push(`/settings/organizational-structure/delegations/${charge.org_delegation_id}/edit`)"
                  >
                    Ver Backup
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          <template v-if="!readOnly">
            <div v-if="loadingCatalogs" class="flex justify-center py-12">
              <Icon name="i-lucide-loader-2" class="h-8 w-8 animate-spin text-muted-foreground" />
            </div>

            <form v-else @submit.prevent="submitAssignment">
              <div class="grid gap-6">
                <Card>
                  <CardHeader class="gap-2">
                    <CardTitle class="leading-snug">Nueva asignación</CardTitle>
                    <CardDescription class="leading-relaxed">
                      Si hay asignación vigente, los campos se cargan con esos valores para que pueda revisarlos o ajustarlos; indique la fecha desde la cual aplica el nuevo movimiento y guarde.
                    </CardDescription>
                  </CardHeader>
                  <CardContent class="space-y-8">
                    <div class="space-y-4">
                      <p class="text-sm font-medium text-foreground leading-snug">
                        Ubicación organizacional
                      </p>
                      <div class="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3 md:gap-x-6 md:gap-y-5">
                        <div class="space-y-3">
                          <Label for="of_p" class="leading-snug">Agencia principal *</Label>
                          <Multiselect
                            id="of_p"
                            v-model="ubicacionForm.org_office_id"
                            mode="single"
                            :object="false"
                            :options="officeSelectOptions"
                            value-prop="value"
                            label="label"
                            :searchable="true"
                            :can-clear="false"
                            placeholder="Seleccione…"
                            no-options-text="No hay agencias configuradas"
                            no-results-text="Sin coincidencias"
                            :class="ubicacionMultiselectErrorClass('org_office_id')"
                          />
                        </div>

                        <div class="space-y-3">
                          <Label for="un_p" class="leading-snug">Área principal *</Label>
                          <Multiselect
                            id="un_p"
                            v-model="ubicacionForm.org_unit_id"
                            mode="single"
                            :object="false"
                            :options="unitSelectOptions"
                            value-prop="value"
                            label="label"
                            :searchable="true"
                            :can-clear="false"
                            :disabled="ubicacionHydrating || !ubicacionForm.org_office_id"
                            placeholder="Seleccione área…"
                            no-options-text="No hay áreas en esta agencia"
                            no-results-text="Sin coincidencias"
                            :class="ubicacionMultiselectErrorClass('org_unit_id')"
                          />
                        </div>

                        <div class="space-y-3 md:col-span-2 xl:col-span-1">
                          <Label for="pos_p" class="leading-snug">Cargo principal *</Label>
                          <Multiselect
                            id="pos_p"
                            :key="`pos-${ubicacionForm.org_unit_id ?? 'none'}`"
                            v-model="ubicacionForm.org_position_id"
                            mode="single"
                            :object="false"
                            :options="positionSelectOptions"
                            value-prop="value"
                            label="label"
                            :searchable="true"
                            :can-clear="false"
                            :disabled="ubicacionHydrating || !ubicacionForm.org_unit_id"
                            placeholder="Seleccione cargo…"
                            no-options-text="No hay cargos en esta área"
                            no-results-text="Sin coincidencias"
                            :class="ubicacionMultiselectErrorClass('org_position_id')"
                          />
                          <p
                            v-if="showEmptyPositionsHint"
                            class="text-xs text-muted-foreground leading-relaxed"
                          >
                            Esta área aún no tiene cargos creados. Debe crearlos en
                            <NuxtLink
                              v-if="selectedUnitPositionsHref"
                              :to="selectedUnitPositionsHref"
                              class="font-medium text-primary underline underline-offset-2 hover:no-underline"
                            >
                              Cargos del área
                            </NuxtLink>
                            antes de asignar al funcionario. Si el cargo está en un subárea, seleccione esa área.
                          </p>
                        </div>
                      </div>
                    </div>

                    <div class="space-y-4 rounded-lg border p-4 md:p-5">
                      <div class="space-y-1">
                        <Label for="sup_p" class="leading-snug">Jefe inmediato (opcional)</Label>
                        <p class="text-xs text-muted-foreground leading-relaxed">
                          Seleccione primero el área y el cargo del jefe; luego el funcionario.
                        </p>
                      </div>
                      <div class="grid grid-cols-1 gap-4 md:grid-cols-3 md:gap-x-6">
                        <div class="space-y-2">
                          <Label class="text-xs text-muted-foreground">Área del jefe</Label>
                          <Multiselect
                            v-model="supervisorOrgUnitId"
                            mode="single"
                            :object="false"
                            :options="supervisorUnitSelectOptions"
                            value-prop="value"
                            label="label"
                            :searchable="true"
                            :can-clear="true"
                            placeholder="Sin jefe inmediato…"
                            no-options-text="No hay áreas disponibles"
                            no-results-text="Sin coincidencias"
                            class="multiselect-roles"
                          />
                        </div>

                        <div class="space-y-2">
                          <Label class="text-xs text-muted-foreground">Cargo del jefe</Label>
                          <Multiselect
                            :key="`sup-pos-${supervisorOrgUnitId ?? 'none'}`"
                            v-model="supervisorOrgPositionId"
                            mode="single"
                            :object="false"
                            :options="supervisorPositionSelectOptions"
                            value-prop="value"
                            label="label"
                            :searchable="true"
                            :can-clear="true"
                            :disabled="!supervisorOrgUnitId"
                            placeholder="Seleccione cargo…"
                            no-options-text="No hay cargos en esta área"
                            no-results-text="Sin coincidencias"
                            class="multiselect-roles"
                          />
                        </div>

                        <div class="space-y-2">
                          <Label class="text-xs text-muted-foreground">Funcionario</Label>
                          <Multiselect
                            id="sup_p"
                            v-model="ubicacionForm.immediate_supervisor_staff_id"
                            mode="single"
                            :object="false"
                            :options="supervisorStaffSelectOptions"
                            value-prop="value"
                            label="label"
                            :searchable="true"
                            :can-clear="true"
                            :disabled="!supervisorOrgPositionId"
                            placeholder="Seleccione funcionario…"
                            no-options-text="No hay funcionarios en este cargo"
                            no-results-text="Sin coincidencias"
                            class="multiselect-roles"
                          />
                        </div>
                      </div>
                    </div>

                    <div class="space-y-4">
                      <p class="text-sm font-medium text-foreground leading-snug">
                        Vigencia y detalle del movimiento
                      </p>
                      <div class="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3 md:gap-x-6 md:gap-y-5">
                        <div class="space-y-3">
                          <Label for="eff_p" class="leading-snug">Vigencia desde *</Label>
                          <Input
                            id="eff_p"
                            v-model="ubicacionForm.effective_from"
                            type="date"
                            required
                            :min="ubicacionSamePlacementAsCurrent() ? summary?.current_assignment?.effective_from ?? undefined : minUbicacionEffectiveFrom"
                            :class="ubicacionFieldErrorClass('effective_from')"
                          />
                          <p
                            v-if="ubicacionEffectiveFromError"
                            class="text-xs text-destructive leading-relaxed space-y-1"
                          >
                            <span>{{ ubicacionEffectiveFromError }}</span>
                            <button
                              v-if="suggestedUbicacionEffectiveFrom"
                              type="button"
                              class="block font-medium underline underline-offset-2 hover:no-underline"
                              @click="applySuggestedUbicacionEffectiveFrom"
                            >
                              Usar {{ formatIsoDateForDisplay(suggestedUbicacionEffectiveFrom) }}
                            </button>
                          </p>
                          <p
                            v-else-if="summary?.current_assignment?.effective_from"
                            class="text-xs text-muted-foreground leading-relaxed"
                          >
                            <template v-if="ubicacionSamePlacementAsCurrent()">
                              Misma ubicación: puede mantener la fecha vigente ({{ formatIsoDateForDisplay(summary.current_assignment.effective_from) }}) para actualizar jefe o notas.
                            </template>
                            <template v-else>
                              Cambió agencia, área o cargo: indique «Vigencia desde» el {{ formatIsoDateForDisplay(minUbicacionEffectiveFrom) }} o posterior para cerrar la asignación anterior.
                            </template>
                          </p>
                        </div>
                        <div class="space-y-3">
                          <Label for="eff_to_p" class="leading-snug">Vigente hasta (opcional)</Label>
                          <Input id="eff_to_p" v-model="ubicacionForm.effective_to" type="date" />
                          <p class="text-xs text-muted-foreground leading-relaxed">
                            Vacío = tramo abierto hasta un nuevo movimiento.
                          </p>
                        </div>
                        <div class="space-y-3 md:col-span-2 xl:col-span-1">
                          <Label for="ck_p" class="leading-snug">Tipo de movimiento</Label>
                          <Multiselect
                            id="ck_p"
                            v-model="ubicacionForm.change_kind"
                            mode="single"
                            :object="false"
                            :options="changeKindSelectOptions"
                            value-prop="value"
                            label="label"
                            :searchable="true"
                            :can-clear="false"
                            placeholder="Seleccione…"
                            no-options-text="Sin opciones"
                            no-results-text="Sin coincidencias"
                            class="multiselect-roles"
                          />
                        </div>

                        <div class="space-y-3 md:col-span-2 xl:col-span-3">
                          <Label for="nts_p" class="leading-snug">Notas</Label>
                          <Textarea id="nts_p" v-model="ubicacionForm.notes" rows="3" placeholder="Opcional…" class="resize-y min-h-[4.5rem]" />
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                <div class="flex justify-end gap-4">
                  <Button type="button" variant="outline" @click="router.back()">
                    Cancelar
                  </Button>
                  <Button type="submit" :disabled="savingUbicacion">
                    <Icon v-if="savingUbicacion" name="i-lucide-loader-2" class="mr-2 h-4 w-4 animate-spin" />
                    {{ savingUbicacion ? 'Guardando...' : 'Guardar ubicación' }}
                  </Button>
                </div>
              </div>
            </form>
          </template>
        </div>
      </TabsContent>
    </Tabs>
    <ConfirmWithReasonDialog
      v-if="!readOnly"
      v-model:open="deactivateDialogOpen"
      title="Desactivar funcionario"
      description="¿Está seguro de desactivar este funcionario? Su cargo, área y agencia se conservan."
      reason-label="Motivo"
      reason-placeholder="Puede indicar por qué se desactiva"
      confirm-text="Desactivar"
      cancel-text="Cancelar"
      :min-length="0"
      :loading="savingDatos"
      @confirm="confirmStaffDeactivation"
    />
  </div>
</template>

<style src="@vueform/multiselect/themes/default.css"></style>
<style scoped>
.staff-field,
.staff-field-email,
.staff-field-phone,
.staff-field-extension,
.staff-field-doc-type,
.staff-field-doc,
.staff-field-user {
  width: 100%;
  min-width: 0;
}

.multiselect-roles {
  --ms-font-size: 0.875rem;
  --ms-line-height: 1.25rem;
  --ms-radius: 0.375rem;
  --ms-border-color: var(--border);
  --ms-bg: var(--background);
  --ms-py: 0.5rem;
  --ms-dropdown-radius: 0.375rem;
  min-height: 2.25rem;
  width: 100%;
  min-width: 0;
}

.multiselect-roles.multiselect-danger {
  --ms-border-color: var(--destructive);
  --ms-border-color-active: var(--destructive);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--destructive) 25%, transparent);
}
</style>
