import { useEffect, useMemo, useState } from 'react'
import { ChevronRight, File as FileIcon, Folder, History, Search } from 'lucide-react'
import { Button, Dialog, EmptyState, IconButton, Input, Select, Spinner, cn } from '../ui'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { backupStore, type FileVersion, type SnapshotView } from '../../services/backup/store'
import type { Manifest, ManifestFile } from '../../services/backup/types'
import { formatBytes } from './useBackup'
import type { RestoreRequest } from './RestoreDialog'

interface DirIndex {
  dirs: Map<string, Set<string>>
  files: Map<string, ManifestFile[]>
}

function parentOf(path: string): string {
  const i = path.lastIndexOf('/')
  return i < 0 ? '' : path.slice(0, i)
}

function nameOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

function buildIndex(m: Manifest): DirIndex {
  const dirs = new Map<string, Set<string>>([['', new Set()]])
  const files = new Map<string, ManifestFile[]>()
  const addDir = (d: string) => {
    while (d && !dirs.has(d)) {
      dirs.set(d, new Set())
      const parent = parentOf(d)
      if (!dirs.has(parent)) dirs.set(parent, new Set())
      dirs.get(parent)!.add(d)
      d = parent
    }
    if (d) dirs.get(parentOf(d))!.add(d)
  }
  for (const d of m.dirs) addDir(d)
  for (const f of m.files) {
    const dir = parentOf(f.p)
    addDir(dir)
    let list = files.get(dir)
    if (!list) files.set(dir, (list = []))
    list.push(f)
  }
  return { dirs, files }
}

function filesUnder(m: Manifest, dir: string): ManifestFile[] {
  if (!dir) return m.files
  const prefix = `${dir}/`
  return m.files.filter((f) => f.p.startsWith(prefix))
}

