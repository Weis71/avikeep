import { ArrowUpRight, HardDrive } from 'lucide-react'
import type { Insights } from '../../api'
import { useLanguage } from '../../context/LanguageContext'
import { freeBytes, storageParts, type StoragePart } from '../../utils/spaceLens'
import { bytes, partFill, percent } from '../spacelens/format'
import { partName } from '../spacelens/partName'
import { Card, Skeleton } from '../ui'
import { ringArcs } from './homeLogic'
import type { Loadable } from './useHomeData'

/**
 * Storage at a glance: a ring split into the same parts, in the same colours
 * and textures, as Space Lens (the report is the same one), so the two never
 * disagree. The whole card opens Space Lens.
 *
 * Ring geometry: a 120-unit box, radius 50, 10-unit stroke. Each arc is a
 * dash on the same circle, rotated to start at 12 o'clock; butt caps, so the
 * 2px surface gap between neighbours stays a clean cut.
 *
 * The data-* attributes carry the exact figures and arc geometry, so the E2E
 * suite (e2e/ui-graphite.mjs) can hold the ring against the database.
 */

const R = 50
const C = 2 * Math.PI * R
/** The two textures of spacelens/format.ts, as SVG patterns: a stroke takes no
 *  CSS gradient. */
const TEXTURE: Partial<Record<StoragePart, string>> = { trash: 'home-ring-trash', rest: 'home-ring-rest' }

export default function StorageCard({ insights, onOpenLens }: { insights: Loadable<Insights>; onOpenLens: () => void }) {
  const { t } = useLanguage()

  if (insights.status !== 'ready') {
    return (
      <Card padding="lg" className="flex flex-col">
        <p className="eyebrow">{t('home.storage.title')}</p>
        {insights.status === 'loading' ? (
          <div className="mt-5 flex items-center gap-5">
            <Skeleton circle width="w-[120px]" height="h-[120px]" />
            <div className="flex-1 space-y-2.5">
              <Skeleton width="w-24" height="h-6" />
              <Skeleton width="w-32" />
              <Skeleton width="w-28" />
            </div>
          </div>
        ) : (
          <p className="mt-5 text-sm text-content-tertiary">{t('home.storage.error')}</p>
        )}
      </Card>
    )
  }

  const r = insights.data
  const scale = Math.max(r.quota ?? 0, r.used, 1)
  const free = freeBytes(r)
  const parts = storageParts(r).filter((p) => p.bytes > 0)
  const sizeOf = new Map<string, number>(parts.map((p) => [p.key, p.bytes]))
  const arcs = ringArcs(parts.map((p) => ({ key: p.key, value: p.bytes })), r.used, scale)
  const labelOf = (key: string) => partName(key as StoragePart, r, t)
  const strokeOf = (key: string) => {
    const texture = TEXTURE[key as StoragePart]
    return texture ? `url(#${texture})` : partFill(key as StoragePart)
  }
  const legend = [...parts].sort((a, b) => b.bytes - a.bytes).slice(0, 4)
  const ringLabel = t('home.storage.ring', {
    parts: [...legend.map((p) => `${labelOf(p.key)} ${bytes(p.bytes)}`), ...(free === null ? [] : [t('home.storage.free', { size: bytes(free) })])].join(', '),
  })

  return (
    <Card padding="none" className="group relative flex flex-col" data-testid="home-storage" data-used={r.used} data-quota={r.quota ?? ''}>
      <button
        type="button"
        onClick={onOpenLens}
        className="flex flex-1 flex-col rounded-xl p-6 text-left outline-none transition-colors duration-fast ease-out hover:bg-[var(--bg-hover)]"
      >
        <span className="flex items-center justify-between gap-3">
          <span className="eyebrow">{t('home.storage.title')}</span>
          <span className="flex items-center gap-1 text-xs text-content-tertiary transition-colors group-hover:text-content">
            {t('home.storage.open')}
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
          </span>
        </span>

        <span className="mt-5 flex items-center gap-5">
          <span className="relative grid shrink-0 place-items-center">
            <svg viewBox="0 0 120 120" width="120" height="120" role="img" aria-label={ringLabel} className="-rotate-90">
              <defs>
                <pattern id={TEXTURE.trash} width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                  <rect width="2" height="4" style={{ fill: 'var(--viz-other)' }} />
                </pattern>
                <pattern id={TEXTURE.rest} width="4" height="4" patternUnits="userSpaceOnUse">
                  <circle cx="2" cy="2" r="1.1" style={{ fill: 'var(--viz-other)' }} />
                </pattern>
              </defs>
              <circle cx="60" cy="60" r={R} fill="none" strokeWidth="10" style={{ stroke: 'var(--viz-track)' }} />
              {arcs.map((a) => (
                <circle
                  key={a.key}
                  cx="60"
                  cy="60"
                  r={R}
                  fill="none"
                  strokeWidth="10"
                  strokeLinecap="butt"
                  strokeDasharray={`${a.length * C} ${C}`}
                  strokeDashoffset={-a.start * C}
                  style={{ stroke: strokeOf(a.key) }}
                  data-arc={a.key}
                  data-start={a.start}
                  data-share={a.share}
                >
                  <title>{`${labelOf(a.key)} · ${bytes(sizeOf.get(a.key) ?? 0)}`}</title>
                </circle>
              ))}
            </svg>
            <span className="absolute inset-0 grid place-items-center">
              {r.quota
                ? <span className="block text-lg font-semibold tabular-nums leading-none text-content" data-testid="home-storage-percent">{percent(r.used, scale)}%</span>
                : <HardDrive className="h-5 w-5 text-content-tertiary" aria-hidden />}
            </span>
          </span>

          <span className="min-w-0 flex-1">
            <span className="block text-2xl font-semibold tabular-nums tracking-[-0.02em] text-content" data-testid="home-storage-used">{bytes(r.used)}</span>
            {!!r.quota && free !== null && (
              <span className="mt-0.5 block text-xs text-content-tertiary" data-testid="home-storage-of">
                {t('home.storage.of', { quota: bytes(r.quota) })} · {t('home.storage.free', { size: bytes(free) })}
              </span>
            )}
            {legend.length === 0 ? (
              <span className="mt-3 block text-xs text-content-tertiary">{t('home.storage.empty')}</span>
            ) : (
              <span className="mt-3 flex flex-col gap-1.5">
                {legend.map((p) => (
                  <span key={p.key} className="flex items-center gap-2 text-xs">
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: partFill(p.key) }} aria-hidden />
                    <span className="min-w-0 flex-1 truncate text-content-secondary">{labelOf(p.key)}</span>
                    <span className="tabular-nums text-content-tertiary">{bytes(p.bytes)}</span>
                  </span>
                ))}
              </span>
            )}
          </span>
        </span>
      </button>
    </Card>
  )
}
