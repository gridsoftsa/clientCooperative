<script setup lang="ts">
import { toast } from 'vue-sonner'
import type { OrgOffice } from '~/types/org-structure'
import type { OrgUnitRow } from '~/composables/useOrgStructureApi'
import { toDateInputValue } from '~/utils/dateInputValue'

definePageMeta({
  layout: 'default',
  middleware: 'permission',
  permissions: 'estructura_org_editar',
})

const router = useRouter()
const route = useRoute()
const unitId = computed(() => Number(route.params.id))
const { $api } = useNuxtApp()
const orgApi = useOrgStructureApi()

const offices = ref<OrgOffice[]>([])
const unitsInOffice = ref<OrgUnitRow[]>([])
const loading = ref(true)
const managerStaffSelectRef = ref<{
  ensureManagerInList: (manager: { id: number, first_name: string, first_last_name: string } | null | undefined) => void
  containsStaff: (staffId: number) => boolean
} | null>(null)
const pendingManagerStaff = ref<{ id: number, first_name: string, first_last_name: string } | null>(null)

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
  valid_from: '',
  valid_to: '',
})

const saving = ref(false)
const loadedIsActive = ref(true)
const storedDeactivationReason = ref<string | null>(null)
const deactivateDialogOpen = ref(false)
const deactivateConfirmed = ref(false)
const deactivationReason = ref('')

function onUnitActiveChange(value: boolean) {
  form.value.is_active = value
}

function confirmUnitDeactivation(reason: string) {
  deactivationReason.value = reason
  deactivateConfirmed.value = true
  deactivateDialogOpen.value = false
  void handleSubmit()
}

function onDocumentProducerChange(value: unknown): void {
  form.value.is_document_producer = value === 'yes'
}

const parentsFiltered = computed(() =>
  unitsInOffice.value.filter(u => u.id !== unitId.value),
)

const officeSelectOptions = computed(() =>
  offices.value.map(o => ({
    value: o.id,
    label: o.name,
  })),
)

const parentSelectOptions = computed(() =>
  parentsFiltered.value.map(u => ({
    value: u.id,
    label: `${u.name} — ${u.code}`,
  })),
)

async function loadCatalogs() {
    offices.value = await orgApi.fetchOffices({ activeOnly: false })
}

function onManagerStaffReady() {
  const select = managerStaffSelectRef.value
  if (!select) {
    return
  }

  select.ensureManagerInList(pendingManagerStaff.value ?? undefined)

  const pendingId = pendingManagerStaff.value?.id ?? null
  if (form.value.manager_staff_id == null && pendingId != null && select.containsStaff(pendingId)) {
    form.value.manager_staff_id = pendingId
  }

  if (
    form.value.manager_staff_id != null
    && !select.containsStaff(form.value.manager_staff_id)
  ) {
    form.value.manager_staff_id = null
  }
}

async function refreshUnitsForOffice(id: number) {
  unitsInOffice.value = await orgApi.fetchUnits({ orgOfficeId: id })
}

watch(() => form.value.org_office_id, async (id) => {
  if (id == null) {
    unitsInOffice.value = []
    return
  }
  await refreshUnitsForOffice(id)
})

async function loadUnit() {
  loading.value = true
  try {
    await loadCatalogs()
    const res = await $api<{ data: OrgUnitRow }>(`/organizational-structure/org-units/${unitId.value}`)
    const u = res.data
    pendingManagerStaff.value = u.manager_staff ?? null
    form.value = {
      org_office_id: u.org_office_id,
      parent_id: u.parent_id,
      name: u.name,
      code: u.code,
      unit_type: u.unit_type ?? '',
      is_document_producer: Boolean(u.is_document_producer),
      manager_staff_id: u.manager_staff_id ?? null,
      manager_position_name: u.manager_position_name ?? '',
      is_active: Boolean(u.is_active),
      valid_from: toDateInputValue(u.valid_from),
      valid_to: toDateInputValue(u.valid_to),
    }
    loadedIsActive.value = Boolean(u.is_active)
    storedDeactivationReason.value = u.deactivation_reason?.trim() || null
    await refreshUnitsForOffice(u.org_office_id)
  }
  catch {
    toast.error('No se encontró el área')
    router.push('/settings/organizational-structure/units')
  }
  finally {
    loading.value = false
  }
}

