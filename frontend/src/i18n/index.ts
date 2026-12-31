// ─── The app's languages ─────────────────────────────────────────────────────
//
// One folder per language, one file per part of the app. English decides which
// texts exist: every other language is typed as a complete copy of it, so a
// missing or an extra text stops the build. How to translate, and which words
// to use: README.md in this folder.
//
// English comes with the app. Any other language is one file, loaded when
// somebody uses it, so nobody downloads the seven they don't read.
import en from './en'

export type Language = 'en' | 'fr' | 'es' | 'de' | 'it' | 'pt' | 'tr' | 'ru'

/** Every text the app knows. t() accepts nothing else. */
export type TranslationKey = keyof typeof en
export type Dictionary = Record<TranslationKey, string>

export interface LanguageMeta {
  code: Language
  /** Its name in English. */
  name: string
  /** Its own name, shown in the pickers. */
  nativeName: string
  flag: string
}

// All of them are written from left to right; the app has no other layout.
export const SUPPORTED_LANGUAGES: LanguageMeta[] = [
  { code: 'en', name: 'English',    nativeName: 'English',   flag: '🇬🇧' },
  { code: 'fr', name: 'French',     nativeName: 'Français',  flag: '🇫🇷' },
  { code: 'es', name: 'Spanish',    nativeName: 'Español',   flag: '🇪🇸' },
  { code: 'de', name: 'German',     nativeName: 'Deutsch',   flag: '🇩🇪' },
  { code: 'it', name: 'Italian',    nativeName: 'Italiano',  flag: '🇮🇹' },
  { code: 'pt', name: 'Portuguese', nativeName: 'Português', flag: '🇵🇹' },
  { code: 'tr', name: 'Turkish',    nativeName: 'Türkçe',    flag: '🇹🇷' },
  { code: 'ru', name: 'Russian',    nativeName: 'Русский',   flag: '🇷🇺' },
]

export const DEFAULT_LANGUAGE: Language = 'en'
export const english: Dictionary = en

export function isSupportedLanguage(value: unknown): value is Language {
  return typeof value === 'string' && SUPPORTED_LANGUAGES.some((l) => l.code === value)
}

const files: Record<Exclude<Language, 'en'>, () => Promise<{ default: Dictionary }>> = {
  fr: () => import('./fr'),
  es: () => import('./es'),
  de: () => import('./de'),
  it: () => import('./it'),
  pt: () => import('./pt'),
  tr: () => import('./tr'),
  ru: () => import('./ru'),
}

/** The texts of a language. Rejects when its file cannot be loaded. */
export async function loadDictionary(language: Language): Promise<Dictionary> {
  return language === 'en' ? english : (await files[language]()).default
}
