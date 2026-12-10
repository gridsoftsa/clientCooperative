import type {
  TalentPartyDetail,
  TalentPartyKind,
  TalentPartySettings,
  TalentPartySummary,
  TalentTrdOption,
  TalentTrdSeries,
} from '~/types/talent-party'

export interface TalentFolderSyncStats {
  created_folders: number
  pending_folders: number
  realign_pending: number
  next_party_id: number
  next_applicant_id: number
}

export function useTalentPartyApi() {
  const { $api } = useNuxtApp()
  const api = $api as <T>(url: string, options?: Record<string, unknown>) => Promise<T>

  function list(kind: TalentPartyKind, search = '', orgUnitId: number | null = null) {
    return api<{
      data: TalentPartySummary[]
      meta?: { areas?: Array<{ id: number, name: string, code: string }> }
    }>('/talent-parties', {
      query: {
        kind,
        search: search.trim() || undefined,
        org_unit_id: orgUnitId ?? undefined,
      },
    })
  }

  function show(id: number) {
    return api<{ data: TalentPartyDetail }>(`/talent-parties/${id}`)
  }

  function settings() {
    return api<{ data: TalentPartySettings }>('/talent-parties/settings')
  }

  function updateSettings(body: {
    kind: TalentPartyKind
    trd_table_id: number | null
    doc_subseries_ids: number[]
    disabled_doc_document_type_ids?: number[]
  }) {
    return api<{ data: TalentPartySettings, message: string, sync?: TalentFolderSyncStats }>('/talent-parties/settings', {
      method: 'PUT',
      body,
    })
  }

  function syncFolders(kind: TalentPartyKind, cursor?: { afterApplicantId?: number, afterPartyId?: number }) {
    return api<{ data: TalentPartySettings, message: string, sync?: TalentFolderSyncStats }>('/talent-parties/settings/sync', {
      method: 'POST',
      body: {
        kind,
        after_applicant_id: cursor?.afterApplicantId ?? 0,
        after_party_id: cursor?.afterPartyId ?? 0,
      },
    })
  }

  function trdOptions() {
    return api<{ data: TalentTrdOption[] }>('/talent-parties/trd-options')
  }

  function trdSubseries(trdTableId: number) {
    return api<{ data: TalentTrdSeries[] }>(`/talent-parties/trd-options/${trdTableId}/subseries`)
  }

  function update(id: number, body: {
    display_name: string
    identifier?: string
    document_type?: string
    email?: string
    phone?: string
    address?: string
    postal_code?: string
    is_active?: boolean
    deactivation_reason?: string | null
    create_trd_file?: boolean
  }) {
    return api<{ data: TalentPartyDetail, message: string }>(`/talent-parties/${id}`, {
      method: 'PUT',
      body,
    })
  }

  function deactivate(id: number, deactivationReason?: string | null) {
    return api<{ data: TalentPartySummary, message: string }>(`/talent-parties/${id}/deactivate`, {
      method: 'PATCH',
      body: {
        deactivation_reason: deactivationReason ?? null,
      },
    })
  }

  function create(body: {
    kind: TalentPartyKind
    display_name: string
    identifier?: string
    document_type?: string
    email?: string
    phone?: string
    address?: string
    postal_code?: string
    is_active?: boolean
    create_trd_file?: boolean
  }) {
    return api<{ data: TalentPartyDetail, message: string }>('/talent-parties', {
      method: 'POST',
      body,
    })
  }

  function uploadDocument(id: number, body: FormData) {
    return api<{ data: TalentPartyDetail, message: string }>(`/talent-parties/${id}/documents`, {
      method: 'POST',
      body,
    })
  }

  return {
    list,
    show,
    settings,
    updateSettings,
    syncFolders,
    trdOptions,
    trdSubseries,
    create,
    update,
    deactivate,
    uploadDocument,
  }
}
