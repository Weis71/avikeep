// passwordStrength.ts — how hard a password is to guess.
//
// Counting kinds of characters calls "Summer2026!!" strong and a long
// passphrase weak. Somebody who guesses tries words, names, years and rows of
// keys first, so this looks for the cheapest way to put the password together
// from those, and counts what is left letter by letter. It errs on the low
// side: a random password is rated somewhat weaker than it is.
import { WORDS } from './passwordGen'

export interface StrengthResult {
  /** log2 of the guesses it takes. */
  bits: number
  /** 0 = very weak … 4 = excellent. 2 is what an account's password needs. */
  score: 0 | 1 | 2 | 3 | 4
}

/** What an account's password needs (passwordPolicy.ts). It protects a copy of
 *  the account key, which a thief of the database can try passwords on for as
 *  long as they like: two rounds of 600,000 hashes each time. */
export const BITS_LEAST = 45

const COMMON = [
  'password', 'passwort', 'motdepasse', 'contrasena', 'senha', 'sifre', 'parola', 'пароль', 'kennwort', 'qwerty', 'azerty', 'qwertz',
  'letmein', 'welcome', 'willkommen', 'bienvenue', 'admin', 'administrator', 'login', 'iloveyou', 'monkey', 'dragon', 'sunshine',
  'princess', 'football', 'baseball', 'soccer', 'master', 'shadow', 'superman', 'batman', 'trustno', 'starwars', 'hello', 'hallo',
  'bonjour', 'soleil', 'secret', 'geheim', 'changeme', 'default', 'test', 'user', 'love', 'pass', 'avikeep', 'cloud', 'vault', 'company',
  'january', 'february', 'march', 'april', 'june', 'july', 'august', 'september', 'october', 'november', 'december',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'spring', 'summer', 'autumn', 'winter', 'sommer',
]
const KEY_ROWS = ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm', 'azertyuiop', 'qsdfghjklm', 'wxcvbn', 'qwertzuiop', 'yxcvbnm', 'йцукенгшщзхъ', 'фывапролджэ', 'ячсмитьбю']

const LETTER = 4.7
const DIGIT = 3.3
const SYMBOL = 5
/** A letter that follows another in something that can be pronounced. */
const NEXT_LETTER = 2.3
const WORD_BITS = Math.log2(new Set([...WORDS, ...COMMON]).size)
/** Somebody's own name or address is among the first things tried. */
const PERSONAL_BITS = 2

