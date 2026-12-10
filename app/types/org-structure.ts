/** Tipos API: estructura organizacional. */

export type OrgOfficeType = 'main' | 'branch' | 'headquarters'

export interface OrgOffice {
  id: number
  sucursal_id?: number | null
  name: string
  code: string
  office_type: OrgOfficeType
  city?: string | null
  address?: string | null
  phone?: string | null
  state?: string | null
  responsible_staff_id?: number | null
  valid_from?: string | null
  valid_to?: string | null
  is_active: boolean
  deactivation_reason?: string | null
  created_at: string
  updated_at: string
  responsible_staff?: { id: number; first_name: string; first_last_name: string } | null
}

export interface OrgInstitutionalProcess {
  id: number
  code: string
  label: string
  sort_order: number
}

export interface OrgStructureValidation {
  ok: boolean
  critical: Array<{ code: string; message: string }>
  warnings: Array<{ code: string; message: string }>
}

export interface OrgStaffListItem {
  id: number
  first_name: string
  second_name?: string | null
  first_last_name: string
  second_last_name?: string | null
  full_name?: string
  email?: string | null
  phone?: string | null
  extension?: string | null
  document_type?: string | null
  document_number?: string | null
  date_of_birth?: string | null
  user_id?: number | null
  suggested_org_office_id?: number | null
  is_active: boolean
  deactivation_reason?: string | null
  trd_file?: {
    talent_party_id: number
    org_unit_id: number
    archival_file_id: number | null
  } | null
  created_at?: string
  updated_at?: string
  user?: { id: number; name: string; email: string; sucursal_id?: number | null } | null
  current_assignment?: {
    effective_from?: string | null
    effective_to?: string | null
    change_kind?: string | null
    org_office?: { id: number; name: string; code: string } | null
    org_unit?: { id: number; name: string; code: string } | null
    org_position?: { id: number; name: string; code: string } | null
    immediate_supervisor_staff?: { id: number; first_name: string; first_last_name: string } | null
  } | null
  active_temporary_charges?: Array<{
    id: number
    effective_from?: string | null
    effective_to?: string | null
    change_kind?: string | null
    notes?: string | null
    org_delegation_id?: number | null
    org_office?: { id: number; name: string; code: string } | null
    org_unit?: { id: number; name: string; code: string } | null
    org_position?: { id: number; name: string; code: string } | null
    acting_access?: {
      role_names?: string[]
      group_labels?: string[]
    }
    org_delegation?: {
      id: number
      starts_on?: string | null
      ends_on?: string | null
      reason?: string | null
      is_active?: boolean
      org_unit?: { id: number; name: string; code: string } | null
      assignor_org_position?: { id: number; name: string; code: string } | null
      assignor_staff?: {
        id: number
        first_name?: string | null
        second_name?: string | null
        first_last_name?: string | null
        second_last_name?: string | null
      } | null
      access_grants?: Array<{
        id: number
        grant_type: string
        role_id?: number | null
        role_name?: string | null
        org_work_group_member?: {
          id: number
          work_group?: { id: number; name: string; code: string; group_kind?: string | null } | null
        } | null
        org_work_group_role_assignment?: {
          id: number
          office_role?: string | null
          work_group?: { id: number; name: string; code: string; group_kind?: string | null } | null
        } | null
      }>
    } | null
  }>
}

export interface OrgDelegationDetail {
  id: number
  receipt_number?: string | null
  receipt_token?: string | null
  starts_on: string
  ends_on: string
  reason?: string | null
  deactivation_reason?: string | null
  is_active: boolean
  assignor_staff?: {
    first_name?: string | null
    second_name?: string | null
    first_last_name?: string | null
    second_last_name?: string | null
    document_type?: string | null
    document_number?: string | null
    email?: string | null
  } | null
  delegate_staff?: {
    first_name?: string | null
    second_name?: string | null
    first_last_name?: string | null
    second_last_name?: string | null
    document_type?: string | null
    document_number?: string | null
    email?: string | null
  } | null
  org_unit?: { id: number; name: string; code: string } | null
  assignor_org_position?: { id: number; name: string; code: string } | null
  delegate_org_position?: { id: number; name: string; code: string } | null
}
