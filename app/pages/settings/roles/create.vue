<script setup lang="ts">
import { toast } from 'vue-sonner'
import type { Permission, RoleTemplate } from '~/types/role'
import {
  permissionDomainsForEnabledModules,
  type ProductModule,
} from '~/constants/application-domains'

definePageMeta({
  layout: 'default',
  middleware: 'permission',
  permissions: 'roles_crear',
})

const { $api } = useNuxtApp()
const router = useRouter()
const route = useRoute()
const { goBack: goBackFallback } = useNavigationBack('/settings/roles')

const returnTo = computed(() => {
  const value = route.query.returnTo
  return typeof value === 'string' && value.startsWith('/') ? value : null
})

const fromUserCreate = computed(() => returnTo.value === '/settings/users/create')

function goBack() {
  if (returnTo.value) {
    void router.push(returnTo.value)
    return
  }
  goBackFallback()
}

const formData = ref({
  name: '',
  permissions: [] as string[],
  enabledModules: ['creditos', 'gestion_documental'] as ProductModule[],
})

const permissions = ref<Permission[]>([])
const templates = ref<RoleTemplate[]>([])
const selectedTemplateKeys = ref<string[]>([])
const loading = ref(false)
const saving = ref(false)
const { manageableDomains } = useRoleAssignmentScope()

const allowedProductModules = computed((): ProductModule[] | null => {
  const manageable = manageableDomains.value
  if (manageable === null) {
    return null
  }

  return manageable.filter((domain): domain is ProductModule => domain !== 'sistema')
})

const visiblePermissionDomains = computed(() =>
  permissionDomainsForEnabledModules(formData.value.enabledModules, manageableDomains.value),
)

watch(allowedProductModules, (allowed) => {
  if (!allowed) {
    return
  }

  const next = formData.value.enabledModules.filter(module => allowed.includes(module))
  formData.value.enabledModules = next.length > 0 ? next : [...allowed]
}, { immediate: true })

const templateOptions = computed(() =>
  templates.value.map(template => ({
    value: template.key,
    label: template.label,
  })),
)

const selectedTemplates = computed(() =>
  templates.value.filter(template => selectedTemplateKeys.value.includes(template.key)),
)

function applyRoleTemplatePermissions(keys: string[]) {
  const uniqueKeys = [...new Set(keys.map(key => String(key)))]
  if (uniqueKeys.length === 0) {
    return
  }

  const allowed = new Set(permissions.value.map(permission => permission.name))
  const merged = new Set<string>()
  const labels: string[] = []

  for (const key of uniqueKeys) {
    const template = templates.value.find(item => item.key === key)
    if (!template) {
      continue
    }
    labels.push(template.label)
    for (const permission of template.permissions) {
      if (allowed.has(permission)) {
        merged.add(permission)
      }
    }
  }

  if (labels.length === 0) {
    return
  }

  formData.value.permissions = [...merged]
  toast.success(
    labels.length === 1
      ? `Permisos cargados desde «${labels[0]}»`
      : `Permisos unidos desde ${labels.length} plantillas`,
  )
}

function onRoleTemplatesPicked(keys: Array<string | number>) {
  const next = keys.map(key => String(key))
  selectedTemplateKeys.value = next
  applyRoleTemplatePermissions(next)
}

const fetchPermissionsAndTemplates = async () => {
  loading.value = true
  try {
    const [permRes, tplRes] = await Promise.all([
      $api<{ data: Permission[] }>('/roles/permissions'),
      $api<{ data: RoleTemplate[] }>('/roles/templates'),
    ])
    permissions.value = permRes.data
    templates.value = tplRes.data
  } catch (error) {
    console.error('Error al cargar permisos o plantillas:', error)
    toast.error('Error al cargar permisos o plantillas')
  } finally {
    loading.value = false
  }
}

