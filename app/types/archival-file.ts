export type ArchivalFileStatus =
  | 'draft'
  | 'active'
  | 'in_review'
  | 'returned'
  | 'closed'
  | 'inactive'
  | 'management_archive'
  | 'central_archive'
  | 'historical_archive'
  | 'final_disposition'

export type ArchivalFileModel = 'entity_case' | 'org_area'

export interface ArchivalFileTypeProducerArea {
  id?: number
  org_unit_id: number
  trd_table_id?: number | null
  doc_series_id?: number | null
  doc_subseries_id?: number | null
  sort_order?: number
  org_unit?: { id: number, name: string, code?: string } | null
  doc_series?: { id: number, code: string, name: string } | null
  doc_subseries?: { id: number, code: string, name: string, doc_series_id?: number } | null
  doc_document_type_id?: number | null
  doc_document_type?: { id: number, code: string, name: string, doc_subseries_id?: number } | null
  trd_table?: { id: number, org_unit_id?: number, org_unit?: { id: number, name: string, code?: string } } | null
}

export interface ArchivalFileTypeProducerAreaDraft {
  id?: number
  org_unit_id: number | null
  trd_table_id: number | null
  doc_series_id: number | null
  doc_subseries_id: number | null
  doc_document_type_id: number | null
  sort_order: number
  org_unit?: { id: number, name: string, code?: string } | null
  doc_series?: { id: number, code: string, name: string } | null
  doc_subseries?: { id: number, code: string, name: string, doc_series_id?: number } | null
  doc_document_type?: { id: number, code: string, name: string, doc_subseries_id?: number } | null
}

export interface ArchivalFileType {
  id: number
  type_key: string
  name: string
  description?: string | null
  model: ArchivalFileModel
  doc_series_id?: number | null
  doc_subseries_id?: number | null
  doc_document_type_id?: number | null
  trd_table_id?: number | null
  archival_metadata_schema_id?: number | null
  allows_master_documents: boolean
  is_system: boolean
  is_active: boolean
  sort_order: number
  required_documents?: ArchivalFileTypeRequiredDocument[]
  producer_areas?: ArchivalFileTypeProducerArea[]
  doc_series?: { id: number, code: string, name: string } | null
  doc_subseries?: { id: number, code: string, name: string, doc_series_id?: number } | null
  doc_document_type?: { id: number, code: string, name: string, doc_subseries_id?: number } | null
  trd_table?: { id: number, org_unit_id?: number, org_unit?: { id: number, name: string, code?: string } } | null
  metadata_schema?: {
    id: number
    name: string
    version_number?: number
    active_fields?: Array<{
      code: string
      name: string
      data_type: string
      is_required: boolean
      is_reusable?: boolean
      is_variable?: boolean
      is_autocompletable?: boolean
      options?: Array<{ value: string, label: string }>
      sort_order?: number
    }>
  } | null
}

export interface ArchivalCreditLinkFileTypeOption {
  id: number
  name: string
  type_key: string
}

export interface ArchivalCreditLinkSettings {
  enabled: boolean
  associate_archival_file_type_id: number | null
  credit_archival_file_type_id: number | null
  associate_archival_file_type?: ArchivalCreditLinkFileTypeOption | null
  credit_archival_file_type?: ArchivalCreditLinkFileTypeOption | null
  available_file_types?: ArchivalCreditLinkFileTypeOption[]
  user_producer_org_unit?: { id: number, name: string, code: string } | null
}

export interface ArchivalFileTypeRequiredDocument {
  id?: number
  org_unit_id?: number | null
  doc_document_type_id: number
  label?: string | null
  workflow_stage_key?: string | null
  is_required: boolean
  sort_order: number
  org_unit?: { id: number, name: string, code?: string } | null
  doc_document_type?: {
    id: number
    code: string
    name: string
    doc_subseries_id?: number
    subseries?: {
      id: number
      code: string
      name: string
      doc_series_id: number
    } | null
  } | null
}

