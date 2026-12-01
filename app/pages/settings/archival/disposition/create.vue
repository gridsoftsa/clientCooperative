<script setup lang="ts">
import { toast } from 'vue-sonner'
import { ARCHIVAL_DISPOSITION_TYPE_OPTIONS } from '~/constants/archival-lifecycle'

definePageMeta({
  layout: 'default',
  middleware: 'permission',
  permissions: 'trd_disposicion_editar',
})

const router = useRouter()
const { $api } = useNuxtApp()
const api = useArchivalLifecycleApi()

const saving = ref(false)
const orgUnitId = ref<number | null>(null)
const units = ref<Array<{ id: number, name: string, code: string }>>([])
const orgUnitOptions = computed(() => units.value.map(unit => ({
  value: unit.id,
  label: unit.code ? `${unit.code} — ${unit.name}` : unit.name,
})))
const dispositionTypeOptions = ARCHIVAL_DISPOSITION_TYPE_OPTIONS.map(option => ({
  value: option.value,
  label: option.label,
}))
const eligibleDocs = ref<Array<{ id: number, title?: string, credit_application_code?: string | null }>>([])
const selectedDocIds = ref<number[]>([])

const form = ref({
  act_code: `ACT-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}`,
  disposition_type: 'elimination',
  act_date: new Date().toISOString().slice(0, 10),
  description: '',
})

async function loadUnits() {
  const res = await $api<{ data: Array<{ id: number, name: string, code: string, is_document_producer?: boolean }> }>(
    '/organizational-structure/org-units',
    { query: { per_page: 200, is_active: true } },
  )
  units.value = (res.data ?? []).filter(u => u.is_document_producer)
}

async function loadEligible() {
  eligibleDocs.value = await api.fetchLifecycleDocuments({
    org_unit_id: orgUnitId.value,
    eligible_disposition: 1,
  })
}

async function submit() {
  saving.value = true
  try {
    const res = await api.createDispositionAct({
      ...form.value,
      org_unit_id: orgUnitId.value ?? null,
      document_ids: selectedDocIds.value,
    })
    toast.success(res.message ?? 'Acta creada')
    await router.push(`/settings/archival/disposition/${res.data.id}`)
  } catch (e: unknown) {
    toast.error(e instanceof Error ? e.message : 'Error al crear acta')
  } finally {
    saving.value = false
  }
}

watch(orgUnitId, () => {
  loadEligible()
})

function toggleDoc(id: number) {
  const currentId = Number(id)

  if (selectedDocIds.value.includes(currentId)) {
    selectedDocIds.value = selectedDocIds.value.filter(docId => docId !== currentId)
    return
  }

  selectedDocIds.value = [...selectedDocIds.value, currentId]
}

onMounted(async () => {
  await loadUnits()
  await loadEligible()
})
</script>

<template>
  <SettingsLayout wide hide-intro>
    <div class="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <div class="space-y-2">
        <PageBackButton to="/settings/archival/disposition">
          Actas
        </PageBackButton>
        <h2 class="text-2xl font-bold tracking-tight">
          Nueva acta de disposición
        </h2>
        <p class="text-sm leading-relaxed text-muted-foreground">
          El área es opcional y solo filtra los documentos. El tipo y la fecha identifican el acta.
        </p>
      </div>

      <Card>
        <CardContent class="space-y-5 pt-6">
          <div class="grid gap-4 sm:grid-cols-2">
            <div class="space-y-2">
              <Label for="disposition-act-code">Código acta *</Label>
              <Input id="disposition-act-code" v-model="form.act_code" />
            </div>
            <div class="space-y-2">
              <Label for="disposition-org-unit">Área productora</Label>
              <ArchivalSingleMultiselect
                id="disposition-org-unit"
                v-model="orgUnitId"
                :options="orgUnitOptions"
                coerce-number
                placeholder="Opcional: todas las áreas"
                no-options-text="No hay áreas productoras"
                no-results-text="Sin coincidencias"
              />
            </div>
            <div class="space-y-2">
              <Label for="disposition-type">Tipo disposición *</Label>
              <ArchivalSingleMultiselect
                id="disposition-type"
                :model-value="form.disposition_type"
                :options="dispositionTypeOptions"
                :can-clear="false"
                placeholder="Seleccione el tipo"
                @update:model-value="form.disposition_type = String($event ?? 'elimination')"
              />
            </div>
            <div class="space-y-2">
              <Label for="disposition-act-date">Fecha acta *</Label>
              <Input id="disposition-act-date" v-model="form.act_date" type="date" />
            </div>
          </div>
          <div class="space-y-2">
            <Label for="disposition-description">Descripción</Label>
            <textarea
              id="disposition-description"
              v-model="form.description"
              class="flex min-h-[96px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              rows="3"
            />
          </div>

          <div class="space-y-2 border-t pt-4">
            <Label>Documentos elegibles para disposición</Label>
            <p v-if="!eligibleDocs.length" class="rounded-lg border border-dashed px-4 py-6 text-sm text-muted-foreground">
              No hay documentos en archivo central o histórico con el plazo cumplido para el área seleccionada.
            </p>
            <div v-else class="flex max-h-64 flex-col gap-2 overflow-y-auto rounded-lg border p-3">
              <Checkbox
                v-for="doc in eligibleDocs"
                :key="doc.id"
                :checked="selectedDocIds.includes(Number(doc.id))"
                @update:checked="toggleDoc(doc.id)"
              >
                <span class="text-left">
                  #{{ doc.id }} {{ doc.credit_application_code }} — {{ doc.title }}
                </span>
              </Checkbox>
            </div>
          </div>

          <div class="flex justify-end">
            <Button :disabled="saving" @click="submit">
              Crear acta (borrador)
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  </SettingsLayout>
</template>
