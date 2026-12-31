// Minimal Chrome DevTools Protocol driver for a headless Chromium-family
// browser (Edge or Chrome) with a throwaway profile. Node 22+ has fetch and
// WebSocket built in, so there is nothing to install.
//
// The browser picks its own debugging port (--remote-debugging-port=0) and
// writes it to DevToolsActivePort in the profile, so runs never collide with
// each other or attach to a browser left over from an earlier run.
import { spawn, execFileSync } from 'node:child_process'
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, delimiter, join } from 'node:path'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** The browser to drive: E2E_BROWSER, else the first Edge or Chrome found. */
export function findBrowser() {
  if (process.env.E2E_BROWSER) {
    if (!existsSync(process.env.E2E_BROWSER)) throw new Error(`E2E_BROWSER=${process.env.E2E_BROWSER} does not exist`)
    return process.env.E2E_BROWSER
  }
  const local = process.env.LOCALAPPDATA ?? ''
  const candidates = {
    win32: [
      'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
      'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
      'C:/Program Files/Google/Chrome/Application/chrome.exe',
      'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
      join(local, 'Google/Chrome/Application/chrome.exe'),
    ],
    darwin: [
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
    ],
  }[process.platform] ?? (process.env.PATH ?? '').split(delimiter).flatMap((d) =>
    // Chrome before Edge: Ubuntu lets Chrome set up its sandbox, but often not Edge.
    ['google-chrome', 'google-chrome-stable', 'microsoft-edge', 'chromium', 'chromium-browser'].map((n) => join(d, n)))
  const found = candidates.find((p) => p && existsSync(p))
  if (!found) throw new Error('no Edge or Chrome found; set E2E_BROWSER to the browser executable')
  return found
}

function killProfile(exe, profile) {
  // Child processes can outlive the browser's main process; end every browser
  // process that was started with this profile (and nothing else: the
  // command doing this has the profile path in its own command line).
  try {
    if (process.platform === 'win32') {
      const needle = profile.replace(/\//g, '\\').replace(/'/g, "''")
      const name = basename(exe).replace(/'/g, "''")
      execFileSync('powershell', ['-NoProfile', '-Command',
        `Get-CimInstance Win32_Process -Filter "Name='${name}'" | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -like '*${needle}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`], { stdio: 'ignore' })
    } else {
      execFileSync('pkill', ['-f', profile], { stdio: 'ignore' })
    }
  } catch { /* nothing left */ }
}

/**
 * Starts a headless browser with a throwaway profile. `args` are extra
 * command-line switches (the self-hosting test maps its test domain to this
 * machine and accepts its test certificate's key this way).
 */
export async function launch({ width = 1440, height = 920, args = [] } = {}) {
  const profile = mkdtempSync(join(tmpdir(), 'avikeep-e2e-profile-'))
  const exe = findBrowser()
  const said = join(profile, 'browser.log')
  const log = openSync(said, 'w')
  const browser = spawn(exe, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, `--window-size=${width},${height}`,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-features=msEdgeSidebarV2', ...args, 'about:blank',
  ], { stdio: ['ignore', 'ignore', log] })
  closeSync(log)
  let port
  for (let i = 0; i < 200 && !port; i++) {
    try { port = Number(readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]) } catch { /* starting */ }
    if (!port) await sleep(100)
  }
  if (!port) {
    const why = `${browser.exitCode === null ? 'still running' : `ended with code ${browser.exitCode}`}; it said: ${readFileSync(said, 'utf8').trim().slice(-1500) || 'nothing'}`
    killProfile(exe, profile)
    throw new Error(`the browser did not start within 20 seconds (${exe}, ${why})`)
  }
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
  const first = await drive(targets.find((t) => t.type === 'page'), { width, height })
  /** Another tab of the same browser: it shares the cookies and what sites stored. */
  const openTab = async () => drive(await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json(), { width, height })
  const close = async () => {
    try { await first.send('Browser.close') } catch { /* already gone */ }
    first.disconnect()
    browser.kill()
    await sleep(500)
    killProfile(exe, profile)
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch { /* still locked; it is in the temp dir */ }
  }
  return { ...first, openTab, close, profile }
}

