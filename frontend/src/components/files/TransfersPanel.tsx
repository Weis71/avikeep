import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Check, ChevronDown, ChevronUp, CloudOff, RotateCcw, TriangleAlert, X } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import { useOnline } from '../../hooks/useOnline'
import { transfers, type Decision, type Transfer, type TransferState } from '../../services/transfers'
import { fileErrorText } from '../../utils/fileError'
import { typeOf } from '../../services/uploads'
import { formatBytes } from '../../utils/format'
import { Button, Dialog, IconButton, Spinner, cn } from '../ui'
import { ItemGlyph } from './FileTypeIcon'

const ORDER: Record<TransferState, number> = { taken: 0, failed: 1, sending: 2, waiting: 3, done: 4, cancelled: 5 }
/** Thousands of files are no list for a screen. */
const ROWS_MOST = 80
/** What went well needs no attention for long. */
const DONE_FOR_MS = 8000

/** The uploads that are under way, at the bottom of every page. */
export default function TransfersPanel() {
  const { t } = useLanguage()
  const online = useOnline()
  const all = useSyncExternalStore(transfers.subscribe, transfers.get)
  const [open, setOpen] = useState(true)
  const [later, setLater] = useState(false) // somebody closed the question
  const [wanted, setWanted] = useState(0)

  const { rows, sums } = useMemo(() => {
    const sums = { done: 0, failed: 0, taken: 0, going: 0, sent: 0, size: 0, over: 0 }
    for (const f of all) {
      if (f.state === 'cancelled') continue
      if (f.state === 'done') sums.done++
      else if (f.state === 'failed') sums.failed++
      else if (f.state === 'taken') sums.taken++
      else sums.going++
      sums.sent += f.sent
      sums.size += f.size
    }
    return { rows: [...all].sort((a, b) => ORDER[a.state] - ORDER[b.state] || a.id - b.id), sums }
  }, [all])
  const count = sums.done + sums.failed + sums.taken + sums.going
  const over = all.length > 0 && sums.going + sums.taken === 0
  const well = over && sums.failed === 0

  useEffect(() => {
    if (!well) return
    const timer = setTimeout(transfers.clear, DONE_FOR_MS)
    return () => clearTimeout(timer)
  }, [well, all.length])

  useEffect(() => { if (over) setLater(false) }, [over])

  if (all.length === 0) return null
  const percent = sums.size > 0 ? Math.min(100, Math.floor((sums.sent / sums.size) * 100)) : 0
  const title = sums.going > 0 ? t('upload.going', { count: sums.going })
    : sums.taken > 0 ? t('upload.asks', { count: sums.taken })
      : sums.failed > 0 ? t('upload.failed', { count: sums.failed })
        : count > 0 ? t('upload.done', { count: sums.done }) : t('upload.cancelled')
  const asked = rows.find((f) => f.state === 'taken' && f.id === wanted) ?? rows.find((f) => f.state === 'taken')

  return (
    <>
      <section
        aria-label={t('upload.title')}
        data-testid="transfers"
        className="fixed bottom-20 right-3 z-[120] w-[min(24rem,calc(100vw-1.5rem))] overflow-hidden rounded-xl border border-line bg-surface-elevated lg:bottom-4 lg:right-4 [box-shadow:var(--surface-highlight),var(--shadow-lg)]"
      >
        <header className="flex items-center gap-2.5 py-2 pl-3.5 pr-2">
          {sums.going > 0 ? (online ? <Spinner size="sm" label={null} /> : <CloudOff className="h-4 w-4 text-warning" aria-hidden />)
            : sums.failed + sums.taken > 0 ? <TriangleAlert className="h-4 w-4 text-warning" aria-hidden />
              : <Check className="h-4 w-4 text-success" aria-hidden />}
          <span className="min-w-0 flex-1" role="status">
            <span className="block truncate text-sm font-medium text-content">{title}</span>
            {sums.going > 0 && (
              <span className="num block truncate text-xs text-content-tertiary">
                {online ? t('upload.amount', { sent: formatBytes(sums.sent), size: formatBytes(sums.size) }) : t('upload.offline')}
              </span>
            )}
          </span>
          <IconButton size="sm" label={t(open ? 'upload.fold' : 'upload.unfold')} aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
          </IconButton>
          {over
            ? <IconButton size="sm" label={t('common.close')} onClick={transfers.clear}><X className="h-4 w-4" /></IconButton>
            : <Button size="sm" variant="ghost" onClick={transfers.cancelAll}>{t('upload.stopAll')}</Button>}
        </header>
        {sums.going > 0 && (
          <div className="h-0.5 bg-[var(--border-subtle)]" role="progressbar" aria-label={t('upload.title')} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full bg-[color:var(--btn-primary-bg)] transition-[width] duration-base" style={{ width: `${percent}%` }} />
          </div>
        )}
        {open && (
          <ul className="max-h-72 divide-y divide-[var(--border-subtle)] overflow-y-auto border-t border-line-subtle">
            {rows.slice(0, ROWS_MOST).map((f) => <Line key={f.id} file={f} onDecide={() => { setWanted(f.id); setLater(false) }} />)}
            {rows.length > ROWS_MOST && <li className="px-3.5 py-2 text-xs text-content-tertiary">{t('upload.andMore', { count: rows.length - ROWS_MOST })}</li>}
          </ul>
        )}
        {open && sums.failed > 1 && (
          <footer className="border-t border-line-subtle px-2 py-1.5">
            <Button size="sm" variant="ghost" leadingIcon={<RotateCcw className="h-3.5 w-3.5" />} onClick={() => transfers.retry()}>{t('upload.retryAll')}</Button>
          </footer>
        )}
      </section>
      <TakenQuestion file={asked && !later ? asked : null} others={sums.taken + sums.going > 1} onLater={() => setLater(true)} />
    </>
  )
}

