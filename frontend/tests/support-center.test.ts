import test from 'node:test'
import assert from 'node:assert/strict'
import {
  HELP_ARTICLES, HELP_TOPICS, HELP_TOPIC_IDS, TROUBLESHOOTERS, articleText, articlesForTopic, getArticle,
  getTroubleshooter, isHelpTopicId, popularArticles,
  type HelpAction, type HelpBlock, type Troubleshooter,
} from '../src/data/help'
import { helpTokens, highlight, searchHelp, tokenMatch } from '../src/utils/support/search'
import {
  collectDiagnostics, describeBrowser, describeOS, formatDiagnostics, safePath, type DiagnosticEnv,
} from '../src/utils/support/diagnostics'
import { transcript, walk } from '../src/utils/support/troubleshoot'
import help from '../src/i18n/en/help'
import { ADMIN, PLACES } from '../src/utils/places'

// The pages of the app. An action pointing anywhere else is a dead link.
const PAGES: string[] = [...Object.values(PLACES), ...Object.values(ADMIN), '/files/shared/links', '/support/status']
const SETTINGS = ['profile', 'security', 'privacy', 'encryption', 'notifications', 'language', 'region', 'appearance', 'help', 'about']

function blockTexts(b: HelpBlock): string[] {
  return b.type === 'p' || b.type === 'note' ? [b.text] : b.items
}

function checkAction(where: string, a: HelpAction) {
  assert.ok(a.label.trim().length > 0, `${where}: action has no label`)
  switch (a.kind) {
    case 'route': {
      const [path, query] = a.to.split('?')
      const article = path.startsWith('/support/articles/') && getArticle(path.slice('/support/articles/'.length))
      assert.ok(article || PAGES.includes(path), `${where}: unknown page "${a.to}"`)
      if (query !== undefined) assert.ok(path === PLACES.settings && SETTINGS.some((s) => query === `section=${s}`), `${where}: unknown section "${a.to}"`)
      break
    }
    case 'troubleshoot':
      assert.ok(getTroubleshooter(a.id), `${where}: unknown troubleshooter "${a.id}"`)
      break
  }
}

// ─── Articles ───────────────────────────────────────────────────────────────────

test('every article has a unique, URL-safe id and a known topic', () => {
  const seen = new Set<string>()
  for (const a of HELP_ARTICLES) {
    assert.match(a.id, /^[a-z0-9][a-z0-9-]{0,63}$/, `bad id "${a.id}"`)
    assert.ok(!seen.has(a.id), `duplicate id "${a.id}"`)
    seen.add(a.id)
    assert.ok(isHelpTopicId(a.topic), `${a.id}: unknown topic "${a.topic}"`)
  }
  assert.ok(HELP_ARTICLES.length >= 60, `expected the full library, got ${HELP_ARTICLES.length}`)
})

test('every topic has articles, and topics are ordered and unique', () => {
  assert.equal(new Set(HELP_TOPIC_IDS).size, HELP_TOPICS.length)
  const orders = HELP_TOPICS.map((t) => t.order)
  assert.deepEqual(orders, [...orders].sort((x, y) => x - y))
  for (const topic of HELP_TOPIC_IDS) assert.ok(articlesForTopic(topic).length > 0, `topic "${topic}" has no articles`)
})

test('articles are listed in topic order', () => {
  const order = new Map(HELP_TOPICS.map((t) => [t.id, t.order]))
  for (let i = 1; i < HELP_ARTICLES.length; i++) {
    assert.ok(order.get(HELP_ARTICLES[i - 1].topic)! <= order.get(HELP_ARTICLES[i].topic)!, `${HELP_ARTICLES[i].id} is out of order`)
  }
})

test('article content is complete and uses only the supported markup', () => {
  for (const a of HELP_ARTICLES) {
    assert.ok(a.title.trim() && a.summary.trim(), `${a.id}: missing title or summary`)
    assert.ok(a.blocks.length > 0, `${a.id}: no content`)
    for (const b of a.blocks) {
      const texts = blockTexts(b)
      assert.ok(texts.length > 0, `${a.id}: empty ${b.type} block`)
      for (const text of texts) {
        assert.ok(text.trim().length > 0, `${a.id}: empty text in a ${b.type} block`)
        // **bold** is the one markup RichText understands; an odd count leaves
        // a stray "**" on screen.
        assert.equal((text.match(/\*\*/g) ?? []).length % 2, 0, `${a.id}: unbalanced ** in "${text}"`)
        // Text is rendered by React and never as HTML, but markup in the
        // source would still show up as literal tags.
        assert.doesNotMatch(text, /<\/?[a-z][^>]*>/i, `${a.id}: HTML in "${text}"`)
      }
    }
  }
})

