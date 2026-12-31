// Safari for the browser tests (macOS only), through Apple's own safaridriver.
// It gives what e2e/cdp.mjs gives for Edge and Chrome, as far as a test of the
// main way through the app needs it: running code in the page, typing, and
// pictures. Safari must allow it once: `sudo safaridriver --enable`.
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export async function launchSafari({ port = 4567, width = 1440, height = 920 } = {}) {
  const driver = spawn('safaridriver', ['-p', String(port)], { stdio: 'ignore' })
  const ask = async (method, path, body) => {
    const r = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })
    const { value } = await r.json()
    if (!r.ok) throw new Error(`Safari: ${value?.error}: ${value?.message}`)
    return value
  }
  let session
  for (let i = 0; !session; i++) {
    try { session = await ask('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'safari' } } }) } catch (e) {
      if (i > 40) { driver.kill(); throw new Error(`Safari did not start: ${e.message}`) }
      await sleep(500)
    }
  }
  const at = (path) => `/session/${session.sessionId}${path}`
  await ask('POST', at('/timeouts'), { script: 60_000, pageLoad: 60_000, implicit: 0 })
  await ask('POST', at('/window/rect'), { x: 0, y: 0, width, height })

  const evaluate = async (expression) => {
    const r = await ask('POST', at('/execute/async'), {
      script: `const done = arguments[arguments.length - 1]; (async () => (${expression}))().then((v) => done({ v: v === undefined ? null : v }), (e) => done({ e: String(e && e.message || e) }))`, args: [],
    })
    if (r?.e !== undefined) throw new Error(r.e)
    return r?.v
  }
  const waitFor = async (expression, { timeout = 30_000, label = expression, every = 250 } = {}) => {
    const end = Date.now() + timeout
    let last
    while (Date.now() < end) {
      try { last = await evaluate(expression); if (last) return last } catch (e) { last = e.message }
      await sleep(every)
    }
    throw new Error(`timed out after ${timeout} ms waiting for: ${label} (last: ${JSON.stringify(last)?.slice(0, 200)})`)
  }
  return {
    evaluate, waitFor, logs: [],
    version: `Safari ${session.capabilities.browserVersion}`,
    on() {}, // Safari does not tell what a page asks for
    async send(method, { text } = {}) {
      if (method !== 'Input.insertText') throw new Error(`Safari cannot do ${method}`)
      const field = Object.values(await ask('GET', at('/element/active')))[0]
      await ask('POST', at(`/element/${field}/value`), { text })
    },
    async navigate(url) {
      await ask('POST', at('/url'), { url })
      await waitFor('document.readyState === "complete"', { label: `load ${url}` })
    },
    click: (text) => waitFor(`(() => {
      const el = [...document.querySelectorAll('button, [role=menuitem], a')].find((e) => ((e.textContent || '').replace(/\\s+/g, ' ').trim() === ${JSON.stringify(text)} || e.getAttribute('aria-label') === ${JSON.stringify(text)}) && !e.disabled && e.offsetParent !== null)
      if (!el) return false
      el.click()
      return true
    })()`, { timeout: 10_000, label: `something clickable named "${text}"` }),
    async screenshot(file) { writeFileSync(file, Buffer.from(await ask('GET', at('/screenshot')), 'base64')); return file },
    async close() { await ask('DELETE', at('')).catch(() => {}); driver.kill() },
  }
}
