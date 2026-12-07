/**
 * Descarga binarios de reportes (Excel / PDF) con Sanctum + CSRF, sin usar $api (Accept JSON).
 */
const NETWORK_ERROR_MESSAGE
  = 'No se pudo generar el archivo: el servidor no respondió. Si el rango de fechas es muy amplio, intente con un rango menor o exporte a Excel.'

/** Mensaje de un cuerpo de error JSON de Laravel: `message` o, si falta, los `errors` de validación. */
function messageFromErrorBody(body: unknown): string | null {
  if (!body || typeof body !== 'object') {
    return null
  }
  const { message, errors } = body as { message?: unknown, errors?: unknown }
  if (typeof message === 'string' && message.trim() !== '') {
    return message
  }
  if (errors && typeof errors === 'object') {
    const flat = Object.values(errors as Record<string, unknown>)
      .flatMap(v => (Array.isArray(v) ? v : [v]))
      .filter((v): v is string => typeof v === 'string' && v.trim() !== '')
    if (flat.length) {
      return flat.join(' ')
    }
  }
  return null
}

export function useReportExport() {
  const config = useRuntimeConfig()
  const apiBase = config.public.apiBase || 'http://localhost:8000'

  function readXsrfCookie(): string | null {
    if (import.meta.server) {
      return null
    }
    const match = document.cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]*)/)
    return match && match[1] != null ? decodeURIComponent(match[1]) : null
  }

  async function ensureCsrfCookie(): Promise<string | null> {
    if (import.meta.server) {
      return null
    }
    if (readXsrfCookie()) {
      return readXsrfCookie()
    }
    try {
      await $fetch('/sanctum/csrf-cookie', {
        baseURL: apiBase,
        credentials: 'include',
      })
    } catch {
      // ignore
    }
    return readXsrfCookie()
  }

  async function downloadReportFile(
    path: string,
    query: Record<string, string | number | null | undefined | Array<string | number>>,
    filename: string,
    acceptMime: string,
  ): Promise<void> {
    if (import.meta.server) {
      return
    }
    await ensureCsrfCookie()
    const token = readXsrfCookie()
    const params = new URLSearchParams()
    Object.entries(query).forEach(([k, v]) => {
      if (Array.isArray(v)) {
        v.forEach((item) => {
          if (item !== undefined && item !== null && String(item) !== '') {
            params.append(`${k}[]`, String(item))
          }
        })
        return
      }
      if (v !== undefined && v !== null && String(v) !== '') {
        params.set(k, String(v))
      }
    })
    const url = `${apiBase}/api${path}?${params.toString()}`
    let res: Response
    let blob: Blob
    try {
      res = await fetch(url, {
        method: 'GET',
        credentials: 'include',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          // JSON como alternativa para que los errores del API (422/500) lleguen con `message`.
          Accept: `${acceptMime}, application/json;q=0.9`,
          ...(token ? { 'X-XSRF-TOKEN': token } : {}),
        },
      })
      blob = await res.blob()
    } catch (e) {
      // Fallo de red (servidor caído o respuesta sin CORS): el navegador lanza TypeError "Failed to fetch".
      if (e instanceof TypeError) {
        throw new TypeError(NETWORK_ERROR_MESSAGE, { cause: e })
      }
      throw e
    }
    if (!res.ok) {
      let message = `Error ${res.status}: no se pudo generar el archivo`
      if (blob.type.includes('json')) {
        try {
          const fromServer = messageFromErrorBody(JSON.parse(await blob.text()))
          if (fromServer) {
            message = fromServer
          }
        } catch {
          // keep default
        }
      }
      throw new Error(message)
    }
    const objectUrl = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = objectUrl
    a.download = filename
    a.rel = 'noopener noreferrer'
    a.style.cssText = 'position:fixed;left:-9999px;top:0'
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000)
  }

  return { downloadReportFile }
}
