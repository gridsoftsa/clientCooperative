<script setup lang="ts">
import { toast } from 'vue-sonner'
import type { OrgYesNoChoice } from '~/constants/org-structure'
import type { OrgOffice } from '~/types/org-structure'
import type { OrgUnitRow } from '~/composables/useOrgStructureApi'
import { todayIsoDateString } from '~/utils/dateInputValue'

definePageMeta({
  layout: 'default',
  middleware: 'permission',
  permissions: 'estructura_org_crear',
})

const router = useRouter()
const { $api } = useNuxtApp()
const orgApi = useOrgStructureApi()

const offices = ref<OrgOffice[]>([])
const unitsInOffice = ref<OrgUnitRow[]>([])
const allUnits = ref<OrgUnitRow[]>([])

const form = ref({
  org_office_id: null as number | null,
  parent_id: null as number | null,
  name: '',
  code: '',
  unit_type: '',
  is_document_producer: false,
  manager_staff_id: null as number | null,
  manager_position_name: '',
  is_active: true,
  valid_from: todayIsoDateString(),
  valid_to: '',
  related_org_unit_ids: [] as number[],
})

const saving = ref(false)
const submitAttempted = ref(false)

function onUnitActiveChange(value: boolean) {
  form.value.is_active = value
}

const areaOptions = computed(() =>
  allUnits.value.map((u) => {
    const officeName = u.org_office?.name
    return {
      id: u.id,
      label: officeName ? `${u.name} · ${officeName}` : `${u.name} (${u.code})`,
    }
  }),
)

const officeSelectOptions = computed(() =>
  offices.value.map(o => ({
    value: o.id,
    label: o.name,
  })),
)

const parentSelectOptions = computed(() =>
  unitsInOffice.value.map(u => ({
    value: u.id,
    label: `${u.name} — ${u.code}`,
  })),
)

const hasOffice = computed(() => form.value.org_office_id != null)

type RequiredField = 'org_office_id' | 'name' | 'code' | 'valid_from'

const requiredFieldIds: Record<RequiredField, string> = {
  org_office_id: 'office',
  name: 'name',
  code: 'code',
  valid_from: 'unit_create_valid_from',
}

function isFieldMissing(field: RequiredField): boolean {
  if (field === 'org_office_id') {
    return form.value.org_office_id == null
  }
  if (field === 'name') {
    return !form.value.name.trim()
  }
  if (field === 'code') {
    return !form.value.code.trim()
  }
  return !form.value.valid_from.trim()
}

function firstMissingField(): RequiredField | null {
  const order: RequiredField[] = ['org_office_id', 'name', 'code', 'valid_from']
  return order.find(field => isFieldMissing(field)) ?? null
}

function fieldErrorClass(missing: boolean): string {
  return missing ? 'border-destructive focus-visible:border-destructive focus-visible:ring-destructive/40' : ''
}

function formFieldErrorClass(field: 'name' | 'code'): string {
  return fieldErrorClass(submitAttempted.value && isFieldMissing(field))
}

function officeMultiselectErrorClass(): string {
  return submitAttempted.value && isFieldMissing('org_office_id')
    ? 'archival-single-multiselect-danger'
    : ''
}

function focusByElementId(id: string): void {
  const root = document.getElementById(id)
  if (!root) {
    return
  }
  if (root instanceof HTMLInputElement || root instanceof HTMLTextAreaElement || root instanceof HTMLSelectElement) {
    root.focus()
    root.scrollIntoView({ behavior: 'smooth', block: 'center' })
    return
  }
  const focusable = root.querySelector('input,button,[tabindex]:not([tabindex="-1"])') as HTMLElement | null
  focusable?.focus()
  root.scrollIntoView({ behavior: 'smooth', block: 'center' })
}

watch(form, () => {
  if (!submitAttempted.value) {
    return
  }
  if (!firstMissingField()) {
    submitAttempted.value = false
  }
}, { deep: true })

async function loadCatalogs() {
  try {
    offices.value = await orgApi.fetchOffices({ activeOnly: true })
    allUnits.value = await orgApi.fetchUnits({ activeOnly: true })
  }
  catch {
    toast.error('Error al cargar catálogos')
  }
}

watch(() => form.value.org_office_id, async (id: number | null) => {
  form.value.parent_id = null
  if (id == null) {
    unitsInOffice.value = []
    return
  }
  try {
    unitsInOffice.value = await orgApi.fetchUnits({ activeOnly: true, orgOfficeId: id })
  }
  catch {
    unitsInOffice.value = []
  }
})

