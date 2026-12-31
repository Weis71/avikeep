import { useState } from 'react'
import { Check, X } from 'lucide-react'
import { Card, IconButton } from '../ui'
import { cn } from '../ui/cn'
import { useLanguage } from '../../context/LanguageContext'
import type { TranslationKey } from '../../i18n'
import { checklistHiddenKey, checklistItems, summarizeChecklist, type ChecklistFacts, type ChecklistId } from './homeLogic'

/**
 * Get started: four first steps, each read from the account itself (never a
 * "clicked it once" flag), each opening the place where it is done. It goes
 * away for good once every step is done, or when the person hides it; the
 * choice is remembered per user, on this device.
 */

const COPY: Record<ChecklistId, { title: TranslationKey; body: TranslationKey }> = {
  twoStep: { title: 'home.check.twoStep', body: 'home.check.twoStepBody' },
  passkey: { title: 'home.check.passkey', body: 'home.check.passkeyBody' },
  upload: { title: 'home.check.upload', body: 'home.check.uploadBody' },
  document: { title: 'home.check.document', body: 'home.check.documentBody' },
}

function readHidden(userId: string): boolean {
  try { return localStorage.getItem(checklistHiddenKey(userId)) === '1' } catch { return false }
}

export default function GetStartedChecklist({
  userId, facts, onAct,
}: {
  userId: string
  facts: ChecklistFacts
  onAct: (id: ChecklistId) => void
}) {
  const { t } = useLanguage()
  const [hidden, setHidden] = useState(() => readHidden(userId))
  const summary = summarizeChecklist(checklistItems(facts))

  if (hidden || summary.complete || summary.visible.length === 0) return null

  const hide = () => {
    try { localStorage.setItem(checklistHiddenKey(userId), '1') } catch { /* this visit only */ }
    setHidden(true)
  }

  return (
    <Card padding="lg" aria-labelledby="home-checklist-title" role="region" data-testid="home-checklist">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 id="home-checklist-title" className="text-base font-semibold tracking-[-0.01em] text-content">{t('home.check.title')}</h2>
          <p className="mt-0.5 text-xs tabular-nums text-content-tertiary">
            {t('home.check.progress', { done: String(summary.done), total: String(summary.total) })}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {/* Progress: one segment per step, filled from the left, so "2 of 4"
              is seen, not read. Filled by count rather than by which step is
              done: lighting the third segment for the third step read as a
              page indicator ("you are on page 3"), not as progress. */}
          <div className="hidden items-center gap-1 sm:flex" aria-hidden>
            {summary.visible.map((item, i) => (
              <span
                key={item.id}
                className={cn('h-1.5 w-8 rounded-full', i < summary.done ? 'bg-[color:var(--btn-primary-bg)]' : 'bg-[var(--viz-track)]')}
              />
            ))}
          </div>
          <IconButton size="sm" label={t('home.check.hideLabel')} onClick={hide}>
            <X className="h-4 w-4" />
          </IconButton>
        </div>
      </div>

      <ol className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {summary.visible.map((item, i) => {
          const done = item.state === 'done'
          return (
            <li key={item.id} data-item={item.id} data-state={item.state}>
              <button
                type="button"
                onClick={() => onAct(item.id)}
                disabled={done}
                aria-describedby={`home-check-${item.id}-body`}
                className={cn(
                  'flex h-full w-full items-start gap-3 rounded-lg border p-3.5 text-left transition-colors duration-fast ease-out',
                  done
                    ? 'cursor-default border-[var(--border-subtle)] bg-transparent'
                    : 'border-line bg-surface-elevated hover:border-line-strong [box-shadow:var(--surface-highlight)]',
                )}
              >
                <span
                  className={cn(
                    'mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-semibold tabular-nums',
                    done
                      ? 'bg-[color:var(--btn-primary-bg)] text-[color:var(--btn-primary-fg)]'
                      : 'text-content-secondary ring-1 ring-[var(--border-strong)]',
                  )}
                  aria-hidden
                >
                  {done ? <Check className="h-3.5 w-3.5" strokeWidth={2.75} /> : i + 1}
                </span>
                <span className="min-w-0">
                  <span className={cn('block text-sm font-medium', done ? 'text-content-tertiary line-through decoration-[var(--border-strong)]' : 'text-content')}>
                    {t(COPY[item.id].title)}
                    {done && <span className="sr-only"> — {t('home.check.done')}</span>}
                  </span>
                  <span id={`home-check-${item.id}-body`} className="mt-0.5 block text-xs leading-relaxed text-content-tertiary">
                    {t(COPY[item.id].body)}
                  </span>
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </Card>
  )
}
