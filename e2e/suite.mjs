// What the browser tests share: a run with a tag and a screenshot folder of its
// own, checks that are counted, the app's texts by their keys, and people who
// sit at a browser of their own.
//
//   const s = suite('standard-storage')
//   await s.run({ files: partFiles, links: partLinks })
//
// `node e2e/standard-storage.mjs links` runs only that part.
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { nextCode, ownerApi, submitSignIn, submitSignInCode } from './accounts.mjs'
import { launch } from './cdp.mjs'
import { backendLogSince, BASE, lit, ROOT, sql } from './stack.mjs'

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const js = JSON.stringify

// The words people see. Every language has the same keys; tests read English.
const TEXTS = {}
const ENGLISH = join(ROOT, 'frontend/src/i18n/en')
for (const f of readdirSync(ENGLISH)) {
  for (const m of readFileSync(join(ENGLISH, f), 'utf8').matchAll(/^\s*'([^']+)':\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|`([^`]*)`),?\s*$/gm)) TEXTS[m[1]] = (m[2] ?? m[3] ?? m[4]).replace(/\\n/g, '\n').replace(/\\(.)/g, '$1')
}
/** The English text of a key, with its places filled in. */
export function T(key, places = {}) {
  if (!(key in TEXTS)) throw new Error(`no text ${key}`)
  return TEXTS[key].replace(/\{\{(\w+)\}\}/g, (_, k) => {
    if (!(k in places)) throw new Error(`the text ${key} needs {{${k}}}`)
    return places[k]
  })
}

/** Where the account key is while somebody is signed in (AccountKeyContext). */
export const ACCOUNT_KEY = 'avikeep-account-key'

