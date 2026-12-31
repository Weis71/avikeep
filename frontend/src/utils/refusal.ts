/** Why a request failed, as far as the server said. */
export interface Refusal {
  /** HTTP status; 0 when no answer arrived, so nobody knows whether it was
   *  done; -1 when something failed in this browser and nothing was asked. */
  status: number
  /** The server's machine-readable reason, "" when it gave none. */
  code: string
  /** Its sentence, in English. */
  message: string
  retryAfterSeconds: number
  /** Everything it said. */
  data: Record<string, unknown>
}

/** Something that went wrong in this browser, told the way the server refuses. */
export const localRefusal = (code: string, data: Record<string, unknown> = {}): Error =>
  Object.assign(new Error(code), { response: { data: { ...data, code } } })

const seconds = (...said: unknown[]): number => {
  for (const s of said) {
    const n = Number(s)
    if (Number.isFinite(n) && n > 0) return Math.ceil(n)
  }
  return 0
}

export function refusalOf(err: unknown): Refusal {
  const failure = err as {
    isAxiosError?: boolean
    response?: { status?: number; data?: Record<string, unknown>; headers?: Record<string, unknown> }
  } | null | undefined
  const res = failure?.response
  const data = res?.data && typeof res.data === 'object' ? res.data : {}
  return {
    status: res?.status ?? (failure?.isAxiosError ? 0 : -1),
    code: typeof data.code === 'string' ? data.code : '',
    message: typeof data.error === 'string' ? data.error : '',
    retryAfterSeconds: seconds(data.retry_after_seconds, data.retry_after, res?.headers?.['retry-after']),
    data,
  }
}
