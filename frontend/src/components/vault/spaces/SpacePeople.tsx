import { useEffect, useMemo, useState } from 'react'
import { ShieldAlert, ShieldCheck, UserMinus, UserPlus } from 'lucide-react'
import type { SpaceRole } from '../../../api/vault'
import { useLanguage } from '../../../context/LanguageContext'
import { useFormat } from '../../../context/PreferencesContext'
import { useToast } from '../../../context/ToastContext'
import type { Member } from '../../../services/spaces/space'
import type { Colleague } from '../../../services/spaces/spaces'
import Avatar from '../../Avatar'
import PeoplePicker, { type Picked } from '../../PeoplePicker'
import { ActionDialog, Badge, Button, Checkbox, Dialog, IconButton, Notice, Select, SkeletonText, useWindow } from '../../ui'
import { SafetyNumber } from '../../workspace/KeyChange'
import type { PartProps } from './SpacePage'
import { ROLES, ROLE_TEXT, spaceErrorText } from './spaceText'

type Known = Colleague['known']

/** Who may open a space. A manager takes people in, and whoever takes somebody
 *  in checks that the server handed out the right keys for them. */
export default function SpacePeople({ spaces, space, now }: PartProps) {
  const { t } = useLanguage()
  const fmt = useFormat()
  const { showToast } = useToast()
  const manage = now.role === 'manager' && !now.problem
  const managers = now.members.filter((m) => m.role === 'manager').length
  const [busy, setBusy] = useState('')
  const [adding, setAdding] = useState(false)
  const checking = useWindow<Member>()
  const removing = useWindow<Member>()

  // Whose keys are the ones this person knows, and whose are others by now.
  const [known, setKnown] = useState<ReadonlyMap<string, { is: Known; compared: boolean }>>(new Map())
  const [looks, setLooks] = useState(0)
  useEffect(() => {
    let over = false
    void Promise.all(now.members.map(async (m) => [m.id, { is: await spaces.standing(m.id, m), compared: !!spaces.trust.person(m.id)?.compared_at }] as const))
      .then((list) => { if (!over) setKnown(new Map(list)) }).catch(() => { /* the number can still be looked at */ })
    return () => { over = true }
  }, [now.members, spaces, looks])

  const setRole = async (m: Member, role: SpaceRole) => {
    setBusy(m.id)
    try {
      await space.changeMembers((log) => { const is = log.members.get(m.id); return is && is.role !== role ? [{ do: 'role', person: m.id, role }] : null })
      showToast(t('vs.roleChanged', { name: m.name }))
    } catch (err) {
      showToast(spaceErrorText(err, t), 'error')
    } finally {
      setBusy('')
    }
  }
  return (
    <div className="space-y-4 pt-1">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-content-tertiary">{t('vs.peopleHint')}</p>
        {manage && <Button variant="primary" id="space-add-person" leadingIcon={<UserPlus className="h-4 w-4" />} onClick={() => setAdding(true)}>{t('vs.add')}</Button>}
      </div>
      <ul className="divide-y divide-[var(--border-subtle)] rounded-xl border border-line bg-surface">
        {now.members.map((m) => {
          const me = m.id === space.me.user
          const k = known.get(m.id)
          const last = m.role === 'manager' && managers === 1
          return (
            <li key={m.id} data-space-member={m.email} data-role={m.role} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-3">
              <Avatar name={m.name} src={m.avatar} size="sm" />
              <span className="min-w-0 flex-1 basis-40">
                <span className="flex items-center gap-2">
                  <span className="truncate text-sm font-medium text-content">{me ? t('share.you', { name: m.name }) : m.name}</span>
                  {!m.active && <Badge tone="warning">{t('vs.inactive')}</Badge>}
                </span>
                <span className="block truncate text-xs text-content-tertiary">
                  {m.email} · {m.opened_at ? t('vs.openedAt', { when: fmt.relative(m.opened_at) }) : t('vs.openedNever')}
                </span>
              </span>
              {!me && (
                <Button
                  size="sm" variant="ghost" onClick={() => checking.show(m)}
                  leadingIcon={k?.is === 'changed' ? <ShieldAlert className="h-4 w-4 text-danger" /> : <ShieldCheck className={k?.compared ? 'h-4 w-4 text-success' : 'h-4 w-4'} />}
                >
                  {t(k?.is === 'changed' ? 'vs.numberChanged' : k?.compared ? 'vs.compared' : 'vs.compare')}
                </Button>
              )}
              {manage && !me
                ? <Select size="sm" aria-label={t('share.mayNamed', { name: m.name })} value={m.role} disabled={busy !== '' || last} onChange={(e) => { void setRole(m, e.target.value as SpaceRole) }} options={ROLES.map((r) => ({ value: r, label: t(ROLE_TEXT[r]) }))} />
                : <Badge>{t(ROLE_TEXT[m.role])}</Badge>}
              {manage && !me && <IconButton size="sm" label={t('vs.removeNamed', { name: m.name })} onClick={() => removing.show(m)}><UserMinus className="h-4 w-4" /></IconButton>}
            </li>
          )
        })}
      </ul>

      {adding && <AddPerson spaces={spaces} space={space} now={now} onClose={() => setAdding(false)} onAdded={(name) => { setAdding(false); setLooks((n) => n + 1); showToast(t('vs.added', { name })) }} />}
      {checking.about && <CheckNumber key={checking.key} open={checking.open} spaces={spaces} member={checking.about} known={known.get(checking.about.id)?.is ?? 'no'} onClose={checking.hide} onDone={() => { setLooks((n) => n + 1); checking.hide() }} />}
      {removing.about && (
        <ActionDialog
          key={removing.key} open={removing.open} onClose={removing.hide} danger title={t('vs.removeAsk', { name: removing.about.name })} description={t('vs.removeHint')} confirm={t('common.remove')}
          errorText={(err) => spaceErrorText(err, t)}
          run={async () => {
            const m = removing.about!
            await space.changeMembers((log) => (log.members.has(m.id) ? [{ do: 'remove', person: m.id }] : null))
            showToast(t('vs.removed', { name: m.name }))
          }}
        />
      )}
    </div>
  )
}

