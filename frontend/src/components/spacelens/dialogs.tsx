/**
 * Confirmations and the result banner.
 *
 * Every destructive step asks first and says exactly what will happen:
 *   - Move to Trash: how many, how much, for how long it can be restored, and
 *     that the space is only freed when the files leave the Trash. It lists
 *     every file and warns about starred and shared files and about duplicate
 *     sets that would be left with no copy.
 *   - Delete permanently / Empty Trash: that the space is freed now and that
 *     it cannot be undone.
 * None of them closes on an overlay click: they need a deliberate answer.
 */
import { AlertTriangle, CheckCircle2, RotateCcw, Trash2, X, XCircle } from 'lucide-react'
import { Button, IconButton, Modal, Spinner } from '../ui'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import type { LensFile } from '../../utils/spaceLensAnalysis'
import { bytes, count } from './format'

// ─── Move to Trash ──────────────────────────────────────────────────────────

export function ConfirmTrashDialog({
  files, lastCopySets, folderPath, onConfirm, onClose,
}: {
  files: LensFile[] | null
  /** Duplicate sets in which every copy is selected. */
  lastCopySets: number
  folderPath: (folderId: string | null) => string
  onConfirm: () => void
  onClose: () => void
}) {
  const { t, currentLanguage: lang } = useLanguage()
  const { me } = useAuth()
  const list = files ?? []
  const size = list.reduce((s, f) => s + f.size, 0)
  const starred = list.filter((f) => f.starred).length
  const shared = list.filter((f) => f.shared).length
  const warnings = [
    starred > 0 && t('lens.confirm.starred', { n: count(starred, lang) }),
    shared > 0 && t('lens.confirm.shared', { n: count(shared, lang) }),
    lastCopySets > 0 && t('lens.confirm.lastCopy', { n: count(lastCopySets, lang) }),
  ].filter(Boolean) as string[]

  return (
    <Modal
      open={files !== null}
      onClose={onClose}
      title={t('lens.confirm.title')}
      dismissOnOverlayClick={false}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t('lens.cancel')}</Button>
          <Button variant="danger" onClick={onConfirm} leadingIcon={<Trash2 className="h-4 w-4" />} data-testid="lens-confirm-trash">
            {t('lens.confirm.action')}
          </Button>
        </>
      }
    >
      <p className="text-sm text-content-secondary">
        {t('lens.confirm.body', { n: count(list.length, lang), size: bytes(size), days: me!.company.trash_days })}
      </p>
      {warnings.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {warnings.map((w) => (
            <li key={w} className="flex items-start gap-2 text-sm text-content">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
              <span>{w}</span>
            </li>
          ))}
        </ul>
      )}
      <ul className="mt-4 max-h-56 divide-y divide-[color:var(--border-subtle)] overflow-y-auto rounded-md border border-line" aria-label={t('lens.sel.count', { n: count(list.length, lang), size: bytes(size) })}>
        {list.map((f) => (
          <li key={f.id} className="flex items-center gap-3 px-3 py-2">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm text-content" title={f.name}>{f.name}</span>
              <span className="block truncate text-2xs text-content-tertiary">{folderPath(f.folderId)}</span>
            </span>
            <span className="shrink-0 text-xs tabular-nums text-content-secondary">{bytes(f.size)}</span>
          </li>
        ))}
      </ul>
    </Modal>
  )
}

// ─── Delete permanently / Empty Trash ───────────────────────────────────────

export function ConfirmForeverDialog({
  target, onConfirm, onClose,
}: {
  target: { count: number; bytes: number; mode: 'files' | 'trash' } | null
  onConfirm: () => void
  onClose: () => void
}) {
  const { t, currentLanguage: lang } = useLanguage()
  const empty = target?.mode === 'trash'
  return (
    <Modal
      open={target !== null}
      onClose={onClose}
      title={empty ? t('lens.emptyTrash.title') : t('lens.forever.title')}
      dismissOnOverlayClick={false}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t('lens.cancel')}</Button>
          <Button variant="danger" onClick={onConfirm} data-testid="lens-confirm-forever">
            {empty ? t('lens.emptyTrash.action') : t('lens.forever.action')}
          </Button>
        </>
      }
    >
      {target && (
        <p className="text-sm text-content-secondary">
          {empty
            ? t('lens.emptyTrash.body', { n: count(target.count, lang), size: bytes(target.bytes) })
            : t('lens.forever.body', { n: count(target.count, lang), size: bytes(target.bytes) })}
        </p>
      )}
    </Modal>
  )
}

// ─── Result banner ──────────────────────────────────────────────────────────

