import { useState } from 'react'
import { Check, Link2, X } from 'lucide-react'
import { adminSpacesApi, type PublicLink } from '../../api'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { useToast } from '../../context/ToastContext'
import { usePages } from '../../hooks/usePages'
import { ItemGlyph } from '../files/FileTypeIcon'
import LinkCard from '../links/LinkCard'
import { Button, Card, EmptyState, Notice, TabBar, Textarea } from '../ui'
import { AdminPage, Doing, Missing, SearchField, useFilters, useWindow } from './kit'
import { reloadOverview } from './overviewStore'

const STATES = ['', 'pending', 'active', 'rejected'] as const
type State = (typeof STATES)[number]
const NAME = { '': 'admin.links.all', pending: 'admin.links.pending', active: 'admin.links.active', rejected: 'admin.links.rejected' } as const

/** Every public link of the company, and the ones that wait for a yes. */
export default function Links() {
  const { t } = useLanguage()
  const { me, can } = useAuth()
  const { values, set, any } = useFilters(['state', 'q'] as const)
  const state = STATES.find((s) => s === values.state) ?? ''
  const deciding = useWindow<{ link: PublicLink; approve: boolean }>()
  const may = can('links.manage')
  const list = usePages<PublicLink, { items: PublicLink[]; more: boolean; waiting: number }>(JSON.stringify([state, values.q]), async (offset, limit) => {
    const { data } = await adminSpacesApi.links({ state, q: values.q, limit, offset })
    return { items: data.links, more: data.more, waiting: data.waiting }
  }, 50, 200)
  const waiting = list.head?.waiting ?? 0
  const changed = () => { list.reload(); void reloadOverview() }

  return (
    <AdminPage title={t('admin.links')} description={t('admin.links.about')} testId="admin-links-page">
      {me!.company.public_links === 'disabled' && <Notice>{t('admin.links.off')}</Notice>}
      <TabBar<State>
        tabs={STATES.map((key) => ({ key, label: t(NAME[key]), badge: key === 'pending' && waiting > 0 ? String(waiting) : undefined }))}
        value={state} onChange={(key) => set({ state: key })} label={t('admin.links')} idBase="links"
      />
      <div role="tabpanel" id={`links-panel-${state}`} aria-labelledby={`links-tab-${state}`} className="space-y-4">
        <SearchField value={values.q} onChange={(q) => set({ q })} label={t('admin.links.search')} className="max-w-md" />
        {list.error || list.loading ? <Missing error={list.error} onRetry={list.reload} busy={list.busy} />
          : list.items.length === 0 ? <EmptyState icon={<Link2 className="h-6 w-6" />} title={t(any ? 'admin.nothingFound' : 'share.link.none')} />
            : (
              <Card padding="none">
                <ul className="divide-y divide-[var(--border-subtle)] px-5">
                  {list.items.map((l) => (
                    <LinkCard
                      key={l.id}
                      link={l}
                      onChanged={changed}
                      removal={adminSpacesApi.removeLink}
                      heading={(
                        <div className="mb-2 flex min-w-0 items-center gap-2.5">
                          <ItemGlyph item={{ kind: l.item_kind }} size="sm" />
                          <span className="min-w-0 truncate text-sm font-medium text-content" title={l.item_name}>{l.item_name}</span>
                        </div>
                      )}
                      actions={may && l.state === 'pending' && !l.mine && (
                        <>
                          <Button size="sm" variant="primary" leadingIcon={<Check className="h-3.5 w-3.5" />} onClick={() => deciding.show({ link: l, approve: true })}>{t('admin.link.approve')}</Button>
                          <Button size="sm" className="ml-1.5" leadingIcon={<X className="h-3.5 w-3.5" />} onClick={() => deciding.show({ link: l, approve: false })}>{t('admin.link.reject')}</Button>
                        </>
                      )}
                    />
                  ))}
                </ul>
              </Card>
            )}
        {list.more && <div className="flex justify-center"><Button size="sm" onClick={list.loadMore} loading={list.busy}>{t('common.showMore')}</Button></div>}
      </div>
      {deciding.about && <Decide key={deciding.key} open={deciding.open} onClose={deciding.hide} {...deciding.about} onDone={changed} />}
    </AdminPage>
  )
}

function Decide({ open, onClose, link, approve, onDone }: { open: boolean; onClose: () => void; link: PublicLink; approve: boolean; onDone: () => void }) {
  const { t } = useLanguage()
  const { showToast } = useToast()
  const [note, setNote] = useState('')
  const run = async () => {
    await adminSpacesApi.decideLink(link.id, approve, note.trim())
    showToast(t(approve ? 'admin.link.approved' : 'admin.link.rejected'))
    onDone()
  }
  return (
    <Doing
      open={open} onClose={onClose} run={run} danger={!approve}
      title={t(approve ? 'admin.link.approveTitle' : 'admin.link.rejectTitle', { name: link.item_name })} confirm={t(approve ? 'admin.link.approve' : 'admin.link.reject')}
      description={t(approve ? 'admin.link.approveText' : 'admin.link.rejectText', { who: link.maker })}
    >
      <Textarea id="link-note" label={t('admin.link.note', { who: link.maker })} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
    </Doing>
  )
}