async function handleSubmit() {
  submitAttempted.value = true
  const firstMissing = firstMissingField()
  if (firstMissing) {
    const messages: Record<RequiredField, string> = {
      org_office_id: 'Seleccione la agencia a la que pertenece el área',
      name: 'El nombre del área es obligatorio',
      code: 'El código del área es obligatorio',
      valid_from: 'La fecha de inicio de vigencia es obligatoria',
    }
    toast.error(messages[firstMissing])
    await nextTick()
    focusByElementId(requiredFieldIds[firstMissing])
    return
  }

  saving.value = true
  try {
    await $api('/organizational-structure/org-units', {
      method: 'POST',
      body: {
        org_office_id: form.value.org_office_id,
        parent_id: form.value.parent_id ?? undefined,
        name: form.value.name.trim(),
        code: form.value.code.trim(),
        unit_type: form.value.unit_type.trim() || undefined,
        is_document_producer: form.value.is_document_producer,
        manager_staff_id: form.value.manager_staff_id ?? undefined,
        manager_position_name: form.value.manager_position_name.trim() || undefined,
        is_active: form.value.is_active,
        valid_from: form.value.valid_from.trim(),
        valid_to: form.value.valid_to.trim() || null,
        related_org_unit_ids:
          form.value.related_org_unit_ids.length > 0 ? form.value.related_org_unit_ids : undefined,
      },
    })
    toast.success('Área creada')
    router.push('/settings/organizational-structure/units')
  }
  catch (e: any) {
    const fieldErrors = e?.data?.errors as Record<string, string[]> | undefined
    const firstFieldError = fieldErrors
      ? Object.values(fieldErrors).flat().find(message => typeof message === 'string' && message.trim() !== '')
      : undefined
    toast.error(firstFieldError || e?.data?.message || 'Error al crear')
  }
  finally {
    saving.value = false
  }
}

onMounted(() => {
  loadCatalogs()
})
</script>

