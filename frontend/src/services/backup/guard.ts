// services/backup/guard.ts — the ransomware guard.
//
// Ransomware encrypts files where they are, often renames them and leaves a
// ransom note. A backup that dutifully uploads all of that as "the latest
// version", and then lets retention age the good versions out, is how people
// lose everything even though they had backups.
//
// So before a run is saved, the guard looks at what the run is about to record
// and stops it when it looks like an attack:
//
//   encrypted   files whose content is now random-looking although their type
//               says otherwise (a .docx that is no longer a ZIP, a .txt that is
//               no longer text, a photo whose JPEG header is gone), or files
//               that were a recognisable format in the previous backup and are
//               not any more
//   note        a new file named like a ransom note (HOW_TO_DECRYPT.txt …)
//   extension   many new files ending in a known ransomware extension
//   deleted     a large share of the folder disappeared at once
//   changed     (strict only) most of the folder was rewritten at once
//
// The checks run in the browser, on the plaintext the run reads anyway; with
// end-to-end encryption no server could do this. When the guard stops a run,
// nothing is saved until the person decides, and the previous snapshot is
// pinned so retention cannot remove it.

import type { GuardFinding, GuardLevel, GuardReport } from './types'

export type ContentClass =
  | 'pdf' | 'zip' | 'png' | 'jpeg' | 'gif' | 'webp' | 'riff' | 'ole' | 'gzip' | '7z' | 'rar' | 'bz2' | 'xz'
  | 'mp3' | 'mp4' | 'flac' | 'ogg' | 'bmp' | 'tiff' | 'rtf' | 'sqlite' | 'psd' | 'mkv' | 'exe' | 'ico'
  | 'text' | 'binary' | 'random' | 'empty'

const HEAD = 64 * 1024

function startsWith(b: Uint8Array, sig: number[], at = 0): boolean {
  if (b.length < at + sig.length) return false
  for (let i = 0; i < sig.length; i++) if (b[at + i] !== sig[i]) return false
  return true
}

const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0))

const MAGIC: [ContentClass, (b: Uint8Array) => boolean][] = [
  ['pdf', (b) => startsWith(b, ascii('%PDF'))],
  ['zip', (b) => startsWith(b, [0x50, 0x4b, 0x03, 0x04]) || startsWith(b, [0x50, 0x4b, 0x05, 0x06]) || startsWith(b, [0x50, 0x4b, 0x07, 0x08])],
  ['png', (b) => startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
  ['jpeg', (b) => startsWith(b, [0xff, 0xd8, 0xff])],
  ['gif', (b) => startsWith(b, ascii('GIF8'))],
  ['webp', (b) => startsWith(b, ascii('RIFF')) && startsWith(b, ascii('WEBP'), 8)],
  ['riff', (b) => startsWith(b, ascii('RIFF'))],
  ['ole', (b) => startsWith(b, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])],
  ['gzip', (b) => startsWith(b, [0x1f, 0x8b, 0x08])],
  ['7z', (b) => startsWith(b, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])],
  ['rar', (b) => startsWith(b, ascii('Rar!\x1a\x07'))],
  ['bz2', (b) => startsWith(b, ascii('BZh'))],
  ['xz', (b) => startsWith(b, [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00])],
  // ISO media files start with a box whose type sits at offset 4; "ftyp" in
  // almost all of them, the other three in some QuickTime files.
  ['mp4', (b) => ['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip'].some((box) => startsWith(b, ascii(box), 4))],
  // MP3: an ID3 tag, or straight away a valid MPEG audio frame header.
  ['mp3', (b) => startsWith(b, ascii('ID3')) || isMpegFrame(b)],
  ['flac', (b) => startsWith(b, ascii('fLaC'))],
  ['ogg', (b) => startsWith(b, ascii('OggS'))],
  ['tiff', (b) => startsWith(b, [0x49, 0x49, 0x2a, 0x00]) || startsWith(b, [0x4d, 0x4d, 0x00, 0x2a])],
  ['rtf', (b) => startsWith(b, ascii('{\\rtf'))],
  ['sqlite', (b) => startsWith(b, ascii('SQLite format 3\0'))],
  ['psd', (b) => startsWith(b, ascii('8BPS'))],
  ['mkv', (b) => startsWith(b, [0x1a, 0x45, 0xdf, 0xa3])],
  ['exe', (b) => startsWith(b, ascii('MZ'))],
  ['bmp', (b) => startsWith(b, ascii('BM')) && b.length >= 26 && b[14] >= 12 && b[14] <= 124 && b[15] === 0],
  ['ico', (b) => startsWith(b, [0, 0, 1, 0]) && b.length >= 6 && b[4] > 0],
]

/**
 * An MPEG audio frame header: 11 sync bits, then a version, layer, bitrate and
 * sample rate that are not the reserved/invalid values. Random bytes pass this
 * about once in 5,500 tries rather than once in 2,048 for the sync bits alone.
 */
