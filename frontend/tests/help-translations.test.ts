import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { HELP_ARTICLES, TROUBLESHOOTERS } from '../src/data/help'
import {
  buildHelpContent, loadHelpContent, loadHelpTranslation, translationProblems,
  type HelpTranslation, type OutcomeTranslation, type QuestionTranslation,
} from '../src/data/help/locale'
import de from '../src/data/help/i18n/de'
import es from '../src/data/help/i18n/es'
import fr from '../src/data/help/i18n/fr'
import it from '../src/data/help/i18n/it'
import pt from '../src/data/help/i18n/pt'
import ru from '../src/data/help/i18n/ru'
import tr from '../src/data/help/i18n/tr'
import { createHelpSearch } from '../src/utils/support/search'
import { SUPPORTED_LANGUAGES, loadDictionary, type Dictionary, type Language } from '../src/i18n'
import english from '../src/i18n/en'
import { knowledge } from '../src/data/help/knowledge'

// The Help Center in the seven languages besides English. The English articles
// and guides are the source (support-center.test.ts checks them); each
// translation must carry every one of them, by the same ids, in the same shape,
// with the same facts. A translation that lags behind would otherwise show its
// readers an English page with a "not translated yet" notice.

type Translated = Exclude<Language, 'en'>
const HELP: Record<Translated, HelpTranslation> = { fr, es, de, it, pt, tr, ru }
const LANGS = Object.keys(HELP) as Translated[]

/** Every piece of text as [where, English, translation], unit for unit. */
function textPairs(t: HelpTranslation): [string, string, string][] {
  const out: [string, string, string][] = []
  for (const a of HELP_ARTICLES) {
    const ta = t.articles[a.id]
    out.push([`${a.id}.title`, a.title, ta.title], [`${a.id}.summary`, a.summary, ta.summary])
    a.blocks.forEach((b, i) => {
      if (b.type === 'p' || b.type === 'note') out.push([`${a.id}.blocks[${i}]`, b.text, ta.blocks[i] as string])
      else b.items.forEach((item, j) => out.push([`${a.id}.blocks[${i}][${j}]`, item, (ta.blocks[i] as string[])[j]]))
    })
    if (a.action) out.push([`${a.id}.action`, a.action.label, ta.action ?? ''])
  }
  for (const g of TROUBLESHOOTERS) {
    const tg = t.guides[g.id]
    out.push([`${g.id}.title`, g.title, tg.title], [`${g.id}.summary`, g.summary, tg.summary])
    for (const [id, node] of Object.entries(g.nodes)) {
      const at = `${g.id}/${id}`
      if (node.options) {
        const q = tg.nodes[id] as QuestionTranslation
        out.push([`${at}.question`, node.question ?? '', q.question])
        if (node.hint) out.push([`${at}.hint`, node.hint, q.hint ?? ''])
        node.options.forEach((o, i) => out.push([`${at}.options[${i}]`, o.label, q.options[i]]))
      } else if (node.outcome) {
        const o = tg.nodes[id] as OutcomeTranslation
        out.push([`${at}.title`, node.outcome.title, o.title])
        node.outcome.body.forEach((p, i) => out.push([`${at}.body[${i}]`, p, o.body[i]]))
        if (node.outcome.action) out.push([`${at}.action`, node.outcome.action.label, o.action ?? ''])
      }
    }
  }
  return out
}

/** The names of buttons, menus and messages in the app, each with the keys that say it. */
const plain = (s: string) => s.replace(/(…|\.\.\.)$/, '').trim()
const KEYS = new Map<string, string[]>()
for (const [key, text] of Object.entries(english)) KEYS.set(plain(text), [...(KEYS.get(plain(text)) ?? []), key])

const boldParts = (s: string) => [...s.matchAll(/\*\*([^*]+)\*\*/g)].flatMap((m) => (
  m[1].split(' → ').map((part) => ({ part: plain(part), first: m.index === 0 }))
))

const numbers = (s: string) => [...new Set(s.match(/\d+/g) ?? [])].sort().join(' ')
const boldCount = (s: string) => (s.match(/\*\*[^*]+\*\*/g) ?? []).length

test('every language of the language picker has a Help Center translation', () => {
  const picker = SUPPORTED_LANGUAGES.map((l) => l.code).filter((c) => c !== 'en').sort()
  assert.deepEqual(picker, [...LANGS].sort())
})

