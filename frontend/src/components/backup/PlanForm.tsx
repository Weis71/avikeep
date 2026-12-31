import type { ReactNode } from 'react'
import { cn, Input, Select, Textarea } from '../ui'
import { useLanguage } from '../../context/LanguageContext'
import { HOURLY_CHOICES } from '../../services/backup/schedule'
import { parsePatterns } from '../../services/backup/exclude'
import type { GuardLevel, Retention, Schedule } from '../../services/backup/types'
import { weekdayName } from './useBackup'

/** What the plan form edits. The wizard and the Settings tab share it. */
export interface PlanDraft {
  name: string
  schedule: Schedule
  retention: Retention
  guard: GuardLevel
  verifyAfterRun: boolean
  skipSystemFiles: boolean
  excludesText: string
  maxFileMB: number
  lockDays: number
  paused: boolean
}

export const LOCK_CHOICES = [0, 7, 30, 90]

export function defaultDraft(name = ''): PlanDraft {
  return {
    name,
    schedule: { kind: 'daily', time: '12:30', days: [1, 2, 3, 4, 5], everyHours: 4 },
    retention: { kind: 'smart', count: 30, days: 90 },
    guard: 'standard',
    verifyAfterRun: true,
    skipSystemFiles: true,
    excludesText: '',
    maxFileMB: 0,
    lockDays: 0,
    paused: false,
  }
}

export function draftExcludes(d: PlanDraft): string[] {
  return parsePatterns(d.excludesText)
}

/** A row of mutually exclusive choices. */
export function Segmented<V extends string | number>({
  value, options, onChange, label,
}: { value: V; options: { value: V; label: string }[]; onChange: (v: V) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={cn(
              'rounded-md border px-3 py-1.5 text-sm transition-colors duration-fast ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]',
              on
                ? 'border-[color:var(--sel-border)] bg-[color:var(--sel-bg)] text-[color:var(--sel-fg)] font-medium'
                : 'border-line bg-surface-elevated text-content-secondary hover:border-line-strong hover:text-content',
            )}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

export function FormSection({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-2.5">
      <h3 className="text-sm font-semibold text-content">{title}</h3>
      {children}
      {hint && <p className="text-xs leading-relaxed text-content-tertiary">{hint}</p>}
    </section>
  )
}

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-line accent-[var(--color-accent)]"
      />
      <span className="min-w-0">
        <span className="block text-sm text-content">{label}</span>
        {hint && <span className="mt-0.5 block text-xs text-content-tertiary">{hint}</span>}
      </span>
    </label>
  )
}

