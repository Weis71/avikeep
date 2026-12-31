import type { ReactNode } from 'react'
import { ArrowRight, ArrowUpRight, Lock, ShieldAlert, ShieldCheck, Star } from 'lucide-react'
import { Button, Card, Skeleton } from '../ui'
import { cn } from '../ui/cn'
import { VaultIcon } from '../icons/AppIcons'
import { KIND_META } from '../workspace/kinds'
import KindIcon from '../workspace/KindIcon'
import type { Item } from '../../api'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { formatBytes } from '../../utils/format'
import { ItemGlyph } from '../files/FileTypeIcon'
import { protectionLevel, relativeTime } from './homeLogic'
import type { DocsState } from './useHomeData'

// ─── Section heading, shared by Home's lists ──────────────────────────────────

export function SectionHeading({ id, title, action }: { id?: string; title: string; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-end justify-between gap-3">
      <h2 id={id} className="text-base font-semibold tracking-[-0.01em] text-content">{title}</h2>
      {action}
    </div>
  )
}

export function SectionLink({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-1 rounded-md text-xs font-medium text-content-tertiary transition-colors duration-fast hover:text-content"
    >
      {children}
      <ArrowRight className="h-3.5 w-3.5" aria-hidden />
    </button>
  )
}

// ─── Protection ────────────────────────────────────────────────────────────────

interface ProtectionProps {
  totpEnabled: boolean
  passkeyCount: number | null
  /** When: whoever finds an older paper knows it is no longer the one. */
  recoveryKeyMade: string | null
  onReview: () => void
}

/**
 * One honest status from what the account has. Facts that did not load are left
 * out, and the level is not shown at all until both of its inputs are known.
 */
export function ProtectionCard({ totpEnabled, passkeyCount, recoveryKeyMade, onReview }: ProtectionProps) {
  const { t } = useLanguage()
  const fmt = useFormat()
  const level = protectionLevel(totpEnabled, passkeyCount)
  const good = level === 'strong' || level === 'good'

  const rows: { label: string; value: string; on: boolean }[] = []
  rows.push({ label: t('home.protect.twoStep'), value: totpEnabled ? t('home.protect.on') : t('home.protect.off'), on: totpEnabled })
  if (passkeyCount !== null) rows.push({ label: t('home.protect.passkeys'), value: passkeyCount > 0 ? String(passkeyCount) : t('home.protect.none'), on: passkeyCount > 0 })
  rows.push({ label: t('home.protect.recovery'), value: recoveryKeyMade ? fmt.date(recoveryKeyMade) : t('home.protect.none'), on: !!recoveryKeyMade })

  return (
    <Card padding="lg" className="flex flex-col" data-testid="home-protection" data-level={level ?? 'unknown'}>
      <p className="eyebrow">{t('home.protect.title')}</p>
      <div className="mt-4 flex items-start gap-3.5">
        <span
          className={cn(
            'grid h-11 w-11 shrink-0 place-items-center rounded-full ring-1',
            level === null ? 'bg-surface-elevated text-content-tertiary ring-[var(--border-default)]'
              : good ? 'bg-success-soft text-success ring-[var(--color-success-border)]'
              : 'bg-warning-soft text-warning ring-[var(--color-warning-border)]',
          )}
          aria-hidden
        >
          {good || level === null ? <ShieldCheck className="h-5 w-5" /> : <ShieldAlert className="h-5 w-5" />}
        </span>
        <div className="min-w-0">
          {level === null ? (
            <div className="space-y-2 pt-1"><Skeleton width="w-24" height="h-5" /><Skeleton width="w-40" /></div>
          ) : (
            <>
              <p className="text-lg font-semibold tracking-[-0.01em] text-content">{t(`home.protect.${level}`)}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-content-tertiary">{t(`home.protect.${level}Body`)}</p>
            </>
          )}
        </div>
      </div>

      <dl className="mt-4 divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center justify-between gap-3 py-2 text-xs">
            <dt className="text-content-secondary">{row.label}</dt>
            <dd className={cn('flex items-center gap-1.5 font-medium tabular-nums', row.on ? 'text-content' : 'text-content-tertiary')}>
              <span className={cn('h-1.5 w-1.5 rounded-full', row.on ? 'bg-success' : 'bg-[color:var(--text-muted)]')} aria-hidden />
              {row.value}
            </dd>
          </div>
        ))}
      </dl>

      <div className="mt-auto pt-4">
        <Button variant="ghost" size="sm" onClick={onReview} trailingIcon={<ArrowUpRight className="h-3.5 w-3.5" />} className="-ml-2.5">
          {t('home.protect.review')}
        </Button>
      </div>
    </Card>
  )
}

// ─── Vault ─────────────────────────────────────────────────────────────────────

/**
 * Says only what is true without opening the Vault: that it exists and is
 * locked. No counts, no "weak passwords": the Vault reads nothing before its
 * PIN, and this card does not either.
 */
