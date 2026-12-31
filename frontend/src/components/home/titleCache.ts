// components/home/titleCache.ts — the short-lived cache behind documentTitles.ts.
//
// Kept apart from the decryption so the rule can be tested on its own:
//   - a list read for one account is reused for `maxAgeMs`, never for another account;
//   - reads that overlap for the same account share one request;
//   - forget() drops the list, and a read that started before it can no longer
//     refill the cache, so a list from before a change is never served after it
//     (a document created in the Workspace shows on Home right away);
//   - a failed read is not kept.
// It holds values in memory only.

export interface TitleCache<T> {
  load(userId: string, read: () => Promise<T>): Promise<T>
  forget(): void
}

export function createTitleCache<T>(maxAgeMs: number, now: () => number = Date.now): TitleCache<T> {
  let cache: { userId: string; at: number; value: T } | null = null
  let inflight: { userId: string; promise: Promise<T> } | null = null
  // Bumped by every forget: a read that started before it may not refill the cache.
  let generation = 0

  return {
    forget() {
      generation += 1
      cache = null
      inflight = null
    },

    async load(userId, read) {
      if (cache && cache.userId === userId && now() - cache.at < maxAgeMs) return cache.value
      if (inflight && inflight.userId === userId) return inflight.promise

      const gen = generation
      const promise = read().then((value) => {
        if (gen === generation) cache = { userId, at: now(), value }
        return value
      })
      inflight = { userId, promise }
      try {
        return await promise
      } finally {
        if (inflight?.promise === promise) inflight = null
      }
    },
  }
}
