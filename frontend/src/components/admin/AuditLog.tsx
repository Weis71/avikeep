import { Fragment, useEffect, useRef, useState } from 'react'
import { ChevronRight, Download, Eye, ScrollText, ShieldAlert, ShieldCheck } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { adminSpacesApi, auditApi, type AuditEntry, type AuditFilter, type Visit } from '../../api'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { useToast } from '../../context/ToastContext'
import type { TranslationKey } from '../../i18n'
import { useAnswer } from '../../hooks/useAnswer'
import { usePages } from '../../hooks/usePages'
import { actionText } from '../../utils/actions'
import { adminErrorText } from '../../utils/adminError'
import { deviceText, whereText } from '../../utils/device'
import { ADMIN, auditPath } from '../../utils/places'
import { roleText } from '../../utils/roles'
import { saveAddress } from '../../utils/saveAddress'
import { count } from '../spacelens/format'
import { Badge, Button, Chip, Dropdown, EmptyState, Input, Select, TabBar, cn } from '../ui'
import { auditReasonText } from './auditReason'
import { dayBounds } from './dates'
import { AdminPage, CELL, Facts, Missing, ROW, SearchField, Table, useFilters } from './kit'

type Tab = 'log' | 'visits'

/** What happened on the server and who did it, and when administrators opened
 *  files that are not their own. */
export default function AuditLog({ tab }: { tab: Tab }) {
  const { t } = useLanguage()
  const navigate = useNavigate()
  return (
    <AdminPage title={t('admin.audit')} description={t('admin.audit.about')} testId="admin-audit-page">
      <TabBar<Tab>
        tabs={[{ key: 'log', label: t('admin.audit.everything') }, { key: 'visits', label: t('admin.audit.visits') }]}
        value={tab} onChange={(key) => navigate(key === 'log' ? ADMIN.audit : ADMIN.visits)} label={t('admin.audit')} idBase="audit"
      />
      <div role="tabpanel" id={`audit-panel-${tab}`} aria-labelledby={`audit-tab-${tab}`} className="space-y-4">
        {tab === 'log' ? <Log /> : <Visits />}
      </div>
    </AdminPage>
  )
}

// ── The log ─────────────────────────────────────────────────────────────────

const SHOWN = ['q', 'actions', 'result', 'from', 'to', 'actor', 'about', 'space', 'visit'] as const
type Row = AuditEntry & { id: string }

