import type { Language } from '../../i18n'
import { HELP_ARTICLES } from './index'
import { TROUBLESHOOTERS } from './troubleshooters'
import type {
  HelpAction, HelpArticle, HelpBlock, HelpTopicId, Troubleshooter, TroubleshooterNode,
} from './types'

// ─── Help content in the reader's language ──────────────────────────────────────
// English (articles/*.ts, troubleshooters.ts) is the source: it alone decides
// which articles and guides exist, their topics, links, actions and the shape of
// every guide. A translation (i18n/<lang>.ts) holds text only, block by block
// and node by node, and is laid over the English when it is loaded. So a
// translation can never point somewhere the English does not, and the unit
// tests can compare the two shape for shape.
//
// Each language is its own file, loaded the first time that language needs it:
// the seven translations never enter the main bundle, and a reader only ever
// downloads their own language.
//
// An article or guide whose translation is missing or does not match the
// English shape is shown in English, marked `translated: false`, and the page
// says so (EnglishNotice). That is a safety net for a translation that lags
// behind an English change; the tests keep the shipped languages complete.

/** The text of one article in another language, in the English article's order. */
export interface ArticleTranslation {
  title: string
  summary: string
  /** One entry per English block: the text of a paragraph or note, the items of a list or steps. */
  blocks: (string | string[])[]
  /** The action button's label, exactly when the English article has an action. */
  action?: string
  /** Words people search with in this language that the text may not contain. */
  keywords?: string[]
}

export interface QuestionTranslation {
  question: string
  /** Exactly when the English question has a hint. */
  hint?: string
  /** One label per English option, in the same order. */
  options: string[]
}

export interface OutcomeTranslation {
  title: string
  /** One paragraph per English paragraph. */
  body: string[]
  /** The action button's label, exactly when the English outcome has an action. */
  action?: string
}

export type NodeTranslation = QuestionTranslation | OutcomeTranslation

export interface GuideTranslation {
  title: string
  summary: string
  /** Every English node, by the same id. */
  nodes: Record<string, NodeTranslation>
}

export interface HelpTranslation {
  articles: Record<string, ArticleTranslation>
  guides: Record<string, GuideTranslation>
}

export interface LocalizedArticle extends HelpArticle {
  /** False when the article is shown in English because its translation is missing. */
  translated: boolean
}

export interface LocalizedGuide extends Troubleshooter {
  /** False when the guide is shown in English because its translation is missing. */
  translated: boolean
}

/** Every article and guide, in one language, with the lookups the pages need. */
export interface HelpContent {
  lang: Language
  articles: LocalizedArticle[]
  guides: LocalizedGuide[]
  /** True when every article and guide is in `lang`. */
  complete: boolean
  getArticle(id: string | undefined): LocalizedArticle | undefined
  articlesForTopic(topic: HelpTopicId): LocalizedArticle[]
  popularArticles(): LocalizedArticle[]
  getGuide(id: string | undefined): LocalizedGuide | undefined
}

// ─── Shape checks ───────────────────────────────────────────────────────────────

const isText = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0
// **bold** is the one markup RichText understands; an odd count of markers
// would leave a stray "**" on screen.
const balanced = (s: string) => (s.match(/\*\*/g) ?? []).length % 2 === 0

function checkText(problems: string[], where: string, v: unknown) {
  if (!isText(v)) problems.push(`${where}: missing text`)
  else if (!balanced(v)) problems.push(`${where}: unbalanced **`)
}

function checkBlock(problems: string[], where: string, en: HelpBlock, tr: unknown) {
  if (en.type === 'p' || en.type === 'note') {
    if (typeof tr !== 'string') problems.push(`${where}: expected the text of a ${en.type}`)
    else checkText(problems, where, tr)
    return
  }
  if (!Array.isArray(tr)) {
    problems.push(`${where}: expected the ${en.items.length} items of a ${en.type} block`)
    return
  }
  if (tr.length !== en.items.length) problems.push(`${where}: ${tr.length} items, English has ${en.items.length}`)
  tr.forEach((item, i) => checkText(problems, `${where}[${i}]`, item))
}

function checkOptional(problems: string[], where: string, english: unknown, tr: unknown) {
  if (english && !isText(tr)) problems.push(`${where}: missing`)
  if (!english && tr !== undefined) problems.push(`${where}: the English has none`)
}

