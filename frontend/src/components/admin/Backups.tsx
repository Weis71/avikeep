import { useEffect, useRef, useState } from 'react'
import { Archive, CheckCircle2, Eye, KeyRound, RefreshCw } from 'lucide-react'
import { companyApi, serverApi, type BackupKey, type BackupPlace, type BackupRun, type Settings } from '../../api'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { useToast } from '../../context/ToastContext'
import type { TranslationKey } from '../../i18n'
import { useAnswer } from '../../hooks/useAnswer'
import { adminErrorText } from '../../utils/adminError'
import { formatBytes } from '../../utils/format'
import SettingsCard from '../settings/SettingsCard'
import { count } from '../spacelens/format'
import { Badge, Button, Dialog, EmptyState, Input, Notice, Select, Spinner, Switch, cn } from '../ui'
import { backupReasonText } from './backupReason'
import { AdminPage, CELL, Code, Doing, Facts, Missing, ROW, Table, useWindow } from './kit'
import { wholeNumber } from './numbers'
import { reloadOverview } from './overviewStore'

/** Backups of the whole server: where they go, when, and the key that opens
 *  them. For owners only. */
export default function Backups() {
  const { t } = useLanguage()
  const { showToast } = useToast()
  const [running, setRunning] = useState(false)
  const { data, error, busy, reload } = useAnswer('backups', serverApi.backups, running ? 3 : 0)
  const settings = useAnswer('settings', companyApi.settings)
  const [starting, setStarting] = useState(false)
  const anew = useWindow<true>()

  const latest = data?.runs[0]
  const was = useRef(false)
  useEffect(() => {
    if (!latest) return
    const now = latest.state === 'running'
    setRunning(now)
    if (was.current && !now) {
      showToast(latest.state === 'done' ? t('admin.backup.made') : backupReasonText(latest.reason, t), latest.state === 'done' ? 'success' : 'error')
      void reloadOverview()
    }
    was.current = now
  }, [latest, showToast, t])

  const start = async (newPlace = false) => {
    await serverApi.startBackup(newPlace)
    await reload()
  }
  const startNow = async () => {
    setStarting(true)
    try {
      await start()
    } catch (err) {
      showToast(adminErrorText(err, t), 'error')
    } finally {
      setStarting(false)
    }
  }

  return (
    <AdminPage
      title={t('admin.backups')} description={t('admin.backups.about')} testId="admin-backups-page"
      actions={<Button id="backup-now" variant="primary" leadingIcon={<Archive className="h-4 w-4" />} onClick={() => void startNow()} loading={starting || running} disabled={!data || !!data.place.problem}>{t('admin.backup.now')}</Button>}
    >
      {!data ? <Missing error={error} onRetry={reload} busy={busy} /> : (
        <>
          {latest?.state === 'failed' && (
            <Notice tone="danger" action={latest.reason === 'other_place' && <Button size="sm" onClick={() => anew.show(true)}>{t('admin.backup.newPlace')}</Button>}>
              {backupReasonText(latest.reason, t)}
              {latest.error && <span className="mt-1 block break-words font-mono text-xs opacity-80">{latest.error}</span>}
            </Notice>
          )}
          {settings.data && !settings.data.backups_on && <Notice tone="warning">{t('admin.todo.backupsOff')}</Notice>}
          <div className="grid items-start gap-5 lg:grid-cols-2">
            <div className="space-y-5">
              <Place place={data.place} />
              <Keys keys={data.keys} reload={reload} />
            </div>
            {settings.data ? <Schedule key={JSON.stringify(settings.data)} settings={settings.data} onSaved={settings.set} />
              : <Missing error={settings.error} onRetry={settings.reload} busy={settings.busy} />}
          </div>
          <Runs runs={data.runs} />
          <p className="max-w-[80ch] text-sm leading-relaxed text-content-tertiary">{t('admin.backup.restoreHint')} <code className="font-mono text-xs">./avikeep restore</code></p>
        </>
      )}
      {anew.about && (
        <Doing
          key={anew.key} open={anew.open} onClose={anew.hide} title={t('admin.backup.newPlaceTitle')} description={t('admin.backup.newPlaceText')} confirm={t('admin.backup.newPlace')}
          run={() => start(true)}
        />
      )}
    </AdminPage>
  )
}