function Log() {
  const { t } = useLanguage()
  const { values, set, any } = useFilters(SHOWN)
  const [kinds, setKinds] = useState<string[]>([])
  useEffect(() => { auditApi.actions().then(({ data }) => setKinds(data.actions)).catch(() => {}) }, []) // the log can be read without
  const filter: AuditFilter = { ...values, ...dayBounds(values.from, values.to) }
  // The log grows at the top while one reads, so the next page starts after the
  // last entry one has, and not after so many.
  const last = useRef(new Map<number, number>())
  const list = usePages<Row, { items: Row[]; more: boolean }>(JSON.stringify(filter), async (offset, limit) => {
    if (offset === 0) last.current.clear()
    const { data } = await auditApi.list(filter, last.current.get(offset), limit)
    const items = data.entries.map((e) => ({ ...e, id: String(e.seq) }))
    if (items.length) last.current.set(offset + items.length, items[items.length - 1].seq)
    return { items, more: data.more }
  }, 50, 200)

  const kind = (action: string) => ({ value: action, label: actionText(action, t) })
  const options = kinds.map(kind).sort((a, b) => a.label.localeCompare(b.label))
  if (values.actions && !kinds.includes(values.actions)) options.unshift(kind(values.actions))

  return (
    <>
      <Intact />
      <div className="flex flex-wrap items-center gap-2">
        <SearchField value={values.q} onChange={(q) => set({ q })} label={t('admin.audit.search')} className="min-w-[14rem] flex-1" />
        <Select
          id="audit-action" aria-label={t('admin.audit.what')} value={values.actions} onChange={(e) => set({ actions: e.target.value })} containerClassName="w-56"
          options={[{ value: '', label: t('admin.audit.anyAction') }, ...options]}
        />
        <Select
          id="audit-result" aria-label={t('admin.audit.result')} value={values.result} onChange={(e) => set({ result: e.target.value })} containerClassName="w-40"
          options={[
            { value: '', label: t('admin.audit.anyResult') }, { value: 'success', label: t('admin.audit.success') },
            { value: 'failure', label: t('admin.audit.failure') }, { value: 'denied', label: t('admin.audit.denied') },
          ]}
        />
        <Dropdown
          label={t('admin.export')}
          items={(['csv', 'jsonl'] as const).map((format) => ({
            id: format, label: t(format === 'csv' ? 'admin.audit.csv' : 'admin.audit.jsonl'), onSelect: () => saveAddress(auditApi.exportAddress(format, filter)),
          }))}
          trigger={(props) => <Button {...props} id="audit-export" leadingIcon={<Download className="h-4 w-4" />}>{t('admin.export')}</Button>}
        />
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-content-tertiary">
        <label className="flex items-center gap-2">
          {t('admin.audit.from')}
          <Input id="audit-from" type="date" size="sm" value={values.from} max={values.to || undefined} onChange={(e) => set({ from: e.target.value })} containerClassName="w-36" />
        </label>
        <label className="flex items-center gap-2">
          {t('admin.audit.to')}
          <Input id="audit-to" type="date" size="sm" value={values.to} min={values.from || undefined} onChange={(e) => set({ to: e.target.value })} containerClassName="w-36" />
        </label>
        <Narrowed values={values} entries={list.items} onDrop={(name) => set({ [name]: '' })} />
        {any && <Button size="sm" variant="ghost" onClick={() => set(Object.fromEntries(SHOWN.map((name) => [name, ''])))}>{t('admin.audit.showAll')}</Button>}
      </div>
      {list.error || list.loading ? <Missing error={list.error} onRetry={list.reload} busy={list.busy} rows={8} />
        : list.items.length === 0 ? <EmptyState icon={<ScrollText className="h-6 w-6" />} title={t('admin.nothingFound')} /> : (
          <>
            <Table
              label={t('admin.audit')} busy={list.busy}
              columns={[
                { label: t('admin.audit.what') },
                { label: t('admin.audit.who'), className: 'hidden w-[25%] md:table-cell' },
                { label: t('admin.place'), className: 'hidden w-[20%] lg:table-cell' },
                { label: t('admin.audit.when'), className: 'hidden w-[19%] sm:table-cell' },
              ]}
            >
              {list.items.map((e) => <Entry key={e.seq} entry={e} />)}
            </Table>
            {list.more && <div className="flex justify-center"><Button size="sm" onClick={list.loadMore} loading={list.busy}>{t('common.showMore')}</Button></div>}
          </>
        )}
    </>
  )
}

/** What the address narrows the log to, said in words. The names come from the
 *  entries themselves, so they are right for accounts that are gone as well. */
function Narrowed({ values, entries, onDrop }: { values: Record<(typeof SHOWN)[number], string>; entries: AuditEntry[]; onDrop: (name: (typeof SHOWN)[number]) => void }) {
  const { t } = useLanguage()
  const named = (id: string) => entries.find((e) => e.actor_id === id)?.actor_email || entries.find((e) => e.target_id === id)?.target_label
  const chips: [(typeof SHOWN)[number], string][] = []
  const add = (name: (typeof SHOWN)[number], known: TranslationKey, unknown: TranslationKey, who?: string) => {
    if (values[name]) chips.push([name, who ? t(known, { name: who }) : t(unknown)])
  }
  add('actor', 'admin.audit.byOne', 'admin.audit.byOneUnnamed', named(values.actor))
  add('about', 'admin.audit.aboutOne', 'admin.audit.aboutOneUnnamed', named(values.about))
  add('space', 'admin.audit.inSpace', 'admin.audit.inSpaceUnnamed', entries.find((e) => e.target_type === 'space' && e.target_id === values.space)?.target_label)
  add('visit', 'admin.audit.inVisit', 'admin.audit.inVisitUnnamed', entries.find((e) => e.visit_id === values.visit)?.actor_email)
  return <>{chips.map(([name, text]) => <Chip key={name} selected onRemove={() => onDrop(name)}>{text}</Chip>)}</>
}

