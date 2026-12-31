import { useEffect, useMemo, useState } from 'react'
import { Check, Search } from 'lucide-react'
import { aiStore } from '../../services/ai/store'
import type { WsDoc } from '../../services/ai/workspace'
import { useLanguage } from '../../context/LanguageContext'
import { KIND_META } from '../workspace/kinds'
import KindIcon from '../workspace/KindIcon'
import { Button, Dialog, Spinner, cn } from '../ui'

interface Props {
  open: boolean
  /** Who receives what is added, named in the dialog. */
  recipient: string
  onClose: () => void
  onAdd: (ids: string[]) => void
}

/** Pick Workspace documents to attach. Picking is sharing: the dialog says with whom. */
export default function DocumentPicker({ open, recipient, onClose, onAdd }: Props) {
  const { t } = useLanguage()
  const [docs, setDocs] = useState<WsDoc[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<string[]>([])

  useEffect(() => {
    if (!open) return
    let live = true
    setFailed(false)
    aiStore.workspace.ensure(0)
      .then(() => { if (live) setDocs([...aiStore.workspace.documents].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))) })
      .catch(() => { if (live) setFailed(true) })
    return () => { live = false }
  }, [open])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (docs ?? []).filter((d) => !q || d.title.toLowerCase().includes(q) || d.tags.some((tag) => tag.toLowerCase().includes(q)))
  }, [docs, query])

  const toggle = (id: string) => setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]))

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('ai.picker.title')}
      description={t('ai.picker.lead', { recipient })}
      size="md"
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" disabled={!picked.length} onClick={() => onAdd(picked)}>{t('ai.picker.add', { count: picked.length })}</Button>
        </>
      )}
    >
      <div className="space-y-3">
        <label className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2">
          <Search className="h-4 w-4 text-content-muted" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('ai.picker.search')}
            aria-label={t('ai.picker.search')}
            className="min-w-0 flex-1 bg-transparent text-sm text-content outline-none placeholder:text-content-muted"
            autoFocus
          />
        </label>
        <div className="max-h-80 overflow-y-auto rounded-lg border border-line-subtle">
          {failed ? (
            <p className="px-3 py-6 text-center text-sm text-danger">{t('ai.picker.error')}</p>
          ) : docs === null ? (
            <div className="flex items-center justify-center gap-2 px-3 py-6 text-sm text-content-tertiary"><Spinner size="sm" /> {t('ai.picker.loading')}</div>
          ) : shown.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-content-tertiary">{docs.length ? t('ai.picker.noMatch') : t('ai.picker.empty')}</p>
          ) : (
            <ul>
              {shown.map((d) => {
                const meta = KIND_META[d.kind]
                const collab = d.editMode === 'collaborative'
                const on = picked.includes(d.id)
                return (
                  <li key={d.id} className="border-b border-line-subtle last:border-0">
                    <button
                      type="button"
                      disabled={collab}
                      onClick={() => toggle(d.id)}
                      aria-pressed={on}
                      className={cn('flex w-full items-center gap-3 px-3 py-2 text-left transition-colors enabled:hover:bg-surface-hover disabled:opacity-50', on && 'bg-surface-selected')}
                    >
                      <KindIcon kind={d.kind} size={28} className="shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm text-content">{d.title || t('workspace.untitled')}</span>
                        <span className="block truncate text-xs text-content-tertiary">
                          {t(meta.labelKey)}{aiStore.workspace.folderName(d.folderId) ? ` · ${aiStore.workspace.folderName(d.folderId)}` : ''}{collab ? ` · ${t('ai.picker.collaborative')}` : ''}
                        </span>
                      </span>
                      <span className={cn('flex h-4 w-4 shrink-0 items-center justify-center rounded border', on ? 'border-transparent bg-[color:var(--btn-primary-bg)] text-[color:var(--btn-primary-fg)]' : 'border-line-strong')}>
                        {on && <Check className="h-3 w-3" strokeWidth={3} />}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>
    </Dialog>
  )
}