export interface ArchivalFile {
  id: number
  archival_file_type_id: number
  file_number: string
  title: string
  status: ArchivalFileStatus
  archival_phase?: ArchivalPhaseTarget | string | null
  archival_phase_entered_at?: string | null
  archival_management_ends_at?: string | null
  archival_central_ends_at?: string | null
  archival_historical_ends_at?: string | null
  effective_retention_snapshot?: Record<string, unknown> | null
  eligible_next_phase?: ArchivalPhaseTarget | null
  can_transfer_to_next_phase?: boolean
  transfer_blocked_reason?: string | null
  parent_archival_file_id?: number | null
  org_unit_id: number
  org_office_id?: number | null
  entity_key?: string | null
  entity_label?: string | null
  metadata_values?: Record<string, unknown> | null
  is_master_file: boolean
  master_documents_count?: number
  is_frozen: boolean
  closed_at?: string | null
  file_type?: ArchivalFileType
  org_unit?: { id: number, name: string }
  metadata_schema?: {
    id: number
    name: string
    active_fields?: Array<{
      code: string
      name: string
      data_type: string
      is_required: boolean
      is_reusable: boolean
      is_variable: boolean
      is_autocompletable: boolean
      options?: Array<{ value: string, label: string }>
    }>
  }
  consolidated_path?: string | null
  consolidated_at?: string | null
}

export type ArchivalDocumentSelectionDecision = 'conservation' | 'elimination'

export interface ArchivalDocumentRetentionSummary {
  years_management: number
  years_central: number
  years_historical: number | null
  origin_date: string
  management_ends_at: string | null
  central_ends_at: string | null
  historical_ends_at: string | null
  next_archive: 'central' | 'historical' | null
  next_archive_label: string | null
  transfer_status: 'upcoming' | 'due' | null
  days_left: number | null
  ends_at: string | null
  label: string | null
  final_disposition?: string | null
  final_disposition_label?: string | null
  inherited_from?: string | null
  inherited_from_label?: string | null
  requires_selection?: boolean
  selection_decision?: ArchivalDocumentSelectionDecision | null
  selection_decision_label?: string | null
}

export interface ArchivalTrdCatalogItem {
  id: number
  code: string
  name: string
}

export interface ArchivalTrdPlacement {
  path: string
  series?: ArchivalTrdCatalogItem | null
  subseries?: ArchivalTrdCatalogItem | null
  document_type?: ArchivalTrdCatalogItem | null
}

export interface ArchivalTreeMetadataField {
  code: string
  name: string
  data_type?: string
  options?: Array<{ value: string, label: string }> | null
}

export interface ArchivalFileSourceFiling {
  id: number
  filing_number?: string | null
  metadata_values?: Record<string, unknown> | null
  metadata_fields?: ArchivalTreeMetadataField[]
}

export interface ArchivalDocumentSharePlacement {
  id: number
  org_unit_name?: string | null
  series_label?: string | null
  subseries_label?: string | null
  document_type_label?: string | null
}

export interface ArchivalDocumentOriginalLocation {
  archival_file_id?: number | null
  file_number?: string | null
  file_title?: string | null
  org_unit_id?: number | null
  org_unit_name?: string | null
  trd_path?: string | null
  document_title?: string | null
}

