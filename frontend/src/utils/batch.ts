// One request for many things at once.
//
// The server does all of a request or none of it. When it refuses one because
// something is gone or may not be touched, the request is cut in half and sent
// again, down to what really cannot be done: one of 300 files that somebody
// deleted meanwhile must not hold up the other 299.
import { refusalOf } from './refusal'

export interface BatchResult<T> {
  ok: string[]
  failed: string[]
  /** What each of the failed was refused with. */
  why: Map<string, unknown>
  /** What the server said, in the order of `ok`. */
  answers: T[]
}

/** About one of the things, and not about the whole request. */
const ABOUT_ONE = new Set([403, 404, 409])

export async function inBatches<T>(
  ids: readonly string[],
  send: (ids: string[]) => Promise<T>,
  onProgress?: (done: number, total: number) => void,
  size = 200,
): Promise<BatchResult<T>> {
  const result: BatchResult<T> = { ok: [], failed: [], why: new Map(), answers: [] }
  const waiting: string[][] = []
  for (let i = 0; i < ids.length; i += size) waiting.push(ids.slice(i, i + size))
  while (waiting.length) {
    const some = waiting.shift()!
    try {
      result.answers.push(await send(some))
      result.ok.push(...some)
    } catch (err) {
      if (some.length > 1 && ABOUT_ONE.has(refusalOf(err).status)) {
        const half = Math.ceil(some.length / 2)
        waiting.unshift(some.slice(0, half), some.slice(half))
        continue
      }
      result.failed.push(...some)
      for (const id of some) result.why.set(id, err)
    }
    onProgress?.(result.ok.length + result.failed.length, ids.length)
  }
  return result
}