/** One person at one browser. */
export function user(b, who, { shots, part, base = BASE }) {
  const visible = `(e) => e.getClientRects().length > 0`
  const u = {
    b, who, sent: [],
    /** Everything the page asks the server for from now on is kept in `sent`. */
    has: (text) => b.evaluate(`document.body.innerText.includes(${js(text)})`),
    see: (text, timeout = 20_000) => b.waitFor(`document.body.innerText.includes(${js(text)})`, { timeout, label: `${who} sees "${text.slice(0, 80)}"` }),
    unsee: (text, timeout = 20_000) => b.waitFor(`!document.body.innerText.includes(${js(text)})`, { timeout, label: `${who} no longer sees "${text.slice(0, 80)}"` }),
    shows: (selector, timeout = 20_000) => b.waitFor(`[...document.querySelectorAll(${js(selector)})].some(${visible})`, { timeout, label: `${who}: ${selector}` }),
    gone: (selector, timeout = 20_000) => b.waitFor(`![...document.querySelectorAll(${js(selector)})].some(${visible})`, { timeout, label: `${who}: ${selector} goes away` }),
    count: (selector) => b.evaluate(`[...document.querySelectorAll(${js(selector)})].filter(${visible}).length`),
    text: (selector) => b.evaluate(`document.querySelector(${js(selector)})?.innerText?.trim() ?? null`),
    attr: (selector, name) => b.evaluate(`document.querySelector(${js(selector)})?.getAttribute(${js(name)}) ?? null`),
    path: () => b.evaluate('location.pathname'),
    /** Opens an address of the app, as from a bookmark. */
    open: (path) => b.navigate(`${base}${path}`),
    /** Goes there inside the app, without loading the page again. */
    go: (path) => b.evaluate(`(history.pushState({}, '', ${js(path)}), dispatchEvent(new PopStateEvent('popstate', { state: {} })), true)`),
    /** Clicks the first visible, enabled element of a selector, once it is there. */
    async tap(selector, timeout = 10_000) {
      await b.waitFor(`(async () => {
        const find = () => [...document.querySelectorAll(${js(selector)})].find((e) => e.getClientRects().length > 0 && !e.disabled && e.getAttribute('aria-disabled') !== 'true')
        const e = find()
        if (!e) return false
        const { top } = e.getBoundingClientRect()
        e.scrollIntoView({ block: 'center' })
        // Scrolling closes an open menu, and its event comes a moment later:
        // nobody clicks before the page stands still.
        if (e.getBoundingClientRect().top !== top) for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame)
        if (find() !== e) return false
        e.click()
        return true
      })()`, { timeout, label: `${who} clicks ${selector}` })
    },
    click: (text, options) => b.click(text, options),
    /** A button of the window in front. */
    clickInWindow: (text) => b.click(text, { within: `[...document.querySelectorAll('[role=dialog], [role=alertdialog]')].at(-1) ?? document` }),
    /** Types over what a field holds, as somebody who selects it first. */
    async fill(selector, text) {
      await b.waitFor(`(() => { const e = [...document.querySelectorAll(${js(selector)})].find((e) => e.getClientRects().length > 0 && !e.disabled); if (!e) return false; e.focus(); e.select?.(); return document.activeElement === e })()`, { timeout: 10_000, label: `${who}: field ${selector}` })
      if (text === '') await b.press('Backspace', 'Backspace', 8)
      else await b.send('Input.insertText', { text })
    },
    /** Sets a list or a checkbox the way React notices. */
    async choose(selector, value) {
      await u.shows(selector)
      await b.evaluate(`(() => {
        const e = document.querySelector(${js(selector)})
        if (e.type === 'checkbox') { if (e.checked !== ${js(value)}) e.click(); return }
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(e, ${js(value)})
        e.dispatchEvent(new Event('change', { bubbles: true }))
      })()`)
    },
    /** An entry of the menu that is open. */
    pick: (text) => b.waitFor(`(() => {
      const e = [...document.querySelectorAll('[role^=menuitem]')].find((e) => e.innerText.trim() === ${js(text)} && !e.disabled)
      if (!e) return false
      e.click()
      return true
    })()`, { timeout: 10_000, label: `${who}: "${text}" in the menu` }),
    /** Looks for somebody in a field for people, and takes them. */
    async pickPerson(label, text) {
      await u.fill(`input[role=combobox][aria-label=${js(label)}]`, text)
      await b.waitFor(`(() => {
        const o = [...document.querySelectorAll('[role=option]')].find((e) => e.innerText.includes(${js(text)}))
        if (!o) return false
        o.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }))
        return true
      })()`, { timeout: 10_000, label: `${who} finds ${text}` })
    },
    /** What the server answers this browser: the status and what came. */
    get: (path) => b.evaluate(`(async () => {
      const r = await fetch(${js('/api' + path)})
      const data = await r.arrayBuffer()
      const sha256 = [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map((x) => x.toString(16).padStart(2, '0')).join('')
      return { status: r.status, size: data.byteLength, sha256, text: data.byteLength < 200_000 ? new TextDecoder().decode(data) : '' }
    })()`),
    /** The same for a change: whether the server lets this browser do it. */
    put: (method, path, data) => b.evaluate(`(async () => {
      const csrf = document.cookie.match(/avikeep_csrf=([^;]+)/)?.[1] ?? ''
      const r = await fetch(${js('/api' + path)}, { method: ${js(method)}, headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': decodeURIComponent(csrf) }, body: ${js(js(data ?? {}))} })
      const text = await r.text()
      return { status: r.status, code: text.startsWith('{') ? JSON.parse(text).code ?? '' : '' }
    })()`),
    submit: (selector) => b.waitFor(`(() => { const f = document.querySelector(${js(selector)})?.closest('form'); const go = f && (f.querySelector('button[type=submit]') ?? (f.id && document.querySelector('button[type=submit][form="' + f.id + '"]'))); if (!go || go.disabled) return false; f.requestSubmit(); return true })()`, { timeout: 10_000, label: `${who}: ${selector} can be sent` }),
    /** Gives a file input files of this computer. */
    async files(selector, paths) {
      const { root } = await b.send('DOM.getDocument', { depth: 0 })
      const { nodeId } = await b.send('DOM.querySelector', { nodeId: root.nodeId, selector })
      if (!nodeId) throw new Error(`${who}: no file input ${selector}`)
      await b.send('DOM.setFileInputFiles', { nodeId, files: paths })
    },
    alert: (timeout = 20_000) => b.waitFor(`[...document.querySelectorAll('[role=alert]')].map((e) => e.innerText.trim()).find(Boolean) ?? ''`, { timeout, label: `${who}: an error message` }),
    key: () => b.evaluate(`sessionStorage.getItem(${js(ACCOUNT_KEY)})`),
    /** What the page looks like once nothing moves any more. */
    async shot(name, options) {
      await b.waitFor(`document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity)`, { timeout: 6_000, label: 'the page to stand still' }).catch((e) => console.log(`NOTE ${e.message}`))
      await b.screenshot(join(shots, `${part()}-${name}.png`), options)
    },
    /** Signs in through the sign-in page, up to where the app has the account key. */
    async signIn(person, options) {
      await submitSignIn(b, person, options)
      if (person.totpSecret) {
        await b.waitFor(`!!document.querySelector('input[autocomplete=one-time-code]')`, { label: `${who}: the page for the code` })
        await submitSignInCode(b, await nextCode(person))
      }
      await b.waitFor(`!!sessionStorage.getItem(${js(ACCOUNT_KEY)}) && location.pathname !== '/login'`, { timeout: 40_000, label: `${who} is in the app` })
    },
    /** This browser forgets everything: the same person at a new computer. */
    async forget() {
      await b.navigate('about:blank')
      await b.send('Network.clearBrowserCookies')
      await b.send('Storage.clearDataForOrigin', { origin: base, storageTypes: 'all' })
    },
  }
  b.on('Network.requestWillBeSent', (e) => {
    if (e.request.url.startsWith(`${base}/api/`)) u.sent.push({ method: e.request.method, path: e.request.url.slice(`${base}/api`.length), body: e.request.postData ?? '' })
  })
  return u
}

