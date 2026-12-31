import { useMemo } from 'react'
import { useLanguage } from '../../../context/LanguageContext'
import { useFormat } from '../../../context/PreferencesContext'
import { usePages } from '../../../hooks/usePages'
import type { TranslationKey } from '../../../i18n'
import { contentsOf } from '../../../services/spaces/files'
import type { SpaceEvent } from '../../../services/spaces/space'
import type { Translate } from '../../../utils/accountError'
import { Button, Notice, SkeletonText } from '../../ui'
import type { PartProps } from './SpacePage'
import { ROLE_TEXT, spaceErrorText } from './spaceText'

const KIND: Record<string, TranslationKey> = {
  created: 'vs.h.created', renamed: 'vs.h.renamed', accepted: 'vs.h.accepted', opened: 'vs.h.opened', differs: 'vs.h.differs',
  member_added: 'vs.h.memberAdded', member_role: 'vs.h.memberRole', member_removed: 'vs.h.memberRemoved', member_left: 'vs.h.memberLeft',
  member_gone: 'vs.h.memberGone', key_renewed: 'vs.h.keyRenewed',
}
const DID: Record<string, TranslationKey> = {
  add: 'vs.did.add', folder: 'vs.did.folder', version: 'vs.did.version', rename: 'vs.did.rename', move: 'vs.did.move',
  trash: 'vs.did.trash', restore: 'vs.did.restore', delete: 'vs.did.delete', versions: 'vs.did.versions',
}

/** Who opened and changed what. The server writes it down; what things are
 *  called is added sealed, by the browser of whoever changed them. */
export default function SpaceHistory({ space, now }: PartProps) {
  const { t } = useLanguage()
  const fmt = useFormat()
  const last = useMemo(() => ({ current: '' }), [])
  const list = usePages<{ id: string } & Omit<SpaceEvent, 'id'>, { items: ({ id: string } & Omit<SpaceEvent, 'id'>)[]; more: boolean }>(
    `history ${space.id}`,
    async (offset) => {
      const { events, more } = await space.history(offset ? Number(last.current) : undefined)
      if (events.length) last.current = String(events[events.length - 1].id)
      return { items: events.map((e) => ({ ...e, id: String(e.id) })), more }
    },
    50,
  )
  const names = useMemo(() => {
    const byContent = new Map<string, string>()
    for (const e of now.entries.values()) for (const c of contentsOf(e)) byContent.set(c, e.name)
    return byContent
  }, [now.entries])

  if (list.error && !list.items.length) return <Notice tone="warning" action={<Button size="sm" onClick={list.reload}>{t('common.retry')}</Button>}>{spaceErrorText(list.error, t)}</Notice>
  if (list.loading) return <SkeletonText />
  return (
    <div className="space-y-3 pt-1">
      <p className="max-w-2xl text-sm text-content-tertiary">{t('vs.historyHint')}</p>
      <ul className="divide-y divide-[var(--border-subtle)] rounded-xl border border-line bg-surface">
        {list.items.map((e) => (
          <li key={e.id} data-event={e.kind} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 px-3.5 py-2.5 text-sm">
            <span className="min-w-0 break-words text-content">{sentence(e, names, t)}</span>
            <time dateTime={e.at} className="num shrink-0 text-xs text-content-tertiary" title={fmt.dateTime(e.at)}>{fmt.relative(e.at)}</time>
          </li>
        ))}
      </ul>
      {list.more && <div className="flex justify-center"><Button onClick={list.loadMore} loading={list.busy}>{t('common.showMore')}</Button></div>}
    </div>
  )
}

function sentence(e: Omit<SpaceEvent, 'id'>, names: ReadonlyMap<string, string>, t: Translate): string {
  const who = e.actor || t('vs.former')
  const person = e.person || t('vs.former')
  if (e.kind === 'read') {
    const name = e.content && names.get(e.content)
    return t('vs.h.read', { who, what: name ? t('common.quoted', { name }) : t('vs.unknownFile') })
  }
  if (e.kind === 'changed') {
    const key = e.note && DID[e.note.did]
    if (!e.note || !key) return t('vs.h.changed', { who })
    const quoted = e.note.names.map((name) => t('common.quoted', { name }))
    const what = e.note.did === 'rename' ? quoted.join(' → ') : quoted.join(', ')
    return t(key, { who, what: e.note.more ? `${what} (+${e.note.more})` : what })
  }
  const role = ROLE_TEXT[e.details.role as keyof typeof ROLE_TEXT]
  return KIND[e.kind] ? t(KIND[e.kind], { who, person, role: role ? t(role) : '' }) : `${who}: ${e.kind}`
}