async function handleSubmit() {
  if (form.value.org_office_id == null || !form.value.name.trim() || !form.value.code.trim()) {
    toast.error('Agencia, nombre y código son obligatorios')
    return
  }
  const turningOff = loadedIsActive.value && form.value.is_active === false
  if (turningOff && !deactivateConfirmed.value) {
    deactivateDialogOpen.value = true
    return
  }
  const reason = deactivationReason.value
  deactivateConfirmed.value = false
  deactivationReason.value = ''

  saving.value = true
  try {
    await $api(`/organizational-structure/org-units/${unitId.value}`, {
      method: 'PUT',
      body: {
        org_office_id: form.value.org_office_id,
        parent_id: form.value.parent_id ?? undefined,
        name: form.value.name.trim(),
        code: form.value.code.trim(),
        unit_type: form.value.unit_type.trim() || null,
        is_document_producer: form.value.is_document_producer,
        manager_staff_id: form.value.manager_staff_id ?? null,
        manager_position_name: form.value.manager_position_name.trim() || null,
        is_active: form.value.is_active,
        valid_from: form.value.valid_from.trim(),
        valid_to: form.value.valid_to.trim() || null,
        ...(turningOff ? { deactivation_reason: reason.trim() === '' ? null : reason.trim() } : {}),
      },
    })
    toast.success('Área actualizada')
    router.push('/settings/organizational-structure/units')
  }
  catch (e: any) {
    toast.error(e?.data?.message || 'Error al guardar')
  }
  finally {
    saving.value = false
  }
}

onMounted(() => {
  loadUnit()
})
</script>

