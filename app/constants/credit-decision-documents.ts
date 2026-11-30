/**
 * Generated credit decision documents (`credit-decision-documents`).
 * Labels are Spanish. `key` matches the archived PDF situation.
 */
export interface CreditDecisionDocumentItem {
  key: string
  label: string
  docDocumentTypeId?: number | null
}

export const CREDIT_DECISION_DOCUMENT_ITEMS: CreditDecisionDocumentItem[] = [
  { key: 'documentation_review_approved', label: 'Revisión de documentación (aprobada)' },
  { key: 'agency_director_approved', label: 'Director de agencia (aprobado)' },
  { key: 'analyst_review_approved', label: 'Analista (aprobado)' },
  { key: 'credit_director_approved', label: 'Director de crédito (aprobado)' },
  { key: 'credit_director_rejected', label: 'Director de crédito (no aprobado)' },
  { key: 'management_approved', label: 'Gerencia (aprobada)' },
  { key: 'insurability_status_compliant', label: 'Estado de asegurabilidad (cumple)' },
  { key: 'insurability_status_non_compliant', label: 'Estado de asegurabilidad (no cumple)' },
]
