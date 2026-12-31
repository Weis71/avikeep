import { useState } from 'react'
import { ArrowRight } from 'lucide-react'
import type { ChangePreview as Preview } from '../../services/ai/types'
import { countTables } from '../../services/ai/markdown'
import { formatBytes } from '../../services/ai/fileIndex'
import { useLanguage } from '../../context/LanguageContext'
import type { TranslationKey } from '../../i18n'
import { Notice, cn } from '../ui'
import Markdown from './Markdown'

const STATUS_KEY: Record<string, TranslationKey> = {
  draft: 'workspace.status.draft', in_review: 'workspace.status.inReview', final: 'workspace.status.final', archived: 'workspace.status.archived',
}

const COLLAPSED = 6

/** Exactly what a change will do, shown before the person approves it. */
export default function ChangePreview({ preview }: { preview: Preview }) {
  return (
    <div className="space-y-3">
      <Change preview={preview} />
      <ForOthers preview={preview} />
    </div>
  )
}

/** What the change means for other people, and for a text that was private. */
function ForOthers({ preview }: { preview: Preview }) {
  const { t } = useLanguage()
  const others = 'others' in preview ? preview.others : undefined
  const lines = [
    'doc' in preview && preview.doc.shared && t('ai.others.document'),
    others?.into && t('ai.others.into', { folder: others.into }),
    others?.outOf && t('ai.others.outOf', { folder: others.outOf }),
    others?.within && t('ai.others.within', { folder: others.within }),
    others?.given && t(preview.type === 'files-trash' ? 'ai.others.lose' : 'ai.others.given'),
    others?.sharesEnd && t('ai.others.sharesEnd'),
    'leavesE2EE' in preview && preview.leavesE2EE && t('ai.others.leavesE2EE'),
  ].filter((line): line is string => !!line)
  if (!lines.length) return null
  return (
    <Notice tone="warning">
      <div className="space-y-1.5" data-testid="for-others">{lines.map((line) => <p key={line}>{line}</p>)}</div>
    </Notice>
  )
}

