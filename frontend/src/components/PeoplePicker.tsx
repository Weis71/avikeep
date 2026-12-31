import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Globe2, Mail, Search, Users } from 'lucide-react'
import { peopleApi, type Group, type Person } from '../api'
import { useLanguage } from '../context/LanguageContext'
import { accountErrorText } from '../utils/accountError'
import { looksLikeEmail } from '../utils/email'
import Avatar from './Avatar'
import { Input, cn } from './ui'

export type Picked = { kind: 'person'; person: Person } | { kind: 'group'; group: Group } | { kind: 'everyone' }
type Offered = Picked | { kind: 'address'; email: string }

const ASK_AFTER_MS = 200
const GROUPS_SHOWN = 6

/**
 * Finds colleagues by name or address, and groups by name, while one types.
 * Arrow keys walk the list, Enter picks.
 */
export default function PeoplePicker({ label, without, groups, everyone, onPick, onAddress, disabled, autoFocus }: {
  label: string
  /** Ids of people and groups that are not offered. */
  without: ReadonlySet<string>
  /** Offers groups too. */
  groups?: boolean
  /** Offers everybody in the company, under this name. */
  everyone?: string
  onPick: (who: Picked) => void
  /** Offers to invite an address that nobody here has. */
  onAddress?: (email: string) => void
  disabled?: boolean
  autoFocus?: boolean
}) {
  const { t } = useLanguage()
  const id = useId()
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [people, setPeople] = useState<Person[]>([])
  const [all, setAll] = useState<Group[]>([])
  const [error, setError] = useState('')
  const [searched, setSearched] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const wanted = text.trim()

  useEffect(() => {
    if (!groups) return
    peopleApi.groups().then(({ data }) => setAll(data.groups)).catch(() => {}) // people can still be found
  }, [groups])

  useEffect(() => {
    if (!open) return
    const stop = new AbortController()
    const timer = setTimeout(() => {
      peopleApi.find(wanted, stop.signal)
        .then(({ data }) => { setPeople(data.people); setSearched(wanted); setError('') })
        .catch((err) => { if (!stop.signal.aborted) setError(accountErrorText(err, t)) })
    }, wanted ? ASK_AFTER_MS : 0)
    return () => { clearTimeout(timer); stop.abort() }
  }, [wanted, open, t])

  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open])

  const found = useMemo<Offered[]>(() => {
    const low = wanted.toLocaleLowerCase()
    const stranger = !!onAddress && searched === wanted && looksLikeEmail(wanted) && !people.some((p) => p.email.toLowerCase() === wanted.toLowerCase())
    return [
      ...(everyone && (!low || everyone.toLocaleLowerCase().includes(low)) ? [{ kind: 'everyone' as const }] : []),
      ...all.filter((g) => !without.has(g.id) && g.name.toLocaleLowerCase().includes(low)).slice(0, GROUPS_SHOWN).map((group) => ({ kind: 'group' as const, group })),
      ...people.filter((p) => !without.has(p.id)).map((person) => ({ kind: 'person' as const, person })),
      ...(stranger ? [{ kind: 'address' as const, email: wanted }] : []),
    ]
  }, [wanted, searched, everyone, all, people, without, onAddress])
  useEffect(() => setActive(0), [wanted])

  const pick = (who: Offered | undefined) => {
    if (!who) return
    setText('')
    setOpen(false)
    if (who.kind === 'address') onAddress?.(who.email)
    else onPick(who)
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) { setOpen(true); return }
      const step = e.key === 'ArrowDown' ? 1 : -1
      setActive((i) => (found.length ? (i + step + found.length) % found.length : 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (open) pick(found[active])
    } else if (e.key === 'Escape' && open) {
      e.stopPropagation()
      setOpen(false)
    }
  }

  return (
    <div ref={box} className="relative min-w-0 flex-1">
      <Input
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={open && found[active] ? `${id}-${active}` : undefined}
        placeholder={label}
        leadingIcon={<Search className="h-4 w-4" />}
        autoComplete="off"
        spellCheck={false}
        autoFocus={autoFocus}
        disabled={disabled}
        value={text}
        maxLength={100}
        onChange={(e) => { setText(e.target.value); setOpen(true) }}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={(e) => { if (!box.current?.contains(e.relatedTarget as Node)) setOpen(false) }}
        onKeyDown={onKeyDown}
      />
      {open && (found.length > 0 || error || (searched === wanted && wanted)) && (
        <ul
          id={`${id}-list`}
          role="listbox"
          aria-label={label}
          className="absolute inset-x-0 top-full z-20 mt-1.5 max-h-64 overflow-y-auto rounded-xl border border-line bg-surface-elevated p-1 [box-shadow:var(--surface-highlight),var(--shadow-md)]"
        >
          {found.map((who, i) => {
            const [name, more] = who.kind === 'person' ? [who.person.name, who.person.email]
              : who.kind === 'group' ? [who.group.name, t('share.members', { count: who.group.members })]
                : who.kind === 'address' ? [t('share.invite', { address: who.email }), t('share.inviteHint')]
                  : [everyone ?? '', t('share.everyoneHint')]
            return (
              <li
                key={who.kind === 'person' ? who.person.id : who.kind === 'group' ? who.group.id : who.kind}
                id={`${id}-${i}`}
                role="option"
                aria-selected={i === active}
                onPointerMove={() => setActive(i)}
                // Before the field loses the focus, which closes the list.
                onPointerDown={(e) => { e.preventDefault(); pick(who) }}
                className={cn('flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-1.5', i === active && 'bg-surface-hover')}
              >
                {who.kind === 'person' ? <Avatar name={name} src={who.person.avatar} /> : who.kind === 'address' ? <Mark icon={Mail} /> : <GroupMark everyone={who.kind === 'everyone'} />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-content">{name}</span>
                  <span className="block truncate text-xs text-content-tertiary">{more}</span>
                </span>
              </li>
            )
          })}
          {found.length === 0 && <li className="px-2.5 py-2 text-sm text-content-tertiary">{error || t('share.nobody')}</li>}
        </ul>
      )}
    </div>
  )
}

export const GroupMark = ({ everyone }: { everyone?: boolean }) => <Mark icon={everyone ? Globe2 : Users} />

function Mark({ icon: Icon }: { icon: typeof Users }) {
  return (
    <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-surface-elevated text-content-secondary ring-1 ring-[var(--border-strong)]">
      <Icon className="h-4 w-4" />
    </span>
  )
}
