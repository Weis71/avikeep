import { english, type Dictionary, type TranslationKey } from '.'

/** Values for the places marked {{name}} in a text. */
export type TranslationParams = Record<string, string | number>

// A place nobody gave a value for stays visible instead of turning blank.
function fill(text: string, params: TranslationParams): string {
  return text.replace(/\{\{(\w+)\}\}/g, (place, name: string) =>
    Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : place)
}

/** The text of a key in a language, in English if it is missing there. */
export function textOf(dictionary: Dictionary, key: TranslationKey, params?: TranslationParams): string {
  const text = dictionary[key] ?? english[key] ?? key
  return params ? fill(text, params) : text
}