test('related articles and actions all point at things that exist', () => {
  for (const a of HELP_ARTICLES) {
    for (const r of a.related ?? []) {
      assert.notEqual(r, a.id, `${a.id}: relates to itself`)
      assert.ok(getArticle(r), `${a.id}: related article "${r}" does not exist`)
    }
    if (a.action) checkAction(a.id, a.action)
  }
})

test('there are popular articles, and lookups are safe on bad input', () => {
  assert.ok(popularArticles().length >= 6)
  assert.equal(getArticle(undefined), undefined)
  assert.equal(getArticle('no-such-article'), undefined)
  assert.equal(getArticle('__proto__'), undefined)
  assert.equal(isHelpTopicId('constructor'), false)
})

test('articleText strips the bold markers and includes every block', () => {
  const a = getArticle('turn-on-two-factor')!
  const text = articleText(a)
  assert.ok(text.startsWith(a.title))
  assert.doesNotMatch(text, /\*\*/)
  for (const b of a.blocks) for (const t of blockTexts(b)) assert.ok(text.includes(t.replace(/\*\*/g, '')))
})

// ─── Troubleshooters ────────────────────────────────────────────────────────────

function reachable(guide: Troubleshooter): Set<string> {
  const seen = new Set<string>([guide.start])
  const queue = [guide.start]
  while (queue.length) {
    const node = guide.nodes[queue.shift()!]
    for (const o of node?.options ?? []) {
      if (!seen.has(o.next)) { seen.add(o.next); queue.push(o.next) }
    }
  }
  return seen
}

test('every troubleshooter is a well-formed graph with no dead ends', () => {
  const ids = new Set<string>()
  for (const g of TROUBLESHOOTERS) {
    assert.ok(!ids.has(g.id), `duplicate guide "${g.id}"`)
    ids.add(g.id)
    assert.ok(isHelpTopicId(g.topic), `${g.id}: unknown topic`)
    assert.ok(g.nodes[g.start], `${g.id}: start node "${g.start}" is missing`)
    for (const [id, node] of Object.entries(g.nodes)) {
      const where = `${g.id}/${id}`
      const hasOptions = !!node.options && node.options.length > 0
      assert.ok(hasOptions !== !!node.outcome, `${where}: must be either a question or an outcome`)
      if (hasOptions) {
        assert.ok(node.question?.trim(), `${where}: options without a question`)
        assert.ok(node.options!.length >= 2, `${where}: a question needs at least two answers`)
        for (const o of node.options!) {
          assert.ok(o.label.trim(), `${where}: empty answer`)
          assert.ok(g.nodes[o.next], `${where}: answer "${o.label}" leads to missing node "${o.next}"`)
        }
      } else {
        const out = node.outcome!
        assert.ok(out.title.trim() && out.body.length > 0, `${where}: empty outcome`)
        for (const art of out.articles ?? []) assert.ok(getArticle(art), `${where}: missing article "${art}"`)
        if (out.action) checkAction(where, out.action)
      }
    }
    const seen = reachable(g)
    for (const id of Object.keys(g.nodes)) assert.ok(seen.has(id), `${g.id}: node "${id}" can never be reached`)
  }
  assert.ok(TROUBLESHOOTERS.length >= 5)
})

test('walk follows answers and stops at the first invalid one', () => {
  const g = getTroubleshooter('upload')!
  assert.equal(walk(g, []), g.start)
  const first = g.nodes[g.start].options![0]
  assert.equal(walk(g, [0]), first.next)
  // An out-of-range answer leaves you where you were instead of throwing.
  assert.equal(walk(g, [99]), g.start)
  assert.equal(walk(g, [0, 99, 0]), first.next)
})

