/**
 * Formato y parseo de valores en pesos colombianos (COP).
 * Uso: const { formatPesos, parsePesosInput } = usePesosFormat()
 *
 * - formatPesos(num): número → string con miles (.) y decimales (,)
 * - parsePesosInput(str): string del input → número (para v-model/update)
 */

/**
 * Formato pesos colombianos: miles con punto, decimales con coma (ej: 1.234.567,50).
 * Sin símbolo: útil para **persistir** o combinar; en pantalla prefiere `formatPesosConSimbolo`.
 */
export function formatPesos(value: number | undefined | null): string {
  if (value === undefined || value === null || Number.isNaN(value)) return ''
  const num = Number(value)
  const hasDecimals = num % 1 !== 0
  const parts = num.toFixed(2).split('.')
  const intPart = parts[0] ?? '0'
  const decPart = parts[1] ?? '00'
  const withThousands = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return hasDecimals ? `${withThousands},${decPart}` : withThousands
}

/**
 * Mismo criterio que `formatPesos` con prefijo **$** (pesos colombianos) para lectura en UI.
 * Negativos: `-$ 1.234.567,50`.
 */
export function formatPesosConSimbolo(value: number | undefined | null): string {
  if (value === undefined || value === null || Number.isNaN(value)) {
    return ''
  }
  const num = Number(value)
  if (num === 0) {
    return '$ 0'
  }
  if (num < 0) {
    return `-$ ${formatPesos(Math.abs(num))}`
  }
  return `$ ${formatPesos(num)}`
}

/**
 * Interpreta cadenas guardadas (miles, opcional `−`, opcional `$`/`COP` pegados) y devuelve el número con signo.
 */
export function parseMontoCOPConSigno(s: string | undefined | null): number {
  if (s == null || !String(s).trim()) {
    return 0
  }
  let t = String(s).trim()
  // `\s` ya incluye los espacios duros U+00A0 y U+202F
  t = t.replace(/COP/gi, '').replace(/\s+/g, '').trim()
  const neg = /^[\-\u2212\u2013\u2014]/.test(t)
  if (neg) {
    t = t.slice(1).trim()
  }
  t = t.replace(/^\$\s*/u, '').trim()
  const p = parsePesosInput(t)
  if (p === undefined) {
    return 0
  }
  return neg ? -Math.abs(p) : p
}

/**
 * Texto almacenado (sin o con $) → monto con **$** para inputs de solo lectura o tablas.
 */
export function formatPesosConSimboloDesdeTexto(s: string | undefined | null): string {
  if (s == null || !String(s).trim()) {
    return ''
  }
  return formatPesosConSimbolo(parseMontoCOPConSigno(s))
}

/**
 * Deja solo dígitos, punto (.) y coma (,). Para evitar letras y otros caracteres en inputs COP.
 */
export function filterPesosChars(input: string): string {
  return String(input).replace(/[^\d.,]/g, '')
}

/**
 * Parsea string con formato pesos (1.234.567 o 1.234.567,50) a número.
 * Acepta puntos como miles y una coma como decimal (centavos).
 */
export function parsePesosInput(input: string): number | undefined {
  const pre = String(input)
    .replace(/^\$?\s*/u, '')
    .replace(/COP/gi, '')
    .replace(/\s+/g, '') // incluye espacios duros U+00A0 / U+202F
    .trim()
  const trimmed = filterPesosChars(pre).replace(/\s/g, '').trim()
  if (trimmed === '') return undefined
  const lastComma = trimmed.lastIndexOf(',')
  const intStr = (lastComma >= 0 ? trimmed.slice(0, lastComma) : trimmed).replace(/\./g, '')
  const decStr = lastComma >= 0 ? trimmed.slice(lastComma + 1).replace(/\D/g, '').slice(0, 2) : ''
  const combined = decStr ? `${intStr}.${decStr}` : intStr
  if (!/^\d*(?:\.\d*)?$/.test(combined)) return undefined
  const num = parseFloat(combined || '0')
  return Number.isNaN(num) || num < 0 ? undefined : num
}

/**
 * Parsea decimales que aceptan coma (0,4) o punto (0.4) como separador decimal.
 * Soporta ambos formatos: 3,45 y 3.45.
 */
export function parseDecimalInput(input: string): number | null {
  const filtered = String(input).replace(/[^\d.,]/g, '').trim()
  if (filtered === '') return null
  const lastComma = filtered.lastIndexOf(',')
  const lastPeriod = filtered.lastIndexOf('.')
  const lastSep = lastComma > lastPeriod ? lastComma : lastPeriod
  let normalized: string
  if (lastSep >= 0) {
    const intPart = filtered.slice(0, lastSep).replace(/[.,]/g, '')
    const decPart = filtered.slice(lastSep + 1).replace(/\D/g, '')
    normalized = decPart ? `${intPart}.${decPart}` : intPart || '0'
  } else {
    normalized = filtered
  }
  const num = parseFloat(normalized)
  return Number.isFinite(num) ? num : null
}

/**
 * Formato para display de decimales: usa coma (es-CO).
 * Ej: 0.4 → "0,4", 70.73 → "70,73"
 * Hasta 4 decimales para porcentajes (3,4567).
 */
export function formatDecimalDisplay(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return ''
  const rounded = Math.round(Number(value) * 10000) / 10000
  const s = rounded.toString()
  return s.includes('.') ? s.replace('.', ',') : s
}

/** En inputs de pesos/decimales: solo permite dígitos, punto y coma. Uso: @keydown="onKeydownPesosOnly" */
export function onKeydownPesosOnly(e: KeyboardEvent) {
  if (e.ctrlKey || e.metaKey) return
  const key = e.key
  if (key == null || key === '' || ['Backspace', 'Delete', 'Tab', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) return
  if (key.length === 1 && !/[\d.,]/.test(key)) e.preventDefault()
}

/**
 * Borrador para inputs decimales: preserva "3," o "3." mientras el usuario escribe.
 * Evita que el valor se sobrescriba antes de completar los decimales.
 */
export function useDecimalDraft() {
  const draft = ref<{ key: string; raw: string } | null>(null)
  return {
    getDisplayValue: (fieldKey: string, modelValue: number | null | undefined): string => {
      if (draft.value?.key === fieldKey) return draft.value.raw
      return formatDecimalDisplay(modelValue)
    },
    onFocus: (fieldKey: string, modelValue: number | null | undefined) => {
      draft.value = { key: fieldKey, raw: formatDecimalDisplay(modelValue) }
    },
    onInput: (fieldKey: string, raw: string, onUpdate: (v: number | null) => void) => {
      draft.value = { key: fieldKey, raw }
      const n = parseDecimalInput(raw)
      if (n !== null) onUpdate(n)
    },
    onBlur: (fieldKey: string, onUpdate: (v: number | null) => void) => {
      if (draft.value?.key === fieldKey) {
        const n = parseDecimalInput(draft.value.raw)
        if (n !== null) onUpdate(n)
      }
      draft.value = null
    },
  }
}

export function usePesosFormat() {
  return {
    formatPesos,
    formatPesosConSimbolo,
    formatPesosConSimboloDesdeTexto,
    parseMontoCOPConSigno,
    parsePesosInput,
    parseDecimalInput,
    formatDecimalDisplay,
    filterPesosChars,
    onKeydownPesosOnly,
    useDecimalDraft,
  }
}
