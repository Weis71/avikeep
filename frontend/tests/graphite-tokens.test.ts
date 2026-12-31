import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { contrastRatio, parseHex } from './lib/contrast'

// The Graphite theme tokens, read from the real stylesheet: every text colour
// of every theme must stay readable on every surface of that theme. A change to
// a token that breaks this fails here instead of in someone's eyes.

/** frontend/<rel>, found from the bundled test file or, failing that, the cwd. */
function frontendFile(rel: string): string {
  const candidates = [
    new URL(`../../../${rel}`, import.meta.url), // node_modules/.cache/avikeep-tests/
    new URL(`../${rel}`, import.meta.url),       // tests/ (unbundled)
  ].map((u) => decodeURIComponent(u.pathname).replace(/^\/([A-Za-z]:)/, '$1'))
  candidates.push(`${process.cwd()}/${rel}`)
  const hit = candidates.find((p) => existsSync(p))
  if (!hit) throw new Error(`cannot find frontend/${rel} (tried ${candidates.join(', ')})`)
  return hit
}

const css = readFileSync(frontendFile('src/index.css'), 'utf8')

/** The custom properties declared directly in the block opened by `selector`. */
function tokens(selector: string): Record<string, string> {
  const start = css.indexOf(selector)
  assert.notEqual(start, -1, `selector not found in index.css: ${selector}`)
  const open = css.indexOf('{', start)
  const close = css.indexOf('\n  }', open)
  const body = css.slice(open + 1, close).replace(/\/\*[\s\S]*?\*\//g, '')
  const out: Record<string, string> = {}
  for (const m of body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim()
  return out
}

const THEMES = {
  dark: tokens("[data-theme='dark'], html:not([data-theme])"),
  light: tokens("[data-theme='light']"),
  midnight: tokens("[data-theme='midnight']"),
}

const SURFACES = ['--bg-base', '--bg-rail', '--bg-surface', '--bg-elevated']
// Body text, secondary text and tertiary labels carry information: AA (4.5:1).
const READABLE = ['--text-primary', '--text-secondary', '--text-tertiary']

for (const [name, t] of Object.entries(THEMES)) {
  test(`${name}: every surface and text token is an opaque colour`, () => {
    for (const key of [...SURFACES, ...READABLE, '--text-muted', '--inverse-bg', '--inverse-fg']) {
      assert.ok(t[key], `${name} is missing ${key}`)
      assert.doesNotThrow(() => parseHex(t[key]), `${name} ${key} = ${t[key]}`)
    }
  })

  test(`${name}: text reaches 4.5:1 on every surface`, () => {
    for (const text of READABLE) {
      for (const surface of SURFACES) {
        const ratio = contrastRatio(t[text], t[surface])
        assert.ok(ratio >= 4.5, `${name} ${text} ${t[text]} on ${surface} ${t[surface]}: ${ratio.toFixed(2)}:1`)
      }
    }
  })

  test(`${name}: muted text (placeholders, disabled) reaches 3:1`, () => {
    for (const surface of ['--bg-base', '--bg-surface', '--bg-elevated']) {
      const ratio = contrastRatio(t['--text-muted'], t[surface])
      assert.ok(ratio >= 3, `${name} --text-muted on ${surface}: ${ratio.toFixed(2)}:1`)
    }
  })

  test(`${name}: the primary button's label reaches 4.5:1`, () => {
    const ratio = contrastRatio(t['--inverse-fg'], t['--inverse-bg'])
    assert.ok(ratio >= 4.5, `${name} inverse: ${ratio.toFixed(2)}:1`)
  })
}

test('the canvas steps up: base, then surface, then elevated (dark and light)', () => {
  // Dark: each step is lighter. Light: cards are the lightest thing on the page.
  const d = THEMES.dark
  assert.ok(contrastRatio(d['--bg-surface'], '#000000') > contrastRatio(d['--bg-base'], '#000000'))
  assert.ok(contrastRatio(d['--bg-elevated'], '#000000') > contrastRatio(d['--bg-surface'], '#000000'))
  const l = THEMES.light
  assert.ok(contrastRatio(l['--bg-surface'], '#000000') > contrastRatio(l['--bg-base'], '#000000'))
})

test('Midnight switches the atmosphere off; dark and light keep it', () => {
  assert.equal(THEMES.midnight['--atm-grain'], '0')
  for (const k of ['--atm-cool', '--atm-cool-2', '--atm-warm', '--atm-vignette']) {
    assert.equal(THEMES.midnight[k], 'transparent', k)
    assert.notEqual(THEMES.dark[k], 'transparent', k)
    assert.notEqual(THEMES.light[k], 'transparent', k)
  }
})

test('the default radius in index.css matches the one AppearanceContext applies', () => {
  const root = tokens(':root {')
  const ctx = readFileSync(frontendFile('src/context/AppearanceContext.tsx'), 'utf8')
  const m = /default:\s*\{\s*sm:\s*'([^']+)',\s*md:\s*'([^']+)',\s*lg:\s*'([^']+)',\s*xl:\s*'([^']+)'/.exec(ctx)
  assert.ok(m, 'BORDER_RADIUS_MAP.default not found')
  assert.deepEqual(
    [root['--radius-sm'], root['--radius-md'], root['--radius-lg'], root['--radius-xl']],
    [m[1], m[2], m[3], m[4]],
  )
})

test('contrastRatio matches known WCAG values', () => {
  assert.equal(contrastRatio('#000', '#fff').toFixed(1), '21.0')
  assert.equal(contrastRatio('#fff', '#fff'), 1)
  // #767676 on white is the classic 4.54:1 AA boundary grey.
  assert.equal(contrastRatio('#767676', '#ffffff').toFixed(2), '4.54')
  assert.throws(() => parseHex('rgba(0,0,0,0.5)'))
})