export function ScheduleFields({ draft, onChange }: { draft: PlanDraft; onChange: (d: PlanDraft) => void }) {
  const { t, currentLanguage } = useLanguage()
  const s = draft.schedule
  const set = (patch: Partial<Schedule>) => onChange({ ...draft, schedule: { ...s, ...patch } })
  const days = s.days ?? [1, 2, 3, 4, 5]
  const order = [1, 2, 3, 4, 5, 6, 0]
  return (
    <FormSection title={t('backup.set.when')} hint={s.kind === 'manual' ? undefined : t('backup.set.scheduleNote')}>
      <Segmented
        label={t('backup.set.when')}
        value={s.kind}
        onChange={(kind) => set({ kind })}
        options={[
          { value: 'manual', label: t('backup.set.manual') },
          { value: 'hourly', label: t('backup.set.hourly') },
          { value: 'daily', label: t('backup.set.daily') },
          { value: 'weekly', label: t('backup.set.weekly') },
        ]}
      />
      {s.kind === 'hourly' && (
        <Select
          label={t('backup.set.every')}
          containerClassName="max-w-[220px]"
          value={String(s.everyHours ?? 4)}
          onChange={(e) => set({ everyHours: Number(e.target.value) })}
          options={HOURLY_CHOICES.map((h) => ({ value: String(h), label: h === 1 ? t('backup.schedule.hourly1') : t('backup.set.hours', { count: h }) }))}
        />
      )}
      {(s.kind === 'daily' || s.kind === 'weekly') && (
        <div className="flex flex-wrap items-end gap-4">
          <Input
            label={t('backup.set.at')}
            type="time"
            containerClassName="w-[140px]"
            value={s.time ?? '12:30'}
            onChange={(e) => set({ time: e.target.value || '12:30' })}
          />
          {s.kind === 'weekly' && (
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-content-secondary">{t('backup.set.on')}</span>
              <div className="flex flex-wrap gap-1" role="group" aria-label={t('backup.set.on')}>
                {order.map((d) => {
                  const on = days.includes(d)
                  return (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={on}
                      onClick={() => {
                        const next = on ? days.filter((x) => x !== d) : [...days, d]
                        if (next.length) set({ days: next })
                      }}
                      className={cn(
                        'h-9 min-w-[44px] rounded-md border px-2 text-sm transition-colors duration-fast',
                        on
                          ? 'border-[color:var(--sel-border)] bg-[color:var(--sel-bg)] text-[color:var(--sel-fg)] font-medium'
                          : 'border-line bg-surface-elevated text-content-secondary hover:text-content',
                      )}
                    >
                      {weekdayName(d, currentLanguage)}
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </FormSection>
  )
}

export function HistoryFields({ draft, onChange }: { draft: PlanDraft; onChange: (d: PlanDraft) => void }) {
  const { t } = useLanguage()
  const r = draft.retention
  const set = (patch: Partial<Retention>) => onChange({ ...draft, retention: { ...r, ...patch } })
  return (
    <FormSection title={t('backup.set.history')} hint={r.kind === 'smart' ? t('backup.set.smartHint') : undefined}>
      <Segmented
        label={t('backup.set.history')}
        value={r.kind}
        onChange={(kind) => set({ kind })}
        options={[
          { value: 'smart', label: t('backup.set.smart') },
          { value: 'count', label: t('backup.set.count', { count: r.count ?? 30 }) },
          { value: 'days', label: t('backup.set.days', { count: r.days ?? 90 }) },
          { value: 'forever', label: t('backup.set.forever') },
        ]}
      />
      {r.kind === 'count' && (
        <Input
          type="number" min={1} max={1000} containerClassName="max-w-[160px]"
          aria-label={t('backup.set.history')}
          value={r.count ?? 30}
          onChange={(e) => set({ count: Math.max(1, Math.min(1000, Number(e.target.value) || 1)) })}
        />
      )}
      {r.kind === 'days' && (
        <Input
          type="number" min={1} max={3650} containerClassName="max-w-[160px]"
          aria-label={t('backup.set.history')}
          value={r.days ?? 90}
          onChange={(e) => set({ days: Math.max(1, Math.min(3650, Number(e.target.value) || 1)) })}
        />
      )}
    </FormSection>
  )
}

export function ProtectionFields({ draft, onChange }: { draft: PlanDraft; onChange: (d: PlanDraft) => void }) {
  const { t } = useLanguage()
  return (
    <div className="space-y-6">
      <FormSection title={t('backup.set.lock')} hint={t('backup.set.lockHint')}>
        <Segmented
          label={t('backup.set.lock')}
          value={draft.lockDays}
          onChange={(lockDays) => onChange({ ...draft, lockDays })}
          options={LOCK_CHOICES.map((d) => ({ value: d, label: d === 0 ? t('backup.set.lockOff') : t('backup.set.lockDays', { count: d }) }))}
        />
      </FormSection>
      <FormSection title={t('backup.set.guard')} hint={t('backup.set.guardHint')}>
        <Segmented
          label={t('backup.set.guard')}
          value={draft.guard}
          onChange={(guard) => onChange({ ...draft, guard })}
          options={[
            { value: 'standard', label: t('backup.set.guardStandard') },
            { value: 'strict', label: t('backup.set.guardStrict') },
            { value: 'off', label: t('backup.set.guardOff') },
          ]}
        />
      </FormSection>
      <Toggle checked={draft.verifyAfterRun} onChange={(verifyAfterRun) => onChange({ ...draft, verifyAfterRun })} label={t('backup.set.verify')} />
    </div>
  )
}

export function ExcludeFields({ draft, onChange }: { draft: PlanDraft; onChange: (d: PlanDraft) => void }) {
  const { t } = useLanguage()
  return (
    <FormSection title={t('backup.set.exclude')}>
      <Toggle checked={draft.skipSystemFiles} onChange={(skipSystemFiles) => onChange({ ...draft, skipSystemFiles })} label={t('backup.set.system')} />
      <Textarea
        label={t('backup.set.patterns')}
        rows={3}
        value={draft.excludesText}
        onChange={(e) => onChange({ ...draft, excludesText: e.target.value })}
        spellCheck={false}
        className="font-mono text-xs"
      />
      <Select
        label={t('backup.set.maxSize')}
        containerClassName="max-w-[220px]"
        value={String(draft.maxFileMB)}
        onChange={(e) => onChange({ ...draft, maxFileMB: Number(e.target.value) })}
        options={[0, 100, 500, 1024, 4096, 10240].map((mb) => ({
          value: String(mb),
          label: mb === 0 ? t('backup.set.noLimit') : mb >= 1024 ? `${mb / 1024} GB` : `${mb} MB`,
        }))}
      />
    </FormSection>
  )
}