// Bold says: this is written on a button, in a menu or in a message. A label
// that changed in the app is noticed here. Only words that open a paragraph may
// be bold for themselves ("**Lost phone.** …").
test('the names in bold are those in the app', () => {
  const wrong = textPairs(fr).flatMap(([where, en]) => boldParts(en)
    .filter(({ part, first }) => !KEYS.has(part) && !first).map(({ part }) => `${where}: “${part}”`))
  assert.deepEqual(wrong, [])
})

test('the assistant knows what the articles say', () => {
  const file = [
    new URL('../../../../backend/internal/ai/knowledge/kb.json', import.meta.url), // node_modules/.cache/avikeep-tests/
    new URL('../../backend/internal/ai/knowledge/kb.json', import.meta.url),       // tests/ (unbundled)
  ].map((u) => fileURLToPath(u)).find((p) => existsSync(p))
  assert.ok(file, 'kb.json is missing')
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), knowledge(), 'an article changed: run “node scripts/export-kb.mjs”')
})

for (const lang of LANGS) {
  test(`${lang}: the names in bold are those in the app`, async () => {
    const dictionary = await loadDictionary(lang) as unknown as Record<string, string>
    const wrong: string[] = []
    for (const [where, en, text] of textPairs(HELP[lang])) {
      const there = boldParts(text).map(({ part }) => part)
      for (const { part } of boldParts(en)) {
        const keys = KEYS.get(part)
        if (keys && !keys.some((key) => there.includes(plain(dictionary[key])))) {
          wrong.push(`${where}: “${part}” is ${keys.map((key) => `“${plain(dictionary[key])}”`).join(' or ')}, not ${there.map((p) => `“${p}”`).join(', ')}`)
        }
      }
    }
    assert.deepEqual(wrong, [])
  })

  test(`${lang}: every article and guide, by the same ids, in the same shape`, () => {
    const t = HELP[lang]
    assert.deepEqual(Object.keys(t.articles).sort(), HELP_ARTICLES.map((a) => a.id).sort(), 'article ids')
    assert.deepEqual(Object.keys(t.guides).sort(), TROUBLESHOOTERS.map((g) => g.id).sort(), 'guide ids')
    for (const g of TROUBLESHOOTERS) {
      assert.deepEqual(Object.keys(t.guides[g.id].nodes).sort(), Object.keys(g.nodes).sort(), `guide ${g.id}: node ids`)
    }
    // Block counts and kinds, list lengths, answers per question, paragraphs per
    // outcome, an action label exactly where the English has an action,
    // balanced **bold**.
    assert.deepEqual(translationProblems(t), [])
  })

  test(`${lang}: the same facts as the English`, () => {
    const problems: string[] = []
    for (const [where, en, text] of textPairs(HELP[lang])) {
      // Limits, durations, counts and sizes (10 GB, 15 minutes, 6-digit…) must survive translation.
      if (numbers(en) !== numbers(text)) problems.push(`${where}: numbers [${numbers(en)}] in English, [${numbers(text)}] here`)
      // Bold marks the names of buttons and settings: one for one.
      if (boldCount(en) !== boldCount(text)) problems.push(`${where}: ${boldCount(en)} bold labels in English, ${boldCount(text)} here`)
    }
    assert.deepEqual(problems, [])
  })

  test(`${lang}: translated, not copied, and findable`, () => {
    const t = HELP[lang]
    for (const a of HELP_ARTICLES) {
      assert.notEqual(t.articles[a.id].summary, a.summary, `article ${a.id}: the summary is still the English`)
      assert.ok((t.articles[a.id].keywords ?? []).length > 0, `article ${a.id}: no search keywords`)
    }
    for (const g of TROUBLESHOOTERS) assert.notEqual(t.guides[g.id].summary, g.summary, `guide ${g.id}: the summary is still the English`)
  })

  test(`${lang}: the whole library reads in ${lang}, pointing where the English points`, () => {
    const t = HELP[lang]
    const c = buildHelpContent(lang, t)
    assert.equal(c.lang, lang)
    assert.equal(c.complete, true)
    for (const a of c.articles) {
      const en = HELP_ARTICLES.find((e) => e.id === a.id)!
      assert.equal(a.translated, true, `article ${a.id}`)
      assert.equal(a.title, t.articles[a.id].title)
      assert.equal(a.topic, en.topic)
      assert.equal(a.popular, en.popular)
      assert.deepEqual(a.related, en.related)
      if (en.action) assert.deepEqual({ ...a.action, label: '' }, { ...en.action, label: '' }, `article ${a.id}: action target`)
    }
    for (const g of c.guides) {
      const en = TROUBLESHOOTERS.find((e) => e.id === g.id)!
      assert.equal(g.translated, true, `guide ${g.id}`)
      assert.equal(g.title, t.guides[g.id].title)
      assert.equal(g.start, en.start)
      for (const [id, node] of Object.entries(g.nodes)) {
        const enNode = en.nodes[id]
        assert.deepEqual(node.options?.map((o) => o.next), enNode.options?.map((o) => o.next), `guide ${g.id}/${id}: answers lead where the English leads`)
        assert.deepEqual(node.outcome?.articles, enNode.outcome?.articles)
        assert.equal(node.outcome?.escalate, enNode.outcome?.escalate)
      }
    }
  })
}

