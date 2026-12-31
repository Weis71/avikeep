import { useLanguage } from '../../context/LanguageContext'
import { buildHelpContent, loadHelpContent, type HelpContent, type LocalizedArticle } from '../../data/help/locale'
import { isChunkLoadError, reloadForUpdate } from '../../utils/staleBuild'
import { createHelpSearch, type HelpSearcher } from '../../utils/support/search'
import type { Language } from '../../i18n'

// ─── The help library in the reader's language ──────────────────────────────────
// A language's articles are loaded once per tab, the first time a page needs
// them. Until then the page suspends: the nearest <Suspense> (around the
// Help Center's pages, and around each Settings section) shows its loading
// state, so nobody sees English flash before their own language.
//
// If the language cannot be loaded, the tab reads the English articles with
// the English notice instead of an error. A tab that outlived an update asks
// for a file the new version replaced; it reloads once, like every other part
// of the app (utils/staleBuild.ts).

const ready = new Map<Language, HelpContent>()
const pending = new Map<Language, Promise<void>>()

function load(lang: Language): Promise<void> {
  let p = pending.get(lang)
  if (!p) {
    p = loadHelpContent(lang).then(
      (content) => { ready.set(lang, content) },
      (err: unknown) => {
        if (isChunkLoadError(err) && reloadForUpdate()) return new Promise<void>(() => {})
        ready.set(lang, buildHelpContent(lang))
      },
    )
    pending.set(lang, p)
  }
  return p
}

/** Starts loading a language's articles ahead of the page that shows them. */
export function prefetchHelp(lang: Language): void {
  if (lang !== 'en' && !ready.has(lang)) void load(lang)
}

/** Every article and guide in the reader's language. Suspends until it is loaded. */
export function useHelp(): HelpContent {
  const { currentLanguage } = useLanguage()
  // English is bundled with the pages: never a wait.
  if (currentLanguage === 'en' && !ready.has('en')) ready.set('en', buildHelpContent('en'))
  const content = ready.get(currentLanguage)
  if (content) return content
  throw load(currentLanguage)
}

const searchers = new WeakMap<HelpContent, HelpSearcher<LocalizedArticle>>()

/** Search over the articles in the reader's language. Suspends like useHelp. */
export function useHelpSearch(): HelpSearcher<LocalizedArticle> {
  const help = useHelp()
  let searcher = searchers.get(help)
  if (!searcher) {
    searcher = createHelpSearch(help.articles, help.lang)
    searchers.set(help, searcher)
  }
  return searcher
}
