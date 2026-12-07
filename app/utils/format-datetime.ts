/**
 * Formateo de fechas/horas que vienen del API.
 *
 * El API guarda en UTC y emite ISO 8601 con `Z`; sin `timeZone` el navegador las convertiría a la
 * zona configurada en el equipo del usuario. Fijamos la hora de Colombia para que no dependa del PC.
 */

export const APP_TIME_ZONE = 'America/Bogota'

/** Fecha de solo día (`YYYY-MM-DD`): no tiene hora, no debe cambiar de día por la zona horaria. */
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/

function parseServerDate(value: string | Date | null | undefined): Date | null {
  if (value == null || value === '') {
    return null
  }
  const d = value instanceof Date ? value : new Date(value)
  return Number.isNaN(d.getTime()) ? null : d
}

/**
 * Fecha y hora en zona Colombia. Sin opciones de fecha/hora usa el formato por defecto de
 * `toLocaleString('es-CO')` (fecha + hora).
 */
export function formatDateTimeBogota(
  value: string | Date | null | undefined,
  opts: Intl.DateTimeFormatOptions = {},
  fallback = '—',
): string {
  const d = parseServerDate(value)
  if (!d) {
    return fallback
  }
  return d.toLocaleString('es-CO', { ...opts, timeZone: APP_TIME_ZONE })
}

/**
 * Solo la fecha (día) de un instante del servidor, en zona Colombia.
 * Si llega una fecha de solo día (`YYYY-MM-DD`) se muestra ese mismo día, sin desplazarlo.
 */
export function formatDateBogota(
  value: string | Date | null | undefined,
  opts: Intl.DateTimeFormatOptions = {},
  fallback = '—',
): string {
  const d = parseServerDate(value)
  if (!d) {
    return fallback
  }
  const isDateOnly = typeof value === 'string' && DATE_ONLY.test(value.trim())
  // `new Date('YYYY-MM-DD')` es medianoche UTC: se formatea en UTC para conservar el día.
  return d.toLocaleDateString('es-CO', { ...opts, timeZone: isDateOnly ? 'UTC' : APP_TIME_ZONE })
}
