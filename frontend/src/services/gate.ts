// The server lets one person make a number of requests a second and answers 429
// beyond that. What sends many of them, such as an upload of a thousand files,
// spaces them out here instead of running into it.
//
// The clock can be replaced, so that tests take microseconds and are exact.

export interface Clock {
  now(): number
  sleep(ms: number, signal?: AbortSignal): Promise<void>
}

export const realClock: Clock = {
  now: () => performance.now(),
  sleep: (ms, signal) =>
    new Promise<void>((resolve, reject) => {
      if (signal?.aborted) return reject(new DOMException('Cancelled', 'AbortError'))
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort)
        resolve()
      }, ms)
      const onAbort = () => {
        clearTimeout(timer)
        reject(new DOMException('Cancelled', 'AbortError'))
      }
      signal?.addEventListener('abort', onAbort, { once: true })
    }),
}

/** Releases callers one at a time, at most `ratePerSecond` per second, in the order they asked. */
export class RateGate {
  private nextFree = 0

  constructor(
    private readonly ratePerSecond: number,
    private readonly clock: Clock = realClock,
  ) {
    if (!(ratePerSecond > 0)) throw new RangeError('RateGate: ratePerSecond must be positive')
  }

  async acquire(signal?: AbortSignal): Promise<void> {
    const interval = 1000 / this.ratePerSecond
    const now = this.clock.now()
    const at = Math.max(this.nextFree, now)
    this.nextFree = at + interval
    const wait = at - now
    if (wait > 0) await this.clock.sleep(wait, signal)
    else if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
  }

  /** The server asked us to slow down: release nobody for the next `ms` milliseconds. */
  penalize(ms: number): void {
    this.nextFree = Math.max(this.nextFree, this.clock.now() + ms)
  }
}

/** How long a 429 asks us to wait, in ms, or null if the error is not a 429. */
export function rateLimitDelayMs(err: unknown): number | null {
  const e = err as { response?: { status?: number; headers?: Record<string, unknown> } } | null
  if (e?.response?.status !== 429) return null
  const header = e.response.headers?.['retry-after']
  const seconds = Number(header)
  // No usable Retry-After: two seconds is long enough for a token bucket to refill.
  const asked = Number.isFinite(seconds) && seconds > 0 ? seconds : 2
  return Math.min(asked, 60) * 1000
}

export interface PacedOptions {
  signal?: AbortSignal
  /** Told when a 429 makes us wait, so the screen can say so instead of looking stuck. */
  onWait?: (ms: number) => void
  /** Most consecutive 429s to wait out before giving up and surfacing the error. */
  maxRateLimitWaits?: number
}

/** Run one request through the gate; wait out and repeat a 429 a bounded number of times. */
export async function paced<T>(gate: RateGate, call: () => Promise<T>, opts: PacedOptions = {}): Promise<T> {
  const max = opts.maxRateLimitWaits ?? 6
  for (let waits = 0; ; waits++) {
    await gate.acquire(opts.signal)
    try {
      return await call()
    } catch (err) {
      const delay = rateLimitDelayMs(err)
      if (delay === null || waits >= max) throw err
      gate.penalize(delay)
      opts.onWait?.(delay)
    }
  }
}
