import { useEffect, useState, type ReactNode } from 'react'
import { Copy, History, Pencil, Trash2 } from 'lucide-react'
import { linksApi, type LinkEvent, type PublicLink } from '../../api'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { useToast } from '../../context/ToastContext'
import { filesChanged } from '../../services/fileChanges'
import type { TranslationKey } from '../../i18n'
import { deviceText, whereText } from '../../utils/device'
import { fileErrorText } from '../../utils/fileError'
import { Badge, Button, IconButton, SkeletonText } from '../ui'
import LinkForm from './LinkForm'
import { linkFacts, linkState } from './linkText'

/**
 * A public link with everything its maker can do: copy the address, change what
 * it allows, see who used it, and take it back.
 */
export default function LinkCard({ link, heading, actions, removal = linksApi.remove, onChanged }: {
  link: PublicLink
  /** Above it, for lists of links to different things. */
  heading?: ReactNode
  /** Before its own ones. */
  actions?: ReactNode
  /** How it is taken back. In Administration its maker is told. */
  removal?: (id: string) => Promise<unknown>
  onChanged: () => void
}) {
  const { t } = useLanguage()
  const fmt = useFormat()
  const { showToast } = useToast()
  const [now, setNow] = useState<'' | 'change' | 'history' | 'remove'>('')
  const [busy, setBusy] = useState(false)
  const state = linkState(link, t)

  const act = async (what: () => Promise<unknown>, said: string) => {
    setBusy(true)
    try {
      await what()
      showToast(said)
    } catch (err) {
      showToast(fileErrorText(err, t), 'error')
    } finally {
      setBusy(false)
    }
  }
  const copy = () => act(async () => copyText((await linksApi.address(link.id)).data.address), t('share.link.copied'))
  const remove = () => act(async () => { await removal(link.id); filesChanged(); onChanged() }, t('share.link.removed'))

  return (
    <li className="py-3" data-link={link.id}>
      {heading}
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <div className="min-w-[12rem] flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 truncate text-sm font-medium text-content">{link.label || t('share.link.plain')}</span>
            <Badge tone={state.tone} dot>{state.text}</Badge>
          </div>
          <p className="pt-0.5 text-xs text-content-tertiary">{linkFacts(link, t, fmt.date).join(' · ')}</p>
          <p className="text-xs text-content-tertiary">
            {!link.mine && `${t('share.link.by', { who: link.maker })} · `}
            {link.last_used_at ? t('share.link.lastUsed', { when: fmt.relative(link.last_used_at) }) : t('share.link.neverUsed')}
          </p>
          {link.note && <p className="pt-1 text-xs text-content-secondary">{t('share.link.note', { note: link.note })}</p>}
        </div>
        <div className="flex items-center gap-0.5">
          {actions}
          {link.mine && link.state !== 'rejected' && <Button size="sm" leadingIcon={<Copy className="h-3.5 w-3.5" />} onClick={copy}>{t('share.link.copy')}</Button>}
          {link.mine && link.state !== 'rejected' && <IconButton size="sm" label={t('share.link.change')} aria-expanded={now === 'change'} onClick={() => setNow(now === 'change' ? '' : 'change')}><Pencil className="h-4 w-4" /></IconButton>}
          <IconButton size="sm" label={t('share.link.history')} aria-expanded={now === 'history'} onClick={() => setNow(now === 'history' ? '' : 'history')}><History className="h-4 w-4" /></IconButton>
          <IconButton size="sm" label={t('share.link.remove')} onClick={() => setNow('remove')}><Trash2 className="h-4 w-4" /></IconButton>
        </div>
      </div>
      {now === 'remove' && (
        <div role="alertdialog" aria-label={t('share.link.remove')} className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-sm text-content">
          <span className="min-w-0 flex-1">{t('share.link.removeAsk')}</span>
          <Button size="sm" onClick={() => setNow('')}>{t('common.cancel')}</Button>
          <Button size="sm" variant="danger" loading={busy} onClick={remove}>{t('share.link.remove')}</Button>
        </div>
      )}
      {now === 'change' && (
        <div className="mt-3 rounded-xl border border-line p-4">
          <LinkForm
            link={link}
            onCancel={() => setNow('')}
            onSave={async (settings) => { await linksApi.change(link.id, settings); setNow(''); showToast(t('share.link.saved')); onChanged() }}
          />
        </div>
      )}
      {now === 'history' && <Uses id={link.id} />}
    </li>
  )
}

/** Puts a text on the clipboard. */
export async function copyText(text: string) {
  await navigator.clipboard.writeText(text)
}

const KIND: Record<string, TranslationKey> = {
  open: 'share.use.open', view: 'share.use.view', download: 'share.use.download', wrong_password: 'share.use.wrongPassword',
}

function Uses({ id }: { id: string }) {
  const { t } = useLanguage()
  const fmt = useFormat()
  const [events, setEvents] = useState<LinkEvent[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    linksApi.history(id).then(({ data }) => setEvents(data.events)).catch((err) => setError(fileErrorText(err, t)))
  }, [id, t])
  return (
    <div className="mt-3 max-h-64 overflow-y-auto rounded-xl border border-line px-4 py-2" tabIndex={0} role="region" aria-label={t('share.link.history')}>
      {error ? <p className="py-2 text-sm text-danger">{error}</p>
        : !events ? <div className="py-2"><SkeletonText lines={2} /></div>
          : events.length === 0 ? <p className="py-2 text-sm text-content-tertiary">{t('share.link.neverUsed')}</p>
            : (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {events.map((e, i) => (
                  <li key={i} className="py-2 text-sm">
                    <span className="text-content">{KIND[e.kind] ? t(KIND[e.kind]) : e.kind}</span>
                    {e.item && <span className="text-content-secondary"> · {e.item}</span>}
                    <span className="block text-xs text-content-tertiary">{[fmt.dateTime(e.created_at), whereText(e.location, t), e.ip, deviceText(e.device)].filter(Boolean).join(' · ')}</span>
                  </li>
                ))}
              </ul>
            )}
    </div>
  )
}