export function VaultCard({ onOpen }: { onOpen: () => void }) {
  const { t } = useLanguage()
  return (
    <Card padding="lg" className="relative flex flex-col overflow-hidden">
      <p className="eyebrow">{t('nav.vault')}</p>
      {/* The dial: concentric hairlines behind the safe glyph, the one
          decorative flourish on the card. */}
      <div className="pointer-events-none absolute -right-10 -top-10 h-44 w-44 rounded-full border border-[var(--border-subtle)]" aria-hidden />
      <div className="pointer-events-none absolute -right-2 -top-2 h-28 w-28 rounded-full border border-[var(--border-subtle)]" aria-hidden />
      <div className="mt-4 flex items-start gap-3.5">
        <span className="relative grid h-11 w-11 shrink-0 place-items-center rounded-full bg-surface-elevated text-content ring-1 ring-[var(--border-default)]" aria-hidden>
          <VaultIcon className="h-5 w-5" />
          <span className="absolute -bottom-0.5 -right-0.5 grid h-[18px] w-[18px] place-items-center rounded-full bg-[color:var(--btn-primary-bg)] p-[3px] text-[color:var(--btn-primary-fg)]">
            <Lock className="h-2.5 w-2.5" strokeWidth={2.5} />
          </span>
        </span>
        <p className="min-w-0 pt-0.5 text-sm leading-relaxed text-content-secondary">{t('home.vault.body')}</p>
      </div>
      <div className="mt-auto pt-5">
        <Button variant="secondary" size="sm" onClick={onOpen} leadingIcon={<Lock className="h-3.5 w-3.5" />}>
          {t('home.vault.open')}
        </Button>
      </div>
    </Card>
  )
}

// ─── Continue editing ─────────────────────────────────────────────────────────

const DOC_TILES = 4

export function ContinueEditing({ docs, onOpen, onOpenWorkspace }: { docs: DocsState; onOpen: (id: string) => void; onOpenWorkspace: () => void }) {
  const { t, currentLanguage } = useLanguage()

  if (docs.status === 'ready' && docs.data.length === 0) return null
  if (docs.status === 'error') return null

  return (
    <section aria-labelledby="home-docs-title">
      <SectionHeading
        id="home-docs-title"
        title={t('home.docs.title')}
        action={<SectionLink onClick={onOpenWorkspace}>{t('home.docs.all')}</SectionLink>}
      />
      {docs.status === 'locked' ? (
        <Card padding="md"><p className="text-sm text-content-tertiary">{t('home.docs.locked')}</p></Card>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {docs.status === 'loading'
            ? Array.from({ length: DOC_TILES }, (_, i) => (
                <Card key={i} padding="md" className="flex items-center gap-3">
                  <Skeleton width="w-10" height="h-10" className="rounded-lg" />
                  <div className="flex-1 space-y-2"><Skeleton width="w-3/4" /><Skeleton width="w-1/2" height="h-3" /></div>
                </Card>
              ))
            : docs.data.slice(0, DOC_TILES).map((d) => {
                const meta = KIND_META[d.kind]
                return (
                  <Card key={d.id} padding="none" interactive className="group">
                    <button type="button" onClick={() => onOpen(d.id)} data-doc-id={d.id} className="flex w-full items-center gap-3 rounded-xl p-4 text-left outline-none">
                      <KindIcon kind={d.kind} size={40} className="shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-content">{d.title || t('workspace.untitled')}</span>
                        <span className="mt-0.5 block truncate text-xs text-content-tertiary">
                          {t(meta.labelKey)} · {t('home.docs.edited', { when: relativeTime(d.touchedAt, currentLanguage) })}
                        </span>
                      </span>
                    </button>
                  </Card>
                )
              })}
        </div>
      )}
    </section>
  )
}

// ─── Starred ───────────────────────────────────────────────────────────────────

export function StarredCard({ items, loading, onOpen, onViewAll }: { items: Item[]; loading: boolean; onOpen: (it: Item) => void; onViewAll: () => void }) {
  const { t } = useLanguage()
  return (
    <section aria-labelledby="home-starred-title" className="min-w-0">
      <SectionHeading
        id="home-starred-title"
        title={t('dashboard.starred')}
        action={items.length > 0 ? <SectionLink onClick={onViewAll}>{t('nav.favorites')}</SectionLink> : undefined}
      />
      {loading ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1].map((i) => (
            <Card key={i} padding="md" className="flex items-center gap-3">
              <Skeleton width="w-10" height="h-10" className="rounded-lg" />
              <div className="flex-1 space-y-2"><Skeleton width="w-3/4" /><Skeleton width="w-1/2" height="h-3" /></div>
            </Card>
          ))}
        </div>
      ) : items.length === 0 ? (
        <Card padding="sm">
          <p className="flex items-center gap-2 px-2 py-1.5 text-xs text-content-tertiary">
            <Star className="h-3.5 w-3.5" aria-hidden />
            {t('home.starred.empty')}
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {items.slice(0, 8).map((it) => (
            <Card key={it.id} padding="none" interactive className="group">
              <button type="button" onClick={() => onOpen(it)} data-file-id={it.id} className="flex w-full items-center gap-3 rounded-xl p-4 text-left outline-none">
                <ItemGlyph item={it} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-content" title={it.name}>{it.name}</span>
                  <span className="mt-0.5 flex items-center gap-1.5 text-xs tabular-nums text-content-tertiary">
                    <Star className="h-3 w-3 shrink-0 fill-current text-warning" aria-hidden />
                    {it.kind === 'file' ? formatBytes(it.size) : t('fileList.folder')}
                  </span>
                </span>
              </button>
            </Card>
          ))}
        </div>
      )}
    </section>
  )
}

