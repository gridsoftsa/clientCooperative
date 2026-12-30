/**
 * Etiquetas en español para nombres de rol (`roles.name` en BD).
 * Los valores técnicos (snake_case) se conservan para API y rutas.
 */
const ROLE_DISPLAY_LABELS: Record<string, string> = {
  super_admin: 'Super administrador',
  admin: 'Administrador',
  user: 'Usuario',
  asesor: 'Asesor',
  analista: 'Analista',
  auxiliar_credito: 'Auxiliar de crédito',
  director_agencia: 'Director de agencia',
  director_credito: 'Director de crédito',
  gestor_documental: 'Gestor documental',
  director_area: 'Aprobador de área',
  jefe_area: 'Aprobador de área',
  gd_encargado_ventanilla: 'Operador de ventanilla',
  gd_auxiliar_area: 'Productor documental',
  administrador_usuarios: 'Administrador de usuarios',
  lector: 'Lector',
  auditor: 'Auditor',
}

export function roleAssignedUserLabel(user: { name: string, full_name?: string | null }): string {
  const fullName = user.full_name?.trim()
  return fullName || user.name
}

export function getRoleDisplayLabel(name: string): string {
  const fixed = ROLE_DISPLAY_LABELS[name]
  if (fixed) {
    return fixed
  }
  return name
    .split('_')
    .filter(Boolean)
    .map(seg => seg.charAt(0).toUpperCase() + seg.slice(1).toLowerCase())
    .join(' ')
}

/** Badge «Sistema» en listados (roles internos con todos los permisos por convención). */
export function roleShowsSystemBadge(name: string): boolean {
  return name === 'admin' || name === 'super_admin'
}
