import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  DEFAULT_LANGUAGE, english, isSupportedLanguage, loadDictionary, type Dictionary, type Language, type TranslationKey,
} from '../i18n'
import { textOf, type TranslationParams } from '../i18n/text'

// The language of the interface: which one, its texts, and t(). The choice is
// kept in this browser. main.tsx loads the first one before anything is drawn,
// so the page never appears in English first.

const LS_KEY = 'avikeep-language'

export type { TranslationParams }

interface LanguageContextValue {
  currentLanguage: Language
  /** Loads the language's texts and changes to it. False when they could not
   *  be loaded: everything stays as it was. */
  setLanguage: (language: Language) => Promise<boolean>
  /** The text of a key, with {{places}} filled from params:
   *  t('files.selectedCount', { n: 3 }). A key that does not exist does not
   *  compile. */
  t: (key: TranslationKey, params?: TranslationParams) => string
}

const LanguageContext = createContext<LanguageContextValue | undefined>(undefined)

/** `?lang=xx` on a link that opens the app in a given language, for example
 *  from a website. */
function languageFromUrl(): Language | null {
  try {
    const raw = new URLSearchParams(window.location.search).get('lang')
    return isSupportedLanguage(raw) ? raw : null
  } catch {
    return null
  }
}

// ?lang= is there only when somebody has just picked a language on the way in,
// so it comes before the kept choice, and that before the browser's language.
function firstLanguage(): Language {
  const fromUrl = languageFromUrl()
  if (fromUrl) return fromUrl
  try {
    const kept = localStorage.getItem(LS_KEY)
    if (isSupportedLanguage(kept)) return kept
  } catch { /* no storage in this browser */ }
  const browser = navigator.language?.slice(0, 2).toLowerCase()
  return isSupportedLanguage(browser) ? browser : DEFAULT_LANGUAGE
}

export interface LoadedLanguage { language: Language; dictionary: Dictionary }

/** Loads the language to begin with; English when its file cannot be loaded. */
export async function startLanguage(): Promise<LoadedLanguage> {
  const language = firstLanguage()
  try {
    return { language, dictionary: await loadDictionary(language) }
  } catch (err) {
    console.warn('[language] could not be loaded, staying with English', err)
    return { language: DEFAULT_LANGUAGE, dictionary: english }
  }
}

export function LanguageProvider({ start, children }: { start: LoadedLanguage; children: ReactNode }) {
  const [{ language, dictionary }, setCurrent] = useState(start)

  // Left in the address, ?lang= would undo a later choice on every reload, and
  // travel along in copied links.
  useEffect(() => {
    if (!languageFromUrl()) return
    const url = new URL(window.location.href)
    url.searchParams.delete('lang')
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
  }, [])

  useEffect(() => {
    document.documentElement.lang = language
    try { localStorage.setItem(LS_KEY, language) } catch { /* no storage in this browser */ }
  }, [language])

  // The last choice wins, whichever file arrives first.
  const wanted = useRef(language)
  const setLanguage = useCallback(async (next: Language): Promise<boolean> => {
    wanted.current = next
    try {
      const loaded = await loadDictionary(next)
      if (wanted.current === next) setCurrent({ language: next, dictionary: loaded })
      return true
    } catch (err) {
      console.warn('[language] could not be loaded', err)
      return false
    }
  }, [])

  const t = useCallback((key: TranslationKey, params?: TranslationParams) => textOf(dictionary, key, params), [dictionary])

  const value = useMemo<LanguageContextValue>(() => ({ currentLanguage: language, setLanguage, t }), [language, setLanguage, t])
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
}

export function useLanguage() {
  const ctx = useContext(LanguageContext)
  if (!ctx) throw new Error('useLanguage must be used within a LanguageProvider')
  return ctx
}