/** Where an article's translation does not line up with the English; empty when it does. */
export function articleProblems(en: HelpArticle, tr: ArticleTranslation | undefined): string[] {
  const problems: string[] = []
  const at = `article ${en.id}`
  if (!tr || typeof tr !== 'object') return [`${at}: no translation`]
  checkText(problems, `${at}.title`, tr.title)
  checkText(problems, `${at}.summary`, tr.summary)
  if (!Array.isArray(tr.blocks)) return [...problems, `${at}.blocks: missing`]
  if (tr.blocks.length !== en.blocks.length) problems.push(`${at}: ${tr.blocks.length} blocks, English has ${en.blocks.length}`)
  else en.blocks.forEach((b, i) => checkBlock(problems, `${at}.blocks[${i}]`, b, tr.blocks[i]))
  checkOptional(problems, `${at}.action`, en.action, tr.action)
  if (tr.keywords !== undefined && !(Array.isArray(tr.keywords) && tr.keywords.every(isText))) {
    problems.push(`${at}.keywords: must be a list of words`)
  }
  return problems
}

function nodeProblems(where: string, en: TroubleshooterNode, tr: NodeTranslation | undefined): string[] {
  const problems: string[] = []
  if (!tr || typeof tr !== 'object') return [`${where}: no translation`]
  if (en.options) {
    const q = tr as Partial<QuestionTranslation>
    checkText(problems, `${where}.question`, q.question)
    checkOptional(problems, `${where}.hint`, en.hint, q.hint)
    if (q.hint) checkText(problems, `${where}.hint`, q.hint)
    if (!Array.isArray(q.options) || q.options.length !== en.options.length) {
      problems.push(`${where}.options: expected ${en.options.length} answers`)
    } else {
      q.options.forEach((o, i) => checkText(problems, `${where}.options[${i}]`, o))
    }
  } else if (en.outcome) {
    const o = tr as Partial<OutcomeTranslation>
    checkText(problems, `${where}.title`, o.title)
    if (!Array.isArray(o.body) || o.body.length !== en.outcome.body.length) {
      problems.push(`${where}.body: expected ${en.outcome.body.length} paragraphs`)
    } else {
      o.body.forEach((p, i) => checkText(problems, `${where}.body[${i}]`, p))
    }
    checkOptional(problems, `${where}.action`, en.outcome.action, o.action)
  }
  return problems
}

/** Where a guide's translation does not line up with the English; empty when it does. */
export function guideProblems(en: Troubleshooter, tr: GuideTranslation | undefined): string[] {
  const at = `guide ${en.id}`
  if (!tr || typeof tr !== 'object') return [`${at}: no translation`]
  const problems: string[] = []
  checkText(problems, `${at}.title`, tr.title)
  checkText(problems, `${at}.summary`, tr.summary)
  const nodes = tr.nodes && typeof tr.nodes === 'object' ? tr.nodes : {}
  for (const [id, node] of Object.entries(en.nodes)) {
    problems.push(...nodeProblems(`${at}/${id}`, node, Object.prototype.hasOwnProperty.call(nodes, id) ? nodes[id] : undefined))
  }
  for (const id of Object.keys(nodes)) {
    if (!Object.prototype.hasOwnProperty.call(en.nodes, id)) problems.push(`${at}/${id}: not a node of the English guide`)
  }
  return problems
}

/** Everything in a translation that does not line up with the English, including ids the English lacks. */
export function translationProblems(tr: HelpTranslation): string[] {
  const problems: string[] = []
  const own = <T>(rec: Record<string, T>, id: string) => (Object.prototype.hasOwnProperty.call(rec, id) ? rec[id] : undefined)
  for (const a of HELP_ARTICLES) problems.push(...articleProblems(a, own(tr.articles, a.id)))
  for (const g of TROUBLESHOOTERS) problems.push(...guideProblems(g, own(tr.guides, g.id)))
  const articleIds = new Set(HELP_ARTICLES.map((a) => a.id))
  const guideIds = new Set(TROUBLESHOOTERS.map((g) => g.id))
  for (const id of Object.keys(tr.articles)) if (!articleIds.has(id)) problems.push(`article ${id}: not an English article`)
  for (const id of Object.keys(tr.guides)) if (!guideIds.has(id)) problems.push(`guide ${id}: not an English guide`)
  return problems
}

// ─── Laying a translation over the English ──────────────────────────────────────