function isMpegFrame(b: Uint8Array): boolean {
  if (b.length < 4 || b[0] !== 0xff || (b[1] & 0xe0) !== 0xe0) return false
  const version = (b[1] >> 3) & 3
  const layer = (b[1] >> 1) & 3
  const bitrate = b[2] >> 4
  const rate = (b[2] >> 2) & 3
  return version !== 1 && layer !== 0 && bitrate !== 0 && bitrate !== 15 && rate !== 3
}

/** Shannon entropy of the bytes, in bits per byte (0 … 8). */
export function entropy(b: Uint8Array): number {
  if (b.length === 0) return 0
  const counts = new Uint32Array(256)
  for (let i = 0; i < b.length; i++) counts[b[i]]++
  let h = 0
  for (let i = 0; i < 256; i++) {
    if (!counts[i]) continue
    const p = counts[i] / b.length
    h -= p * Math.log2(p)
  }
  return h
}

function looksLikeText(b: Uint8Array): boolean {
  if (startsWith(b, [0xff, 0xfe]) || startsWith(b, [0xfe, 0xff])) return true // UTF-16 with a BOM
  let bad = 0
  let i = 0
  while (i < b.length) {
    const c = b[i]
    if (c === 0) return false
    if (c < 0x20) {
      if (c !== 9 && c !== 10 && c !== 13 && c !== 12) bad++
      i++
      continue
    }
    if (c < 0x80) { i++; continue }
    // A UTF-8 sequence: the lead byte says how many continuation bytes follow.
    const extra = c >= 0xf0 && c <= 0xf4 ? 3 : c >= 0xe0 ? 2 : c >= 0xc2 && c <= 0xdf ? 1 : -1
    if (extra < 0) { bad++; i++; continue }
    let ok = true
    for (let k = 1; k <= extra; k++) {
      if (i + k >= b.length) break // cut off at the end of the sample: not evidence either way
      if ((b[i + k] & 0xc0) !== 0x80) { ok = false; break }
    }
    if (!ok) bad++
    i += ok ? extra + 1 : 1
  }
  return bad <= b.length * 0.01
}

/**
 * What the start of a file looks like. "random" means no known format and
 * statistically indistinguishable from encrypted data.
 */
export function sniff(head: Uint8Array, size: number): ContentClass {
  if (size === 0) return 'empty'
  const b = head.length > HEAD ? head.subarray(0, HEAD) : head
  for (const [cls, test] of MAGIC) if (test(b)) return cls
  if (looksLikeText(b)) return 'text'
  // Uniformly random bytes measure a little under 8 bits because the sample is
  // finite (the Miller–Madow bias, about 184/n bits for bytes); allow for it.
  if (b.length >= 256 && entropy(b) >= 8 - 184 / b.length - 0.25) return 'random'
  return 'binary'
}

const EXPECT: Record<string, ContentClass[]> = {}
function expect(exts: string, classes: ContentClass[]) {
  for (const e of exts.split(' ')) EXPECT[e] = classes
}
expect('pdf', ['pdf'])
expect('docx xlsx pptx docm xlsm ppsx odt ods odp odg zip epub jar apk vsdx xps oxps kmz', ['zip'])
expect('doc xls ppt msg pub vsd', ['ole', 'rtf', 'text'])
expect('png', ['png'])
expect('jpg jpeg jfif', ['jpeg'])
expect('gif', ['gif'])
expect('webp', ['webp'])
expect('bmp', ['bmp'])
expect('tif tiff', ['tiff'])
expect('psd', ['psd'])
expect('heic heif avif mp4 m4a m4v mov 3gp', ['mp4'])
expect('mp3', ['mp3'])
expect('wav avi', ['riff'])
expect('flac', ['flac'])
expect('ogg oga opus', ['ogg'])
expect('mkv webm', ['mkv'])
expect('gz tgz', ['gzip'])
expect('7z', ['7z'])
expect('rar', ['rar'])
expect('bz2', ['bz2'])
expect('xz', ['xz'])
expect('rtf', ['rtf'])
expect('sqlite sqlite3', ['sqlite'])
expect('exe dll', ['exe'])
expect(
  'txt md markdown csv tsv json xml html htm css js mjs ts tsx jsx py java c h cpp hpp cs go rs rb php sh ps1 bat ' +
  'yml yaml toml ini cfg conf log sql svg tex srt vtt ics vcf eml',
  ['text'],
)

function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

const RECOGNISABLE = (c: string | undefined) => !!c && c !== 'random' && c !== 'binary' && c !== 'empty'

/** True when a file's content looks encrypted although it should not. */
export function looksEncrypted(path: string, now: ContentClass, before?: string): boolean {
  if (now !== 'random') return false
  const expected = EXPECT[extensionOf(path)]
  if (expected && !expected.includes('random')) return true
  return RECOGNISABLE(before)
}