export function whoText(e: AuditEntry, t: ReturnType<typeof useLanguage>['t']): string {
  return e.actor_email || (e.actor_role ? roleText(e.actor_role, t) : t(e.ip ? 'admin.audit.nobody' : 'admin.audit.server'))
}

function Entry({ entry: e }: { entry: AuditEntry }) {
  const { t } = useLanguage()
  const fmt = useFormat()
  const [open, setOpen] = useState(false)
  const who = whoText(e, t)
  return (
    <Fragment>
      <tr data-seq={e.seq} data-action={e.action} className={cn(ROW, open && 'bg-surface-hover')}>
        <td className="max-w-0 px-4 py-2.5">
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full min-w-0 items-start gap-2.5 text-left">
            <ChevronRight className={cn('mt-0.5 h-4 w-4 shrink-0 text-content-tertiary transition-transform duration-fast', open && 'rotate-90')} aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="flex min-w-0 items-center gap-2">
                <span className="truncate text-sm font-medium text-content">{actionText(e.action, t)}</span>
                {e.result !== 'success' && <Badge tone={e.result === 'denied' ? 'danger' : 'warning'}>{t(e.result === 'denied' ? 'admin.audit.denied' : 'admin.audit.failure')}</Badge>}
              </span>
              {e.target_label && <span className="block truncate text-xs text-content-tertiary">{e.target_label}</span>}
              <span className="block truncate text-xs text-content-tertiary md:hidden">{who}</span>
              <span className="block truncate text-xs text-content-tertiary sm:hidden">{fmt.dateTime(e.at)}</span>
            </span>
          </button>
        </td>
        <td className={cn(CELL, 'hidden truncate md:table-cell')} title={who}>{who}</td>
        <td className={cn(CELL, 'hidden truncate lg:table-cell')}>{whereText(e.location, t) || e.ip}</td>
        <td className={cn(CELL, 'num hidden truncate sm:table-cell')}>{fmt.dateTime(e.at)}</td>
      </tr>
      {open && (
        <tr>
          <td colSpan={4} className="bg-surface-base px-4 pb-5 pt-4 sm:pl-11"><Details entry={e} /></td>
        </tr>
      )}
    </Fragment>
  )
}

function Details({ entry: e }: { entry: AuditEntry }) {
  const { t } = useLanguage()
  const facts: [string, string][] = [
    [t('admin.audit.number'), String(e.seq)],
    [t('admin.audit.exactly'), e.at],
    [t('admin.audit.who'), whoText(e, t)],
    [t('admin.role'), e.actor_role && roleText(e.actor_role, t)],
    [t('admin.audit.address'), e.ip],
    [t('admin.place'), whereText(e.location, t)],
    [t('admin.device'), deviceText(e.device)],
    [t('admin.audit.target'), e.target_label],
    ['target_id', e.target_id],
    // As the server wrote them: they are for whoever looks closely.
    ...Object.entries(e.details).map(([name, value]): [string, string] => [name, typeof value === 'object' ? JSON.stringify(value) : String(value)]),
  ]
  const more: [string, Partial<Record<'actor' | 'space' | 'visit' | 'actions', string>>][] = [
    [t('admin.audit.more.actor'), { actor: e.actor_id }],
    [t('admin.audit.more.action'), { actions: e.action }],
    [t('admin.audit.more.space'), { space: e.space_id }],
    [t('admin.audit.more.visit'), { visit: e.visit_id }],
  ]
  return (
    <div className="space-y-4">
      <Facts facts={facts.filter(([, value]) => value)} />
      <p className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs">
        {more.filter(([, filter]) => Object.values(filter)[0]).map(([label, filter]) => (
          <Link key={label} to={auditPath(filter)} className="font-medium text-content-secondary underline underline-offset-4 hover:text-content">{label}</Link>
        ))}
      </p>
    </div>
  )
}

// ── Whether the log is what was written ─────────────────────────────────────

/** Every entry is signed and tied to the one before it; the server checks them
 *  all once a day, and whenever somebody asks. */