export interface ArchivalFileTreeNode {
  id: string
  type: 'file' | 'child_file' | 'folder' | 'document' | 'document_reference' | 'document_shortcut' | 'area' | 'series' | 'subseries' | 'document_type' | 'filing' | 'applicant'
  name: string
  children: ArchivalFileTreeNode[]
  archival_file_id?: number
  archival_file_document_id?: number
  archival_file_node_id?: number
  file_number?: string
  status?: ArchivalFileStatus
  status_label?: string
  is_frozen?: boolean
  is_master_file?: boolean
  is_reference?: boolean
  download_url?: string | null
  mime_type?: string | null
  metadata_values?: Record<string, unknown> | null
  metadata_fields?: ArchivalTreeMetadataField[]
  trd?: ArchivalTrdPlacement | null
  source_filing?: ArchivalFileSourceFiling | null
  org_unit_id?: number
  doc_document_type_id?: number
  doc_document_type_name?: string
  confidentiality_level?: 'public' | 'restricted' | 'internal_by_area' | null
  allow_sharing?: boolean
  shared_with?: ArchivalDocumentSharePlacement[]
  doc_series_code?: string | null
  doc_series_publishable_to_institutional_library?: boolean
  version_number?: number
  is_current_version?: boolean
  referenced_document_id?: number | null
  referenced_version_number?: number | null
  referenced_title?: string | null
  source?: string
  source_label?: string
  talent_party_id?: number
  talent_party_kind?: 'employee' | 'supplier'
  org_staff_id?: number | null
  uploaded_by_name?: string
  size_bytes?: number
  uploaded_at?: string
  folio_start?: number | null
  folio_end?: number | null
  workflow_stage_key?: string | null
  can_view_content?: boolean
  can_download_content?: boolean
  is_shortcut?: boolean
  shortcut_id?: number
  view_url?: string | null
  original_location?: ArchivalDocumentOriginalLocation | null
  retention?: ArchivalDocumentRetentionSummary | null
  publishable_to_institutional_library?: boolean
  is_institutional_published?: boolean
  is_featured?: boolean
  featured_until?: string | null
  institutional_category?: string | null
  institutional_categories?: string[]
  effective_from?: string | null
  effective_to?: string | null
}

export interface ArchivalFileDocumentVersion {
  id: number
  version_number: number
  is_current_version: boolean
  original_name?: string | null
  mime_type?: string | null
  size_bytes?: number | null
  uploaded_at?: string | null
  uploaded_by?: { id: number, name: string } | null
}

export interface ArchivalFileDocumentVersionHistory {
  master_document_id: number
  title: string
  versions: ArchivalFileDocumentVersion[]
}

export interface ArchivalMasterDocumentSearchResult {
  id: number
  title: string
  original_name?: string | null
  version_number: number
  document_type_name?: string | null
  document_type_code?: string | null
  file_id: number
  file_number?: string | null
  file_title?: string | null
  file_type_name?: string | null
  entity_key?: string | null
  entity_label?: string | null
}

export interface ArchivalFileRequiredDocumentsEvaluation {
  complete: boolean
  missing: Array<{
    doc_document_type_id: number
    label: string
    workflow_stage_key?: string | null
    document_type_code?: string | null
    document_type_name?: string | null
  }>
  fulfilled: Array<{
    doc_document_type_id: number
    label: string
    document_type_code?: string | null
    document_type_name?: string | null
  }>
}

export interface ArchivalFileClosureBlockingItem {
  code: 'required_documents' | 'metadata' | 'document_classification' | 'workflow' | string
  message: string
  details: unknown
}

export interface ArchivalFileClosureReadiness {
  ready: boolean
  blocking: ArchivalFileClosureBlockingItem[]
}

export type ArchivalFileAlertType =
  | 'missing_required_documents'
  | 'closure_ready'
  | 'stale_draft'
  | 'closed_without_consolidation'
  | 'consolidation_pending_reminder'
  | 'retention_management_upcoming'
  | 'retention_management_overdue'
  | 'retention_central_upcoming'
  | 'retention_central_overdue'
  | 'retention_historical_upcoming'
  | 'retention_historical_overdue'

export interface ArchivalFileAlert {
  id: number
  archival_file_id: number
  alert_type: ArchivalFileAlertType | string
  severity: 'info' | 'warning' | 'danger' | string
  message: string
  is_resolved: boolean
  resolved_at?: string | null
  created_at?: string | null
  updated_at?: string | null
  file?: Pick<ArchivalFile, 'id' | 'file_number' | 'title' | 'status'>
}

