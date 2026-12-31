// ─── Help Center search ─────────────────────────────────────────────────────────
// Runs entirely in the browser over the bundled articles: a search never leaves
// the device, which matters on a page people open when something is wrong with
// their account.
//
// Ranking, in order of weight: title, then the article's keywords, then its
// summary, then its body. Each query word counts once, at its best match, and
// an article that matches every word of the query beats one that matches a
// single word many times. Matching tolerates:
//   - word forms ("encrypted" finds "encryption"), by shared prefixes;
//   - typing in progress ("passw" finds "password");
//   - small typos ("pasword"), by edit distance, on longer words only;
//   - common phrasings ("2FA", "two-factor", "sign in"), via the language's
//     word rules (searchText.ts).
//
// Each language searches its own text with its own word rules. In a translated
// language the English title and keywords are indexed too, at a low weight, so
// someone who types "passkey" or "2FA" on a French screen still lands on the
// right article.

import { fuzzyTokenEquals } from '../assistant/textNormalize'
import { HELP_ARTICLES, articleText, getArticle } from '../../data/help'
import type { HelpArticle } from '../../data/help'
import type { Language } from '../../i18n'
import { textRules, tokenize, type TextRules } from './searchText'

/** The canonical English tokens of a text (see searchText.ts for other languages). */
export function helpTokens(text: string): string[] {
  return tokenize(textRules('en'), text)
}

/**
 * How well one query token matches one indexed token, from 0 to 1.
 * Prefix matching covers both word forms and words still being typed; it needs
 * four characters so that "in" or "use" don't match half the index.
 */
export function tokenMatch(q: string, t: string): number {
  if (q === t) return 1
  if (q.length >= 3 && t.startsWith(q)) return q.length >= 4 ? 0.85 : 0.6
  if (t.length >= 4 && q.length >= 4 && q.startsWith(t)) return 0.8
  const shared = commonPrefix(q, t)
  if (shared >= 5 && shared >= Math.min(q.length, t.length) - 2) return 0.75
  if (fuzzyTokenEquals(q, t)) return 0.6
  return 0
}

function commonPrefix(a: string, b: string): number {
  const n = Math.min(a.length, b.length)
  let i = 0
  while (i < n && a[i] === b[i]) i++
  return i
}

// `english` holds a translated article's English title and keywords: below the
// summary and above the body.
type Field = 'title' | 'keywords' | 'summary' | 'english' | 'body'
const WEIGHT: Record<Field, number> = { title: 8, keywords: 6, summary: 4, english: 2.5, body: 1.5 }
const FIELDS = Object.keys(WEIGHT) as Field[]

interface IndexedArticle<A extends HelpArticle> {
  article: A
  fields: Record<Field, string[]>
  normTitle: string
  sentences: string[]
}

function unique(tokens: string[]): string[] {
  return Array.from(new Set(tokens))
}

// No lookbehind here: Safari before 16.4 rejects the whole script at parse
// time if a regex literal uses one.
function splitSentences(text: string): string[] {
  // A sentence ends at . ! or ? followed by a space or the end, so ".docx" or
  // "10.5" stay inside their sentence.
  return (text.match(/[\s\S]*?[.!?](?=\s|$)|[\s\S]+$/g) ?? [])
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
}

export interface HelpSearchResult<A extends HelpArticle = HelpArticle> {
  article: A
  score: number
  /** The body sentence that best matches the query, if one does. */
  snippet?: string
}

export interface HelpSearchOptions {
  limit?: number
}

export interface HighlightSegment {
  text: string
  hit: boolean
}

/** Search over one set of articles, in one language. */
export interface HelpSearcher<A extends HelpArticle = HelpArticle> {
  lang: Language
  search(query: string, opts?: HelpSearchOptions): HelpSearchResult<A>[]
  highlight(text: string, query: string): HighlightSegment[]
  tokens(text: string): string[]
}

const MAX_QUERY_TOKENS = 40

/**
 * A searcher over `articles`, written in `lang`. The index is built on the
 * first search, once.
 */
export function createHelpSearch<A extends HelpArticle>(articles: A[], lang: Language): HelpSearcher<A> {
  const rules = textRules(lang)
  const tokens = (text: string) => tokenize(rules, text)
  let index: IndexedArticle<A>[] | null = null

  const build = (): IndexedArticle<A>[] => articles.map((article) => {
    const body = articleText(article)
    // In a translated language, the English words for the same article.
    const en = lang === 'en' ? undefined : getArticle(article.id)
    return {
      article,
      fields: {
        title: unique(tokens(article.title)),
        keywords: unique(tokens((article.keywords ?? []).join(' '))),
        summary: unique(tokens(article.summary)),
        english: en ? unique(tokens([en.title, ...(en.keywords ?? [])].join(' '))) : [],
        body: unique(tokens(body)),
      },
      normTitle: rules.normalize(article.title),
      sentences: splitSentences(body.split('\n').slice(2).join(' ')),
    }
  })

  return {
    lang,
    tokens,
    search: (query, opts) => runSearch(index ??= build(), rules, query, opts),
    highlight: (text, query) => highlightWith(rules, text, query),
  }
}