test('a missing or mismatched translation falls back to the English, and only there', () => {
  const article = HELP_ARTICLES.find((a) => a.id !== 'forgot-password' && a.blocks.length > 1)!
  const guide = TROUBLESHOOTERS[0]
  const firstNode = Object.keys(guide.nodes)[0]
  const brokenNodes = { ...fr.guides[guide.id].nodes }
  delete brokenNodes[firstNode]
  const articles = { ...fr.articles }
  delete articles['forgot-password']
  const broken: HelpTranslation = {
    // One article missing, one a block short (the English gained a block), one guide node missing.
    articles: { ...articles, [article.id]: { ...fr.articles[article.id], blocks: fr.articles[article.id].blocks.slice(1) } },
    guides: { ...fr.guides, [guide.id]: { ...fr.guides[guide.id], nodes: brokenNodes } },
  }
  assert.ok(translationProblems(broken).length >= 3)

  const c = buildHelpContent('fr', broken)
  assert.equal(c.complete, false)
  const forgot = c.getArticle('forgot-password')!
  assert.equal(forgot.translated, false)
  assert.equal(forgot.title, HELP_ARTICLES.find((a) => a.id === 'forgot-password')!.title)
  assert.equal(c.getArticle(article.id)!.translated, false)
  assert.equal(c.getArticle(article.id)!.title, article.title)
  assert.equal(c.getGuide(guide.id)!.translated, false)
  assert.equal(c.getGuide(guide.id)!.title, guide.title)
  // Everything else is still in French.
  assert.deepEqual(c.articles.filter((a) => !a.translated).map((a) => a.id).sort(), ['forgot-password', article.id].sort())
  assert.deepEqual(c.guides.filter((g) => !g.translated).map((g) => g.id), [guide.id])

  // No translation at all (its file failed to load): all English, all marked untranslated.
  const none = buildHelpContent('fr')
  assert.equal(none.complete, false)
  assert.ok(none.articles.every((a) => !a.translated) && none.guides.every((g) => !g.translated))
  // English is never "untranslated".
  assert.equal(buildHelpContent('en').complete, true)
})

test('each language loads on its own', async () => {
  for (const lang of LANGS) {
    assert.equal(await loadHelpTranslation(lang), HELP[lang], `${lang}: loads its own file`)
    const c = await loadHelpContent(lang)
    assert.equal(c.lang, lang)
    assert.equal(c.complete, true, `${lang}: complete once loaded`)
  }
  const en = await loadHelpContent('en')
  assert.equal(en.complete, true)
})

