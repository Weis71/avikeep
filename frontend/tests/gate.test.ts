import test from 'node:test'
import assert from 'node:assert/strict'
import { RateGate, paced, rateLimitDelayMs, type Clock } from '../src/services/gate'

/** A clock that only moves when something sleeps, so timing is exact and instant. */
function fakeClock(): Clock & { time: number; sleeps: number[] } {
  const c = {
    time: 0,
    sleeps: [] as number[],
    now() { return c.time },
    async sleep(ms: number, signal?: AbortSignal) {
      if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError')
      c.sleeps.push(ms)
      c.time += ms
    },
  }
  return c
}

const http = (status: number, retryAfter?: string) =>
  Object.assign(new Error(`HTTP ${status}`), { response: { status, headers: retryAfter ? { 'retry-after': retryAfter } : {} } })

test('requests are spaced to the configured rate', async () => {
  const clock = fakeClock()
  const gate = new RateGate(4, clock) // one every 250 ms
  const stamps: number[] = []
  for (let i = 0; i < 5; i++) {
    await gate.acquire()
    stamps.push(clock.time)
  }
  assert.deepEqual(stamps, [0, 250, 500, 750, 1000])
})

test('a long pause lets the next request through immediately (no stored-up burst)', async () => {
  const clock = fakeClock()
  const gate = new RateGate(4, clock)
  await gate.acquire()
  clock.time += 10_000
  const before = clock.sleeps.length
  await gate.acquire()
  assert.equal(clock.sleeps.length, before, 'no wait expected after idling')
  await gate.acquire()
  assert.equal(clock.time, 10_250, 'but spacing applies again straight away')
})

test('penalize holds everybody back', async () => {
  const clock = fakeClock()
  const gate = new RateGate(100, clock)
  await gate.acquire()
  gate.penalize(5000)
  await gate.acquire()
  assert.ok(clock.time >= 5000, `released at ${clock.time}`)
})

test('an aborted signal stops waiting for a turn', async () => {
  const clock = fakeClock()
  const gate = new RateGate(1, clock)
  await gate.acquire()
  const ac = new AbortController()
  ac.abort()
  await assert.rejects(() => gate.acquire(ac.signal), { name: 'AbortError' })
})

test('a rate must be positive', () => {
  assert.throws(() => new RateGate(0), RangeError)
  assert.throws(() => new RateGate(-3), RangeError)
})

test('Retry-After is honoured, capped, and defaulted', () => {
  assert.equal(rateLimitDelayMs(http(429, '3')), 3000)
  assert.equal(rateLimitDelayMs(http(429, '600')), 60_000)
  assert.equal(rateLimitDelayMs(http(429)), 2000)
  assert.equal(rateLimitDelayMs(http(429, 'soon')), 2000)
  assert.equal(rateLimitDelayMs(http(500)), null)
  assert.equal(rateLimitDelayMs(http(402)), null)
  assert.equal(rateLimitDelayMs(new Error('network')), null)
  assert.equal(rateLimitDelayMs(null), null)
})

test('a 429 is waited out and the same call repeated, and the wait is reported', async () => {
  const clock = fakeClock()
  const gate = new RateGate(1000, clock)
  let calls = 0
  const waits: number[] = []
  const result = await paced(gate, async () => {
    calls++
    if (calls < 3) throw http(429, '2')
    return 'done'
  }, { onWait: (ms) => waits.push(ms) })
  assert.equal(result, 'done')
  assert.equal(calls, 3)
  assert.deepEqual(waits, [2000, 2000])
  assert.ok(clock.time >= 4000, `waited ${clock.time} ms in total`)
})

test('any other error is NOT retried: it surfaces on the first failure', async () => {
  const gate = new RateGate(1000, fakeClock())
  for (const status of [400, 401, 402, 403, 404, 500, 502]) {
    let calls = 0
    await assert.rejects(() => paced(gate, async () => { calls++; throw http(status) }))
    assert.equal(calls, 1, `status ${status} must not be retried`)
  }
  let calls = 0
  await assert.rejects(() => paced(gate, async () => { calls++; throw new Error('network down') }))
  assert.equal(calls, 1)
})

test('a server that keeps saying 429 is given up on after a bounded number of waits', async () => {
  const gate = new RateGate(1000, fakeClock())
  let calls = 0
  await assert.rejects(
    () => paced(gate, async () => { calls++; throw http(429, '1') }, { maxRateLimitWaits: 3 }),
    (e: unknown) => (e as { response?: { status?: number } }).response?.status === 429,
  )
  assert.equal(calls, 4, 'the first try plus three retries')
})

test('cancelling while waiting out a 429 ends the wait', async () => {
  const clock = fakeClock()
  const gate = new RateGate(1000, clock)
  const ac = new AbortController()
  let calls = 0
  await assert.rejects(
    () => paced(gate, async () => { calls++; ac.abort(); throw http(429, '5') }, { signal: ac.signal }),
    { name: 'AbortError' },
  )
  assert.equal(calls, 1)
})