function Intact() {
  const { t, currentLanguage: lang } = useLanguage()
  const fmt = useFormat()
  const { showToast } = useToast()
  const [running, setRunning] = useState(false)
  const check = useAnswer('check', auditApi.lastCheck, running ? 2 : 0)
  const now = check.data
  useEffect(() => { if (now) setRunning(now.running) }, [now])
  const start = async () => {
    try {
      await auditApi.startCheck()
      setRunning(true)
    } catch (err) {
      showToast(adminErrorText(err, t), 'error')
    }
  }
  const report = now?.last?.report
  const bad = !!now?.last && !report?.ok
  const text = !now ? '' : !now.last ? t('admin.check.never')
    : !report ? t('admin.check.failed', { when: fmt.relative(now.last.at) })
      : report.ok ? t('admin.check.good', { when: fmt.relative(now.last.at), n: count(report.checked, lang) })
        : t('admin.check.bad', { why: auditReasonText(report.reason ?? '', t), n: report.at ?? 0 })
  const Icon = bad ? ShieldAlert : ShieldCheck
  return (
    <div
      data-testid="audit-check" data-state={!now?.last ? 'none' : bad ? 'bad' : 'good'} role={bad ? 'alert' : undefined}
      className={cn('flex min-h-[3.25rem] flex-wrap items-center gap-3 rounded-xl border px-4 py-2.5 text-sm', bad ? 'border-danger-border bg-danger-soft text-content' : 'border-line bg-surface text-content-secondary')}
    >
      <Icon className={cn('h-4 w-4 shrink-0', bad ? 'text-danger' : now?.last ? 'text-success' : 'text-content-tertiary')} aria-hidden />
      <span className="min-w-0 flex-1">{check.error ? adminErrorText(check.error, t) : running ? t('admin.check.running') : text}</span>
      <Button size="sm" id="audit-check-now" onClick={() => void start()} loading={running} title={t('admin.check.hint')}>{t('admin.check.now')}</Button>
    </div>
  )
}

// ── Files opened by administrators ──────────────────────────────────────────

const endOf = (v: Visit) => v.ended_at ?? (new Date(v.expires_at) <= new Date() ? v.expires_at : null)

function Visits() {
  const { t } = useLanguage()
  const fmt = useFormat()
  const { data, error, busy, reload } = useAnswer('visits', adminSpacesApi.visits)
  if (!data) return <Missing error={error} onRetry={reload} busy={busy} rows={6} />
  if (data.visits.length === 0) return <EmptyState icon={<Eye className="h-6 w-6" />} title={t('admin.visits.none')} description={t('admin.visits.noneHint')} />
  return (
    <Table
      label={t('admin.audit.visits')}
      columns={[
        { label: t('admin.visits.files') },
        { label: t('admin.visits.reason'), className: 'hidden w-[32%] md:table-cell' },
        { label: t('admin.audit.when'), className: 'hidden w-[24%] sm:table-cell' },
        { label: t('table.actions'), className: 'w-36', hidden: true },
      ]}
    >
      {data.visits.map((v) => {
        const end = endOf(v)
        return (
          <tr key={v.id} data-visit={v.id} className={ROW}>
            <td className="max-w-0 px-4 py-2.5">
              <p className="flex min-w-0 items-center gap-2"><span className="truncate text-sm font-medium text-content">{v.space}</span>{!end && <Badge tone="warning">{t('admin.visits.open')}</Badge>}</p>
              <p className="truncate text-xs text-content-tertiary">{t('admin.visits.by', { name: v.administrator || t('admin.visits.gone') })}</p>
              <p className="truncate text-xs text-content-tertiary md:hidden">{v.reason}</p>
            </td>
            <td className={cn(CELL, 'hidden break-words md:table-cell')}>{v.reason}</td>
            <td className={cn(CELL, 'hidden sm:table-cell')}>
              <span className="block">{fmt.dateTime(v.created_at)}</span>
              <span className="block text-xs text-content-tertiary">{end ? t('admin.visits.until', { when: fmt.time(end) }) : t('admin.visits.atMost', { when: fmt.time(v.expires_at) })}</span>
            </td>
            <td className="px-3 py-2 text-right"><Link to={auditPath({ visit: v.id })} className="text-xs font-medium text-content-secondary underline underline-offset-4 hover:text-content">{t('admin.visits.what')}</Link></td>
          </tr>
        )
      })}
    </Table>
  )
}
