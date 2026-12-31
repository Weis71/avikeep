import { basicsArticles } from './articles/basics'
import { securityArticles } from './articles/security'
import { filesArticles } from './articles/files'
import { productArticles } from './articles/products'
import { administrationArticles } from './articles/administration'
import { troubleshootingArticles } from './articles/troubleshooting'
import { HELP_TOPICS } from './topics'
import type { HelpArticle, HelpTopicId } from './types'

export * from './types'
export { HELP_TOPICS, HELP_TOPIC_IDS, isHelpTopicId } from './topics'
export { TROUBLESHOOTERS, getTroubleshooter } from './troubleshooters'

/** Every Help Center article, in topic order. */
export const HELP_ARTICLES: HelpArticle[] = [
  ...basicsArticles,
  ...securityArticles,
  ...filesArticles,
  ...productArticles,
  ...administrationArticles,
  ...troubleshootingArticles,
].sort((a, b) => topicOrder(a.topic) - topicOrder(b.topic))

function topicOrder(id: HelpTopicId): number {
  return HELP_TOPICS.find((t) => t.id === id)?.order ?? 99
}

const BY_ID = new Map(HELP_ARTICLES.map((a) => [a.id, a]))

export function getArticle(id: string | undefined): HelpArticle | undefined {
  return id ? BY_ID.get(id) : undefined
}

export function articlesForTopic(topic: HelpTopicId): HelpArticle[] {
  return HELP_ARTICLES.filter((a) => a.topic === topic)
}

export function popularArticles(): HelpArticle[] {
  return HELP_ARTICLES.filter((a) => a.popular)
}

/** The plain text of an article, for search. */
export function articleText(a: HelpArticle): string {
  const parts: string[] = [a.title, a.summary]
  for (const b of a.blocks) {
    if (b.type === 'p' || b.type === 'note') parts.push(b.text)
    else parts.push(...b.items)
  }
  return parts.join('\n').replace(/\*\*/g, '')
}
