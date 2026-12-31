import { useMemo, useState } from 'react'
import { Lock, MoreHorizontal, Pencil, Pin, PinOff, Plus, Search, Trash2 } from 'lucide-react'
import type { ConversationSummary } from '../../services/ai/types'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { fileErrorText } from '../../utils/fileError'
import { ActionDialog, Button, Dropdown, cn, useWindow } from '../ui'

interface Props {
  list: ConversationSummary[]
  activeId: string | null
  loading: boolean
  error: boolean
  running: boolean
  onNew: () => void
  onOpen: (id: string) => void
  onRename: (id: string, title: string) => void
  onPin: (id: string) => void
  onDelete: (id: string) => Promise<void>
  onRetry: () => void
}

export default function ConversationSidebar({ list, activeId, loading, error, running, onNew, onOpen, onRename, onPin, onDelete, onRetry }: Props) {
  const { t } = useLanguage()
  const fmt = useFormat()
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const doomed = useWindow<ConversationSummary>()

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? list.filter((c) => c.title.toLowerCase().includes(q)) : list
  }, [list, query])
  const pinned = filtered.filter((c) => c.pinned)
  const recent = filtered.filter((c) => !c.pinned)

  const startRename = (c: ConversationSummary) => { setEditing(c.id); setDraft(c.title) }
  const commitRename = () => {
    if (editing && draft.trim()) onRename(editing, draft.trim())
    setEditing(null)
  }

  const row = (c: ConversationSummary) => (
    <li key={c.id}>
      {editing === c.id ? (
        <input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitRename}
          onKeyDown={(e) => { if (e.key === 'Enter') commitRename(); if (e.key === 'Escape') setEditing(null) }}
          aria-label={t('ai.rename')}
          className="w-full rounded-md border border-line-strong bg-surface px-2 py-1.5 text-sm text-content outline-none"
        />
      ) : (
        <div className={cn('group flex items-center rounded-md transition-colors', c.id === activeId ? 'bg-surface-selected' : 'hover:bg-surface-hover')}>
          <button
            type="button"
            onClick={() => onOpen(c.id)}
            disabled={running && c.id !== activeId}
            aria-current={c.id === activeId ? 'true' : undefined}
            className="min-w-0 flex-1 px-2 py-1.5 text-left disabled:opacity-50"
          >
            <span className={cn('block truncate text-sm', c.id === activeId ? 'text-content font-medium' : 'text-content-secondary')}>
              {c.unreadable ? t('ai.unreadableTitle') : c.title || t('ai.untitledChat')}
            </span>
            {c.unsaved
              ? <span className="block text-2xs text-warning">{t('ai.notSaved')}</span>
              : <span className="block text-2xs text-content-muted">{fmt.relativeShort(c.updatedAt)}</span>}
          </button>
          <Dropdown
            label={t('ai.chatActions')}
            align="end"
            trigger={(props) => (
              <button type="button" {...props} aria-label={t('ai.chatActions')} className="mr-1 rounded p-1 text-content-muted opacity-0 transition-opacity hover:bg-surface-hover hover:text-content focus:opacity-100 group-hover:opacity-100 aria-expanded:opacity-100">
                <MoreHorizontal className="h-4 w-4" />
              </button>
            )}
            items={[
              { id: 'rename', label: t('ai.rename'), icon: <Pencil className="h-4 w-4" />, onSelect: () => startRename(c), disabled: c.unreadable },
              { id: 'pin', label: c.pinned ? t('ai.unpin') : t('ai.pin'), icon: c.pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />, onSelect: () => onPin(c.id) },
              { id: 'delete', label: t('ai.delete'), icon: <Trash2 className="h-4 w-4" />, destructive: true, separatorBefore: true, onSelect: () => doomed.show(c), disabled: running && c.id === activeId },
            ]}
          />
        </div>
      )}
    </li>
  )

  return (
    <div className="flex h-full flex-col">
      <div className="space-y-2 p-3">
        <Button variant="primary" fullWidth leadingIcon={<Plus className="h-4 w-4" />} onClick={onNew} disabled={running}>{t('ai.newChat')}</Button>
        <label className="flex items-center gap-2 rounded-lg border border-line-subtle bg-surface px-2.5 py-1.5">
          <Search className="h-3.5 w-3.5 text-content-muted" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('ai.searchChats')} aria-label={t('ai.searchChats')} className="min-w-0 flex-1 bg-transparent text-sm text-content outline-none placeholder:text-content-muted" />
        </label>
      </div>
      <nav className="flex-1 overflow-y-auto px-2 pb-3" aria-label={t('ai.history')}>
        {error ? (
          <div className="space-y-2 px-2 py-4 text-sm text-content-tertiary">
            <p>{t('ai.historyError')}</p>
            <Button size="sm" variant="secondary" onClick={onRetry}>{t('common.retry')}</Button>
          </div>
        ) : loading ? (
          <div className="space-y-2 px-2 py-2">
            {[0, 1, 2, 3].map((i) => <div key={i} className="h-9 animate-pulse rounded-md bg-surface-elevated" />)}
          </div>
        ) : filtered.length === 0 ? (
          <p className="px-2 py-4 text-sm text-content-tertiary">{query ? t('ai.noMatches') : t('ai.noChats')}</p>
        ) : (
          <>
            {pinned.length > 0 && <p className="px-2 pb-1 pt-2 text-2xs font-medium uppercase tracking-wide text-content-muted">{t('ai.pinned')}</p>}
            <ul className="space-y-0.5">{pinned.map(row)}</ul>
            {recent.length > 0 && <p className="px-2 pb-1 pt-3 text-2xs font-medium uppercase tracking-wide text-content-muted">{t('ai.recent')}</p>}
            <ul className="space-y-0.5">{recent.map(row)}</ul>
          </>
        )}
      </nav>
      <p className="flex items-center gap-1.5 border-t border-[var(--hairline)] px-4 py-2.5 text-2xs text-content-muted">
        <Lock className="h-3 w-3" /> {t('ai.encryptedNote')}
      </p>
      <ActionDialog
        key={doomed.key}
        open={doomed.open}
        onClose={doomed.hide}
        title={t('ai.deleteTitle')}
        description={t('ai.deleteConfirm', { name: doomed.about?.title || t('ai.untitledChat') })}
        confirm={t('ai.delete')}
        danger
        size="sm"
        run={async () => { if (doomed.about) await onDelete(doomed.about.id) }}
        errorText={(err) => fileErrorText(err, t)}
      />
    </div>
  )
}