export type LensResult =
  | { kind: 'moved'; count: number; bytes: number; failed: number }
  | { kind: 'restored'; count: number; failed: number }
  | { kind: 'deleted'; count: number; bytes: number; failed: number }
  | { kind: 'emptied'; bytes: number }
  | { kind: 'emptyFailed' }

export interface LensProgress {
  kind: 'trash' | 'restore' | 'delete'
  done: number
  total: number
}

export function ResultBanner({
  result, progress, onUndo, onDeleteNow, onDismiss,
}: {
  result: LensResult | null
  progress: LensProgress | null
  onUndo: () => void
  onDeleteNow: () => void
  onDismiss: () => void
}) {
  const { t, currentLanguage: lang } = useLanguage()
  if (!result && !progress) return null

  if (progress) {
    const key = progress.kind === 'trash' ? 'lens.progress.trash' : progress.kind === 'restore' ? 'lens.progress.restore' : 'lens.progress.delete'
    return (
      <div role="status" aria-live="polite" className="flex items-center gap-3 rounded-lg border border-line bg-surface px-4 py-3 shadow-sm">
        <Spinner size="sm" label={null} />
        <span className="text-sm text-content">
          {t(key, { done: count(progress.done, lang), total: count(progress.total, lang) })}
        </span>
        <span className="ml-auto h-1.5 w-32 overflow-hidden rounded-full" style={{ background: 'var(--viz-track)' }} aria-hidden="true">
          <span className="block h-full rounded-full transition-[width] duration-base ease-out" style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%`, background: 'var(--text-primary)' }} />
        </span>
      </div>
    )
  }

  const r = result!
  const lines: { text: string; tone: 'ok' | 'bad' | 'note' }[] = []
  if (r.kind === 'moved') {
    if (r.count > 0) {
      lines.push({ text: t('lens.result.moved', { n: count(r.count, lang), size: bytes(r.bytes) }), tone: 'ok' })
      lines.push({ text: t('lens.result.movedHint'), tone: 'note' })
    }
    if (r.failed > 0) lines.push({ text: t('lens.result.failed', { n: count(r.failed, lang) }), tone: 'bad' })
  } else if (r.kind === 'restored') {
    if (r.count > 0) lines.push({ text: t('lens.result.restored', { n: count(r.count, lang) }), tone: 'ok' })
    if (r.failed > 0) lines.push({ text: t('lens.result.restoreFailed', { n: count(r.failed, lang) }), tone: 'bad' })
  } else if (r.kind === 'deleted') {
    if (r.count > 0) lines.push({ text: t('lens.result.deleted', { n: count(r.count, lang), size: bytes(r.bytes) }), tone: 'ok' })
    if (r.failed > 0) lines.push({ text: t('lens.result.deleteFailed', { n: count(r.failed, lang) }), tone: 'bad' })
  } else if (r.kind === 'emptied') {
    lines.push({ text: t('lens.trash.emptied', { size: bytes(r.bytes) }), tone: 'ok' })
  } else {
    lines.push({ text: t('lens.trash.emptyFailed'), tone: 'bad' })
  }
  const anyBad = lines.some((l) => l.tone === 'bad')
  const anyOk = lines.some((l) => l.tone === 'ok')
  const Icon = anyOk ? CheckCircle2 : XCircle
  const canUndo = r.kind === 'moved' && r.count > 0

  return (
    <div
      role={anyBad ? 'alert' : 'status'}
      aria-live={anyBad ? 'assertive' : 'polite'}
      data-testid="lens-result"
      className="flex flex-col gap-3 rounded-lg border border-line bg-surface px-4 py-3 shadow-sm sm:flex-row sm:items-center"
    >
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <Icon className={anyOk ? 'mt-0.5 h-4 w-4 shrink-0 text-success' : 'mt-0.5 h-4 w-4 shrink-0 text-danger'} aria-hidden="true" />
        <div className="min-w-0 space-y-0.5">
          {lines.map((l) => (
            <p key={l.text} className={l.tone === 'note' ? 'text-xs text-content-tertiary' : 'text-sm text-content'}>{l.text}</p>
          ))}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2 pl-7 sm:pl-0">
        {canUndo && (
          <>
            <Button size="sm" variant="secondary" onClick={onUndo} leadingIcon={<RotateCcw className="h-3.5 w-3.5" />} data-testid="lens-undo">
              {t('lens.result.undo')}
            </Button>
            <Button size="sm" variant="danger" onClick={onDeleteNow} data-testid="lens-delete-now">
              {t('lens.result.deleteNow')}
            </Button>
          </>
        )}
        <IconButton size="sm" label={t('lens.result.dismiss')} onClick={onDismiss}>
          <X className="h-4 w-4" />
        </IconButton>
      </div>
    </div>
  )
}
