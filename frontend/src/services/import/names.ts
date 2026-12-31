// Names as the server stores them (CleanItemName and freeName in
// backend/internal/db/items.go). It refuses a name it does not like; an import
// changes it instead, because a file should not stay behind for its name.

/** The longest name, in characters. */
export const NAME_MOST = 255
/** A longer "ending" is part of the name. */
const ENDING_MOST = 16

// What no stored name may hold: control characters, line separators, and
// characters that turn the direction of the text ("gpj.exe").
// eslint-disable-next-line no-control-regex
const FORBIDDEN = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/gu

const clean = (raw: string) => raw
  .replace(/\p{Surrogate}/gu, '\ufffd') // half a character
  .normalize('NFC').replace(FORBIDDEN, '').replace(/[/\\]/g, '-').trim()

const isName = (name: string) => name !== '' && name !== '.' && name !== '..'

function splitEnding(name: string): { stem: string; ending: string } {
  const dot = name.lastIndexOf('.')
  if (dot <= 0 || [...name.slice(dot)].length > ENDING_MOST) return { stem: name, ending: '' }
  return { stem: name.slice(0, dot), ending: name.slice(dot) }
}

/** As much of `stem` as there is room for, with the rest whole. */
function fit(stem: string, rest: string): string {
  const letters = [...stem]
  return letters.slice(0, NAME_MOST - [...rest].length).join('') + rest
}

/** What a file will be called. */
export function fileName(raw: string): string {
  const name = clean(raw)
  if (!isName(name)) return 'file'
  const { stem, ending } = splitEnding(name)
  return fit(stem, ending)
}

/** What a folder will be called. */
export function folderName(raw: string): string {
  const name = clean(raw)
  return isName(name) ? fit(name, '').trim() : 'folder'
}

/** The names in one folder. The server tells them apart without regard to
 *  capital letters. */
export class NameSet {
  private readonly taken = new Set<string>()

  /** Takes the name, or "Plan (2).pdf" when it is taken. */
  claim(name: string, kind: 'file' | 'folder'): string {
    const { stem, ending } = kind === 'file' ? splitEnding(name) : { stem: name, ending: '' }
    let free = name
    for (let n = 2; this.taken.has(free.toLowerCase()); n++) free = fit(stem, ` (${n})${ending}`)
    this.taken.add(free.toLowerCase())
    return free
  }
}

/** The parts of a path in a ZIP file, which may come with either slash. null: it
 *  tries to leave its folder, and what it means is not for us to guess. */
export function splitPath(path: string): string[] | null {
  const parts = path.split(/[/\\]/).filter((p) => p !== '' && p !== '.')
  return parts.includes('..') ? null : parts
}
