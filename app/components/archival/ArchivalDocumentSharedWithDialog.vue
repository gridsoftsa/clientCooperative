<script setup lang="ts">
import type { ArchivalDocumentSharePlacement } from '~/types/archival-file'

defineProps<{
  open: boolean
  documentName?: string | null
  shares: ArchivalDocumentSharePlacement[]
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
}>()

function pathOf(share: ArchivalDocumentSharePlacement): string {
  return [share.series_label, share.subseries_label, share.document_type_label]
    .filter((part): part is string => Boolean(part))
    .join(' · ')
}
</script>

<template>
  <Dialog :open="open" @update:open="emit('update:open', $event)">
    <DialogContent class="max-w-lg">
      <DialogHeader>
        <DialogTitle>Compartido con</DialogTitle>
        <DialogDescription>
          {{ documentName || 'Este archivo' }} sigue guardado una sola vez. Estos son los accesos directos creados en otras tablas de retención.
        </DialogDescription>
      </DialogHeader>
      <ul class="max-h-80 space-y-2 overflow-y-auto">
        <li
          v-for="share in shares"
          :key="share.id"
          class="rounded-md border px-3 py-2"
        >
          <p class="text-sm font-medium">
            {{ share.org_unit_name || 'Área' }}
          </p>
          <p v-if="pathOf(share)" class="mt-1 text-xs leading-snug text-muted-foreground">
            {{ pathOf(share) }}
          </p>
        </li>
      </ul>
      <DialogFooter>
        <Button type="button" variant="outline" @click="emit('update:open', false)">
          Cerrar
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