function runSearch<A extends HelpArticle>(
  entries: IndexedArticle<A>[], rules: TextRules, query: string, opts: HelpSearchOptions = {},
): HelpSearchResult<A>[] {
  const limit = opts.limit ?? 20
  const qTokens = unique(tokenize(rules, query)).slice(0, MAX_QUERY_TOKENS)
  if (qTokens.length === 0) return []
  const normQuery = rules.normalize(query)

  const results: HelpSearchResult<A>[] = []
  for (const entry of entries) {
    let score = 0
    let matched = 0
    for (const q of qTokens) {
      let best = 0
      for (const field of FIELDS) {
        let fieldBest = 0
        for (const t of entry.fields[field]) {
          const m = tokenMatch(q, t)
          if (m > fieldBest) fieldBest = m
          if (fieldBest === 1) break
        }
        const s = fieldBest * WEIGHT[field]
        if (s > best) best = s
      }
      if (best > 0) {
        matched++
        score += best
      }
    }
    if (matched === 0) continue

    const coverage = matched / qTokens.length
    // A one-word query must match; a longer one must match most of its words.
    if (qTokens.length > 1 && coverage < 0.5) continue
    score *= coverage * coverage
    if (normQuery.length >= 3 && entry.normTitle.includes(normQuery)) score += 10
    results.push({ article: entry.article, score, snippet: bestSentence(rules, entry.sentences, qTokens) })
  }

  // Ties are common (a one-word query scores each article on its single best
  // field), so they are broken the way a person would: the article most people
  // come for, then the more focused (shorter) title, then alphabetically.
  results.sort((a, b) =>
    b.score - a.score
    || Number(!!b.article.popular) - Number(!!a.article.popular)
    || a.article.title.length - b.article.title.length
    || a.article.title.localeCompare(b.article.title))
  return results.slice(0, limit)
}

function bestSentence(rules: TextRules, sentences: string[], qTokens: string[]): string | undefined {
  let best: string | undefined
  let bestHits = 0
  for (const s of sentences) {
    const tokens = tokenize(rules, s)
    let hits = 0
    for (const q of qTokens) if (tokens.some((t) => tokenMatch(q, t) >= 0.75)) hits++
    if (hits > bestHits) {
      bestHits = hits
      best = s
    }
  }
  if (!best) return undefined
  const plain = best.replace(/\*\*/g, '')
  return plain.length > 180 ? plain.slice(0, 177).trimEnd() + '…' : plain
}

/**
 * Splits text into segments, marking the words that match the query, so the
 * UI can emphasise them without ever building HTML from article text.
 *
 * Words are tried in runs of up to three as well as alone: the word rules turn
 * phrases such as "two-factor", "sign in" or "mot de passe" into a single
 * token, which no word matches on its own.
 */
function highlightWith(rules: TextRules, text: string, query: string): HighlightSegment[] {
  const tokens = (s: string) => tokenize(rules, s)
  const qTokens = unique(tokens(query))
  if (qTokens.length === 0) return [{ text, hit: false }]
  const words = [...text.matchAll(/[\p{L}\p{N}’']+/gu)].map((m) => {
    const start = m.index ?? 0
    return { start, end: start + m[0].length }
  })
  const key = (from: number, to: number) => tokens(text.slice(from, to)).join(' ')
  const matches = (from: number, to: number) => {
    const ts = tokens(text.slice(from, to))
    return ts.length > 0 && qTokens.some((q) => ts.some((t) => tokenMatch(q, t) >= 0.75))
  }
  // A run of words is a phrase when the word rules merge it into something the
  // words don't say apart ("sign in" → login), and both ends take part: "on
  // two-factor" is the phrase "two-factor" with a filler word in front.
  const join = (...parts: string[]) => parts.filter(Boolean).join(' ')
  const isPhrase = (run: { start: number; end: number }[]) => {
    const n = run.length
    const first = run[0]
    const lastWord = run[n - 1]
    const whole = key(first.start, lastWord.end)
    if (whole === join(...run.map((w) => key(w.start, w.end)))) return false
    // An end word that only adds its own tokens isn't part of the phrase.
    if (whole === join(key(first.start, first.end), key(run[1].start, lastWord.end))) return false
    if (whole === join(key(first.start, run[n - 2].end), key(lastWord.start, lastWord.end))) return false
    return true
  }

  const segments: HighlightSegment[] = []
  let last = 0
  for (let i = 0; i < words.length; i++) {
    let end = -1
    for (let n = Math.min(3, words.length - i); n >= 1 && end < 0; n--) {
      const run = words.slice(i, i + n)
      const from = run[0].start
      const to = run[n - 1].end
      if (n > 1) {
        // Only words joined by a space or a hyphen can form a phrase.
        const joined = run.every((w, k) => k === 0 || /^[\s-]{1,2}$/.test(text.slice(run[k - 1].end, w.start)))
        if (joined && isPhrase(run) && matches(from, to)) end = to
      } else if (matches(from, to)) {
        end = to
      }
    }
    if (end < 0) continue
    const start = words[i].start
    if (start > last) segments.push({ text: text.slice(last, start), hit: false })
    segments.push({ text: text.slice(start, end), hit: true })
    last = end
    while (i + 1 < words.length && words[i + 1].start < end) i++
  }
  if (last < text.length) segments.push({ text: text.slice(last), hit: false })
  return segments
}

// ─── English, as before ─────────────────────────────────────────────────────────
// The English library is always bundled; these keep the original entry points
// for code that searches it directly (the staff dashboard, the tests).

let english: HelpSearcher | null = null
const englishSearch = () => (english ??= createHelpSearch(HELP_ARTICLES, 'en'))

export function searchHelp(query: string, opts: HelpSearchOptions = {}): HelpSearchResult[] {
  return englishSearch().search(query, opts)
}

export function highlight(text: string, query: string): HighlightSegment[] {
  return englishSearch().highlight(text, query)
}
