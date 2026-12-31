// A content type from a file's name, for content that brings none: an entry of a
// ZIP file. The type decides how a file is shown and in which list it stands.
//
// Only endings with one well-known meaning are here: no type is better than a
// wrong one (.ts is TypeScript and also a kind of video).

const OOXML = 'application/vnd.openxmlformats-officedocument'
const ODF = 'application/vnd.oasis.opendocument'

const BY_EXTENSION: Record<string, string> = {
  // text and markup
  txt: 'text/plain', log: 'text/plain', md: 'text/markdown', markdown: 'text/markdown',
  csv: 'text/csv', tsv: 'text/tab-separated-values', rtf: 'application/rtf',
  html: 'text/html', htm: 'text/html', css: 'text/css', xml: 'application/xml',
  json: 'application/json', yaml: 'text/yaml', yml: 'text/yaml',
  js: 'text/javascript', mjs: 'text/javascript',
  // source code that is plain text (the app's Code filter matches text/x-*)
  py: 'text/x-python', java: 'text/x-java-source', c: 'text/x-c', h: 'text/x-c', cpp: 'text/x-c++src',
  go: 'text/x-go', rs: 'text/x-rust', rb: 'text/x-ruby', php: 'text/x-php', sh: 'text/x-sh', sql: 'text/x-sql',
  // images
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jpe: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  svg: 'image/svg+xml', bmp: 'image/bmp', ico: 'image/x-icon', avif: 'image/avif',
  heic: 'image/heic', heif: 'image/heif', tif: 'image/tiff', tiff: 'image/tiff',
  // audio
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg',
  m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', weba: 'audio/webm',
  // video
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska',
  avi: 'video/x-msvideo', wmv: 'video/x-ms-wmv', mpeg: 'video/mpeg', mpg: 'video/mpeg', ogv: 'video/ogg', '3gp': 'video/3gpp',
  // documents
  pdf: 'application/pdf', epub: 'application/epub+zip',
  doc: 'application/msword', docx: `${OOXML}.wordprocessingml.document`,
  xls: 'application/vnd.ms-excel', xlsx: `${OOXML}.spreadsheetml.sheet`,
  ppt: 'application/vnd.ms-powerpoint', pptx: `${OOXML}.presentationml.presentation`,
  odt: `${ODF}.text`, ods: `${ODF}.spreadsheet`, odp: `${ODF}.presentation`,
  // archives
  zip: 'application/zip', rar: 'application/vnd.rar', '7z': 'application/x-7z-compressed',
  tar: 'application/x-tar', gz: 'application/gzip', bz2: 'application/x-bzip2',
}

/** "" when the ending is missing, unknown or has several meanings. */
export function mimeFromName(name: string): string {
  const dot = name.lastIndexOf('.')
  // No dot, or a dot-file such as ".gitignore" (the dot is the first character): no extension.
  if (dot <= 0 || dot === name.length - 1) return ''
  const extension = name.slice(dot + 1).toLowerCase()
  // Own keys only. A plain-object lookup would answer "a.constructor" with Object's constructor function.
  return Object.prototype.hasOwnProperty.call(BY_EXTENSION, extension) ? BY_EXTENSION[extension] : ''
}
