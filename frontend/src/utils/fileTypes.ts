// What kind of file something is, from the type that is stored with it: which
// icon and words it gets, and whether this browser can show it.
import type { TranslationKey } from '../i18n'

export type FileCategory = 'images' | 'videos' | 'audio' | 'documents' | 'archives' | 'code' | 'other'

const OOXML = 'application/vnd.openxmlformats-officedocument.'
const ODF = 'application/vnd.oasis.opendocument.'

const WORD = new Set(['application/msword', 'application/rtf', `${OOXML}wordprocessingml.document`, `${ODF}text`])
const SHEET = new Set(['application/vnd.ms-excel', `${OOXML}spreadsheetml.sheet`, `${ODF}spreadsheet`, 'text/csv'])
const SLIDES = new Set(['application/vnd.ms-powerpoint', `${OOXML}presentationml.presentation`, `${ODF}presentation`])
const ARCHIVE = new Set(['application/zip', 'application/x-zip-compressed', 'application/x-rar-compressed', 'application/vnd.rar', 'application/x-7z-compressed', 'application/x-tar', 'application/gzip', 'application/x-bzip2'])
const CODE = new Set(['application/json', 'application/javascript', 'text/javascript', 'text/html', 'text/css', 'text/markdown', 'application/xml', 'text/xml'])

const DOCUMENT = new Set(['application/pdf', 'application/rtf', 'text/plain', 'text/csv', 'application/msword', 'application/vnd.ms-excel', 'application/vnd.ms-powerpoint'])

/** The server counts the storage by the same rules (fileCategory in
 *  backend/internal/db/insights.go), so both say the same thing. */
export function categoryOf(mime: string): FileCategory {
  const m = mime.toLowerCase()
  if (m.startsWith('image/')) return 'images'
  if (m.startsWith('video/')) return 'videos'
  if (m.startsWith('audio/')) return 'audio'
  if (DOCUMENT.has(m) || m.startsWith(OOXML) || m.startsWith(ODF)) return 'documents'
  if (ARCHIVE.has(m)) return 'archives'
  if (CODE.has(m) || m.startsWith('text/x-')) return 'code'
  return 'other'
}

/** CSS colours; the values live in index.css, per theme. */
export const CATEGORY_COLOR: Record<FileCategory, string> = {
  images: 'var(--viz-images)',
  videos: 'var(--viz-videos)',
  audio: 'var(--viz-audio)',
  documents: 'var(--viz-documents)',
  archives: 'var(--viz-archives)',
  code: 'var(--viz-code)',
  other: 'var(--viz-other)',
}

export function typeKey(mime: string | undefined): TranslationKey {
  const m = (mime ?? '').toLowerCase()
  if (m === 'application/pdf') return 'fileType.pdf'
  if (WORD.has(m)) return 'fileType.document'
  if (SHEET.has(m)) return 'fileType.sheet'
  if (SLIDES.has(m)) return 'fileType.slides'
  if (m.startsWith('text/plain')) return 'fileType.text'
  switch (categoryOf(m)) {
    case 'images': return 'fileType.image'
    case 'videos': return 'fileType.video'
    case 'audio': return 'fileType.audio'
    case 'archives': return 'fileType.archive'
    case 'code': return 'fileType.code'
    default: return m.startsWith('text/') ? 'fileType.text' : 'fileType.file'
  }
}

// ── What can be shown ───────────────────────────────────────────────────────

export type PreviewKind = 'image' | 'video' | 'audio' | 'pdf' | 'text'

/** The server shows these by itself and hands over anything else for saving
 *  only (contentType in backend/internal/api/content.go). */
const SHOWN: Record<Exclude<PreviewKind, 'text'>, Set<string>> = {
  image: new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'image/bmp', 'image/x-icon', 'image/vnd.microsoft.icon', 'image/svg+xml']),
  video: new Set(['video/mp4', 'video/webm', 'video/ogg', 'video/quicktime']),
  audio: new Set(['audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/ogg', 'audio/wav', 'audio/x-wav', 'audio/webm', 'audio/flac', 'audio/x-flac']),
  pdf: new Set(['application/pdf']),
}
const AS_TEXT = new Set([
  'application/json', 'application/xml', 'application/javascript', 'application/x-javascript', 'application/x-sh',
  'application/x-yaml', 'application/yaml', 'application/toml', 'application/sql', 'application/x-httpd-php',
])

/** How this browser can show it, or null. */
export function previewOf(mime: string | undefined): PreviewKind | null {
  const m = (mime ?? '').toLowerCase().split(';')[0].trim()
  for (const [kind, types] of Object.entries(SHOWN)) if (types.has(m)) return kind as PreviewKind
  return m.startsWith('text/') || AS_TEXT.has(m) ? 'text' : null
}