function Place({ place }: { place: BackupPlace }) {
  const { t } = useLanguage()
  return (
    <SettingsCard title={t('admin.backup.place')} testId="backup-place">
      <div className="space-y-4">
        {place.problem ? (
          <Notice tone="danger">
            {t('admin.backup.why.place')}
            <span className="mt-1 block break-words font-mono text-xs opacity-80">{place.problem}</span>
          </Notice>
        ) : place.same_disk && <Notice tone="warning">{t('admin.backup.sameDisk')}</Notice>}
        {!place.problem && (
          <Facts
            facts={[
              place.path ? [t('admin.backup.folder'), <span key="path" className="break-all font-mono text-xs">{place.path}</span>] : [t('admin.server.place'), place.name],
              ...(place.disk ? [[t('admin.server.free'), t('admin.fact.freeOf', { free: formatBytes(place.disk.free_bytes, 1), total: formatBytes(place.disk.total_bytes, 1) })] as [string, string]] : []),
            ]}
          />
        )}
      </div>
    </SettingsCard>
  )
}

// ── The key ─────────────────────────────────────────────────────────────────

function Keys({ keys, reload }: { keys: BackupKey[]; reload: () => Promise<void> }) {
  const { t } = useLanguage()
  const fmt = useFormat()
  const { showToast } = useToast()
  const [shown, setShown] = useState<BackupKey[]>([])
  const doing = useWindow<'show' | 'new'>()
  const seeing = useWindow<true>()
  const now = keys[0]
  const show = async (ask: () => Promise<{ data: { keys: BackupKey[] } }>) => {
    setShown((await ask()).data.keys)
    seeing.show(true)
    void reload()
  }
  const saved = async (mark: string) => {
    try {
      await serverApi.backupKeySaved(mark)
      setShown((was) => was.map((k) => (k.mark === mark ? { ...k, saved_at: new Date().toISOString() } : k)))
      void reload()
      void reloadOverview()
    } catch (err) {
      showToast(adminErrorText(err, t), 'error')
    }
  }
  return (
    <SettingsCard title={t('admin.backup.key')} description={t('admin.backup.keyHint')} testId="backup-key">
      {now?.saved_at
        ? <p className="flex items-center gap-2 text-sm text-content"><CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden />{t('admin.backup.keySaved', { who: now.saved_by || t('admin.visits.gone'), when: fmt.date(now.saved_at) })}</p>
        : <Notice tone="warning">{t('admin.backup.keyUnsaved')}</Notice>}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button id="show-backup-key" leadingIcon={<Eye className="h-4 w-4" />} onClick={() => doing.show('show')}>{t('admin.backup.keyShow')}</Button>
        <Button id="new-backup-key" variant="ghost" leadingIcon={<RefreshCw className="h-4 w-4" />} onClick={() => doing.show('new')}>{t('admin.backup.keyNew')}</Button>
      </div>
      {doing.about && (
        <Doing
          key={`do ${doing.key}`} open={doing.open} onClose={doing.hide} danger={doing.about === 'new'}
          title={t(doing.about === 'show' ? 'admin.backup.keyShowTitle' : 'admin.backup.keyNewTitle')}
          description={t(doing.about === 'show' ? 'admin.backup.keyShowText' : 'admin.backup.keyNewText')}
          confirm={t(doing.about === 'show' ? 'admin.backup.keyShow' : 'admin.backup.keyNew')}
          run={() => show(doing.about === 'show' ? serverApi.showBackupKeys : serverApi.newBackupKey)}
        />
      )}
      {seeing.about && (
        <Dialog
          key={`see ${seeing.key}`} open={seeing.open} onClose={() => { seeing.hide(); setShown((was) => was.map((k) => ({ ...k, code: '' }))) }} dismissOnOverlayClick={false}
          title={t('admin.backup.key')} description={t('admin.backup.keyWrite')}
          footer={<Button onClick={() => { seeing.hide(); setShown((was) => was.map((k) => ({ ...k, code: '' }))) }}>{t('common.close')}</Button>}
        >
          <ul className="space-y-5 pt-1">
            {shown.map((k, i) => (
              <li key={k.mark} className="space-y-2">
                <p className="flex items-center gap-2 text-xs text-content-tertiary">
                  <KeyRound className="h-3.5 w-3.5" aria-hidden />
                  {k.retired_at ? t('admin.backup.keyOld', { from: fmt.date(k.made_at), to: fmt.date(k.retired_at) }) : t('admin.backup.keyNow', { date: fmt.date(k.made_at) })}
                </p>
                <Code value={k.code ?? ''} label={t('admin.backup.key')} testId={i === 0 ? 'backup-key-code' : undefined} />
                {k.saved_at ? <p className="flex items-center gap-1.5 text-xs text-success"><CheckCircle2 className="h-3.5 w-3.5" aria-hidden />{t('admin.backup.keyKept')}</p>
                  : <Button size="sm" id={i === 0 ? 'backup-key-saved' : undefined} onClick={() => void saved(k.mark)}>{t('admin.backup.keyKeep')}</Button>}
              </li>
            ))}
          </ul>
        </Dialog>
      )}
    </SettingsCard>
  )
}