/** Finds a colleague, shows the number by which two people can check that
 *  nobody is in between, and takes them in. */
function AddPerson({ spaces, space, now, onClose, onAdded }: Pick<PartProps, 'spaces' | 'space' | 'now'> & { onClose: () => void; onAdded: (name: string) => void }) {
  const { t } = useLanguage()
  const [who, setWho] = useState<Colleague | null>(null)
  const [looking, setLooking] = useState(false)
  const [role, setRole] = useState<SpaceRole>('viewer')
  const [sure, setSure] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const without = useMemo(() => new Set(now.members.map((m) => m.id)), [now.members])

  const pick = async (p: Picked) => {
    if (p.kind !== 'person') return
    setError('')
    setWho(null)
    setSure(false)
    setLooking(true)
    try { setWho(await spaces.person(p.person.id)) } catch (err) { setError(spaceErrorText(err, t)) } finally { setLooking(false) }
  }
  const changed = who?.known === 'changed'
  const add = async () => {
    if (!who || (changed && !sure)) return
    setBusy(true)
    setError('')
    try {
      await space.changeMembers((log) => (log.members.has(who.id) ? null : [{ do: 'add', person: who.id, role, kem: who.kem, sig: who.sig }]))
      // Remembered from now on: other keys under this name are noticed then.
      await spaces.believe(who, false).catch(() => {})
      onAdded(who.name)
    } catch (err) {
      setError(spaceErrorText(err, t))
      setBusy(false)
    }
  }
  return (
    <Dialog
      open onClose={onClose} title={t('vs.add')} description={t('vs.addHint')} size="lg" className="sm:min-h-[24rem]"
      footer={<><Button onClick={onClose}>{t('common.cancel')}</Button><Button variant="primary" id="space-add-confirm" disabled={!who || (changed && !sure)} loading={busy} onClick={() => { void add() }}>{t('vs.add')}</Button></>}
    >
      <div className="space-y-4 pt-1">
        <PeoplePicker label={t('vs.who')} without={without} onPick={(p) => { void pick(p) }} disabled={busy} autoFocus />
        {looking && <SkeletonText />}
        {who && (
          <div data-testid="space-newcomer" className="space-y-4 rounded-xl border border-line bg-surface p-4">
            <div className="flex items-center gap-3">
              <Avatar name={who.name} src={who.avatar} size="sm" />
              <span className="min-w-0"><span className="block truncate text-sm font-medium text-content">{who.name}</span><span className="block truncate text-xs text-content-tertiary">{who.email}</span></span>
            </div>
            <Select label={t('share.newMay')} value={role} onChange={(e) => setRole(e.target.value as SpaceRole)} options={ROLES.map((r) => ({ value: r, label: t(ROLE_TEXT[r]) }))} />
            {changed && (
              <Notice tone="danger">
                <p className="font-medium text-content">{t('workspace.share.keyChanged')}</p>
                <p className="mt-1">{t('workspace.share.keyChangedBody')}</p>
              </Notice>
            )}
            <div>
              <SafetyNumber label={t('workspace.share.numberOf', { name: who.name })} number={who.number} />
              <p className="mt-1 text-xs text-content-tertiary">{t('workspace.share.compareHint')}</p>
            </div>
            {changed && <Checkbox id="space-key-sure" checked={sure} onChange={setSure}>{t('workspace.share.keyChangedConfirm')}</Checkbox>}
          </div>
        )}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      </div>
    </Dialog>
  )
}

function CheckNumber({ open, spaces, member, known, onClose, onDone }: { open: boolean; spaces: PartProps['spaces']; member: Member; known: Known; onClose: () => void; onDone: () => void }) {
  const { t } = useLanguage()
  const [number, setNumber] = useState('')
  useEffect(() => { void spaces.numberOf(member).then(setNumber).catch(() => {}) }, [spaces, member])
  return (
    <ActionDialog
      open={open} onClose={onClose} title={t('workspace.share.numberOf', { name: member.name })} description={t('workspace.share.compareHint')} confirm={t('vs.markCompared')} ready={!!number}
      errorText={(err) => spaceErrorText(err, t)}
      run={async () => { await spaces.believe(member, true); onDone() }}
    >
      {known === 'changed' && <Notice tone="danger"><p className="font-medium text-content">{t('workspace.share.keyChanged')}</p><p className="mt-1">{t('workspace.share.keyChangedBody')}</p></Notice>}
      <SafetyNumber number={number} />
    </ActionDialog>
  )
}