const LEET: Record<string, string> = { 0: 'o', 1: 'l', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i' }
const DICTIONARY = new Set([...WORDS, ...COMMON])
const LONGEST_WORD = Math.max(...[...DICTIONARY].map((w) => w.length))
/** Past this many characters the answer is known. */
const LOOK_AT = 64

const isLetter = (c: string) => /\p{L}/u.test(c)
const isVowel = (c: string) => /[aeiouyаеёиоуыэюяıøæœ]/.test(c)
const plain = (text: string) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC')

/** The bits upper case adds to a word: none, one for the usual places, or one
 *  for each letter that is different from the others. */
function caseBits(word: string): number {
  const upper = [...word].filter((c) => c !== c.toLowerCase()).length
  if (!upper) return 0
  const usual = upper === word.length || (upper === 1 && word[0] !== word[0].toLowerCase())
  return usual ? 1 : Math.min(upper, word.length - upper) + 1
}

/** Letters that could be a word in some language: vowels and consonants take
 *  turns, more or less. */
function pronounceable(word: string): boolean {
  let vowels = 0
  let consonants = 0
  let seen = false
  for (const c of word) {
    if (isVowel(c)) {
      vowels++
      consonants = 0
      seen = true
    } else {
      consonants++
      vowels = 0
    }
    if (vowels > 3 || consonants > 4) return false
  }
  return seen
}

/** What a stretch of the password costs as one thing; Infinity when it is
 *  nothing but its characters. */
function asOneThing(text: string, lower: string, personal: Set<string>): number {
  const n = text.length
  if (n < 2) return Infinity
  let best = Infinity
  const take = (bits: number) => { if (bits < best) best = bits }

  if ([...text].every((c) => c === text[0])) take(one(text[0]) + Math.log2(n))
  if (n < 3) return best

  const step = text.charCodeAt(1) - text.charCodeAt(0)
  if (Math.abs(step) === 1 && [...text].every((c, i) => i === 0 || c.charCodeAt(0) - text.charCodeAt(i - 1) === step)) take(LETTER + Math.log2(n))
  if (KEY_ROWS.some((row) => row.includes(lower) || [...row].reverse().join('').includes(lower))) take(LETTER + Math.log2(n) + caseBits(text))
  if (/^(19|20)\d\d$/.test(text)) take(6.6)
  if (/^(0[1-9]|[12]\d|3[01])(0[1-9]|1[0-2])$/.test(text)) take(8.5)

  if (n <= LONGEST_WORD) {
    const spelled = [...lower].map((c) => LEET[c] ?? c).join('')
    const changed = spelled !== lower ? 1 : 0
    for (const word of [spelled, spelled.replaceAll('l', 'i')]) {
      if (DICTIONARY.has(word)) take(WORD_BITS + changed + caseBits(text))
    }
  }
  if (personal.has(lower)) take(PERSONAL_BITS + caseBits(text))
  if (n >= 4 && [...lower].every(isLetter) && pronounceable(lower)) take(LETTER + (n - 1) * NEXT_LETTER + caseBits(text))

  // The same thing again: "abcabc".
  for (let size = 2; size * 2 <= n; size++) {
    if (n % size === 0 && text === text.slice(0, size).repeat(n / size)) {
      take(guesses(text.slice(0, size), personal) + Math.log2(n / size))
      break
    }
  }
  return best
}

/** One character. */
function one(c: string): number {
  if (/\d/.test(c)) return DIGIT
  return isLetter(c) ? LETTER : SYMBOL
}

function guesses(text: string, personal: Set<string>): number {
  const lower = plain(text)
  // Taking a letter apart can change how many there are: then only as typed.
  const same = lower.length === text.length ? lower : text.toLowerCase()
  const cheapest = [0]
  for (let end = 1; end <= text.length; end++) {
    const c = text[end - 1]
    const before = text[end - 2]
    let bits = one(c)
    // The second hyphen between words says little.
    if (bits === SYMBOL && text.slice(0, end - 1).includes(c)) bits = 1.5
    // Going from letters to digits or signs is a choice too, and so is a
    // capital letter in the middle.
    if (before !== undefined && one(before) !== one(c)) bits += 1
    if (before !== undefined && c !== c.toLowerCase() && before === before.toLowerCase()) bits += 1
    let least = cheapest[end - 1] + bits
    for (let start = Math.max(0, end - 32); start < end - 1; start++) {
      const whole = asOneThing(text.slice(start, end), same.slice(start, end), personal)
      if (cheapest[start] + whole < least) least = cheapest[start] + whole
    }
    cheapest.push(least)
  }
  return cheapest[text.length]
}

/** The parts of a name or an address somebody would try. */
function partsOf(about: readonly string[]): Set<string> {
  return new Set(about.flatMap((text) => plain(text).split(/[^\p{L}\p{N}]+/u)).filter((part) => part.length >= 3))
}

/** @param about the person's name and address, which are no secret */
export function estimateStrength(password: string, about: readonly string[] = []): StrengthResult {
  if (!password) return { bits: 0, score: 0 }
  const bits = Math.round(guesses(password.slice(0, LOOK_AT), partsOf(about)))
  return { bits, score: bits < 28 ? 0 : bits < BITS_LEAST ? 1 : bits < 60 ? 2 : bits < 80 ? 3 : 4 }
}
