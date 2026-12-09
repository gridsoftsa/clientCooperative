<script setup lang="ts">
const validFrom = defineModel<string>('validFrom', { default: '' })
const validTo = defineModel<string>('validTo', { default: '' })

withDefaults(
  defineProps<{
    fromInputId?: string
    toInputId?: string
    /** Sin recuadro ni título propios: el contenedor ya explica la vigencia. */
    bare?: boolean
  }>(),
  {
    fromInputId: 'org_valid_from',
    toInputId: 'org_valid_to',
    bare: false,
  },
)
</script>

<template>
  <div
    class="col-span-full space-y-3"
    :class="bare ? '' : 'rounded-lg border border-dashed p-4'"
  >
    <template v-if="!bare">
      <p class="text-sm font-medium text-foreground leading-snug">
        Vigencia normativa
      </p>
      <p class="text-xs text-muted-foreground leading-relaxed">
        La fecha de inicio es obligatoria para conservar el histórico. La fecha de cierre es opcional.
      </p>
    </template>
    <div class="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-x-4">
      <div class="space-y-2">
        <Label :for="fromInputId" class="leading-snug">Vigente desde *</Label>
        <Input :id="fromInputId" v-model="validFrom" type="date" required class="h-11" />
      </div>
      <div class="space-y-2">
        <Label :for="toInputId" class="leading-snug">Vigente hasta</Label>
        <Input :id="toInputId" v-model="validTo" type="date" class="h-11" />
      </div>
    </div>
  </div>
</template>