/** Connects to one tab and returns what the scripts do with it. */
async function drive(page, { width, height }) {
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
  let id = 0
  const pending = new Map()
  const logs = []
  const listeners = new Map()
  // A lost connection must fail every command waiting on an answer, and every
  // later one: otherwise they wait forever and a run hangs without a word.
  let lost = null
  const loseConnection = (why) => {
    if (lost) return
    lost = why
    for (const { rej } of pending.values()) rej(new Error(why))
    pending.clear()
  }
  // An error event is always followed by a close event, which has the code.
  let socketError = ''
  ws.onerror = (ev) => { socketError = ev.message || ev.error?.message || '' }
  ws.onclose = (ev) => loseConnection(`the connection to the browser closed (code ${ev.code}${ev.reason ? `: ${ev.reason}` : ''}${socketError ? `; ${socketError}` : ''})`)
  ws.onmessage = (m) => {
    const msg = JSON.parse(typeof m.data === 'string' ? m.data : m.data.toString())
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id)
      pending.delete(msg.id)
      if (msg.error) rej(new Error(`${msg.error.message}`))
      else res(msg.result)
      return
    }
    for (const handler of listeners.get(msg.method) ?? []) handler(msg.params)
    if (msg.method === 'Runtime.consoleAPICalled') {
      const text = msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ')
      logs.push({ level: msg.params.type, text })
    } else if (msg.method === 'Runtime.exceptionThrown') {
      logs.push({ level: 'exception', text: msg.params.exceptionDetails?.exception?.description ?? msg.params.exceptionDetails?.text })
    } else if (msg.method === 'Log.entryAdded') {
      logs.push({ level: msg.params.entry.level, text: `${msg.params.entry.text} ${msg.params.entry.url ?? ''}` })
    }
  }
  const send = (method, params = {}) => new Promise((res, rej) => {
    if (lost) { rej(new Error(`${method}: ${lost}`)); return }
    const i = ++id
    pending.set(i, { res, rej })
    ws.send(JSON.stringify({ id: i, method, params }))
  })
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Log.enable')
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })

  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r.result.value
  }
  /** Polls expression until it is truthy: a condition, never a fixed delay. */
  const waitFor = async (expression, { timeout = 30_000, label = expression, every = 250 } = {}) => {
    const end = Date.now() + timeout
    let last
    while (Date.now() < end) {
      try { last = await evaluate(expression); if (last) return last } catch (e) { last = e.message }
      if (lost) throw new Error(`gave up waiting for: ${label}: ${lost}`)
      await sleep(every)
    }
    throw new Error(`timed out after ${timeout} ms waiting for: ${label} (last: ${JSON.stringify(last)?.slice(0, 200)})`)
  }
  const navigate = async (url) => {
    await send('Page.navigate', { url })
    await waitFor('document.readyState === "complete"', { label: `load ${url}` })
  }
  const screenshot = async (file) => {
    const r = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(file, Buffer.from(r.data, 'base64'))
    return file
  }
  /** Focuses the element matched by `selector` and types text into it as real input events. */
  const type = async (selector, text) => {
    const ok = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.focus(); return true })()`)
    if (!ok) throw new Error(`no element ${selector}`)
    await send('Input.insertText', { text })
  }
  const press = async (key, code = key, keyCode = 13) => {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode })
  }
  /**
   * Clicks the first visible, enabled control whose trimmed text (or
   * aria-label) matches, once it is there: a page may still be rendering the
   * part that holds it. Clicks exactly once; fails if no such control appears
   * within `timeout`.
   */
  const click = async (text, { exact = true, within = 'document', timeout = 10_000 } = {}) => {
    const once = `(() => {
      const root = ${within}
      const els = [...root.querySelectorAll('button, [role=menuitem], [role=menuitemradio], [role=radio], a')]
      const match = (e) => { const s = (e.textContent || '').replace(/\\s+/g, ' ').trim(); const l = e.getAttribute('aria-label') || ''; const want = ${JSON.stringify(text)}; return ${exact} ? (s === want || l === want) : (s.includes(want) || l.includes(want)) }
      const el = els.find((e) => match(e) && !e.disabled && e.offsetParent !== null)
      if (!el) return false
      el.scrollIntoView({ block: 'center' })
      el.click()
      return true
    })()`
    const end = Date.now() + timeout
    while (!(await evaluate(once))) {
      if (Date.now() > end) throw new Error(`nothing clickable named "${text}"`)
      await sleep(200)
    }
  }
  /**
   * Waits until the element an expression gives stands still: the same box in
   * ten frames in a row. A window that slides in has no place yet where a click
   * by position would land.
   */
  const still = (expression) => waitFor(`(async () => {
    const box = () => { const r = (${expression})?.getBoundingClientRect(); return r ? [r.x, r.y, r.width, r.height].join() : '' }
    const first = box()
    for (let i = 0; i < 10; i++) {
      await new Promise(requestAnimationFrame)
      if (box() !== first) return false
    }
    return first !== ''
  })()`, { every: 50, label: `${expression} stands still` })
  const disconnect = () => { try { ws.close() } catch { /* closed */ } }
  /** Calls handler with the params of every `method` event the page sends from now on. */
  const on = (method, handler) => {
    if (!listeners.has(method)) listeners.set(method, [])
    listeners.get(method).push(handler)
  }
  return { send, on, evaluate, waitFor, still, navigate, screenshot, type, press, click, disconnect, logs }
}
