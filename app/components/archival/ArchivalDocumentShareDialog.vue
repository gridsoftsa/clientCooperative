<script setup lang="ts">
import { toast } from 'vue-sonner'
import { preventArchivalMultiselectDialogDismiss } from '~/composables/useArchivalMultiselect'
import { completeTrdShares } from '~/utils/trd-document-shares'

const props = defineProps<{
  open: boolean
  fileId: number | null
  documentId: number | null
  excludeDocumentTypeId?: number | null
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  shared: []
}>()

const { $api } = useNuxtApp()
const saving = ref(false)
const fieldsRef = ref<{ enabled: boolean, shares: Parameters<typeof completeTrdShares>[0] } | null>(null)

async function submit() {
  if (props.fileId == null || props.documentId == null) {
    return
  }

  const shares = fieldsRef.value?.enabled ? completeTrdShares(fieldsRef.value.shares) : []
  if (shares.length === 0) {
    toast.error('Seleccione al menos un área, serie, subserie y tipo documental.')
    return
  }

  saving.value = true
  try {
    await $api(`/archival-files/${props.fileId}/documents/${props.documentId}/shortcuts`, {
      method: 'POST',
      body: { shares },
    })
    toast.success('Acceso directo creado.')
    emit('shared')
    emit('update:open', false)
  }
  catch (error: unknown) {
    const data = (error as { data?: { message?: string, errors?: Record<string, string[]> } })?.data
    const first = data?.errors ? Object.values(data.errors)[0]?.[0] : undefined
    toast.error(first || data?.message || 'No se pudo compartir el archivo.')
  }
  finally {
    saving.value = false
  }
}
</script>

<template>
  <Dialog :open="open" @update:open="emit('update:open', $event)">
    <DialogContent
      class="max-w-2xl"
      @pointer-down-outside="preventArchivalMultiselectDialogDismiss"
      @focus-outside="preventArchivalMultiselectDialogDismiss"
      @interact-outside="preventArchivalMultiselectDialogDismiss"
    >
      <DialogHeader>
        <DialogTitle>Compartir con otras áreas</DialogTitle>
        <DialogDescription>
          Se crea un acceso directo. El archivo original no se duplica y conserva los permisos de su área.
        </DialogDescription>
      </DialogHeader>
      <ArchivalDocumentShareFields
        ref="fieldsRef"
        force-enabled
        :exclude-document-type-id="excludeDocumentTypeId"
        :disabled="saving"
      />
      <DialogFooter>
        <Button type="button" variant="outline" :disabled="saving" @click="emit('update:open', false)">
          Cancelar
        </Button>
        <Button type="button" :disabled="saving" @click="submit">
          {{ saving ? 'Compartiendo…' : 'Crear acceso directo' }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