function Change({ preview }: { preview: Preview }) {
  const { t } = useLanguage()
  const [expanded, setExpanded] = useState(false)

  switch (preview.type) {
    case 'create':
    case 'replace-original': {
      const where = preview.folder ?? t('ai.topLevelName')
      return (
        <div className="space-y-2">
          <p className="text-xs text-content-tertiary">
            {t('ai.approve.in', { folder: where })}
            {preview.type === 'replace-original' && ` · ${formatBytes(preview.before)} → ${formatBytes(preview.size)}`}
          </p>
          {preview.type === 'replace-original' && <p>{t('xwork.approve.replaceBody')}</p>}
          {preview.markdown !== undefined && (
            <div className={cn('relative rounded-lg border border-line-subtle bg-surface px-4 py-3', !expanded && 'max-h-72 overflow-hidden')}>
              <Markdown text={preview.markdown || t('ai.approve.empty')} />
              {!expanded && <div className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-[color:var(--bg-surface)] to-transparent" />}
            </div>
          )}
          {preview.type === 'create' && preview.kind === 'document' && countTables(preview.markdown ?? '') > 0 && (
            <p className="text-xs text-content-tertiary">{t('ai.approve.tablesNote')}</p>
          )}
          {preview.rows && <RowsPreview rows={preview.rows} expanded={expanded} />}
          {preview.slides && (
            <ol className="space-y-1.5">
              {(expanded ? preview.slides : preview.slides.slice(0, COLLAPSED)).map((s, i) => (
                <li key={i} className="rounded-lg border border-line-subtle bg-surface px-3 py-2">
                  <p className="text-xs text-content-tertiary">{i + 1}</p>
                  <p className="text-sm font-medium text-content">{s.title || t('workspace.untitled')}</p>
                  {s.body && <p className="mt-0.5 whitespace-pre-wrap text-xs text-content-secondary">{s.body}</p>}
                </li>
              ))}
            </ol>
          )}
          <ExpandToggle
            show={(preview.markdown?.length ?? 0) > 900 || (preview.rows?.length ?? 0) > COLLAPSED || (preview.slides?.length ?? 0) > COLLAPSED}
            expanded={expanded}
            onToggle={() => setExpanded((v) => !v)}
          />
        </div>
      )
    }
    case 'edit-document':
    case 'edit-presentation': {
      const list = expanded ? preview.changes : preview.changes.slice(0, COLLAPSED)
      return (
        <div className="space-y-2">
          {list.map((c, i) => <DiffRow key={i} label={c.label} before={c.before} after={c.after} />)}
          <ExpandToggle show={preview.changes.length > COLLAPSED} expanded={expanded} onToggle={() => setExpanded((v) => !v)} count={preview.changes.length - COLLAPSED} />
        </div>
      )
    }
    case 'edit-spreadsheet': {
      const list = expanded ? preview.cells : preview.cells.slice(0, 12)
      return (
        <div className="space-y-2">
          <div className="overflow-hidden rounded-lg border border-line-subtle">
            <table className="w-full text-xs">
              <tbody>
                {list.map((c) => (
                  <tr key={c.cell} className="border-b border-line-subtle last:border-0">
                    <td className="w-14 px-2 py-1.5 font-mono text-content-tertiary">{c.cell}</td>
                    <td className="px-2 py-1.5 font-mono text-content-tertiary line-through decoration-[color:var(--color-danger)]">{c.before || '—'}</td>
                    <td className="w-4 text-content-muted"><ArrowRight className="h-3 w-3" /></td>
                    <td className="px-2 py-1.5 font-mono text-content">{c.after || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ExpandToggle show={preview.cells.length > 12} expanded={expanded} onToggle={() => setExpanded((v) => !v)} count={preview.cells.length - 12} />
        </div>
      )
    }
    case 'rename':
      return <BeforeAfter before={preview.before || t('workspace.untitled')} after={preview.after} />
    case 'move':
      return <BeforeAfter before={preview.before ?? t('ai.topLevelName')} after={preview.after ?? t('ai.topLevelName')} />
    case 'status':
      return <BeforeAfter before={t(STATUS_KEY[preview.before] ?? 'workspace.status.draft')} after={t(STATUS_KEY[preview.after] ?? 'workspace.status.draft')} />
    case 'tags':
      return <BeforeAfter before={preview.before.join(', ') || t('ai.approve.noTags')} after={preview.after.join(', ') || t('ai.approve.noTags')} />
    case 'folder':
      return null
    case 'file-folder':
      return <p className="text-xs text-content-tertiary">{t('ai.approve.in', { folder: preview.parent ?? t('ai.topLevelName') })}</p>
    case 'file-rename':
    case 'folder-rename':
      return <BeforeAfter before={preview.before} after={preview.after} />
    case 'files-move':
    case 'files-trash':
    case 'files-star': {
      const items = preview.files as { name: string; from?: string | null; size?: number }[]
      const shown = expanded ? items : items.slice(0, COLLAPSED)
      return (
        <div className="space-y-2">
          {preview.type === 'files-trash' && (
            <p className="text-xs text-content-tertiary">
              {t('files.trashDays', { days: preview.days })} {t('ai.approve.trashSize', { size: formatBytes(preview.totalSize) })}
            </p>
          )}
          <ul className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-lg border border-line-subtle bg-surface">
            {shown.map((f, i) => (
              <li key={i} className="flex items-center gap-2 px-3 py-1.5 text-xs">
                <span className="min-w-0 flex-1 truncate text-content">{f.name}</span>
                {preview.type === 'files-move' && (
                  <span className="flex shrink-0 items-center gap-1 text-content-tertiary">
                    {f.from ?? t('ai.topLevelName')}
                    <ArrowRight className="h-3 w-3" />
                    {preview.target ?? t('ai.topLevelName')}
                  </span>
                )}
                {preview.type === 'files-trash' && (
                  <span className="shrink-0 text-content-tertiary">{formatBytes(f.size ?? 0)}</span>
                )}
              </li>
            ))}
          </ul>
          <ExpandToggle show={preview.files.length > COLLAPSED} expanded={expanded} onToggle={() => setExpanded((v) => !v)} count={preview.files.length - COLLAPSED} />
          {preview.count > preview.files.length && (
            <p className="text-xs text-content-tertiary">{t('ai.approve.andMore', { count: preview.count - preview.files.length })}</p>
          )}
        </div>
      )
    }
    case 'files-copy': {
      const shown = expanded ? preview.files : preview.files.slice(0, COLLAPSED)
      return (
        <div className="space-y-2">
          <ul className="divide-y divide-[var(--border-subtle)] overflow-hidden rounded-lg border border-line-subtle bg-surface">
            {shown.map((f, i) => (
              <li key={i} className="flex items-center gap-2 px-3 py-1.5 text-xs">
                <span className="min-w-0 flex-1 truncate text-content">{f.name}</span>
                <span className="shrink-0 text-content-tertiary">{formatBytes(f.size)}</span>
              </li>
            ))}
          </ul>
          <ExpandToggle show={preview.files.length > COLLAPSED} expanded={expanded} onToggle={() => setExpanded((v) => !v)} count={preview.files.length - COLLAPSED} />
          {preview.count > preview.files.length && (
            <p className="text-xs text-content-tertiary">{t('ai.approve.andMore', { count: preview.count - preview.files.length })}</p>
          )}
        </div>
      )
    }
    case 'settings':
      return (
        <div className="space-y-1.5">
          {preview.changes.map((c) => (
            <div key={c.key} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="min-w-[8rem] text-xs text-content-tertiary">{settingLabel(t, c.key)}</span>
              <BeforeAfter before={settingValue(t, c.before)} after={settingValue(t, c.after)} />
            </div>
          ))}
        </div>
      )
  }
}

const SETTING_LABEL: Record<string, TranslationKey> = {
  theme: 'ai.set.theme', accent: 'ai.set.accent', density: 'ai.set.density', font_size: 'ai.set.fontSize',
  corners: 'ai.set.corners', animations: 'ai.set.animations', language: 'ai.set.language', timezone: 'ai.set.timezone',
  date_format: 'ai.set.dateFormat', time_format: 'ai.set.timeFormat', week_start: 'ai.set.weekStart',
  'notifications.share_alerts': 'ai.set.shareAlerts', 'notifications.storage_alerts': 'ai.set.storageAlerts',
}

function settingLabel(t: (k: TranslationKey) => string, key: string): string {
  return SETTING_LABEL[key] ? t(SETTING_LABEL[key]) : key
}

function settingValue(t: (k: TranslationKey) => string, value: string): string {
  if (value === 'on') return t('ai.set.on')
  if (value === 'off') return t('ai.set.off')
  if (value === 'auto') return t('ai.set.auto')
  return value
}

function BeforeAfter({ before, after }: { before: string; after: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="rounded-md border border-line-subtle bg-surface px-2 py-1 text-content-tertiary line-through decoration-[color:var(--text-muted)]">{before}</span>
      <ArrowRight className="h-3.5 w-3.5 text-content-muted" />
      <span className="rounded-md border border-line bg-surface px-2 py-1 font-medium text-content">{after}</span>
    </div>
  )
}

function DiffRow({ label, before, after }: { label: string; before: string; after: string }) {
  const { t } = useLanguage()
  return (
    <div className="overflow-hidden rounded-lg border border-line-subtle bg-surface">
      <p className="border-b border-line-subtle px-3 py-1.5 text-2xs font-medium uppercase tracking-wide text-content-tertiary">{label}</p>
      {before && (
        <div className="border-b border-line-subtle bg-danger-soft px-3 py-2">
          <p className="mb-0.5 text-2xs font-medium text-danger">{after ? t('ai.approve.before') : t('ai.approve.removed')}</p>
          <p className="max-h-40 overflow-y-auto whitespace-pre-wrap text-xs text-content-secondary">{before}</p>
        </div>
      )}
      {after && (
        <div className="bg-success-soft px-3 py-2">
          <p className="mb-0.5 text-2xs font-medium text-success">{before ? t('ai.approve.after') : t('ai.approve.added')}</p>
          <div className="max-h-56 overflow-y-auto"><Markdown text={after} className="text-xs leading-relaxed" /></div>
        </div>
      )}
    </div>
  )
}

function RowsPreview({ rows, expanded }: { rows: string[][]; expanded: boolean }) {
  const shown = expanded ? rows : rows.slice(0, COLLAPSED)
  const cols = Math.min(8, Math.max(...rows.map((r) => r.length), 1))
  return (
    <div className="overflow-x-auto rounded-lg border border-line-subtle">
      <table className="w-full text-xs">
        <tbody>
          {shown.map((row, r) => (
            <tr key={r} className={cn('border-b border-line-subtle last:border-0', r === 0 && 'bg-surface-elevated font-medium')}>
              {Array.from({ length: cols }, (_, c) => (
                <td key={c} className="max-w-[10rem] truncate px-2 py-1.5 font-mono text-content-secondary">{row[c] ?? ''}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function ExpandToggle({ show, expanded, onToggle, count }: { show: boolean; expanded: boolean; onToggle: () => void; count?: number }) {
  const { t } = useLanguage()
  if (!show) return null
  return (
    <button type="button" onClick={onToggle} className="text-xs font-medium text-content-secondary hover:text-content transition-colors">
      {expanded ? t('ai.showLess') : count && count > 0 ? t('ai.approve.more', { count }) : t('ai.showAll')}
    </button>
  )
}