const handleSubmit = async () => {
  if (!formData.value.name.trim()) {
    toast.error('El nombre del rol es requerido')
    return
  }
  saving.value = true
  try {
    const res = await $api<{ data: { name: string } }>('/roles', {
      method: 'POST',
      body: {
        name: formData.value.name,
        permissions: formData.value.permissions,
        enabled_modules: formData.value.enabledModules,
      },
    })
    toast.success('Rol creado correctamente')
    if (returnTo.value) {
      await router.push({
        path: returnTo.value,
        query: { role_name: res.data.name },
      })
      return
    }
    router.push('/settings/roles')
  } catch (error: any) {
    const message = error?.data?.message || error?.data?.errors?.name?.[0] || 'Error al crear el rol'
    toast.error(message)
  } finally {
    saving.value = false
  }
}

onMounted(() => fetchPermissionsAndTemplates())
</script>

<template>
  <SettingsLayout :wide="true">
    <div class="flex w-full flex-col gap-4">
      <div class="flex items-center justify-between">
        <div>
          <h2 class="text-2xl font-bold tracking-tight">
            Crear Nuevo Rol
          </h2>
          <p class="text-muted-foreground">
            {{
              fromUserCreate
                ? 'Al guardar volverá al alta de usuario con este rol preseleccionado.'
                : 'Define un nuevo rol y asigna sus permisos'
            }}
          </p>
        </div>
        <Button variant="outline" @click="goBack">
          <Icon name="i-lucide-arrow-left" class="mr-2 h-4 w-4" />
          Volver
        </Button>
      </div>

      <form @submit.prevent="handleSubmit">
        <div class="grid gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Información del Rol</CardTitle>
              <CardDescription>Información básica del rol</CardDescription>
            </CardHeader>
            <CardContent class="space-y-4">
              <div>
                <Label for="name">Nombre del Rol *</Label>
                <Input
                  id="name"
                  v-model="formData.name"
                  required
                  placeholder="Ej: moderador, editor, supervisor..."
                />
                <p class="mt-1 text-sm text-muted-foreground">
                  El nombre debe ser único y en minúsculas (ej: moderador, editor)
                </p>
              </div>

              <div v-if="!loading && templates.length > 0" class="space-y-2">
                <Label for="role-template">Plantilla (opcional)</Label>
                <ArchivalMultiMultiselect
                  id="role-template"
                  class="max-w-xl"
                  :model-value="selectedTemplateKeys"
                  :options="templateOptions"
                  :coerce-number="false"
                  placeholder="Buscar y seleccionar una o más plantillas…"
                  no-options-text="No hay plantillas"
                  no-results-text="Sin coincidencias"
                  @update:model-value="onRoleTemplatesPicked"
                />
                <ul
                  v-if="selectedTemplates.length > 0"
                  class="space-y-1 text-sm leading-relaxed text-muted-foreground"
                >
                  <li v-for="template in selectedTemplates" :key="template.key">
                    <span class="font-medium text-foreground">{{ template.label }}.</span>
                    {{ template.description }}
                  </li>
                </ul>
                <p v-else class="text-sm leading-relaxed text-muted-foreground">
                  Puede elegir varias plantillas: se unen sus permisos. Después puede ajustarlos abajo.
                </p>
              </div>
            </CardContent>
          </Card>

          <SettingsRoleModulesCard
            v-model="formData.enabledModules"
            :allowed-modules="allowedProductModules"
          />

          <Card>
            <CardHeader>
              <CardTitle>Permisos</CardTitle>
              <CardDescription>
                Agrupados por módulo. Solo aparecen los permisos de los módulos activos y los de sistema.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <SettingsRolePermissionsPicker
                v-model="formData.permissions"
                :permissions="permissions"
                :loading="loading"
                :visible-domains="visiblePermissionDomains"
              />
            </CardContent>
          </Card>

          <div class="flex justify-end gap-4">
            <Button type="button" variant="outline" @click="goBack">
              Cancelar
            </Button>
            <Button type="submit" :disabled="saving">
              <Icon v-if="saving" name="i-lucide-loader-2" class="mr-2 h-4 w-4 animate-spin" />
              {{ saving ? 'Guardando...' : (fromUserCreate ? 'Crear y volver al usuario' : 'Crear Rol') }}
            </Button>
          </div>
        </div>
      </form>
    </div>
  </SettingsLayout>
</template>
