import { useState, type ReactNode } from 'react'
import { Mail } from 'lucide-react'
import { serverApi, type LoadPoint, type SystemState } from '../../api'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { useToast } from '../../context/ToastContext'
import { useAnswer } from '../../hooks/useAnswer'
import { adminErrorText } from '../../utils/adminError'
import { formatBytes } from '../../utils/format'
import { count, percent } from '../spacelens/format'
import { ColumnChart, DataTable, RankRow } from '../spacelens/ui'
import { PARTS, PART_STATE } from '../support/serverParts'
import { Button, Card, CardHeader, Notice } from '../ui'
import { AdminPage, Facts, Missing } from './kit'

const AGAIN = 10 // seconds

/** How the server is doing. The page looks again by itself. */
export default function Server() {
  const { t } = useLanguage()
  const { data, error, busy, reload } = useAnswer('system', serverApi.state, AGAIN)
  return (
    <AdminPage title={t('admin.server')} description={t('admin.server.about')} testId="admin-server-page">
      {!data ? <Missing error={error} onRetry={reload} busy={busy} rows={5} /> : (
        <>
          <div className="grid items-start gap-5 lg:grid-cols-2">
            <div className="space-y-5"><Parts data={data} /><Storage data={data} /><MailCard data={data} /></div>
            <div className="space-y-5"><Load data={data} /><Requests data={data} /><Equipment data={data} /></div>
          </div>
          <AI />
        </>
      )}
    </AdminPage>
  )
}

function Section({ title, description, actions, children, testId }: { title: string; description?: string; actions?: ReactNode; children: ReactNode; testId?: string }) {
  return <Card padding="lg" data-testid={testId}><CardHeader title={title} description={description} actions={actions} /><div className="mt-4">{children}</div></Card>
}

function Parts({ data: { components } }: { data: SystemState }) {
  const { t } = useLanguage()
  return (
    <Section title={t('sc.status.components')} testId="server-parts">
      <ul className="space-y-2">
        {components.map((c) => {
          const part = PARTS[c.id]
          const state = PART_STATE[c.status]
          return (
            <li key={c.id} data-part={c.id} data-state={c.status} className="flex items-center gap-3 rounded-lg border border-line-subtle bg-surface-elevated p-3">
              {part && <part.icon className="h-4 w-4 shrink-0 text-content-tertiary" aria-hidden />}
              <span className="min-w-0 flex-1 truncate text-sm text-content">{part ? t(part.name) : c.id}</span>
              <span className="num shrink-0 text-xs text-content-tertiary">{t('sc.status.latency', { ms: c.latency_ms })}</span>
              <span className="flex shrink-0 items-center gap-1.5 text-xs font-medium" style={{ color: state.tone }}>
                <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: state.tone }} />{t(state.key)}
              </span>
            </li>
          )
        })}
      </ul>
    </Section>
  )
}

/** The middle of every few samples: the server keeps one for every two
 *  seconds, more than there is room for. */
function thinned(history: LoadPoint[], most = 50): LoadPoint[] {
  const step = Math.max(1, Math.ceil(history.length / most))
  const out: LoadPoint[] = []
  for (let i = 0; i < history.length; i += step) {
    const some = history.slice(i, i + step)
    const mean = (of: (p: LoadPoint) => number) => some.reduce((sum, p) => sum + of(p), 0) / some.length
    out.push({ t: some[some.length - 1].t, cpu: mean((p) => p.cpu), mem: mean((p) => p.mem), rx: mean((p) => p.rx), tx: mean((p) => p.tx) })
  }
  return out
}

function Load({ data: { load, history } }: { data: SystemState }) {
  const { t } = useLanguage()
  const fmt = useFormat()
  if (!load?.available) return <Section title={t('admin.server.load')}><p className="text-sm text-content-tertiary">{t('admin.server.noLoad')}</p></Section>
  const points = thinned(history)
  const of = (used: number, total: number) => `${formatBytes(used, 1)} / ${formatBytes(total, 1)}`
  return (
    <Section title={t('admin.server.load')} testId="server-load">
      <div className="space-y-1">
        <RankRow label={t('admin.server.cpu')} sub={t('admin.server.cores', { n: load.num_cpu })} value={`${Math.round(load.cpu_percent)}%`} share={load.cpu_percent / 100} />
        <RankRow label={t('admin.server.memory')} value={of(load.mem_used_bytes, load.mem_total_bytes)} share={load.mem_percent / 100} />
        <RankRow label={t('admin.server.disk')} value={of(load.disk_used_bytes, load.disk_total_bytes)} share={load.disk_percent / 100} />
      </div>
      {points.length > 1 && (
        <figure className="mt-5">
          <figcaption className="mb-1 text-xs font-medium text-content-secondary">{t('admin.server.cpuLately')}</figcaption>
          <ColumnChart
            label={t('admin.server.cpuLately')} format={(v) => `${Math.round(v)}%`} height={76}
            points={points.map((p, i) => ({ key: p.t, label: fmt.time(p.t), title: fmt.time(p.t), value: p.cpu, tick: i === 4 || i === points.length - 5 }))}
          />
        </figure>
      )}
    </Section>
  )
}

