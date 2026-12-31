export type PostOptions = {
  headers?: Record<string, string> | undefined
  /**
   * A `FormData` goes out as it is. Anything else is sent as JSON.
   */
  body: unknown
  signal?: AbortSignal | undefined
}

export type PostAnswer<TData> = {
  ok: boolean
  status: number
  headers: Headers
  /**
   * The parsed JSON body, or `undefined` when the answer has no body or one that is not JSON.
   */
  data: TData | undefined
}

/**
 * Sends one `POST` and reads the answer as JSON. Never throws for a status, so the caller reads
 * `ok` and `status`. Rejects only when the request itself fails or `signal` aborts.
 *
 * A redirect is an error: it would forward the headers and the body to wherever it points.
 *
 * @example
 * ```ts
 * const { ok, status, data } = await post<{ token?: string }>('https://api.kubb.studio/v1/ci/token', { body: { token } })
 * ```
 */
export async function post<TData = unknown>(url: string, { headers, body, signal }: PostOptions): Promise<PostAnswer<TData>> {
  const isForm = body instanceof FormData
  const response = await fetch(url, {
    method: 'POST',
    // `fetch` sets the multipart boundary itself for a `FormData`.
    headers: isForm ? { ...headers } : { 'content-type': 'application/json', accept: 'application/json', ...headers },
    body: isForm ? body : JSON.stringify(body),
    redirect: 'error',
    signal: signal ?? null,
  })
  const text = await response.text()

  return { ok: response.ok, status: response.status, headers: response.headers, data: parse<TData>(text) }
}

function parse<TData>(text: string): TData | undefined {
  if (!text) return undefined
  try {
    return JSON.parse(text) as TData
  } catch (_error) {
    return undefined
  }
}
