<script setup lang="ts">
import { toast } from 'vue-sonner'
import type { ArchivalMetadataFieldRow } from '~/composables/useArchivalMetadataApi'
import type { ArchivalFile, ArchivalFileTreeNode } from '~/types/archival-file'
import { mapArchivalFileMetadataFields } from '~/utils/archival-metadata-fields'
import { isArchivalFileOperational } from '~/utils/archival-file-status'
import { flattenFileDocumentNodes } from '~/utils/archival-file-upload'
import { archivalMetadataDisplayEntries, formatArchivalMetadataValue } from '~/utils/archival-metadata-display'
import {
  archivalMetadataFieldDomId,
  findFirstMissingRequiredMetadataField,
  focusArchivalFieldById,
} from '~/utils/archival-form-validation'

const props = defineProps<{
  file: ArchivalFile
  tree?: ArchivalFileTreeNode | null
}>()

const emit = defineEmits<{
  updated: []
}>()

const archivalApi = useArchivalFileApi()
const { hasPermission } = usePermissions()

const saving = ref(false)
const submitAttempted = ref(false)
const highlightedMetadataFieldCode = ref<string | null>(null)
const metadataValues = ref<Record<string, unknown>>({})

const canEdit = computed(() =>
  hasPermission('expedientes_editar')
  && isArchivalFileOperational(props.file.status, props.file.is_frozen),
)

const metadataFields = computed<ArchivalMetadataFieldRow[]>(() =>
  mapArchivalFileMetadataFields(props.file.metadata_schema?.active_fields),
)
const documents = computed(() => flattenFileDocumentNodes(props.tree ?? null))

function documentHasLoadedMetadata(document: ArchivalFileTreeNode): boolean {
  return (document.metadata_fields?.length ?? 0) > 0
    || archivalMetadataDisplayEntries(document.metadata_values, document.metadata_fields).length > 0
}

const documentsWithMetadata = computed(() =>
  documents.value.filter(document => documentHasLoadedMetadata(document)),
)

function documentMetadataEntries(document: ArchivalFileTreeNode) {
  const fields = document.metadata_fields ?? []
  if (fields.length > 0) {
    return fields.map(field => ({
      key: field.code,
      label: field.name,
      value: formatArchivalMetadataValue(field.data_type, document.metadata_values?.[field.code]),
    }))
  }

  return archivalMetadataDisplayEntries(document.metadata_values, fields)
}

const filingMetadataEntries = computed(() =>
  archivalMetadataDisplayEntries(
    props.tree?.source_filing?.metadata_values,
    props.tree?.source_filing?.metadata_fields,
  ),
)

function syncFromFile() {
  metadataValues.value = { ...(props.file.metadata_values ?? {}) }
}

async function handleSave() {
  submitAttempted.value = true
  highlightedMetadataFieldCode.value = null

  const missingMetadata = findFirstMissingRequiredMetadataField(metadataFields.value, metadataValues.value)
  if (missingMetadata) {
    highlightedMetadataFieldCode.value = missingMetadata.code
    toast.error(`Complete el metadato obligatorio: ${missingMetadata.name}`)
    await nextTick()
    const idx = metadataFields.value.findIndex(f => f.code === missingMetadata.code)
    focusArchivalFieldById(archivalMetadataFieldDomId(missingMetadata, idx >= 0 ? idx : 0))
    return
  }

  saving.value = true

  try {
    const res = await archivalApi.updateMetadata(props.file.id, metadataValues.value)
    toast.success(res.message)
    emit('updated')
  }
  catch {
    toast.error('No se pudieron guardar los metadatos.')
  }
  finally {
    saving.value = false
  }
}

watch(() => props.file, () => syncFromFile(), { immediate: true, deep: true })
</script>

<template>
  <div class="space-y-6">
    <div v-if="metadataFields.length" class="space-y-4">
      <p class="text-sm font-medium">
        Metadatos del expediente
      </p>
      <ArchivalFileDocumentMetadataFields
        v-model="metadataValues"
        :fields="metadataFields"
        :disabled="!canEdit || saving"
        :highlighted-field-code="highlightedMetadataFieldCode"
      />

      <Button
        v-if="canEdit"
        type="button"
        :disabled="saving"
        @click="handleSave"
      >
        {{ saving ? 'Guardando…' : 'Guardar metadatos' }}
      </Button>
    </div>

    <div
      v-if="tree?.source_filing"
      class="space-y-3"
      :class="metadataFields.length ? 'border-t pt-4' : ''"
    >
      <p class="text-sm font-medium">
        Metadatos del radicado
      </p>
      <p class="text-muted-foreground text-xs">
        Campos capturados en el workflow del radicado
        <span v-if="tree.source_filing.filing_number" class="font-medium text-foreground">
          {{ tree.source_filing.filing_number }}
        </span>.
      </p>
      <dl v-if="filingMetadataEntries.length" class="grid gap-1 text-xs">
        <div
          v-for="entry in filingMetadataEntries"
          :key="entry.key"
          class="flex flex-wrap justify-between gap-2"
        >
          <dt class="text-muted-foreground">
            {{ entry.label }}
          </dt>
          <dd class="font-medium">
            {{ entry.value }}
          </dd>
        </div>
      </dl>
      <p v-else class="text-xs text-muted-foreground">
        El radicado no tiene metadatos archivísticos guardados.
      </p>
    </div>

    <div
      class="space-y-3"
      :class="metadataFields.length || tree?.source_filing ? 'border-t pt-4' : ''"
    >
      <p class="text-sm font-medium">
        Metadatos de documentos
      </p>
      <p class="text-muted-foreground text-xs">
        Se muestran los campos del tipo documental de la TRD cuando ese tipo tiene metadatos cargados.
      </p>
      <div v-if="documentsWithMetadata.length" class="space-y-2">
        <div
          v-for="document in documentsWithMetadata"
          :key="document.id"
          class="space-y-2 rounded-md border bg-muted/15 p-3"
        >
          <div>
            <p class="text-sm font-medium">
              {{ document.name }}
            </p>
            <div class="mt-1">
              <ArchivalTrdPlacementDropdown
                v-if="document.trd"
                :trd="document.trd"
              />
              <p
                v-else
                class="text-xs text-muted-foreground"
                :title="document.doc_document_type_name ?? 'Documento'"
              >
                {{ document.doc_document_type_name ?? 'Documento' }}
              </p>
            </div>
          </div>
          <dl class="grid gap-1 text-xs">
            <div
              v-for="entry in documentMetadataEntries(document)"
              :key="entry.key"
              class="flex flex-wrap justify-between gap-2"
            >
              <dt class="text-muted-foreground">
                {{ entry.label }}
              </dt>
              <dd class="font-medium">
                {{ entry.value }}
              </dd>
            </div>
          </dl>
        </div>
      </div>
      <p v-else class="text-xs text-muted-foreground">
        Ningún documento de este expediente tiene metadatos cargados en su tipo documental.
      </p>
    </div>
  </div>
</template>