export interface ArchivalFileAlertCatalogParameter {
  key: string
  label: string
  description: string
  value: number | boolean
  unit: string | null
}

export interface ArchivalFileAlertCatalogType {
  id: number
  key: ArchivalFileAlertType | string
  label: string
  severity: string
  category: string
  category_label: string
  trigger_description: string
  resolution_hint: string
  evaluation_mode: string
  evaluation_mode_label: string
  config_parameter: string | null
  threshold_days: number | null
  effective_threshold_days: number | null
  is_enabled: boolean
}

export interface ArchivalFileAlertSettingsPayload {
  global?: {
    enabled?: boolean
    email_enabled?: boolean
    notify_creator?: boolean
    notify_unit_manager?: boolean
    retention_upcoming_days?: number
    stale_draft_days?: number
    consolidation_reminder_days?: number
  }
  types?: Array<{
    type_key: string
    label?: string
    severity?: string
    trigger_description?: string
    resolution_hint?: string
    threshold_days?: number | null
    is_enabled?: boolean
  }>
}

export interface ArchivalFileAlertCatalog {
  global: {
    enabled: boolean
    email_enabled: boolean
    notify_creator: boolean
    notify_unit_manager: boolean
    retention_upcoming_days: number
    stale_draft_days: number
    consolidation_reminder_days: number
    schedule: string
    schedule_label: string
    command: string
  }
  parameters: ArchivalFileAlertCatalogParameter[]
  types: ArchivalFileAlertCatalogType[]
  categories: Array<{ key: string, label: string }>
}

export type ArchivalFileEventType =
  | 'created'
  | 'document_uploaded'
  | 'document_referenced'
  | 'document_viewed'
  | 'document_downloaded'
  | 'metadata_updated'
  | 'status_changed'
  | 'closed'
  | 'consolidated'
  | 'transferred'
  | 'disposition_final'
  | 'access_report_exported'
  | 'document_published_to_library'
  | 'document_unpublished_from_library'

export interface ArchivalFileEvent {
  id: number
  archival_file_id: number
  file_number?: string | null
  file_title?: string | null
  event_type: ArchivalFileEventType | string
  event_type_label?: string | null
  description?: string | null
  metadata?: Record<string, unknown> | null
  created_at?: string | null
  created_by?: { id: number, name: string } | null
  document?: { id: number, title: string } | null
}

export interface ArchivalFileConsolidationMeta {
  allow_reconsolidation: boolean
  include_qr_code: boolean
}

export interface ArchivalFileMetadataSuggestion {
  schema: Record<string, unknown> | null
  suggestions: Record<string, unknown>
  field_sources: Record<string, string>
  matched_document_id: number | null
}

export interface ArchivalFileMetadataOcrResult {
  schema: Record<string, unknown> | null
  suggestions: Record<string, unknown>
  field_sources: Record<string, string>
  confidence: Record<string, number>
  ocr_text: string | null
  engine: string
  processed: boolean
}

export type ArchivalPhaseTarget = 'management' | 'central' | 'historical' | 'disposed'

export const ARCHIVAL_PHASE_TARGET_LABELS: Record<ArchivalPhaseTarget, string> = {
  management: 'Archivo de gestión',
  central: 'Archivo central',
  historical: 'Archivo histórico',
  disposed: 'Disposición final',
}

export const ARCHIVAL_FILE_STATUS_LABELS: Record<ArchivalFileStatus, string> = {
  draft: 'En construcción',
  active: 'Activo',
  in_review: 'En revisión',
  returned: 'Devuelto para ajuste',
  closed: 'Completado',
  inactive: 'Inactivo',
  management_archive: 'En archivo de gestión',
  central_archive: 'En archivo central',
  historical_archive: 'En archivo histórico',
  final_disposition: 'En disposición final',
}