function withLabel<A extends HelpAction>(action: A, label: string | undefined): A {
  return label ? { ...action, label } : action
}

function localizeBlock(en: HelpBlock, tr: string | string[]): HelpBlock {
  if (en.type === 'p' || en.type === 'note') return { ...en, text: tr as string }
  return { ...en, items: tr as string[] }
}

export function localizeArticle(en: HelpArticle, tr: ArticleTranslation | undefined): LocalizedArticle {
  if (!tr || articleProblems(en, tr).length > 0) return { ...en, translated: false }
  return {
    ...en,
    title: tr.title,
    summary: tr.summary,
    blocks: en.blocks.map((b, i) => localizeBlock(b, tr.blocks[i])),
    action: en.action && withLabel(en.action, tr.action),
    keywords: tr.keywords ?? [],
    translated: true,
  }
}

function localizeNode(en: TroubleshooterNode, tr: NodeTranslation): TroubleshooterNode {
  if (en.options) {
    const q = tr as QuestionTranslation
    return {
      ...en,
      question: q.question,
      hint: en.hint ? q.hint : undefined,
      options: en.options.map((o, i) => ({ ...o, label: q.options[i] })),
    }
  }
  if (!en.outcome) return en
  const o = tr as OutcomeTranslation
  return {
    ...en,
    outcome: {
      ...en.outcome,
      title: o.title,
      body: o.body,
      action: en.outcome.action && withLabel(en.outcome.action, o.action),
    },
  }
}

export function localizeGuide(en: Troubleshooter, tr: GuideTranslation | undefined): LocalizedGuide {
  if (!tr || guideProblems(en, tr).length > 0) return { ...en, translated: false }
  return {
    ...en,
    title: tr.title,
    summary: tr.summary,
    nodes: Object.fromEntries(Object.entries(en.nodes).map(([id, node]) => [id, localizeNode(node, tr.nodes[id])])),
    translated: true,
  }
}

/**
 * The whole library in `lang`: the translation where it lines up with the
 * English, the English elsewhere. Without a translation (English itself, or a
 * language that could not be loaded) every article is the English one, marked
 * as translated only when `lang` is English.
 */
export function buildHelpContent(lang: Language, tr?: HelpTranslation): HelpContent {
  const own = <T>(rec: Record<string, T> | undefined, id: string) =>
    (rec && Object.prototype.hasOwnProperty.call(rec, id) ? rec[id] : undefined)
  const english = lang === 'en'
  const articles = HELP_ARTICLES.map((a) => (english
    ? { ...a, translated: true }
    : localizeArticle(a, own(tr?.articles, a.id))))
  const guides = TROUBLESHOOTERS.map((g) => (english
    ? { ...g, translated: true }
    : localizeGuide(g, own(tr?.guides, g.id))))
  const byId = new Map(articles.map((a) => [a.id, a]))
  const guideById = new Map(guides.map((g) => [g.id, g]))
  return {
    lang,
    articles,
    guides,
    complete: articles.every((a) => a.translated) && guides.every((g) => g.translated),
    getArticle: (id) => (id ? byId.get(id) : undefined),
    articlesForTopic: (topic) => articles.filter((a) => a.topic === topic),
    popularArticles: () => articles.filter((a) => a.popular),
    getGuide: (id) => (id ? guideById.get(id) : undefined),
  }
}

// ─── Loading a language ─────────────────────────────────────────────────────────

type Translated = Exclude<Language, 'en'>

// One import per language, each a literal path, so the bundler gives every
// language its own file and loads it only when asked.
const LOADERS: Record<Translated, () => Promise<{ default: HelpTranslation }>> = {
  fr: () => import('./i18n/fr'),
  es: () => import('./i18n/es'),
  de: () => import('./i18n/de'),
  it: () => import('./i18n/it'),
  pt: () => import('./i18n/pt'),
  tr: () => import('./i18n/tr'),
  ru: () => import('./i18n/ru'),
}

/** The translation of one language, fetched on first use. Rejects when the file cannot be loaded. */
export async function loadHelpTranslation(lang: Translated): Promise<HelpTranslation> {
  return (await LOADERS[lang]()).default
}

/** The library in `lang`. Rejects when the language's file cannot be loaded. */
export async function loadHelpContent(lang: Language): Promise<HelpContent> {
  if (lang === 'en') return buildHelpContent('en')
  return buildHelpContent(lang, await loadHelpTranslation(lang))
}