// Refusals and requests that a test makes fail on purpose are no mistakes of
// the page; everything else in the console is one.
const EXPECTED = /Failed to load resource|\b(400|401|403|404|409|413|423|429|503)\b|HTTP Authentication failed/i

/** `foreign`: where another program's own messages come from, which are not ours to mend. */
export function suite(name, { foreign } = {}) {
  // With letters around it, so that it never looks like a code of digits.
  const TAG = `r${randomBytes(2).toString('hex')}x`
  const started = new Date().toISOString()
  const SHOTS = process.env.E2E_OUT ?? join(tmpdir(), 'avikeep-e2e', `${name}-${TAG}`)
  mkdirSync(SHOTS, { recursive: true })
  console.log(`run ${TAG} against ${BASE}; screenshots in ${SHOTS}`)
  const results = []
  const users = []
  let part = ''

  const s = {
    TAG, SHOTS,
    check(what, ok, detail = '') {
      results.push(!!ok)
      console.log(`${ok ? 'PASS' : 'FAIL'} ${part}: ${what}${detail !== '' ? ` - ${String(detail).slice(0, 300)}` : ''}`)
      return !!ok
    },
    /** A check of a value, which says what it got instead. */
    same(what, got, want) {
      return s.check(what, js(got) === js(want), js(got) === js(want) ? '' : `got ${js(got)}, not ${js(want)}`)
    },
    /** Somebody at a new browser (nothing stored, nobody signed in). */
    async browser(who, options) {
      const b = await launch(options)
      const u = user(b, who, { shots: SHOTS, part: () => part })
      await b.send('Network.enable')
      users.push(u)
      return u
    },
    /** A file on this computer for an upload: { path, name, sha256 }. */
    file(name, contents) {
      const path = join(SHOTS, name)
      writeFileSync(path, contents)
      return { path, name, sha256: createHash('sha256').update(contents).digest('hex') }
    },
    async run(parts) {
      const wanted = process.argv.slice(2)
      for (const w of wanted) if (!parts[w]) throw new Error(`no part "${w}"; there are: ${Object.keys(parts).join(', ')}`)
      let failure = null
      try {
        for (const p of wanted.length ? wanted : Object.keys(parts)) {
          part = p
          await parts[p]()
        }
        part = 'all'
        const errors = users.flatMap((u) => u.b.logs.filter((l) => !foreign?.test(l.text) && (l.level === 'exception' || (l.level === 'error' && !EXPECTED.test(l.text)))).map((l) => `${u.who}: ${l.level}: ${l.text}`))
        if (errors.length) writeFileSync(join(SHOTS, 'browser-errors.txt'), `${errors.join('\n')}\n`)
        // An antivirus that writes its own script into pages: the app's security
        // policy stops it, and the console says so (README.md).
        const antivirus = errors.filter((e) => /kaspersky/i.test(e)).length
        s.check('no uncaught exceptions or unexpected console errors in any browser', errors.length === 0, errors.length ? `${errors.length}, ${antivirus} of them from an antivirus; all in browser-errors.txt: ${errors.slice(0, 2).join(' || ')}` : '')
        // What no page shows: a request the server could not answer. A 503 is a
        // refusal (maintenance, too much at once), and the parts check those.
        const failed = backendLogSince(started).split('\n').filter((l) => / 5(?!03)\d\d /.test(l) && / \/api\//.test(l))
        s.check('the server failed at no request', failed.length === 0, failed.slice(0, 3).join(' || '))
      } catch (e) {
        failure = e
        s.check(`the run reached its end (${e.message})`, false)
        for (const [i, u] of users.entries()) {
          try {
            await u.b.screenshot(join(SHOTS, `zz-failure-${i}.png`))
            console.log(`state ${u.who}: ${await u.path()}`)
          } catch { /* closed */ }
        }
      } finally {
        for (const u of users) { try { await u.b.close() } catch { /* closed */ } }
        part = 'all'
        try { await removePeople(TAG) } catch (e) { s.check(`every account of this run is deleted (${e.message})`, false) }
        const passed = results.filter(Boolean).length
        console.log(`\n${passed}/${results.length} checks passed${failure ? ' (run stopped early)' : ''}`)
        process.exitCode = passed === results.length ? 0 : 1
      }
    },
  }
  return s
}

/** Deletes the accounts of a run as an administrator does, with their files. */
async function removePeople(tag) {
  const ids = sql(`select id || ' ' || email from users where email like ${lit(`${tag}-%`)} order by role desc`).split('\n').filter(Boolean)
  for (const line of ids) {
    const [id, email] = line.split(' ')
    const r = await (await ownerApi()).req('DELETE', `/admin/people/${id}`, { confirm: email })
    if (r.status >= 300) throw new Error(`${email}: ${r.status} ${r.data.code ?? ''}`)
  }
}
