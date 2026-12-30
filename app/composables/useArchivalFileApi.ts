import type {
  ArchivalFile,
  ArchivalFileAlert,
  ArchivalFileAlertCatalog,
  ArchivalFileAlertSettingsPayload,
  ArchivalFileClosureReadiness,
  ArchivalFileMetadataOcrResult,
  ArchivalFileMetadataSuggestion,
  ArchivalFileRequiredDocumentsEvaluation,
  ArchivalFileTreeNode,
  ArchivalCreditLinkSettings,
  ArchivalFileType,
  ArchivalMasterDocumentSearchResult,
  ArchivalPhaseTarget,
} from '~/types/archival-file'

export function useArchivalFileApi() {
  const { $api } = useNuxtApp()
  const api = $api as <T>(url: string, options?: Record<string, unknown>) => Promise<T>

  async function fetchFiles(query: Record<string, string | number> = {}) {
    const res = await api<{
      data: ArchivalFile[]
      current_page?: number
      last_page?: number
      per_page?: number
      total?: number
      meta?: { current_page: number, last_page: number, per_page: number, total: number }
    }>('/archival-files', { query })

    const meta = res.meta ?? {
      current_page: res.current_page ?? 1,
      last_page: res.last_page ?? 1,
      per_page: res.per_page ?? 15,
      total: res.total ?? res.data.length,
    }

    return { data: res.data, meta }
  }

  async function fetchFile(id: number) {
    const res = await api<{ data: ArchivalFile }>(`/archival-files/${id}`)

    return res.data
  }

  async function createFile(payload: Record<string, unknown>) {
    const res = await api<{ data: ArchivalFile, message: string }>('/archival-files', {
      method: 'POST',
      body: payload,
    })

    return res
  }

  async function fetchTree(id: number) {
    const res = await api<{ data: ArchivalFileTreeNode }>(`/archival-files/${id}/tree`)

    return res.data
  }

  async function fetchRequiredDocuments(id: number) {
    const res = await api<{ data: ArchivalFileRequiredDocumentsEvaluation }>(`/archival-files/${id}/required-documents`)

    return res.data
  }

  async function fetchClosureReadiness(id: number) {
    const res = await api<{ data: ArchivalFileClosureReadiness }>(`/archival-files/${id}/closure-readiness`)

    return res.data
  }

  async function updateMetadata(id: number, metadataValues: Record<string, unknown>) {
    const res = await api<{ data: ArchivalFile, message: string }>(`/archival-files/${id}/metadata`, {
      method: 'PATCH',
      body: { metadata_values: metadataValues },
    })

    return res
  }

  async function closeFile(id: number) {
    const res = await api<{ data: ArchivalFile, message: string }>(`/archival-files/${id}/close`, {
      method: 'POST',
    })

    return res
  }

  async function updateFileStatus(
    id: number,
    payload: { target_status: string, reason?: string },
  ) {
    const res = await api<{ data: ArchivalFile, message: string }>(`/archival-files/${id}/status`, {
      method: 'POST',
      body: payload,
    })

    return res
  }

  async function consolidateFile(id: number) {
    const res = await api<{ data: ArchivalFile, message: string }>(`/archival-files/${id}/consolidate`, {
      method: 'POST',
    })

    return res
  }

  function consolidatedApiUrl(id: number, action: 'view' | 'download') {
    const config = useRuntimeConfig()
    const apiBase = String(config.public.apiBase || 'http://localhost:8585').replace(/\/$/, '')

    return `${apiBase}/api/archival-files/${id}/consolidated/${action}`
  }

  function consolidatedDownloadUrl(id: number) {
    return consolidatedApiUrl(id, 'download')
  }

  async function fetchConsolidatedPdf(id: number, action: 'view' | 'download' = 'view'): Promise<Blob> {
    const { fetchAuthenticatedBlob } = useArchivalDocumentBlob()

    return await fetchAuthenticatedBlob(consolidatedApiUrl(id, action))
  }

  async function downloadConsolidated(id: number, filename: string): Promise<void> {
    const blob = await fetchConsolidatedPdf(id, 'download')

    if (import.meta.server) {
      return
    }

    const objectUrl = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = objectUrl
    anchor.download = filename
    document.body.appendChild(anchor)
    anchor.click()
    document.body.removeChild(anchor)
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1_000)
  }

  async function uploadDocument(fileId: number, formData: FormData) {
    const res = await api<{ data: Record<string, unknown>, message: string }>(`/archival-files/${fileId}/documents`, {
      method: 'POST',
      body: formData,
    })

    return res
  }

  async function suggestMetadata(query: Record<string, string | number>) {
    const res = await api<{ data: ArchivalFileMetadataSuggestion }>('/archival-files/metadata/suggest', { query })

    return res.data
  }

  async function extractMetadataOcr(formData: FormData) {
    const res = await api<{ data: ArchivalFileMetadataOcrResult }>('/archival-files/metadata/ocr', {
      method: 'POST',
      body: formData,
    })

    return res.data
  }

  async function fetchFileTypes(activeOnly = true) {
    const res = await api<{ data: ArchivalFileType[] }>('/archival-files/types-catalog', {
      query: { active_only: activeOnly ? 1 : 0 },
    })

    return res.data
  }

  async function fetchFileTypesAdmin(params: Record<string, string | number | boolean | undefined> = {}, activeOnly = false) {
    const query: Record<string, string | number> = {}
    if (activeOnly) {
      query.active_only = 1
    }
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== '' && value !== null) {
        query[key] = value === true ? 1 : value === false ? 0 : value
      }
    })

    const res = await api<{
      data: ArchivalFileType[]
      current_page?: number
      last_page?: number
      per_page?: number
      total?: number
      meta?: { current_page: number, last_page: number, per_page: number, total: number }
    }>('/archival-files/types', {
      query,
    })

    const meta = res.meta ?? (res.current_page != null
      ? {
          current_page: res.current_page,
          last_page: res.last_page ?? 1,
          per_page: res.per_page ?? res.data.length,
          total: res.total ?? res.data.length,
        }
      : {
          current_page: 1,
          last_page: 1,
          per_page: res.data.length,
          total: res.data.length,
        })

    return { data: res.data, meta }
  }

  async function fetchWorkflowStageOptions() {
    const res = await api<{ data: Array<{ id: number, key: string, name: string, stages: Array<{ key: string, name: string }> }> }>(
      '/archival-files/types/meta/workflow-stages',
    )

    return res.data
  }

  async function fetchFileType(id: number) {
    const res = await api<{ data: ArchivalFileType }>(`/archival-files/types/${id}`)

    return res.data
  }

  async function deleteFileType(id: number) {
    return await api<{ message: string }>(`/archival-files/types/${id}`, {
      method: 'DELETE',
    })
  }

  async function syncRequiredDocuments(
    id: number,
    items: Array<{
      org_unit_id: number
      doc_document_type_id: number
      label?: string | null
      workflow_stage_key?: string | null
      is_required?: boolean
      sort_order?: number
    }>,
  ) {
    const res = await api<{ data: ArchivalFileType, message: string }>(`/archival-files/types/${id}/required-documents`, {
      method: 'PUT',
      body: { items },
    })

    return res
  }

  async function saveFileType(payload: Record<string, unknown>, id?: number) {
    if (id) {
      return await api<{ data: ArchivalFileType, message: string }>(`/archival-files/types/${id}`, {
        method: 'PUT',
        body: payload,
      })
    }

    return await api<{ data: ArchivalFileType, message: string }>('/archival-files/types', {
      method: 'POST',
      body: payload,
    })
  }

  async function fetchAreaRepository(
    orgUnitId: number,
    archive: 'management' | 'central' | 'historical' = 'management',
    dates?: { createdFrom?: string, createdTo?: string },
  ) {
    const query: Record<string, string | number> = { org_unit_id: orgUnitId, archive }
    const createdFrom = dates?.createdFrom?.trim()
    const createdTo = dates?.createdTo?.trim()

    if (createdFrom) {
      query.created_from = createdFrom
    }

    if (createdTo) {
      query.created_to = createdTo
    }

    const res = await api<{ data: ArchivalFileTreeNode }>('/archival-files/area/repository', { query })

    return res.data
  }

  async function fetchAreaRepositoryOrgUnits() {
    const res = await api<{ data: Array<{ id: number, name: string, code?: string | null }> }>(
      '/archival-files/area/org-units',
    )

    return res.data ?? []
  }

  async function fetchCreditDocumentExplorer(search?: string) {
    const query: Record<string, string> = {}
    const trimmed = search?.trim()
    if (trimmed) {
      query.search = trimmed
    }

    const res = await api<{ data: ArchivalFileTreeNode }>('/documentation/explorer', { query })

    return res.data
  }

  async function fetchConsolidationMeta() {
    const res = await api<{ data: import('~/types/archival-file').ArchivalFileConsolidationMeta }>(
      '/archival-files/meta/consolidation',
    )

    return res.data
  }

  async function fetchEvents(fileId: number, page = 1) {
    const res = await api<{
      data: import('~/types/archival-file').ArchivalFileEvent[]
      current_page?: number
      last_page?: number
      per_page?: number
      total?: number
      meta?: { current_page: number, last_page: number, per_page: number, total: number }
    }>(`/archival-files/${fileId}/events`, { query: { page } })

    const meta = res.meta ?? {
      current_page: res.current_page ?? 1,
      last_page: res.last_page ?? 1,
      per_page: res.per_page ?? 20,
      total: res.total ?? res.data.length,
    }

    return { data: res.data, meta }
  }

  async function fetchGlobalEvents(query: Record<string, string | number> = {}) {
    const res = await api<{
      data: import('~/types/archival-file').ArchivalFileEvent[]
      current_page?: number
      last_page?: number
      per_page?: number
      total?: number
      meta?: { current_page: number, last_page: number, per_page: number, total: number }
    }>('/archival-files/events', { query })

    const meta = res.meta ?? {
      current_page: res.current_page ?? 1,
      last_page: res.last_page ?? 1,
      per_page: res.per_page ?? 25,
      total: res.total ?? res.data.length,
    }

    return { data: res.data, meta }
  }

  async function uploadAreaDocument(formData: FormData) {
    const res = await api<{ data: Record<string, unknown>, message: string }>('/archival-files/area/documents', {
      method: 'POST',
      body: formData,
    })

    return res
  }

  async function createAreaManualFolder(formData: FormData) {
    return await api<{
      data: {
        archival_file_id: number
        file_number: string
        title: string
        documents_count: number
        published_to_library: boolean
      }
      message: string
    }>('/archival-files/area/folders', {
      method: 'POST',
      body: formData,
    })
  }

  async function fetchRetentionReport(query: Record<string, string | number | boolean> = {}) {
    return await api<{
      data: Array<Record<string, unknown>>
      meta: { current_page: number, last_page: number, per_page: number, total: number }
    }>('/archival-files/reports/retention', { query })
  }

  async function fetchIncompleteReport(query: Record<string, string | number | boolean> = {}) {
    return await api<{
      data: Array<Record<string, unknown>>
      meta: { current_page: number, last_page: number, per_page: number, total: number }
    }>('/archival-files/reports/incomplete', { query })
  }

  async function fetchReportsSummary(query: Record<string, string | number | boolean> = {}) {
    const res = await api<{ data: Record<string, number> }>('/archival-files/reports/summary', { query })

    return res.data
  }

  async function exportReports(
    format: 'xlsx' | 'pdf',
    query: Record<string, string | number | boolean> = {},
  ) {
    const { downloadReportFile } = useReportExport()
    const date = new Date().toISOString().slice(0, 10)
    const filename = `reporte-expedientes-${date}.${format}`
    const mime = format === 'pdf'
      ? 'application/pdf'
      : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

    await downloadReportFile('/archival-files/reports/export', { format, ...query }, filename, mime)
  }

  async function fetchFileAlerts(fileId: number) {
    const res = await api<{ data: ArchivalFileAlert[] }>(`/archival-files/${fileId}/alerts`)

    return res.data
  }

  async function fetchAlertsReport(query: Record<string, string | number | boolean> = {}) {
    return await api<{
      data: ArchivalFileAlert[]
      meta: { current_page: number, last_page: number, per_page: number, total: number }
    }>('/archival-files/reports/alerts', { query })
  }

  async function refreshAlerts() {
    const res = await api<{ data: { checked: number, alerts: number }, message: string }>(
      '/archival-files/reports/alerts-refresh',
      { method: 'POST' },
    )

    return res
  }

  async function fetchAlertsCatalog() {
    const res = await api<{ data: ArchivalFileAlertCatalog }>('/archival-files/reports/alerts-catalog')

    return res.data
  }

  async function updateAlertsSettings(payload: ArchivalFileAlertSettingsPayload) {
    const res = await api<{ data: ArchivalFileAlertCatalog, message: string }>(
      '/archival-files/reports/alerts-settings',
      { method: 'PUT', body: payload },
    )

    return res
  }

  async function createDocumentReference(fileId: number, payload: { referenced_document_id: number, archival_file_node_id?: number | null }) {
    const res = await api<{ data: Record<string, unknown>, message: string }>(`/archival-files/${fileId}/documents/reference`, {
      method: 'POST',
      body: payload,
    })

    return res
  }

  async function searchMasterDocuments(query: Record<string, string | number | boolean | null | undefined> = {}) {
    return await api<{
      data: ArchivalMasterDocumentSearchResult[]
      meta: { current_page: number, last_page: number, per_page: number, total: number }
    }>('/archival-files/master-documents/search', { query })
  }

  async function replaceDocumentVersion(fileId: number, documentId: number, formData: FormData) {
    const res = await api<{ data: Record<string, unknown>, message: string }>(
      `/archival-files/${fileId}/documents/${documentId}/version`,
      { method: 'POST', body: formData },
    )

    return res
  }

  async function fetchDocumentVersions(fileId: number, documentId: number) {
    const res = await api<{ data: import('~/types/archival-file').ArchivalFileDocumentVersionHistory }>(
      `/archival-files/${fileId}/documents/${documentId}/versions`,
    )

    return res.data
  }

  async function transferFile(id: number, payload: {
    target_phase: ArchivalPhaseTarget
    reason?: string | null
    exceptional?: boolean
    document_selection_decisions?: Array<{ archival_file_document_id: number, decision: 'conservation' | 'elimination' }>
  }) {
    const res = await api<{
      data: ArchivalFile
      message: string
      transfer_act?: { id: number, act_code: string, status: string }
    }>(`/archival-files/${id}/transfer`, {
      method: 'POST',
      body: payload,
    })

    return res
  }

  async function saveDocumentSelection(
    fileId: number,
    documentSelectionDecisions: Array<{ archival_file_document_id: number, decision: 'conservation' | 'elimination' }>,
  ) {
    return await api<{ message?: string }>(`/archival-files/${fileId}/document-selection`, {
      method: 'POST',
      body: { document_selection_decisions: documentSelectionDecisions },
    })
  }

  function documentDownloadUrl(fileId: number, documentId: number) {
    return `/api/archival-files/${fileId}/documents/${documentId}/download`
  }

  function documentViewUrl(fileId: number, documentId: number) {
    return `/api/archival-files/${fileId}/documents/${documentId}/view`
  }

  async function fetchAccessGrants(status?: string) {
    const res = await api<{ data: import('~/types/archival-access').ArchivalAccessGrant[] }>(
      '/archival-files/access-grants',
      { query: status ? { status } : undefined },
    )
    return res.data ?? []
  }

  async function fetchAccessGrantOptions() {
    const res = await api<{ data: import('~/types/archival-access').ArchivalAccessGrantOptions }>(
      '/archival-files/access-grants/options',
    )
    return res.data
  }

  async function createAccessGrant(payload: import('~/types/archival-access').StoreArchivalAccessGrantPayload) {
    return api<{ data: import('~/types/archival-access').ArchivalAccessGrant, message: string }>(
      '/archival-files/access-grants',
      { method: 'POST', body: payload },
    )
  }

  async function updateAccessGrant(id: number, payload: Partial<import('~/types/archival-access').StoreArchivalAccessGrantPayload>) {
    return api<{ data: import('~/types/archival-access').ArchivalAccessGrant, message: string }>(
      `/archival-files/access-grants/${id}`,
      { method: 'PUT', body: payload },
    )
  }

  async function deleteAccessGrant(id: number) {
    return api<{ message: string }>(`/archival-files/access-grants/${id}`, { method: 'DELETE' })
  }

  async function fetchCreditLinkSettings() {
    const res = await api<{ data: ArchivalCreditLinkSettings }>('/archival/credit-link-settings')

    return res.data
  }

  async function updateCreditLinkSettings(payload: {
    enabled: boolean
    associate_archival_file_type_id?: number | null
    credit_archival_file_type_id?: number | null
  }) {
    return await api<{ data: ArchivalCreditLinkSettings, message?: string }>('/archival/credit-link-settings', {
      method: 'PUT',
      body: payload,
    })
  }

  async function fetchAccessControlReport(query: Record<string, string | number | undefined> = {}) {
    const res = await api<{
      data: import('~/types/archival-access').ArchivalAccessControlReportRow[]
      meta: { total: number }
    }>('/archival-files/reports/access-control', { query })
    return res
  }

  return {
    fetchFiles,
    fetchFile,
    createFile,
    fetchTree,
    fetchRequiredDocuments,
    fetchClosureReadiness,
    updateMetadata,
    closeFile,
    updateFileStatus,
    consolidateFile,
    consolidatedDownloadUrl,
    fetchConsolidatedPdf,
    downloadConsolidated,
    uploadDocument,
    suggestMetadata,
    extractMetadataOcr,
    fetchFileTypes,
    fetchFileTypesAdmin,
    fetchFileType,
    fetchWorkflowStageOptions,
    saveFileType,
    deleteFileType,
    syncRequiredDocuments,
    fetchAreaRepository,
    fetchAreaRepositoryOrgUnits,
    fetchCreditDocumentExplorer,
    fetchConsolidationMeta,
    fetchEvents,
    fetchGlobalEvents,
    transferFile,
    saveDocumentSelection,
    uploadAreaDocument,
    createAreaManualFolder,
    fetchRetentionReport,
    fetchIncompleteReport,
    fetchReportsSummary,
    exportReports,
    fetchFileAlerts,
    fetchAlertsReport,
    refreshAlerts,
    fetchAlertsCatalog,
    updateAlertsSettings,
    createDocumentReference,
    searchMasterDocuments,
    replaceDocumentVersion,
    fetchDocumentVersions,
    documentDownloadUrl,
    documentViewUrl,
    fetchAccessGrants,
    fetchAccessGrantOptions,
    createAccessGrant,
    updateAccessGrant,
    deleteAccessGrant,
    fetchAccessControlReport,
    fetchCreditLinkSettings,
    updateCreditLinkSettings,
  }
}
