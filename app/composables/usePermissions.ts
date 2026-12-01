/**
 * Composable para verificar roles y permisos del usuario autenticado
 */
export function usePermissions() {
  const { user } = useAuth()

  /**
   * super_admin debe pasar cualquier comprobación de permiso en UI (coincide con reglas de negocio en API).
   * Evita menús ocultos aunque algún permiso esté inactivo en BD o la lista efectiva venga incompleta.
   */
  function bypassesPermissionChecks(): boolean {
    if (import.meta.server || !user.value?.roles?.length) {
      return false
    }

    return user.value.roles.includes('super_admin')
  }

  /**
   * Verifica si el usuario tiene un rol específico
   */
  function hasModule(module: 'creditos' | 'gestion_documental'): boolean {
    if (import.meta.server || !user.value) {
      return false
    }

    if (bypassesPermissionChecks()) {
      return true
    }

    const modules = user.value.enabled_modules

    if (!modules) {
      return true
    }

    return modules.includes(module)
  }

  function hasAllModules(modules: Array<'creditos' | 'gestion_documental'>): boolean {
    return modules.every(module => hasModule(module))
  }

  function isProductModuleInUse(module: 'creditos' | 'gestion_documental'): boolean {
    if (import.meta.server || !user.value) {
      return false
    }

    const inUse = user.value.product_modules_in_use
    if (!inUse) {
      return hasModule(module)
    }

    return inUse.includes(module)
  }

  function canConfigureApplicantTrd(): boolean {
    return hasModule('gestion_documental') && isProductModuleInUse('gestion_documental')
  }

  function hasRole(role: string): boolean {
    if (!user.value?.roles) {
      return false
    }
    return user.value.roles.includes(role)
  }

  /**
   * Verifica si el usuario tiene alguno de los roles especificados
   */
  function hasAnyRole(roles: string[]): boolean {
    if (!user.value?.roles || roles.length === 0) {
      return false
    }
    return roles.some(role => user.value?.roles?.includes(role))
  }

  /**
   * Verifica si el usuario tiene todos los roles especificados
   */
  function hasAllRoles(roles: string[]): boolean {
    if (!user.value?.roles || roles.length === 0) {
      return false
    }
    return roles.every(role => user.value?.roles?.includes(role))
  }

  /**
   * Misma lógica que `hasPermission` pero sin excepción para `super_admin`.
   * Úsala en UI que debe ocultarse incluso para super admin si el permiso no está en el rol
   * (p. ej. resumen financiero en radicación acordado por negocio).
   */
  function hasPermissionStrict(permission: string): boolean {
    if (import.meta.server) {
      return false
    }
    if (!user.value?.permissions) {
      return false
    }
    return user.value.permissions.includes(permission)
  }

  /**
   * Verifica si el usuario tiene un permiso específico
   */
  function hasPermission(permission: string): boolean {
    // Durante SSR, no hay usuario, así que retornar false silenciosamente
    if (import.meta.server) {
      return false
    }

    if (bypassesPermissionChecks()) {
      return true
    }

    if (!user.value?.permissions) {
      return false
    }

    return user.value.permissions.includes(permission)
  }

  function hasAnyPermissionStrict(permissions: string[]): boolean {
    if (import.meta.server) {
      return false
    }
    if (!user.value?.permissions?.length || permissions.length === 0) {
      return false
    }
    return permissions.some(permission => user.value?.permissions?.includes(permission))
  }

  /**
   * Verifica si el usuario tiene alguno de los permisos especificados
   */
  function hasAnyPermission(permissions: string[]): boolean {
    // Durante SSR, no hay usuario, así que retornar false silenciosamente
    if (import.meta.server) {
      return false
    }

    if (bypassesPermissionChecks()) {
      return true
    }

    if (!user.value?.permissions || permissions.length === 0) {
      return false
    }

    return permissions.some(permission => user.value?.permissions?.includes(permission))
  }

  function hasAllPermissionsStrict(permissions: string[]): boolean {
    if (import.meta.server) {
      return false
    }
    if (!user.value?.permissions || permissions.length === 0) {
      return false
    }
    return permissions.every(permission => user.value?.permissions?.includes(permission))
  }

  /**
   * Verifica si el usuario tiene todos los permisos especificados
   */
  function hasAllPermissions(permissions: string[]): boolean {
    if (import.meta.server) {
      return false
    }

    if (bypassesPermissionChecks()) {
      return true
    }

    if (!user.value?.permissions || permissions.length === 0) {
      return false
    }

    return permissions.every(permission => user.value?.permissions?.includes(permission))
  }

  /**
   * Verifica si el usuario es super administrador (ve todas las sucursales sin restricción)
   */
  const isSuperAdmin = computed(() => hasRole('super_admin'))

  /**
   * Verifica si el usuario es administrador (admin o super_admin; visibilidad según sucursales permitidas)
   */
  const isAdmin = computed(() => hasRole('admin') || hasRole('super_admin'))

  /**
   * Obtiene todos los roles del usuario
   */
  const roles = computed(() => user.value?.roles || [])

  /**
   * Obtiene todos los permisos del usuario
   */
  const permissions = computed(() => user.value?.permissions || [])

  return {
    hasModule,
    hasAllModules,
    isProductModuleInUse,
    canConfigureApplicantTrd,
    hasRole,
    hasAnyRole,
    hasAllRoles,
    hasPermission,
    hasPermissionStrict,
    hasAnyPermission,
    hasAnyPermissionStrict,
    hasAllPermissions,
    hasAllPermissionsStrict,
    isSuperAdmin,
    isAdmin,
    roles,
    permissions,
  }
}