<template>
  <SettingsLayout :wide="true" hide-intro>
    <div class="flex w-full flex-col gap-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="min-w-0 space-y-0.5">
          <h2 class="text-xl font-bold tracking-tight">
            Editar área / dependencia
          </h2>
          <p class="text-sm text-muted-foreground">
            Actualice la agencia, el área padre y el jefe de esta dependencia.
          </p>
        </div>
        <PageBackButton to="/settings/organizational-structure/units" class="shrink-0">
          Volver a áreas
        </PageBackButton>
      </div>

      <div v-if="loading" class="flex justify-center py-16">
        <Icon name="i-lucide-loader-2" class="h-8 w-8 animate-spin text-muted-foreground" />
      </div>

      <form v-else class="flex w-full flex-col gap-4" novalidate @submit.prevent="handleSubmit">
        <Card class="gap-3 py-4">
          <CardHeader class="gap-0.5 px-5">
            <CardTitle class="text-base">
              Ubicación e identificación
            </CardTitle>
            <CardDescription>
              Los campos con * son obligatorios. El área padre solo lista dependencias de la misma agencia.
            </CardDescription>
          </CardHeader>
          <CardContent class="grid grid-cols-1 items-start gap-x-4 gap-y-3 px-5 md:grid-cols-2 xl:grid-cols-3">
            <div class="flex min-w-0 flex-col gap-1.5">
              <Label for="office_e">Agencia *</Label>
              <ArchivalSingleMultiselect
                id="office_e"
                v-model="form.org_office_id"
                coerce-number
                :can-clear="false"
                :options="officeSelectOptions"
                placeholder="Buscar y seleccionar agencia"
                no-options-text="No hay agencias"
                no-results-text="Sin coincidencias"
              />
              <p class="text-xs text-muted-foreground">
                Sede de esta dependencia.
              </p>
            </div>
            <div class="flex min-w-0 flex-col gap-1.5">
              <Label for="parent_e">Área padre</Label>
              <ArchivalSingleMultiselect
                v-if="form.org_office_id != null"
                id="parent_e"
                :key="`parent-e-${form.org_office_id}-${parentSelectOptions.length}`"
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
              <Label for="name_e">Nombre *</Label>
              <Input id="name_e" v-model="form.name" proper-name required class="h-11" placeholder="Ej: Dirección financiera" autocomplete="off" />
              <p class="text-xs text-muted-foreground">
                Visible en áreas productoras y TRD.
              </p>
            </div>
            <div class="flex min-w-0 flex-col gap-1.5">
              <Label for="code_e">Código *</Label>
              <Input id="code_e" v-model="form.code" required class="h-11" maxlength="64" placeholder="Ej: 0014" autocomplete="off" />
              <p class="text-xs text-muted-foreground">
                Clave corta, única en el catálogo.
              </p>
            </div>
            <div class="flex min-w-0 flex-col gap-1.5">
              <Label for="unit_type_e">Tipo</Label>
              <Input id="unit_type_e" v-model="form.unit_type" proper-name placeholder="Ej: Subdirección, Sección…" class="h-11" />
              <p class="text-xs text-muted-foreground">
                Clasificación interna, opcional.
              </p>
            </div>
            <div class="flex min-w-0 flex-col gap-1.5">
              <Label id="unit_edit_doc_producer_label">¿Productora documental (TRD)?</Label>
              <RadioGroup
                class="flex h-11 flex-row items-center gap-5"
                aria-labelledby="unit_edit_doc_producer_label"
                :model-value="form.is_document_producer ? 'yes' : 'no'"
                @update:model-value="onDocumentProducerChange"
              >
                <div class="flex items-center gap-2">
                  <RadioGroupItem id="unit_edit_doc_producer_yes" value="yes" />
                  <Label for="unit_edit_doc_producer_yes" class="cursor-pointer font-normal">Sí</Label>
                </div>
                <div class="flex items-center gap-2">
                  <RadioGroupItem id="unit_edit_doc_producer_no" value="no" />
                  <Label for="unit_edit_doc_producer_no" class="cursor-pointer font-normal">No</Label>
                </div>
              </RadioGroup>
              <p class="text-xs text-muted-foreground">
                Sí si clasifica expedientes según su tabla de retención.
              </p>
            </div>
          </CardContent>
        </Card>

        <div class="grid grid-cols-1 items-start gap-4 xl:grid-cols-5">
          <Card class="gap-3 py-4 xl:col-span-3">
            <CardHeader class="gap-0.5 px-5">
              <CardTitle class="text-base">
                Responsable
              </CardTitle>
              <CardDescription>
                El jefe debe tener ubicación vigente en esta área.
              </CardDescription>
            </CardHeader>
            <CardContent class="grid grid-cols-1 items-start gap-4 px-5 lg:grid-cols-2">
              <div class="flex min-w-0 flex-col gap-1.5">
                <Label for="mgr_e_ms">Jefe del área</Label>
                <OrgUnitManagerStaffMultiselect
                  ref="managerStaffSelectRef"
                  v-model="form.manager_staff_id"
                  class="!max-w-none"
                  :org-unit-id="unitId"
                  input-id="mgr_e_ms"
                  helper-text="Funcionario vigente en el área, o el cargo marcado «a cargo del área»."
                  @ready="onManagerStaffReady"
                />
              </div>
              <div class="flex min-w-0 flex-col gap-1.5">
                <Label for="mgr_pos_name_e">Cargo de jefe (referencia)</Label>
                <Input id="mgr_pos_name_e" v-model="form.manager_position_name" proper-name placeholder="Ej: Coordinador de área" class="h-11" />
                <p class="text-xs text-muted-foreground">
                  Opcional. Puede actualizarse al crear un cargo «a cargo del área».
                </p>
              </div>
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
                from-input-id="unit_edit_valid_from"
                to-input-id="unit_edit_valid_to"
              />
              <OrgStructureActiveMultiselect
                :model-value="form.is_active"
                gender="feminine"
                input-id="unit_edit_active_ms"
                helper-text="Las inactivas no salen en asignaciones ni en altas por defecto."
                @update:model-value="onUnitActiveChange"
              />
              <p v-if="!form.is_active && storedDeactivationReason" class="text-sm text-muted-foreground">
                Motivo registrado: {{ storedDeactivationReason }}
              </p>
            </CardContent>
          </Card>
        </div>

        <div class="sticky bottom-0 z-10 -mx-4 flex justify-end gap-2 border-t bg-background/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
          <Button type="button" variant="outline" @click="router.push('/settings/organizational-structure/units')">
            Cancelar
          </Button>
          <Button type="submit" :disabled="saving">
            <Icon v-if="saving" name="i-lucide-loader-2" class="mr-2 h-4 w-4 animate-spin" />
            {{ saving ? 'Guardando...' : 'Guardar cambios' }}
          </Button>
        </div>
      </form>
    </div>
    <ConfirmWithReasonDialog
      v-model:open="deactivateDialogOpen"
      title="Desactivar área"
      :description="`¿Está seguro de desactivar el área ${form.name.trim() || ''}? El código queda reservado y puede reactivarla después.`"
      reason-label="Motivo"
      reason-placeholder="Puede indicar por qué se desactiva"
      confirm-text="Desactivar"
      cancel-text="Cancelar"
      :min-length="0"
      :loading="saving"
      @confirm="confirmUnitDeactivation"
    />
  </SettingsLayout>
</template>