function Requests({ data: { requests: r, live } }: { data: SystemState }) {
  const { t, currentLanguage: lang } = useLanguage()
  const n = (value: number) => count(value, lang)
  const ms = (value: number) => t('admin.server.ms', { n: n(Math.round(value)) })
  return (
    <Section title={t('admin.server.requests')} description={t('admin.server.requestsHint')} testId="server-requests">
      <Facts
        facts={[
          [t('admin.server.answered'), n(r.total)],
          [t('admin.server.failed'), r.total > 0 ? `${n(r.status_5xx)} (${percent(r.status_5xx, r.total)}%)` : '0'],
          [t('admin.server.usually'), ms(r.avg_latency_ms)],
          [t('admin.server.slow'), ms(r.p95_latency_ms)],
          [t('admin.server.sinceStart'), n(r.total_since_boot)],
          [t('admin.server.windows'), n(live)],
        ]}
      />
      {r.top_paths.length > 0 && (
        <details className="mt-5">
          <summary className="cursor-pointer text-xs font-medium text-content-secondary hover:text-content">{t('admin.server.paths')}</summary>
          <div className="mt-3">
            <DataTable
              head={[t('admin.server.path'), t('admin.server.number'), t('admin.server.errors'), t('admin.server.usually')]}
              rows={r.top_paths.map((p) => [p.path, n(p.count), n(p.errors), ms(p.avg_ms)])}
            />
          </div>
        </details>
      )}
    </Section>
  )
}

function Storage({ data: { storage, database } }: { data: SystemState }) {
  const { t, currentLanguage: lang } = useLanguage()
  const waiting = storage.waiting_for_deletion ?? 0
  return (
    <Section title={t('admin.storage')} testId="server-storage">
      <div className="space-y-4">
        {storage.disk?.shortage && <Notice tone={storage.disk.shortage === 'critical' ? 'danger' : 'warning'}>{t(storage.disk.shortage === 'critical' ? 'admin.server.full' : 'admin.server.nearlyFull')}</Notice>}
        <Facts
          facts={[
            [t('admin.server.place'), storage.disk ? t('admin.server.ownDisk') : storage.name],
            ...(storage.disk ? [[t('admin.server.free'), t('admin.fact.freeOf', { free: formatBytes(storage.disk.free_bytes, 1), total: formatBytes(storage.disk.total_bytes, 1) })] as [string, string]] : []),
            [t('admin.server.database'), formatBytes(database.size_bytes, 1)],
            [t('admin.server.waiting'), count(waiting, lang)],
          ]}
        />
      </div>
    </Section>
  )
}

function MailCard({ data: { mail } }: { data: SystemState }) {
  const { t } = useLanguage()
  const { user, can } = useAuth()
  const { showToast } = useToast()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const test = async () => {
    setBusy(true)
    setError('')
    try {
      await serverApi.testMail()
      showToast(t('admin.mail.sent', { email: user!.email }))
    } catch (err) {
      setError(adminErrorText(err, t))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Section
      title={t('admin.mail')} testId="server-mail"
      actions={mail.delivers && can('settings.manage') && <Button id="test-mail" size="sm" leadingIcon={<Mail className="h-3.5 w-3.5" />} onClick={() => void test()} loading={busy}>{t('admin.mail.test')}</Button>}
    >
      <div className="space-y-3">
        {mail.delivers ? <p className="text-sm text-content-secondary">{t('admin.mail.by', { how: mail.how })}</p> : <Notice tone="warning">{t('admin.mail.none')}</Notice>}
        {error && <Notice tone="danger">{error}</Notice>}
      </div>
    </Section>
  )
}

function Equipment({ data }: { data: SystemState }) {
  const { t } = useLanguage()
  const fmt = useFormat()
  const has = (yes: boolean) => t(yes ? 'admin.on' : 'admin.off')
  return (
    <Section title={t('admin.server.itself')}>
      <Facts
        facts={[
          [t('admin.server.version'), `AVIkeep ${data.version}`],
          [t('admin.server.started'), fmt.dateTime(data.started_at)],
          [t('admin.person.passkeys'), has(data.passkeys)],
          [t('admin.server.captcha'), data.captcha === 'turnstile' ? 'Cloudflare Turnstile' : t('admin.off')],
          [t('admin.server.office'), has(data.office)],
          ['Go', data.go],
        ]}
      />
    </Section>
  )
}

function AI() {
  const { t, currentLanguage: lang } = useLanguage()
  const { data } = useAnswer('ai', serverApi.aiUse)
  const n = (value: number) => count(value, lang)
  if (!data || data.models.length === 0) return null
  return (
    <Section title={t('admin.ai')} description={t('admin.ai.hint', { days: data.days })} testId="server-ai">
      <DataTable
        head={[t('admin.ai.model'), t('admin.ai.turns'), t('admin.server.errors'), t('admin.ai.read'), t('admin.ai.written')]}
        rows={data.models.map((m) => [m.agent ? `${m.model} (${m.agent})` : m.model, n(m.turns), n(m.failed_turns), n(m.input_tokens), n(m.output_tokens)])}
      />
    </Section>
  )
}
