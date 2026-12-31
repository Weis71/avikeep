import { useEffect, useState } from 'react'
import { useLanguage } from '../../context/LanguageContext'
import { useOnline } from '../../hooks/useOnline'
import type { ImportState } from '../../services/import/store'
import { formatBytes } from '../../utils/format'
import { Notice } from '../ui'
import { formatDuration, handledFiles, importPercent } from './format'

function useNow(everyMs: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs)
    return () => clearInterval(timer)
  }, [everyMs])
  return now
}

/** While it runs. The speed and the time that is left are shown only once enough
 *  has been sent to say something about them. */
export default function ProgressStep({ state }: { state: ImportState }) {
  const { t, currentLanguage } = useLanguage()
  const online = useOnline()
  const now = useNow(500)

  const percent = importPercent(state)
  const elapsed = Math.max(0, (now - state.startedAt) / 1000)
  const speed = elapsed >= 2 ? state.doneBytes / elapsed : 0
  const left = Math.max(0, (state.plan?.totalBytes ?? 0) - state.settledBytes)
  const eta = speed > 0 && elapsed >= 6 ? left / speed : null
  const number = (n: number) => n.toLocaleString(currentLanguage)
  const files = t('import.progress.files', { done: number(handledFiles(state)), total: number(state.plan?.files.length ?? 0) })

  return (
    <div className="space-y-5" data-testid="import-progress">
      <div>
        <div className="flex items-baseline justify-between gap-4">
          <p className="num text-3xl font-semibold text-content">{percent}%</p>
          <p className="num text-right text-xs text-content-tertiary">
            {[
              speed > 0 && t('import.progress.rate', { speed: formatBytes(speed, 1) }),
              eta !== null && t('import.progress.eta', { time: formatDuration(eta, currentLanguage) }),
            ].filter(Boolean).join(' · ')}
          </p>
        </div>
        <div
          role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={files}
          className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-elevated"
        >
          <div className="h-full rounded-full bg-[color:var(--inverse-bg)] transition-[width] duration-slow ease-out" style={{ width: `${percent}%` }} />
        </div>
        <p className="num mt-2 text-xs text-content-secondary">{files}</p>
      </div>

      {!online && <Notice tone="warning">{t('upload.offline')}</Notice>}

      {state.active.length > 0 && (
        <section>
          <h3 className="eyebrow mb-2">{t('import.progress.now')}</h3>
          <ul className="space-y-2.5">
            {state.active.map((file) => (
              <li key={file.index}>
                <div className="flex items-baseline justify-between gap-3 text-xs">
                  <span className="min-w-0 truncate text-content" title={file.name}>{file.name}</span>
                  <span className="num shrink-0 text-content-tertiary">{formatBytes(file.size)}</span>
                </div>
                <div aria-hidden className="mt-1 h-0.5 overflow-hidden rounded-full bg-surface-elevated">
                  <div
                    className="h-full rounded-full bg-content-tertiary transition-[width] duration-slow ease-out"
                    style={{ width: `${file.size > 0 ? Math.round((file.loadedBytes / file.size) * 100) : 100}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="text-xs text-content-tertiary">{t('import.progress.background')}</p>
    </div>
  )
}