export default function SnapshotBrowser({ planId, planName, snapshots, initialSnapshot, onRestore }: {
  planId: string
  planName: string
  snapshots: SnapshotView[]
  initialSnapshot?: string
  onRestore: (req: RestoreRequest) => void
}) {
  const { t } = useLanguage()
  const fmt = useFormat()
  const [snapId, setSnapId] = useState(initialSnapshot ?? snapshots[0]?.id ?? '')
  const [manifest, setManifest] = useState<Manifest | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [dir, setDir] = useState('')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [history, setHistory] = useState<ManifestFile | null>(null)

  useEffect(() => {
    if (initialSnapshot) setSnapId(initialSnapshot)
  }, [initialSnapshot])

  useEffect(() => {
    if (!snapId) return
    let live = true
    setLoading(true)
    setError('')
    backupStore.openManifest(planId, snapId)
      .then((m) => { if (live) { setManifest(m); setSelected(new Set()) } })
      .catch(() => { if (live) { setManifest(null); setError(t('backup.res.openError')) } })
      .finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [planId, snapId, t])

  const index = useMemo(() => (manifest ? buildIndex(manifest) : null), [manifest])
  const snapshot = snapshots.find((s) => s.id === snapId)

  const q = query.trim().toLowerCase()
  const searchHits = useMemo(() => (manifest && q ? manifest.files.filter((f) => f.p.toLowerCase().includes(q)).slice(0, 500) : []), [manifest, q])
  const subdirs = index && !q ? [...(index.dirs.get(dir) ?? [])].sort((a, b) => nameOf(a).localeCompare(nameOf(b))) : []
  const here = index && !q ? (index.files.get(dir) ?? []).slice().sort((a, b) => nameOf(a.p).localeCompare(nameOf(b.p))) : searchHits

  const chosenFiles = (): ManifestFile[] => {
    if (!manifest) return []
    const out = new Map<string, ManifestFile>()
    for (const key of selected) {
      if (key.startsWith('d:')) for (const f of filesUnder(manifest, key.slice(2))) out.set(f.p, f)
      else {
        const f = manifest.files.find((x) => x.p === key.slice(2))
        if (f) out.set(f.p, f)
      }
    }
    return [...out.values()]
  }
  const chosen = selected.size ? chosenFiles() : []
  const toggle = (key: string) => setSelected((s) => {
    const next = new Set(s)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    return next
  })

  const request = (files: ManifestFile[], extra: Partial<RestoreRequest> = {}): RestoreRequest | null =>
    manifest && snapshot ? { planId, planName, snapshotId: snapshot.id, createdAt: snapshot.createdAt, manifest, files, ...extra } : null

  if (!snapshots.length) return <EmptyState title={t('backup.ver.empty')} />

  const crumbs = dir ? dir.split('/') : []
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <Select
          label={t('backup.res.version')}
          containerClassName="sm:w-[320px]"
          value={snapId}
          onChange={(e) => { setSnapId(e.target.value); setDir(''); setQuery('') }}
          options={snapshots.map((s) => ({ value: s.id, label: `${fmt.dateTime(s.createdAt)}${s.summary ? ` · ${formatBytes(s.summary.bytes)}` : ''}` }))}
        />
        <Input
          containerClassName="flex-1"
          aria-label={t('backup.res.search')}
          placeholder={t('backup.res.search')}
          leadingIcon={<Search className="h-4 w-4" aria-hidden />}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {!q && (
        <nav aria-label={t('backup.res.version')} className="flex flex-wrap items-center gap-1 text-sm">
          <button type="button" onClick={() => setDir('')} className={cn('rounded px-1.5 py-0.5 hover:bg-surface-hover', !dir ? 'font-medium text-content' : 'text-content-secondary')}>
            {manifest?.folderName ?? planName}
          </button>
          {crumbs.map((c, i) => {
            const path = crumbs.slice(0, i + 1).join('/')
            return (
              <span key={path} className="flex items-center gap-1">
                <ChevronRight className="h-3.5 w-3.5 text-content-muted" aria-hidden />
                <button type="button" onClick={() => setDir(path)} className={cn('rounded px-1.5 py-0.5 hover:bg-surface-hover', path === dir ? 'font-medium text-content' : 'text-content-secondary')}>{c}</button>
              </span>
            )
          })}
        </nav>
      )}

      {loading && <div className="flex items-center gap-2 py-8 text-sm text-content-tertiary"><Spinner size="sm" /> {t('backup.res.loading')}</div>}
      {error && <p role="alert" className="py-6 text-sm text-danger">{error}</p>}

      {manifest && !loading && (
        <div className="overflow-hidden rounded-lg border border-line">
          <div className="grid grid-cols-[28px_1fr_90px] items-center gap-2 border-b border-line bg-surface-elevated px-3 py-2 text-2xs font-medium uppercase tracking-wide text-content-tertiary sm:grid-cols-[28px_1fr_100px_170px_36px]">
            <span />
            <span>{t('backup.res.col.name')}</span>
            <span className="text-right">{t('backup.res.col.size')}</span>
            <span className="hidden sm:block">{t('backup.res.col.modified')}</span>
            <span className="hidden sm:block" />
          </div>
          <ul className="max-h-[52vh] divide-y divide-[var(--hairline)] overflow-auto">
            {subdirs.map((d) => (
              <li key={d} className="grid grid-cols-[28px_1fr_90px] items-center gap-2 px-3 py-2 hover:bg-surface-hover sm:grid-cols-[28px_1fr_100px_170px_36px]">
                <input type="checkbox" aria-label={nameOf(d)} checked={selected.has(`d:${d}`)} onChange={() => toggle(`d:${d}`)} className="h-4 w-4 accent-[var(--color-accent)]" />
                <button type="button" onClick={() => setDir(d)} className="flex min-w-0 items-center gap-2 text-left text-sm text-content">
                  <Folder className="h-4 w-4 shrink-0 text-content-tertiary" aria-hidden />
                  <span className="truncate">{nameOf(d)}</span>
                </button>
                <span className="text-right text-xs text-content-tertiary">—</span>
                <span className="hidden sm:block" />
                <span className="hidden sm:block" />
              </li>
            ))}
            {here.map((f) => (
              <li key={f.p} className="grid grid-cols-[28px_1fr_90px] items-center gap-2 px-3 py-2 hover:bg-surface-hover sm:grid-cols-[28px_1fr_100px_170px_36px]">
                <input type="checkbox" aria-label={nameOf(f.p)} checked={selected.has(`f:${f.p}`)} onChange={() => toggle(`f:${f.p}`)} className="h-4 w-4 accent-[var(--color-accent)]" />
                <span className="flex min-w-0 items-center gap-2 text-sm text-content">
                  <FileIcon className="h-4 w-4 shrink-0 text-content-tertiary" aria-hidden />
                  <span className="min-w-0">
                    <span className="block truncate">{q ? f.p : nameOf(f.p)}</span>
                    {f.k && <span className="block truncate text-2xs text-warning">{t('backup.res.keptPrevious')}</span>}
                  </span>
                </span>
                <span className="num text-right text-xs text-content-secondary">{formatBytes(f.s)}</span>
                <span className="hidden truncate text-xs text-content-tertiary sm:block">{f.m ? fmt.dateTime(f.m) : '—'}</span>
                <span className="hidden sm:block">
                  <IconButton label={t('backup.res.history')} size="sm" onClick={() => setHistory(f)}>
                    <History className="h-4 w-4" />
                  </IconButton>
                </span>
              </li>
            ))}
            {!subdirs.length && !here.length && (
              <li className="px-3 py-8 text-center text-sm text-content-tertiary">{q ? t('backup.res.noMatch') : t('backup.res.emptyFolder')}</li>
            )}
          </ul>
        </div>
      )}

      {manifest && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-content-secondary">
            {selected.size ? t('backup.res.selected', { count: chosen.length, size: formatBytes(chosen.reduce((n, f) => n + f.s, 0)) }) : ''}
          </span>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              onClick={() => { const r = request(manifest.files, { dirs: manifest.dirs }); if (r) onRestore(r) }}
            >
              {t('backup.res.restoreAll')}
            </Button>
            <Button
              variant="primary"
              disabled={!chosen.length}
              onClick={() => { const r = request(chosen); if (r) onRestore(r) }}
            >
              {t('backup.res.restoreSelected')}
            </Button>
          </div>
        </div>
      )}

      <FileHistory
        planId={planId}
        file={history}
        onClose={() => setHistory(null)}
        onRestore={(v) => {
          setHistory(null)
          onRestore({ planId, planName, snapshotId: v.snapshotId, createdAt: v.createdAt, manifest: v.manifest, files: [v.file] })
        }}
      />
    </div>
  )
}

