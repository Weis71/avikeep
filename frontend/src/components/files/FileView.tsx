import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Download, Maximize2, ZoomIn, ZoomOut } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import { useSlow } from '../../hooks/useSlow'
import { decodeText } from '../../utils/decodeText'
import { fileErrorText } from '../../utils/fileError'
import { previewOf, typeKey } from '../../utils/fileTypes'
import { formatBytes } from '../../utils/format'
import { Button, IconButton, Spinner } from '../ui'
import { ItemGlyph } from './FileTypeIcon'

/** A file somebody may look at: their own, a colleague's, or one behind a
 *  public link. */
export interface Viewed {
  name: string
  mime?: string
  size: number
}

export interface FileSource {
  /** Where the content is. */
  address: string
  /** The beginning of it, up to so many bytes. */
  begin: (most: number, signal: AbortSignal) => Promise<Blob>
  /** null: it may only be looked at. */
  onDownload: (() => void) | null
}

interface Props { file: Viewed; source: FileSource }

/** Shows a file as large as its place allows, or says why it cannot. Give it a
 *  `key` for each file. */
export default function FileView({ file, source }: Props) {
  const { t } = useLanguage()
  const [broken, setBroken] = useState(false)
  const kind = previewOf(file.mime)
  const { address, onDownload } = source
  const fail = () => setBroken(true)
  // Keeps the browser from offering what the person may not do. Whoever wants
  // to can still save what they see.
  const controlsList = onDownload ? undefined : 'nodownload'

  // Some browsers, on phones above all, cannot show a PDF inside a page.
  if (!kind || (kind === 'pdf' && navigator.pdfViewerEnabled === false)) {
    return <NoView file={file} title={t(typeKey(file.mime))} text={t(onDownload ? 'files.noPreview' : 'link.cannotShow')} onDownload={onDownload} />
  }
  if (broken) return <NoView file={file} title={t('files.previewFailed')} text={t(onDownload ? 'files.previewFailedHint' : 'link.showFailed')} onDownload={onDownload} />
  switch (kind) {
    case 'image': return <Picture file={file} address={address} onError={fail} />
    case 'video':
      return (
        <div className="flex h-full items-center justify-center bg-black p-2 sm:p-6">
          <video src={address} controls controlsList={controlsList} playsInline onError={fail} className="max-h-full max-w-full" aria-label={file.name} />
        </div>
      )
    case 'audio':
      return (
        <div className="flex h-full flex-col items-center justify-center gap-6 p-6">
          <ItemGlyph item={{ kind: 'file', mime: file.mime }} />
          <audio src={address} controls controlsList={controlsList} onError={fail} className="w-full max-w-md" aria-label={file.name} />
        </div>
      )
    case 'pdf': return <iframe src={address} title={file.name} className="h-full w-full border-0 bg-surface" />
    case 'text': return <Words file={file} source={source} />
  }
}

function NoView({ file, title, text, onDownload }: { file: Viewed; title: string; text: string; onDownload: (() => void) | null }) {
  const { t } = useLanguage()
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
      <ItemGlyph item={{ kind: 'file', mime: file.mime }} />
      <p className="text-base font-semibold text-content">{title}</p>
      <p className="max-w-sm text-sm text-content-tertiary">{text}</p>
      {onDownload && <Button variant="primary" className="mt-2" leadingIcon={<Download className="h-4 w-4" />} onClick={onDownload}>{t('action.download')}</Button>}
    </div>
  )
}

/** As large as fits, or in its own size. */
function Picture({ file, address, onError }: { file: Viewed; address: string; onError: () => void }) {
  const { t } = useLanguage()
  const [width, setWidth] = useState(0) // of the picture itself; 0 until it is there
  const [zoom, setZoom] = useState<number | null>(null) // null: as large as fits
  const box = useRef<HTMLDivElement>(null)
  const img = useRef<HTMLImageElement>(null)
  const slow = useSlow(width === 0)

  const by = (factor: number) => {
    const now = zoom ?? (img.current ? img.current.getBoundingClientRect().width / width : 1)
    setZoom(Math.min(8, Math.max(0.05, now * factor)))
  }
  return (
    <>
      <div ref={box} className="flex h-full overflow-auto p-2 sm:p-6">
        <img
          ref={img}
          src={address}
          alt={file.name}
          draggable={false}
          onError={onError}
          onLoad={(e) => setWidth(e.currentTarget.naturalWidth || 800)}
          onClick={() => setZoom(zoom === null ? 1 : null)}
          style={zoom === null ? undefined : { width: width * zoom, maxWidth: 'none' }}
          className={`m-auto ${zoom === null ? 'max-h-full max-w-full cursor-zoom-in' : 'cursor-zoom-out'}`}
        />
      </div>
      {slow && <Wait />}
      {width > 0 && (
        <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-full border border-line bg-surface-elevated p-1 [box-shadow:var(--shadow-md)]">
          <IconButton size="sm" label={t('files.smaller')} onClick={() => by(1 / 1.25)}><ZoomOut className="h-4 w-4" /></IconButton>
          <span className="num w-12 text-center text-xs text-content-secondary">{zoom === null ? t('files.fits') : `${Math.round(zoom * 100)} %`}</span>
          <IconButton size="sm" label={t('files.larger')} onClick={() => by(1.25)}><ZoomIn className="h-4 w-4" /></IconButton>
          <IconButton size="sm" label={t('files.fit')} onClick={() => setZoom(null)} disabled={zoom === null}><Maximize2 className="h-4 w-4" /></IconButton>
        </div>
      )}
    </>
  )
}

/** The most of a text that is shown: a page with more of it gets slow. */
const TEXT_MOST = 512 * 1024

function Words({ file, source }: Props) {
  const { t } = useLanguage()
  const [text, setText] = useState<string | null>(file.size === 0 ? '' : null)
  const [error, setError] = useState<unknown>(null)
  const slow = useSlow(text === null && !error)
  const from = useRef(source)
  from.current = source
  useEffect(() => {
    if (file.size === 0) return
    const stop = new AbortController()
    from.current.begin(TEXT_MOST, stop.signal)
      .then(async (data) => { const words = decodeText(await data.arrayBuffer()); if (!stop.signal.aborted) setText(words) })
      .catch((err) => { if (!stop.signal.aborted) setError(err) })
    return () => stop.abort()
  }, [source.address, file.size])

  const { onDownload } = source
  if (error) return <NoView file={file} title={t('files.previewFailed')} text={fileErrorText(error, t)} onDownload={onDownload} />
  if (text === null) return slow ? <Wait /> : null
  if (text === '') return <Centre>{t('files.emptyFile')}</Centre>
  return (
    // A region that scrolls has to be reachable with the keyboard.
    <div className="h-full overflow-auto" tabIndex={0} role="region" aria-label={file.name}>
      <pre dir="auto" className="mx-auto max-w-4xl whitespace-pre-wrap break-words px-5 py-6 font-mono text-sm leading-relaxed text-content [tab-size:4] sm:px-14">{text}</pre>
      {file.size > TEXT_MOST && (
        <div className="flex flex-col items-center gap-2 pb-8 text-sm text-content-tertiary">
          {t('files.textCut', { size: formatBytes(TEXT_MOST) })}
          {onDownload && <Button size="sm" onClick={onDownload}>{t('action.download')}</Button>}
        </div>
      )}
    </div>
  )
}

const Centre = ({ children }: { children: ReactNode }) => <div className="flex h-full items-center justify-center p-6 text-sm text-content-tertiary">{children}</div>
const Wait = () => <div className="pointer-events-none absolute inset-0 flex items-center justify-center"><Spinner size="lg" /></div>
