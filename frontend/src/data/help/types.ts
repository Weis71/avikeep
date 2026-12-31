// ─── Help Center content model ──────────────────────────────────────────────────
// The articles are plain data: no JSX, no HTML. The Help Center renders them,
// the search ranks them, and the unit tests check them (unique ids, links that
// resolve, actions that point somewhere real), so a broken link fails `npm test`
// instead of shipping.
//
// English is the source: these files decide which articles and guides exist and
// how they link. Each other language lays its text over them from
// i18n/<lang>.ts (see locale.ts), and the tests check that every language has
// every article and guide in the same shape, with the same numbers.
//
// Inline text supports exactly one markup: **bold**, used for the names of
// buttons and menus the reader has to find. Nothing else is interpreted, so no
// article can inject markup into the page.

export type HelpTopicId =
  | 'getting-started'
  | 'account'
  | 'security'
  | 'files'
  | 'sharing'
  | 'storage'
  | 'vault'
  | 'workspace'
  | 'backup'
  | 'ai'
  | 'administration'
  | 'settings'
  | 'troubleshooting'

/** Where an article's button takes the reader. */
export type HelpAction =
  | { kind: 'route'; label: string; to: string }
  | { kind: 'troubleshoot'; label: string; id: string }

export type HelpBlock =
  | { type: 'p'; text: string }
  | { type: 'steps'; items: string[] }
  | { type: 'list'; items: string[] }
  | { type: 'note'; tone: 'tip' | 'warning' | 'info'; text: string }

export interface HelpArticle {
  /** Stable, URL-safe id: ^[a-z0-9][a-z0-9-]{0,63}$ (it is part of the article's address). */
  id: string
  topic: HelpTopicId
  title: string
  /** One sentence shown in lists and search results. */
  summary: string
  blocks: HelpBlock[]
  action?: HelpAction
  /** Other article ids shown under "Related". */
  related?: string[]
  /** Extra words people search with that the text itself may not contain. */
  keywords?: string[]
  /** Shown in "Popular articles" on the Help Center's first page. */
  popular?: boolean
}

export interface HelpTopic {
  id: HelpTopicId
  /** Translation key prefix: sc.topic.<id> and sc.topic.<id>.desc */
  order: number
}

// ─── Guided troubleshooters ─────────────────────────────────────────────────────

export interface TroubleshooterOption {
  label: string
  next: string
}

export interface TroubleshooterOutcome {
  title: string
  body: string[]
  action?: HelpAction
  articles?: string[]
  /**
   * Set where the guide may not be able to solve it: the page then offers the
   * details for the server's administrator at once, instead of asking first
   * whether the suggestion helped.
   */
  escalate?: true
}

export interface TroubleshooterNode {
  id: string
  question?: string
  hint?: string
  options?: TroubleshooterOption[]
  outcome?: TroubleshooterOutcome
}

export interface Troubleshooter {
  id: string
  topic: HelpTopicId
  title: string
  summary: string
  start: string
  nodes: Record<string, TroubleshooterNode>
}
