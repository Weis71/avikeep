import { getTroubleshooter, HELP_ARTICLES } from './index'
import type { HelpAction, HelpArticle } from './types'

// What the assistant knows about AVIkeep: these articles, as the server carries
// them (backend/internal/ai/knowledge/kb.json, written by scripts/export-kb.mjs).

export interface KnowledgeEntry {
  id: string
  title: string
  /** What people ask with: the article's title and most of its search words. */
  keywords: string[]
  /** The whole article as plain text; steps are numbered. */
  text: string
  /** The page the article's button opens. */
  page?: string
}

/**
 * Search words that people also use when they ask the assistant for something
 * else ("write a poem", "translate this into French"). They find articles in
 * the Help Center; here they would put an article in front of a small model
 * that has nothing to do with the question. Phrases with such a word stay.
 */
const EVERYDAY = new Set((
  'activity add analytics begin bin code color colour conflict contact contracts contrast convert copy create customer data '
  + 'department details document documents down editor emergency emails excel external finance french full german guest health history '
  + 'investigation italian keys language link log member menu model name new open overview paste personnel photo photos picture '
  + 'policy portuguese powerpoint present presentation products reason remove role roles russian safe salary save schedule score secure '
  + 'settings slides slow spanish spreadsheet start statistics status team template training translate trust turkish type update verify version '
  + 'videos view visit warning week word write'
).split(' '))

function textOf(a: HelpArticle): string {
  const lines = [a.summary]
  for (const b of a.blocks) {
    if (b.type === 'p') lines.push(b.text)
    else if (b.type === 'note') lines.push(`${b.tone === 'warning' ? 'Important' : 'Note'}: ${b.text}`)
    else b.items.forEach((item, i) => lines.push(`${b.type === 'steps' ? `${i + 1}.` : '-'} ${item}`))
  }
  return lines.join('\n').replace(/\*\*/g, '')
}

function pageOf(action: HelpAction | undefined): string | undefined {
  if (!action) return undefined
  if (action.kind === 'route') return action.to
  return getTroubleshooter(action.id) && `/support/troubleshoot/${action.id}`
}

export function knowledge(): KnowledgeEntry[] {
  return HELP_ARTICLES.map((a) => {
    const page = pageOf(a.action)
    const words = (a.keywords ?? []).filter((k) => !EVERYDAY.has(k.toLowerCase()))
    return { id: a.id, title: a.title, keywords: [a.title, ...words], text: textOf(a), ...(page ? { page } : {}) }
  })
}
