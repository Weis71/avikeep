import type { HelpTopic, HelpTopicId } from './types'

// Display order of the Help Center topics. Titles and descriptions are
// translated (sc.topic.<id> / sc.topic.<id>.desc); icons are chosen in the UI
// layer so this file stays plain data the tests can import without React.
export const HELP_TOPICS: HelpTopic[] = [
  { id: 'getting-started', order: 1 },
  { id: 'account', order: 2 },
  { id: 'security', order: 3 },
  { id: 'files', order: 4 },
  { id: 'sharing', order: 5 },
  { id: 'storage', order: 6 },
  { id: 'vault', order: 7 },
  { id: 'workspace', order: 8 },
  { id: 'backup', order: 9 },
  { id: 'ai', order: 10 },
  { id: 'administration', order: 11 },
  { id: 'settings', order: 12 },
  { id: 'troubleshooting', order: 13 },
]

export const HELP_TOPIC_IDS: HelpTopicId[] = HELP_TOPICS.map((t) => t.id)

export function isHelpTopicId(value: string | undefined): value is HelpTopicId {
  return !!value && (HELP_TOPIC_IDS as string[]).includes(value)
}