const RANSOM_EXTENSIONS = new Set([
  'locky', 'zepto', 'odin', 'thor', 'aesir', 'osiris', 'cerber', 'cerber2', 'cerber3', 'crypt', 'crypted', 'cryptolocker',
  'crypz', 'cryp1', 'wncry', 'wnry', 'wcry', 'wncryt', 'ryk', 'ryuk', 'conti', 'lockbit', 'phobos', 'eking', 'dharma',
  'cesar', 'akira', 'hive', 'sodinokibi', 'revil', 'maze', 'clop', 'babyk', 'avaddon', 'darkside', 'basta', 'royal',
  'rhysida', 'deadbolt', 'qlocker', 'encrypted', 'xtbl', 'vvv', 'ccc', 'zzz', 'micro', 'ttt', 'ecc', 'exx', 'ezz', 'ha3',
  'toxcrypt', 'djvu', 'rumba', 'kraken', 'locked', 'enc1', 'pays', 'bip', 'combo', 'arena', 'wallet',
])

const NOTE_EXTENSIONS = new Set(['txt', 'html', 'htm', 'hta', 'rtf', 'url', 'png', 'bmp', 'jpg', 'inf'])

export function isRansomNote(path: string): boolean {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase()
  const ext = extensionOf(name)
  if (!NOTE_EXTENSIONS.has(ext)) return false
  const stem = name.slice(0, name.length - ext.length - 1)
  if (stem === '_readme' || stem === 'readme_restore' || stem === '!!!read_me!!!') return true
  if (/decrypt|ransom/.test(stem)) return true
  return /(restore|recover|unlock|return)[^a-z]*(my|your|all)?[^a-z]*(files|data|documents)/.test(stem)
    || /(how|help)[^a-z]*(to)?[^a-z]*(restore|recover|unlock|get[^a-z]*back)/.test(stem)
}

export function hasRansomExtension(path: string): boolean {
  return RANSOM_EXTENSIONS.has(extensionOf(path))
}

export interface GuardInput {
  previousFiles: number
  added: string[]
  changed: string[]
  removed: string[]
  /** Paths whose new content looks encrypted (see looksEncrypted). */
  encrypted: string[]
}

const EXAMPLES = 5

interface Thresholds {
  encryptedMin: number
  encryptedShare: number
  encryptedAlways: number
  notesNeedChanges: number
  extensionMin: number
  deletedMinPrevious: number
  deletedShare: number
  changedMinPrevious: number | null
  changedShare: number
}

const LEVELS: Record<Exclude<GuardLevel, 'off'>, Thresholds> = {
  standard: {
    encryptedMin: 10, encryptedShare: 0.25, encryptedAlways: 50,
    notesNeedChanges: 10, extensionMin: 10,
    deletedMinPrevious: 20, deletedShare: 0.5,
    changedMinPrevious: null, changedShare: 1,
  },
  strict: {
    encryptedMin: 3, encryptedShare: 0.1, encryptedAlways: 20,
    notesNeedChanges: 0, extensionMin: 3,
    deletedMinPrevious: 10, deletedShare: 0.3,
    changedMinPrevious: 50, changedShare: 0.5,
  },
}

export function evaluateGuard(input: GuardInput, level: GuardLevel): GuardReport {
  const base = {
    level,
    previousFiles: input.previousFiles,
    added: input.added.length,
    changed: input.changed.length,
    removed: input.removed.length,
  }
  if (level === 'off') return { ...base, tripped: false, findings: [] }
  const t = LEVELS[level]
  const findings: GuardFinding[] = []
  const touched = input.added.length + input.changed.length

  const enc = input.encrypted
  if (enc.length >= t.encryptedAlways || (enc.length >= t.encryptedMin && enc.length >= t.encryptedShare * Math.max(1, touched))) {
    findings.push({ kind: 'encrypted', count: enc.length, examples: enc.slice(0, EXAMPLES) })
  }
  const notes = input.added.filter(isRansomNote)
  if (notes.length > 0 && touched >= t.notesNeedChanges) {
    findings.push({ kind: 'note', count: notes.length, examples: notes.slice(0, EXAMPLES) })
  }
  const exts = input.added.filter(hasRansomExtension)
  if (exts.length >= t.extensionMin) {
    findings.push({ kind: 'extension', count: exts.length, examples: exts.slice(0, EXAMPLES) })
  }
  if (input.previousFiles >= t.deletedMinPrevious && input.removed.length >= t.deletedShare * input.previousFiles) {
    findings.push({ kind: 'deleted', count: input.removed.length, examples: input.removed.slice(0, EXAMPLES) })
  }
  if (t.changedMinPrevious !== null && input.previousFiles >= t.changedMinPrevious && input.changed.length >= t.changedShare * input.previousFiles) {
    findings.push({ kind: 'changed', count: input.changed.length, examples: input.changed.slice(0, EXAMPLES) })
  }
  return { ...base, tripped: findings.length > 0, findings }
}