// ── When, and how many are kept ─────────────────────────────────────────────

const KEPT = { backup_daily: [1, 365], backup_weekly: [0, 260], backup_monthly: [0, 120] } as const
type Kept = keyof typeof KEPT
const KEPT_NAME: Record<Kept, TranslationKey> = { backup_daily: 'admin.backup.daily', backup_weekly: 'admin.backup.weekly', backup_monthly: 'admin.backup.monthly' }

function Schedule({ settings, onSaved }: { settings: Settings; onSaved: (now: Settings) => void }) {
  const { t } = useLanguage()
  const fmt = useFormat()
  const { showToast } = useToast()
  const [on, setOn] = useState(settings.backups_on)
  const [hour, setHour] = useState(settings.backup_hour)
  const [kept, setKept] = useState<Record<Kept, string>>({ backup_daily: String(settings.backup_daily), backup_weekly: String(settings.backup_weekly), backup_monthly: String(settings.backup_monthly) })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const numbers = (Object.keys(KEPT) as Kept[]).map((name) => [name, wholeNumber(kept[name], KEPT[name][0], KEPT[name][1])] as const)
  const right = numbers.every(([, n]) => typeof n === 'number')
  const next = { ...settings, backups_on: on, backup_hour: hour, ...Object.fromEntries(numbers.filter(([, n]) => typeof n === 'number')) } as Settings
  const changed = JSON.stringify(next) !== JSON.stringify(settings) || !right
  // The server keeps the hour in UTC; people think in their own time.
  const today = new Date()
  const hours = Array.from({ length: 24 }, (_, h) => {
    const at = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate(), h))
    return { value: String(h), label: fmt.time(at.toISOString()), order: at.getHours() * 60 + at.getMinutes() }
  }).sort((a, b) => a.order - b.order)

  const save = async () => {
    setBusy(true)
    setError('')
    try {
      onSaved((await companyApi.saveSettings(next)).data)
      showToast(t('admin.saved'))
      void reloadOverview()
    } catch (err) {
      setError(adminErrorText(err, t))
      setBusy(false)
    }
  }
  return (
    <SettingsCard title={t('admin.backup.schedule')} testId="backup-schedule" badge={<Switch id="backups-on" label={t('admin.backup.schedule')} checked={on} onChange={setOn} />}>
      <div className="space-y-4">
        <Select
          id="backup-hour" label={t('admin.backup.hour')} hint={t('admin.backup.hourHint')} value={String(hour)} disabled={!on} onChange={(e) => setHour(Number(e.target.value))}
          options={hours.map(({ value, label }) => ({ value, label }))}
        />
        <div className="grid gap-4 sm:grid-cols-3">
          {numbers.map(([name, n]) => (
            <Input
              key={name} id={name.replace('_', '-')} label={t(KEPT_NAME[name])} value={kept[name]} inputMode="numeric" maxLength={3} disabled={!on} autoComplete="off"
              error={typeof n === 'number' ? undefined : t('admin.rule.range', { least: KEPT[name][0], most: KEPT[name][1] })}
              onChange={(e) => setKept((was) => ({ ...was, [name]: e.target.value }))}
            />
          ))}
        </div>
        <p className="text-xs leading-relaxed text-content-tertiary">{t('admin.backup.keptHint')}</p>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <Button id="save-schedule" variant="primary" onClick={() => void save()} loading={busy} disabled={!changed || !right}>{t('common.save')}</Button>
      </div>
    </SettingsCard>
  )
}

