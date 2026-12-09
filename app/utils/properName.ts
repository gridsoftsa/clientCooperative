/** Nombre propio: primera letra de cada palabra en mayúscula y el resto en minúscula. */
export function formatProperName(value: string): string {
  const collapsed = value.trim().replace(/\s+/g, ' ')
  if (collapsed === '') {
    return ''
  }

  const lower = collapsed.toLocaleLowerCase('es-CO')

  return lower.replace(
    /(^|[\s'’-])(\p{L})/gu,
    (_match, separator: string, letter: string) => separator + letter.toLocaleUpperCase('es-CO'),
  )
}