// ─── Search ─────────────────────────────────────────────────────────────────────
// How people ask in each language, with and without accents, and the article
// that should come first.
const SEARCHES: Record<Translated, [string, string][]> = {
  fr: [
    ['mot de passe oublié', 'forgot-password'], ['mot de passe oublie', 'forgot-password'],
    ['double authentification', 'turn-on-two-factor'], ['configurer 2FA', 'turn-on-two-factor'],
    ['cle de recuperation', 'recovery-key'], ['supprimer mon compte', 'download-your-data'],
    ['corbeille', 'delete-and-restore'], ['téléverser', 'upload-files'], ['code PIN', 'vault-pin'],
    ['configurer une passkey', 'passkeys'],
  ],
  es: [
    ['olvidé mi contraseña', 'forgot-password'], ['olvide mi contrasena', 'forgot-password'],
    ['verificación en dos pasos', 'turn-on-two-factor'], ['clave de recuperación', 'recovery-key'],
    ['eliminar mi cuenta', 'download-your-data'], ['papelera', 'delete-and-restore'], ['subir archivo', 'upload-files'],
    ['restablecer PIN', 'vault-pin'],
  ],
  de: [
    ['Passwort vergessen', 'forgot-password'], ['2FA einrichten', 'turn-on-two-factor'],
    ['Zwei-Faktor einschalten', 'turn-on-two-factor'], ['Wiederherstellungsschlüssel', 'recovery-key'],
    ['Konto löschen', 'download-your-data'], ['Papierkorb', 'delete-and-restore'], ['hochladen', 'upload-files'],
    ['PIN vergessen', 'vault-pin'], ['Passkey einrichten', 'passkeys'],
  ],
  it: [
    ['password dimenticata', 'forgot-password'], ['autenticazione a due fattori', 'turn-on-two-factor'],
    ['configurare 2FA', 'turn-on-two-factor'], ['chiave di recupero', 'recovery-key'],
    ['eliminare account', 'download-your-data'], ['cestino', 'delete-and-restore'], ['caricare file', 'upload-files'],
    ['PIN dimenticato', 'vault-pin'],
  ],
  pt: [
    ['esqueci minha senha', 'forgot-password'], ['autenticacao em dois fatores', 'turn-on-two-factor'],
    ['chave de recuperação', 'recovery-key'], ['excluir conta', 'download-your-data'], ['lixeira', 'delete-and-restore'],
    ['enviar arquivo', 'upload-files'], ['redefinir PIN', 'vault-pin'], ['configurar passkey', 'passkeys'],
  ],
  tr: [
    ['şifremi unuttum', 'forgot-password'], ['sifremi unuttum', 'forgot-password'], ['parolamı unuttum', 'forgot-password'],
    ['iki adımlı doğrulama', 'turn-on-two-factor'], ['İKİ ADIMLI', 'turn-on-two-factor'], ['2FA kurulumu', 'turn-on-two-factor'],
    ['kurtarma anahtari', 'recovery-key'], ['hesabımı sil', 'download-your-data'], ['çöp kutusu', 'delete-and-restore'],
    ['PIN sıfırlama', 'vault-pin'],
  ],
  ru: [
    ['забыл пароль', 'forgot-password'], ['забыла пароль', 'forgot-password'], ['двухфакторная', 'turn-on-two-factor'],
    ['настроить 2FA', 'turn-on-two-factor'], ['ключ восстановления', 'recovery-key'], ['удалить аккаунт', 'download-your-data'],
    ['поделиться файлом', 'share-with-colleagues'], ['PIN-код', 'vault-pin'], ['ПИН', 'vault-pin'],
  ],
}

for (const lang of LANGS) {
  test(`${lang}: search finds articles in ${lang}`, () => {
    const t = HELP[lang]
    const search = createHelpSearch(buildHelpContent(lang, t).articles, lang)
    for (const [query, id] of SEARCHES[lang]) {
      const results = search.search(query)
      assert.equal(results[0]?.article.id, id, `"${query}" → ${results.slice(0, 3).map((r) => r.article.id).join(', ') || 'nothing'}`)
      // Results are the translated articles, not the English ones.
      assert.equal(results[0].article.title, t.articles[id].title)
    }
    // English product words still work on a translated screen.
    assert.equal(search.search('passkey')[0]?.article.id, 'passkeys')
    assert.ok(search.search('2FA').slice(0, 2).some((r) => r.article.id === 'turn-on-two-factor'), '"2FA"')
    // Words that are nowhere find nothing, rather than everything.
    assert.deepEqual(search.search('zzqxw'), [])
  })
}

test('matches are highlighted with each language’s own word rules', () => {
  const frSearch = createHelpSearch(buildHelpContent('fr', fr).articles, 'fr')
  assert.deepEqual(frSearch.highlight('Mot de passe oublié', 'mot de passe'), [
    { text: 'Mot de passe', hit: true }, { text: ' oublié', hit: false },
  ])
  const trSearch = createHelpSearch(buildHelpContent('tr', tr).articles, 'tr')
  assert.deepEqual(trSearch.highlight('Şifremi unuttum', 'sifremi'), [
    { text: 'Şifremi', hit: true }, { text: ' unuttum', hit: false },
  ])
  const ruSearch = createHelpSearch(buildHelpContent('ru', ru).articles, 'ru')
  assert.ok(ruSearch.highlight('Забыли пароль?', 'забыл пароль').filter((s) => s.hit).length === 2)
})