// ── The backups there are ───────────────────────────────────────────────────

const BY: Record<BackupRun['started_by'], TranslationKey> = { schedule: 'admin.backup.by.schedule', administrator: 'admin.backup.by.person', command: 'admin.backup.by.command' }

function Runs({ runs }: { runs: BackupRun[] }) {
  const { t, currentLanguage: lang } = useLanguage()
  const fmt = useFormat()
  if (runs.length === 0) return <EmptyState icon={<Archive className="h-6 w-6" />} title={t('admin.backup.none')} description={t('admin.backup.noneHint')} />
  const n = (value: number) => count(value, lang)
  return (
    <Table
      label={t('admin.backup.list')}
      columns={[
        { label: t('admin.audit.when') },
        { label: t('admin.backup.contents'), className: 'hidden w-[28%] sm:table-cell' },
        { label: t('admin.backup.new'), className: 'hidden w-[22%] md:table-cell' },
        { label: t('admin.backup.startedBy'), className: 'hidden w-[18%] lg:table-cell' },
      ]}
    >
      {runs.map((r) => (
        <tr key={r.id} data-backup={r.name} data-state={r.state} className={cn(ROW, r.removed_at && 'opacity-60')}>
          <td className="max-w-0 px-4 py-2.5">
            <p className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="text-sm font-medium text-content">{fmt.dateTime(r.started_at)}</span>
              {r.state === 'running' ? <span className="inline-flex items-center gap-1.5 text-xs text-content-secondary"><Spinner size="sm" />{t('admin.backup.running')}</span>
                : r.state === 'failed' ? <Badge tone="danger">{t('admin.backup.failed')}</Badge>
                  : r.removed_at ? <Badge>{t('admin.backup.removed')}</Badge>
                    : r.damaged > 0 ? <Badge tone="warning">{t('admin.backup.damaged', { n: n(r.damaged) })}</Badge> : <Badge tone="success">{t('admin.backup.good')}</Badge>}
            </p>
            <p className="truncate text-xs text-content-tertiary" title={r.error || r.name}>{r.state === 'failed' ? backupReasonText(r.reason, t) : r.name}</p>
          </td>
          <td className={cn(CELL, 'num hidden sm:table-cell')}>
            {r.state !== 'done' ? '—' : <>{formatBytes(r.file_bytes + r.database_bytes, 1)}<span className="block text-xs text-content-tertiary">{t('admin.backup.files', { n: n(r.files) })}</span></>}
          </td>
          <td className={cn(CELL, 'num hidden md:table-cell')}>
            {r.state !== 'done' ? '—' : <>{formatBytes(r.new_bytes, 1)}<span className="block text-xs text-content-tertiary">{t('admin.backup.files', { n: n(r.new_files) })}</span></>}
          </td>
          <td className={cn(CELL, 'hidden truncate lg:table-cell')}>{t(BY[r.started_by])}</td>
        </tr>
      ))}
    </Table>
  )
}