test('transcript records each question and answer, and how the guide ended', () => {
  for (const g of TROUBLESHOOTERS) {
    // Take the first answer at every step until an outcome.
    const choices: number[] = []
    let cur = g.start
    while (g.nodes[cur].options) { choices.push(0); cur = g.nodes[cur].options![0].next }
    const lines = transcript(g, choices)
    assert.equal(lines[0], `Guided troubleshooter: ${g.title}`)
    assert.equal(lines.length, choices.length + 2, `${g.id}: one line per answer plus title and ending`)
    const end = g.nodes[cur].outcome!
    assert.equal(lines.at(-1), end.escalate ? `• Reached: ${end.title}` : `• Suggested: ${end.title} (did not solve it)`)
    for (const l of lines.slice(1, -1)) assert.match(l, /^• .+ → .+$/)
  }
  // Mid-way through, there is no ending line yet.
  const g = getTroubleshooter('sign-in')!
  assert.equal(transcript(g, []).length, 1)
})

// ─── Search ─────────────────────────────────────────────────────────────────────

const top = (q: string, n = 1) => searchHelp(q).slice(0, n).map((r) => r.article.id)

test('search finds the obvious article first', () => {
  assert.deepEqual(top('2fa'), ['turn-on-two-factor'])
  assert.deepEqual(top('forgot password'), ['forgot-password'])
  assert.deepEqual(top('vault pin'), ['vault-pin'])
  assert.deepEqual(top('passkeys'), ['passkeys'])
  assert.deepEqual(top('recovery key'), ['recovery-key'])
})

test('search forgives typos, prefixes and synonyms', () => {
  assert.ok(top('pasword reset', 3).includes('forgot-password'), `typo: ${top('pasword reset', 3)}`)
  assert.equal(top('passk')[0], 'passkeys')
  // "pwd" is a synonym of password.
  assert.ok(top('change pwd', 3).includes('change-your-password'), `synonym: ${top('change pwd', 3)}`)
  assert.ok(top('add an employee', 3).includes('admin-people'), `administration: ${top('add an employee', 3)}`)
})

test('search returns nothing for empty, filler or nonsense queries', () => {
  assert.deepEqual(searchHelp(''), [])
  assert.deepEqual(searchHelp('   '), [])
  assert.deepEqual(searchHelp('how do i'), [])
  assert.deepEqual(searchHelp('zqxwv blorptang'), [])
})

test('search respects its limit and gives sane snippets', () => {
  const results = searchHelp('file', { limit: 3 })
  assert.ok(results.length > 0 && results.length <= 3)
  for (const r of searchHelp('trash restore')) {
    if (r.snippet) {
      assert.ok(r.snippet.length <= 180)
      assert.doesNotMatch(r.snippet, /\*\*/)
    }
  }
})

test('a very long query does not blow up', () => {
  const long = 'password '.repeat(5000)
  const started = Date.now()
  const r = searchHelp(long)
  assert.ok(Date.now() - started < 2000)
  assert.ok(r.length > 0)
})

test('tokens are canonical and token matching is graded', () => {
  assert.deepEqual(helpTokens('Passwords'), ['password'])
  assert.equal(tokenMatch('password', 'password'), 1)
  assert.ok(tokenMatch('passw', 'password') > 0.5)
  assert.equal(tokenMatch('xyz', 'password'), 0)
})

test('highlight marks matching words and keeps the text intact', () => {
  const text = 'Turn on two-factor authentication for your account.'
  const segs = highlight(text, 'two factor')
  assert.equal(segs.map((s) => s.text).join(''), text)
  const hitsOf = (t: string, q: string) => highlight(t, q).filter((s) => s.hit).map((s) => s.text)
  // The normalizer reads "two-factor" as one token, so the phrase is marked as
  // a whole, without the filler word before it or the word after it.
  assert.deepEqual(hitsOf(text, 'two factor'), ['two-factor'])
  assert.deepEqual(hitsOf(text, '2fa'), ['two-factor'])
  assert.deepEqual(hitsOf('Sign in with a passkey.', 'sign in'), ['Sign in'])
  assert.deepEqual(hitsOf('Files in the Trash count toward your storage.', 'trash storage'), ['Trash', 'storage'])
  assert.deepEqual(hitsOf('Sign in with a passkey.', 'passk'), ['passkey'])
  assert.deepEqual(highlight('anything', ''), [{ text: 'anything', hit: false }])
  assert.deepEqual(highlight('', 'password'), [])
})

// ─── Diagnostics ────────────────────────────────────────────────────────────────

const CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const SAFARI_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1'
const FIREFOX_LINUX = 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0'
const EDGE_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0'

test('browser and system are described in plain words', () => {
  assert.equal(describeBrowser(CHROME_WIN), 'Chrome 131')
  assert.equal(describeBrowser(EDGE_MAC), 'Edge 131')
  assert.equal(describeBrowser(FIREFOX_LINUX), 'Firefox 133')
  assert.equal(describeBrowser(SAFARI_IPHONE), 'Safari 17.2')
  assert.equal(describeBrowser(CHROME_WIN, [{ brand: 'Not A(Brand', version: '8' }, { brand: 'Chromium', version: '131' }, { brand: 'Google Chrome', version: '131' }]), 'Google Chrome 131')
  assert.equal(describeOS(CHROME_WIN), 'Windows 10 or 11')
  assert.equal(describeOS(SAFARI_IPHONE), 'iOS 17.2')
  assert.equal(describeOS(EDGE_MAC), 'macOS')
  assert.equal(describeOS(FIREFOX_LINUX), 'Linux')
  assert.equal(describeOS('', 'Haiku'), 'Haiku')
})

test('safePath keeps the page but drops queries, fragments and ids', () => {
  assert.equal(safePath(undefined), '')
  assert.equal(safePath('/settings?section=security'), '/settings')
  assert.equal(safePath('/i/AbCdEfGhIjKlMnOpQrStUv#key=secret'), '/i/:id')
  assert.equal(safePath('/share/8f14e45fceea167a5a36dedd4bea2543/view'), '/share/:id/view')
  assert.equal(safePath('/workspace'), '/workspace')
  assert.ok(safePath('/' + 'a/'.repeat(200)).length <= 120)
})

const ENV: DiagnosticEnv = {
  userAgent: CHROME_WIN,
  language: 'fr-FR',
  appLanguage: 'en',
  timeZone: 'Europe/Paris',
  screen: { width: 2560, height: 1440 },
  viewport: { width: 1280, height: 720 },
  pixelRatio: 2,
  online: true,
  pathname: '/share/8f14e45fceea167a5a36dedd4bea2543?token=abc#k=1',
  build: 'abc123',
  passkeys: true,
  folderAccess: false,
  vaultUnlocked: true,
  now: new Date('2026-12-08T10:00:00Z'),
}

test('technical details list exactly what the preview promises', () => {
  const lines = collectDiagnostics(ENV)
  assert.deepEqual(lines.map((l) => l.label), [
    'App version', 'Browser', 'Operating system', 'Language', 'Time zone', 'Screen', 'Window', 'Connection',
    'Came from', 'Passkeys', 'Scheduled backups', 'Encryption key', 'Reported at',
  ])
  const byLabel = Object.fromEntries(lines.map((l) => [l.label, l.value]))
  assert.equal(byLabel['Language'], 'en, browser fr-FR')
  assert.equal(byLabel['Screen'], '2560×1440 @2x')
  assert.equal(byLabel['Came from'], '/share/:id')
  assert.equal(byLabel['Encryption key'], 'unlocked on this device')
  assert.equal(byLabel['Reported at'], '2026-12-08T10:00:00.000Z')
  // Nothing secret-looking survives into the text that is copied.
  const text = formatDiagnostics(lines)
  assert.ok(text.startsWith('— Technical details —\n'))
  assert.doesNotMatch(text, /token=|k=1|8f14e45f/)
})

test('missing facts are left out instead of shown as blanks', () => {
  const lines = collectDiagnostics({ userAgent: '', appLanguage: 'en', now: new Date(0) })
  const labels = lines.map((l) => l.label)
  assert.ok(!labels.includes('Came from'))
  assert.ok(!labels.includes('Screen'))
  assert.equal(lines.find((l) => l.label === 'App version')?.value, 'development build')
  assert.equal(formatDiagnostics([]), '')
})

// ─── Translations ───────────────────────────────────────────────────────────────

test('every topic has a title and a description in English', () => {
  for (const id of HELP_TOPIC_IDS) {
    assert.ok((help as Record<string, string>)[`sc.topic.${id}`], `missing sc.topic.${id}`)
    assert.ok((help as Record<string, string>)[`sc.topic.${id}.desc`], `missing sc.topic.${id}.desc`)
  }
})
