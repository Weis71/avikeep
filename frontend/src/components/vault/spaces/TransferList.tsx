import { useSyncExternalStore } from 'react'
import { Check, RotateCcw, X } from 'lucide-react'
import { useLanguage } from '../../../context/LanguageContext'
import type { SpaceTransfers } from '../../../services/spaces/transfers'
import { formatBytes } from '../../../utils/format'
import { Button, IconButton, Spinner, cn } from '../../ui'
import { spaceErrorText } from './spaceText'

const ROWS_MOST = 100

/** What is on its way into confidential spaces. */
export default function TransferList({ transfers }: { transfers: SpaceTransfers }) {
  const { t } = useLanguage()
  const rows = useSyncExternalStore(transfers.subscribe, transfers.get)
  if (rows.length === 0) return null
  const count = (state: string) => rows.filter((r) => r.state === state).length
  const going = count('waiting') + count('sending')
  const failed = count('failed')
  const title = going ? t('upload.going', { count: going }) : failed ? t('upload.failed', { count: failed }) : t('upload.done', { count: count('done') })
  return (
    <section aria-label={t('upload.title')} data-testid="space-transfers" className="overflow-hidden rounded-xl border border-line bg-surface-elevated">
      <header className="flex items-center gap-2.5 py-2 pl-3.5 pr-2">
        {going > 0 ? <Spinner size="sm" label={null} /> : failed === 0 && <Check className="h-4 w-4 text-success" aria-hidden />}
        <span role="status" className="min-w-0 flex-1 truncate text-sm font-medium text-content">{title}</span>
        {failed > 0 && <Button size="sm" variant="ghost" leadingIcon={<RotateCcw className="h-3.5 w-3.5" />} onClick={() => transfers.retry()}>{t('common.retry')}</Button>}
        {going > 0
          ? <Button size="sm" variant="ghost" onClick={() => transfers.stop()}>{t('upload.stopAll')}</Button>
          : <IconButton size="sm" label={t('common.close')} onClick={() => transfers.clear()}><X className="h-4 w-4" /></IconButton>}
      </header>
      <ul className="max-h-60 divide-y divide-[var(--border-subtle)] overflow-y-auto border-t border-line-subtle">
        {rows.slice(0, ROWS_MOST).map((r) => (
          <li key={r.id} data-state={r.state} className="flex items-center gap-3 px-3.5 py-1.5">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm text-content" title={r.name}>{r.name}</span>
              <span className={cn('num block truncate text-xs', r.state === 'failed' ? 'text-danger' : 'text-content-tertiary')}>
                {r.state === 'failed' ? spaceErrorText(r.error, t)
                  : r.state === 'waiting' ? t('upload.waits')
                    : r.state === 'cancelled' ? t('upload.cancelled')
                      : r.state === 'sending' ? t('upload.amount', { sent: formatBytes(r.sent), size: formatBytes(r.size) })
                        : formatBytes(r.size)}
              </span>
            </span>
            {(r.state === 'waiting' || r.state === 'sending') && <IconButton size="sm" label={t('upload.stopNamed', { name: r.name })} onClick={() => transfers.stop(r.id)}><X className="h-3.5 w-3.5" /></IconButton>}
          </li>
        ))}
        {rows.length > ROWS_MOST && <li className="px-3.5 py-2 text-xs text-content-tertiary">{t('upload.andMore', { count: rows.length - ROWS_MOST })}</li>}
      </ul>
    </section>
  )
}