function FileHistory({ planId, file, onClose, onRestore }: {
  planId: string
  file: ManifestFile | null
  onClose: () => void
  onRestore: (v: FileVersion) => void
}) {
  const { t } = useLanguage()
  const fmt = useFormat()
  const [versions, setVersions] = useState<FileVersion[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!file) return
    let live = true
    setVersions(null)
    setError('')
    backupStore.fileHistory(planId, file.p)
      .then((v) => { if (live) setVersions(v) })
      .catch(() => { if (live) setError(t('backup.res.openError')) })
    return () => { live = false }
  }, [planId, file, t])

  return (
    <Dialog open={!!file} onClose={onClose} title={t('backup.hist.title', { name: file ? nameOf(file.p) : '' })} description={file?.p}>
      {!versions && !error && <div className="flex items-center gap-2 py-6 text-sm text-content-tertiary"><Spinner size="sm" /> {t('backup.hist.loading')}</div>}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {versions && (
        <>
          <ul className="divide-y divide-[var(--hairline)]">
            {versions.map((v) => (
              <li key={v.snapshotId} className="flex items-center justify-between gap-3 py-2.5">
                <span className="min-w-0">
                  <span className="block text-sm text-content">{fmt.dateTime(v.createdAt)}</span>
                  <span className="block text-xs text-content-tertiary">{formatBytes(v.file.s)}{v.file.m ? ` · ${fmt.dateTime(v.file.m)}` : ''}</span>
                </span>
                <Button size="sm" variant="secondary" onClick={() => onRestore(v)}>{t('backup.hist.restore')}</Button>
              </li>
            ))}
          </ul>
          {versions.length <= 1 && <p className="mt-2 text-xs text-content-tertiary">{t('backup.hist.empty')}</p>}
        </>
      )}
    </Dialog>
  )
}