<template>
  <SettingsLayout :wide="true" hide-intro>
    <form class="flex w-full flex-col gap-4" novalidate @submit.prevent="handleSubmit">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="min-w-0 space-y-0.5">
          <h2 class="text-xl font-bold tracking-tight">
            Nueva área / dependencia
          </h2>
          <p class="text-sm text-muted-foreground">
            Elija la agencia y, si aplica, un área padre de esa sede. El nombre y el código se ven en el organigrama y la TRD.
          </p>
        </div>
        <PageBackButton to="/settings/organizational-structure/units" class="shrink-0">
          Volver a áreas
        </PageBackButton>
      </div>

      <Card class="gap-3 py-4">
        <CardHeader class="gap-0.5 px-5">
          <CardTitle class="text-base">
            Ubicación e identificación
          </CardTitle>
          <CardDescription>
            Los campos con * son obligatorios. El área padre se habilita al elegir la agencia.
          </CardDescription>
        </CardHeader>
        <CardContent class="grid grid-cols-1 items-start gap-x-4 gap-y-3 px-5 md:grid-cols-2 xl:grid-cols-3">
          <div class="flex min-w-0 flex-col gap-1.5">
            <Label for="office">Agencia *</Label>
            <ArchivalSingleMultiselect
              id="office"
              v-model="form.org_office_id"
              coerce-number
              :can-clear="false"
              :options="officeSelectOptions"
              :class="officeMultiselectErrorClass()"
              placeholder="Buscar y seleccionar agencia"
              no-options-text="No hay agencias activas"
              no-results-text="Sin coincidencias"
            />
            <p
              v-if="submitAttempted && isFieldMissing('org_office_id')"
              class="text-xs text-destructive"
            >
              Seleccione una agencia.
            </p>
            <p v-else class="text-xs text-muted-foreground">
              Sede de esta dependencia.
            </p>
          </div>

          <div class="flex min-w-0 flex-col gap-1.5">
            <Label for="parent">Área padre</Label>
            <ArchivalSingleMultiselect
              v-if="hasOffice"
              id="parent"
              :key="`parent-${form.org_office_id}-${parentSelectOptions.length}`"
              v-model="form.parent_id"
              coerce-number
              searchable
              :options="parentSelectOptions"
              placeholder="Opcional: área de la misma agencia"
              no-options-text="Esta agencia aún no tiene otras áreas"
              no-results-text="Sin coincidencias"
            />
            <div
              v-else
              class="flex h-11 items-center rounded-md border border-dashed bg-muted/20 px-3 text-sm text-muted-foreground"
            >
              Primero elija una agencia
            </div>
            <p class="text-xs text-muted-foreground">
              Vacío: queda como área raíz de la agencia.
            </p>
          </div>

          <div class="flex min-w-0 flex-col gap-1.5">
            <Label for="name">Nombre *</Label>
            <Input
              id="name"
              v-model="form.name"
              :class="`h-11 ${formFieldErrorClass('name')}`"
              :aria-invalid="submitAttempted && isFieldMissing('name') ? true : undefined"
              placeholder="Ej: Dirección financiera"
              autocomplete="off"
            />
            <p class="text-xs text-muted-foreground">
              Visible en organigrama y TRD.
            </p>
          </div>

          <div class="flex min-w-0 flex-col gap-1.5">
            <Label for="code">Código *</Label>
            <Input
              id="code"
              v-model="form.code"
              :class="`h-11 ${formFieldErrorClass('code')}`"
              :aria-invalid="submitAttempted && isFieldMissing('code') ? true : undefined"
              maxlength="64"
              placeholder="Ej: 0014"
              autocomplete="off"
            />
            <p class="text-xs text-muted-foreground">
              Clave corta, única en el catálogo.
            </p>
          </div>

          <div class="flex min-w-0 flex-col gap-1.5">
            <Label for="unit_type">Tipo</Label>
            <Input id="unit_type" v-model="form.unit_type" placeholder="Ej: Subdirección, Sección…" class="h-11" />
            <p class="text-xs text-muted-foreground">
              Clasificación interna, opcional.
            </p>
          </div>

          <OrgYesNoMultiselect
            class="!gap-1.5"
            :model-value="form.is_document_producer ? 'yes' : 'no'"
            input-id="unit_create_doc_producer_ms"
            label="¿Productora documental (TRD)?"
            helper-text="Sí si clasifica expedientes según su tabla de retención."
            @update:model-value="(v: OrgYesNoChoice) => { form.is_document_producer = v === 'yes' }"
          />
        </CardContent>
      </Card>

      <div class="grid grid-cols-1 items-start gap-4 xl:grid-cols-5">
        <Card class="gap-3 py-4 xl:col-span-3">
          <CardHeader class="gap-0.5 px-5">
            <CardTitle class="text-base">
              Responsable y relaciones
            </CardTitle>
            <CardDescription>
              El jefe se asigna al editar, cuando haya funcionarios con ubicación vigente.
            </CardDescription>
          </CardHeader>
          <CardContent class="grid grid-cols-1 items-start gap-4 px-5 lg:grid-cols-2">
            <div class="flex min-w-0 flex-col gap-1.5">
              <Label for="mgr_pos_name">Cargo de jefe (referencia)</Label>
              <Input id="mgr_pos_name" v-model="form.manager_position_name" placeholder="Ej: Coordinador de área" class="h-11" />
              <p class="text-xs text-muted-foreground">
                Opcional. Se puede completar al crear el cargo «a cargo del área».
              </p>
            </div>
            <OrgInstitutionalProcessesMultiselect
              v-model="form.related_org_unit_ids"
              :options="areaOptions"
              input-id="unit_create_related_areas_ms"
              label="Áreas asociadas"
              helper-text="Opcional: colaboración o procesos compartidos."
              placeholder="Busque y seleccione áreas creadas"
              no-options-text="No hay áreas creadas aún"
              no-results-text="Sin coincidencias"
            />
          </CardContent>
        </Card>

        <Card class="gap-3 py-4 xl:col-span-2">
          <CardHeader class="gap-0.5 px-5">
            <CardTitle class="text-base">
              Vigencia y estado
            </CardTitle>
            <CardDescription>
              La fecha de inicio conserva el histórico. El cierre es opcional.
            </CardDescription>
          </CardHeader>
          <CardContent class="space-y-4 px-5">
            <OrgStructureValidityPeriodFields
              v-model:valid-from="form.valid_from"
              v-model:valid-to="form.valid_to"
              bare
              from-input-id="unit_create_valid_from"
              to-input-id="unit_create_valid_to"
            />
            <OrgStructureActiveMultiselect
              :model-value="form.is_active"
              gender="feminine"
              input-id="unit_create_active_ms"
              helper-text="Las inactivas no salen en asignaciones ni en altas por defecto."
              @update:model-value="onUnitActiveChange"
            />
          </CardContent>
        </Card>
      </div>

      <div class="sticky bottom-0 z-10 -mx-4 flex justify-end gap-2 border-t bg-background/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
        <Button type="button" variant="outline" @click="router.push('/settings/organizational-structure/units')">
          Cancelar
        </Button>
        <Button type="submit" :disabled="saving">
          <Icon v-if="saving" name="i-lucide-loader-2" class="mr-2 h-4 w-4 animate-spin" />
          {{ saving ? 'Guardando...' : 'Crear área' }}
        </Button>
      </div>
    </form>
  </SettingsLayout>
</template>
