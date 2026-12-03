export interface ArchivalDocumentShareTarget {
  org_unit_id: number | null
  doc_series_id: number | null
  doc_subseries_id: number | null
  doc_document_type_id: number | null
}

export interface ArchivalDocumentSharePayload {
  org_unit_id: number
  doc_series_id: number
  doc_subseries_id: number
  doc_document_type_id: number
}

const sharesByFile = new WeakMap<File, ArchivalDocumentShareTarget[]>()

export function emptyTrdShareTarget(): ArchivalDocumentShareTarget {
  return {
    org_unit_id: null,
    doc_series_id: null,
    doc_subseries_id: null,
    doc_document_type_id: null,
  }
}

export function completeTrdShares(shares: ArchivalDocumentShareTarget[] | undefined): ArchivalDocumentSharePayload[] {
  return (shares ?? []).flatMap((share) => {
    if (
      share.org_unit_id == null
      || share.doc_series_id == null
      || share.doc_subseries_id == null
      || share.doc_document_type_id == null
    ) {
      return []
    }

    return [{
      org_unit_id: share.org_unit_id,
      doc_series_id: share.doc_series_id,
      doc_subseries_id: share.doc_subseries_id,
      doc_document_type_id: share.doc_document_type_id,
    }]
  })
}

export function rememberTrdShares(file: File, shares: ArchivalDocumentShareTarget[]): void {
  sharesByFile.set(file, shares)
}

export function rememberedTrdShares(file: File): ArchivalDocumentShareTarget[] {
  return sharesByFile.get(file) ?? []
}

function appendShareFields(fd: FormData, prefix: string, shares: ArchivalDocumentSharePayload[]): void {
  shares.forEach((share, index) => {
    fd.append(`${prefix}[${index}][org_unit_id]`, String(share.org_unit_id))
    fd.append(`${prefix}[${index}][doc_series_id]`, String(share.doc_series_id))
    fd.append(`${prefix}[${index}][doc_subseries_id]`, String(share.doc_subseries_id))
    fd.append(`${prefix}[${index}][doc_document_type_id]`, String(share.doc_document_type_id))
  })
}

export function appendTrdShares(
  fd: FormData,
  shares: ArchivalDocumentShareTarget[] | undefined,
  prefix = 'shares',
): void {
  appendShareFields(fd, prefix, completeTrdShares(shares))
}

export function appendRememberedTrdShares(fd: FormData, file: File, prefix = 'shares'): void {
  appendTrdShares(fd, rememberedTrdShares(file), prefix)
}

export function appendIndexedTrdShares(
  fd: FormData,
  index: number,
  shares: ArchivalDocumentShareTarget[] | undefined,
): void {
  appendTrdShares(fd, shares, `files[${index}][shares]`)
}

export function appendRememberedIndexedTrdShares(fd: FormData, index: number, file: File): void {
  appendIndexedTrdShares(fd, index, rememberedTrdShares(file))
}
