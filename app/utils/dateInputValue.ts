/** Muestra `YYYY-MM-DD` como `DD/MM/YYYY` para mensajes al usuario. */
export function formatIsoDateForDisplay(iso: string | null | undefined): string {
  if (iso == null || iso === '') {
    return '—'
  }

  const slice = String(iso).slice(0, 10)
  const [year, month, day] = slice.split('-')
  if (!year || !month || !day) {
    return slice
  }

  return `${day}/${month}/${year}`
}

/**
 * Muestra fecha y hora de un valor ISO sin desplazar el día por zona horaria.
 * `2027-12-27T00:00:00.000000Z` queda como `27/12/2027, 12:00 a. m.`.
 */
export function formatIsoDateTimeForDisplay(iso: string | null | undefined): string {
  if (iso == null || iso === '') {
    return '—'
  }

  const value = String(iso)
  const dateLabel = formatIsoDateForDisplay(value)
  const timeMatch = value.match(/T(\d{2}):(\d{2})/)
  if (!timeMatch) {
    return dateLabel
  }

  const hours = Number(timeMatch[1])
  const minutes = timeMatch[2]
  if (!Number.isFinite(hours) || minutes == null) {
    return dateLabel
  }

  const suffix = hours >= 12 ? 'p. m.' : 'a. m.'
  const hour12 = hours % 12 === 0 ? 12 : hours % 12

  return `${dateLabel}, ${hour12}:${minutes} ${suffix}`
}

/** Día siguiente a una fecha `YYYY-MM-DD` (calendario local). */
export function dayAfterIsoDateString(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  const date = new Date(y, m - 1, d)
  date.setDate(date.getDate() + 1)
  const ny = date.getFullYear()
  const nm = String(date.getMonth() + 1).padStart(2, '0')
  const nd = String(date.getDate()).padStart(2, '0')

  return `${ny}-${nm}-${nd}`
}

/** Fecha local de hoy en `YYYY-MM-DD` (para valores por defecto en formularios). */
export function todayIsoDateString(): string {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')

  return `${y}-${m}-${day}`
}

/** Primer día del mes actual en zona local (`YYYY-MM-DD`). */
export function startOfCurrentMonthIsoDateString(): string {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')

  return `${y}-${m}-01`
}

/** Último día del mes actual en zona local (`YYYY-MM-DD`). */
export function endOfCurrentMonthIsoDateString(): string {
  const d = new Date()
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0)
  const y = last.getFullYear()
  const m = String(last.getMonth() + 1).padStart(2, '0')
  const day = String(last.getDate()).padStart(2, '0')

  return `${y}-${m}-${day}`
}

/** Rango por defecto: inicio del mes actual hasta hoy. */
export function defaultCurrentMonthDateRange(): { from: string, to: string } {
  return {
    from: startOfCurrentMonthIsoDateString(),
    to: todayIsoDateString(),
  }
}

/** Mes calendario completo (día 1 al último día del mes actual). */
export function currentCalendarMonthDateRange(): { from: string, to: string } {
  return {
    from: startOfCurrentMonthIsoDateString(),
    to: endOfCurrentMonthIsoDateString(),
  }
}

/** Normaliza fechas ISO de la API a `YYYY-MM-DD` para inputs `type="date"`. */
export function toDateInputValue(iso: string | null | undefined): string {
  if (iso == null || iso === '') {
    return ''
  }

  return String(iso).slice(0, 10)
}

/** Colombia no usa DST; offset fijo para `datetime-local` sin zona. */
const BOGOTA_OFFSET = '-05:00'

/**
 * Interpreta un valor de `datetime-local` (`YYYY-MM-DDTHH:mm`) como America/Bogota
 * y lo convierte a ISO-8601 (UTC) para el API.
 */
export function bogotaDatetimeLocalToIso(value: string | null | undefined): string | null {
  if (value == null || value.trim() === '') {
    return null
  }

  const match = value.trim().match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::(\d{2}))?/)
  if (!match) {
    return null
  }

  const seconds = match[3] ?? '00'
  const withOffset = `${match[1]}T${match[2]}:${seconds}${BOGOTA_OFFSET}`
  const date = new Date(withOffset)

  if (Number.isNaN(date.getTime())) {
    return null
  }

  return date.toISOString()
}