function Line({ file, onDecide }: { file: Transfer; onDecide: () => void }) {
  const { t } = useLanguage()
  const { state } = file
  const more = state === 'sending' ? (file.size > 0 ? `${Math.min(99, Math.floor((file.sent / file.size) * 100))} %` : '…')
    : state === 'waiting' ? t('upload.waits')
      : state === 'taken' ? t('files.taken')
        : state === 'failed' ? (file.why ? fileErrorText(file.why, t) : '')
          : state === 'cancelled' ? t('upload.cancelled')
            : formatBytes(file.size)
  return (
    <li className={cn('flex items-center gap-2.5 py-1.5 pl-3.5 pr-2', state === 'cancelled' && 'opacity-60')} data-state={state}>
      <ItemGlyph size="sm" item={{ kind: 'file', mime: typeOf(new Blob(), file.name) }} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm text-content" title={[...file.path, file.name].join('/')}>{file.name}</span>
        <span className={cn('num block text-xs', state === 'failed' ? 'text-danger' : 'truncate text-content-tertiary')}>{more}</span>
      </span>
      {state === 'taken' && <Button size="sm" onClick={onDecide}>{t('upload.decide')}</Button>}
      {state === 'failed' && <IconButton size="sm" label={t('upload.retryNamed', { name: file.name })} onClick={() => transfers.retry(file.id)}><RotateCcw className="h-3.5 w-3.5" /></IconButton>}
      {(state === 'sending' || state === 'waiting') && <IconButton size="sm" label={t('upload.stopNamed', { name: file.name })} onClick={() => transfers.cancel(file.id)}><X className="h-3.5 w-3.5" /></IconButton>}
      {state === 'done' && <Check className="mx-2 h-4 w-4 shrink-0 text-success" aria-hidden />}
    </li>
  )
}

/** What to do with a file whose name is taken. Closing the window leaves the
 *  question open in the panel; nothing is replaced unasked. */
function TakenQuestion({ file: asked, others, onLater }: { file: Transfer | null; others: boolean; onLater: () => void }) {
  const { t } = useLanguage()
  const [all, setAll] = useState(false)
  const last = useRef(asked) // stays while the window fades away
  if (asked) last.current = asked
  const file = last.current
  const choose = (how: Decision) => { if (asked) transfers.decide(asked.id, how, all); setAll(false) }
  const choice = (how: Decision, title: string, text: string, disabled = false) => (
    <button
      type="button"
      disabled={disabled}
      onClick={() => choose(how)}
      className="block w-full rounded-xl border border-line px-4 py-3 text-left transition-colors duration-fast hover:border-line-strong hover:bg-surface-hover disabled:pointer-events-none disabled:opacity-40"
    >
      <span className="block text-sm font-medium text-content">{title}</span>
      <span className="block pt-0.5 text-xs text-content-tertiary">{text}</span>
    </button>
  )
  return (
    <Dialog
      open={asked !== null}
      onClose={onLater}
      dismissOnOverlayClick={false}
      title={t('upload.takenTitle', { name: file?.name ?? '' })}
      description={file ? t('upload.takenIn', { place: [file.target.name, ...file.path].join(' › ') }) : undefined}
    >
      <div className="space-y-2 pt-1">
        {choice('rename', t('files.keepBoth'), t('upload.keepBothHint'))}
        {choice('version', t('upload.replace'), t(file?.folder ? 'upload.replaceFolder' : 'upload.replaceHint'), file?.folder)}
        {choice('skip', t('upload.skip'), t('upload.skipHint'))}
      </div>
      {others && (
        <label className="mt-4 flex cursor-pointer items-center gap-2.5 text-sm text-content-secondary">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} className="h-4 w-4 rounded accent-[var(--color-accent)]" />
          {t('upload.sameForAll')}
        </label>
      )}
    </Dialog>
  )
}
