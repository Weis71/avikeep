import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { AlertTriangle, Copy, Link2, RotateCcw, ShieldCheck, X } from 'lucide-react'
import { identityApi, workspaceApi } from '../../api'
import type { GrantRecipientWire, InvitationWire } from '../../api'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { useWorkspaceEvents } from '../../context/RealtimeContext'
import { useToast } from '../../context/ToastContext'
import { useAnswer } from '../../hooks/useAnswer'
import { refusalOf } from '../../utils/refusal'
import type { PublicKeys } from '../../utils/workspace/fingerprint'
import { ROLE_EDITOR, ROLE_VIEWER } from '../../utils/workspace/grant'
import { inviteToDocument } from '../../utils/workspace/invite'
import type { PinVerdict } from '../../utils/workspace/pins'
import { changeGrantRole, meet, rotateDocumentKey, shareDocument, whoStays } from '../../utils/workspace/rotate'
import Avatar from '../Avatar'
import TryAgain from '../files/TryAgain'
import { copyText } from '../links/LinkCard'
import PeoplePicker from '../PeoplePicker'
import type { Picked } from '../PeoplePicker'
import { Button, Dialog, IconButton, Notice, Select, SkeletonText } from '../ui'
import AccessHistory from './AccessHistory'
import KeyChange, { SafetyNumber, useSafetyNumber } from './KeyChange'
import type { Library, LibraryState, OpenDocument, Sharing } from './library'
import { workspaceErrorText } from './workspaceError'

/** A new key means the whole text goes to the server once more. */
const GIVE_UP_MS = 120_000

/**
 * Who may read or edit one document.
 *
 * Finding somebody and sharing with them are two steps. The server is the one
 * that says which keys a person has, and one that named keys of its own could
 * read everything that is sent to them. So their keys are compared with those
 * this account noted, and the number is shown by which two people can check it
 * themselves.
 *
 * Taking access away can mean two things. Without a new key the server just
 * stops handing over the document, and the person still has the old key. Both
 * are offered, and say what they do.
 */
export default function ShareDialog({ doc, library, state, open, onClose }: {
  doc: OpenDocument
  library: Library
  state: LibraryState
  open: boolean
  onClose: () => void
}) {
  const { t } = useLanguage()
  return (
    <Dialog open={open} onClose={onClose} title={t('share.title', { name: doc.title || t('workspace.untitled') })} size="lg" className="sm:min-h-[28rem]">
      {state.sharing ? <People doc={doc} library={library} sharing={state.sharing} />
        : state.replaced ? <Notice tone="danger">{t('workspace.err.replaced')}</Notice>
          : <SkeletonText />}
    </Dialog>
  )
}

/** Whoever is about to get access. */
type Newcomer =
  | { is: 'looking' }
  | { is: 'found'; id: string; name: string; email: string; keys: PublicKeys; verdict: PinVerdict }
  /** Nobody the document could be sealed for: they get a link. */
  | { is: 'without keys'; name: string; email: string }
  | { is: 'invited'; email: string; link: string }

type Leaving = { person: GrantRecipientWire; unknown: GrantRecipientWire[] } | { everybody: true }

function People({ doc, library, sharing: { identity, known } }: { doc: OpenDocument; library: Library; sharing: Sharing }) {
  const { t } = useLanguage()
  const { user } = useAuth()
  const { showToast } = useToast()
  const me = user!.id
  const { data, error, busy: loading, reload } = useAnswer(`access ${doc.id}`, async () => {
    const [grants, invitations] = await Promise.all([workspaceApi.listGrants(doc.id), workspaceApi.listInvitations(doc.id)])
    return { data: { access: grants.data.grants, invitations: invitations.data.invitations.filter((i) => !i.claimed_at && !i.revoked_at) } }
  })
  const access = data?.access
  useEffect(() => { if (access) void meet(known, access) }, [known, access])
  useWorkspaceEvents((event) => { if (event.document_id === doc.id && event.kind !== 'document.updated') void reload() })

  const [role, setRole] = useState<number>(ROLE_VIEWER)
  const [newcomer, setNewcomer] = useState<Newcomer | null>(null)
  const [leaving, setLeaving] = useState<Leaving | null>(null)
  const [busy, setBusy] = useState('')
  const [problem, setProblem] = useState('')

  /** Does something about access, says how it went, and looks at what is there now. */
  const act = async (which: string, does: () => Promise<unknown>, said?: string) => {
    setBusy(which)
    setProblem('')
    try {
      if (await does() !== false && said) showToast(said)
    } catch (err) {
      setProblem(workspaceErrorText(err, t))
    } finally {
      await reload()
      setBusy('')
      void library.readOwn()
    }
  }

  const without = useMemo(() => new Set([me, ...(access ?? []).map((g) => g.recipient_id)]), [me, access])
  const roles = useMemo(() => [
    { value: String(ROLE_VIEWER), label: t('share.role.viewer') },
    { value: String(ROLE_EDITOR), label: t('share.role.editor') },
  ], [t])

  const choose = async (who: Picked) => {
    if (who.kind !== 'person') return
    const { id, name, email } = who.person
    setProblem('')
    setNewcomer({ is: 'looking' })
    try {
      const { data: found } = await identityApi.lookupByAccountId(id)
      const keys = { publicKEM: found.public_kem, publicSig: found.public_sig }
      setNewcomer({ is: 'found', id, name, email, keys, verdict: await known.check(id, keys) })
    } catch (err) {
      if (refusalOf(err).code === 'NO_RECIPIENT') return setNewcomer({ is: 'without keys', name, email })
      setNewcomer(null)
      setProblem(workspaceErrorText(err, t))
    }
  }
  const share = (who: Extract<Newcomer, { is: 'found' }>) => act('share', async () => {
    if (who.verdict.status === 'changed') await known.accept(who.id, who.keys)
    await shareDocument(doc.id, library.keyring, identity, me, { id: who.id, role, publicKEM: who.keys.publicKEM })
    setNewcomer(null)
  }, t('share.given', { name: who.name }))
  const invite = (email: string) => act('invite', async () => {
    const link = await inviteToDocument(doc.id, library.keyring, identity, me, email, role)
    setNewcomer({ is: 'invited', email, link })
  })

  const nameOf = (g: GrantRecipientWire) => g.recipient_name || g.recipient_email
  const changeRole = (g: GrantRecipientWire, to: number) => act(g.recipient_id, async () => {
    await meet(known, [g])
    const keys = known.of(g.recipient_id)
    if (!keys) { setProblem(t('workspace.share.keysUnknown', { name: nameOf(g) })); return false }
    return changeGrantRole(doc.id, library.keyring, identity, me, { id: g.recipient_id, role: to, publicKEM: keys.publicKEM })
  }, t('share.changed', { name: nameOf(g) }))

  /** Who is there now, and which of them can get a new key. */
  const staying = useCallback(async (without: string) => {
    const { data: { grants } } = await workspaceApi.listGrants(doc.id)
    await meet(known, grants)
    return whoStays(known, grants, without)
  }, [doc.id, known])
  const askToRemove = (person: GrantRecipientWire) => act(person.recipient_id, async () => {
    setLeaving({ person, unknown: (await staying(person.recipient_id)).unknown })
  })
  const newKey = (stay: Parameters<typeof rotateDocumentKey>[4]) =>
    rotateDocumentKey(doc, library.keyring, identity, me, stay, AbortSignal.timeout(GIVE_UP_MS))
  const removeForGood = (person: GrantRecipientWire, told: number) => act('leaving', async () => {
    const { stay, unknown } = await staying(person.recipient_id)
    // Somebody more would lose access than was said.
    if (unknown.length > told) { setLeaving({ person, unknown }); return false }
    await newKey(stay)
    setLeaving(null)
  }, t('share.taken', { name: nameOf(person) }))
  const removeOnly = (person: GrantRecipientWire) => act('leaving', async () => {
    try {
      await workspaceApi.revokeGrant(doc.id, person.recipient_id)
    } catch (err) {
      if (refusalOf(err).status !== 404) throw err // they left by themselves
    }
    setLeaving(null)
  }, t('share.taken', { name: nameOf(person) }))
  const removeEverybody = () => act('leaving', async () => { await newKey([]); setLeaving(null) }, t('workspace.share.stopped'))

  if (error && !data) return <TryAgain error={error} onRetry={reload} loading={loading} />
  if (!data || !access) return <SkeletonText />
  const inviting = data.invitations.length > 0
  return (
    <div className="space-y-6">
      <section>
        <div className="flex items-start gap-2">
          <PeoplePicker
            label={t('workspace.share.who')}
            without={without}
            onPick={(who) => void choose(who)}
            onAddress={(email) => { setProblem(''); setNewcomer({ is: 'without keys', name: '', email }) }}
            disabled={newcomer?.is === 'looking' || !!busy}
          />
          <Select aria-label={t('share.newMay')} options={roles} value={String(role)} onChange={(e) => setRole(Number(e.target.value))} containerClassName="w-36 shrink-0" />
        </div>
        <p className="pt-1.5 text-xs text-content-tertiary">{t(role === ROLE_EDITOR ? 'workspace.share.editorNote' : 'workspace.share.viewOnlyNote')}</p>
        {newcomer?.is === 'found' && (
          <Found key={newcomer.id} who={newcomer} mine={identity} busy={busy === 'share'} onShare={() => void share(newcomer)} onCancel={() => setNewcomer(null)} />
        )}
        {newcomer?.is === 'without keys' && (
          <Box title={newcomer.name ? t('workspace.share.noKeysTitle', { name: newcomer.name }) : t('workspace.share.noAccountTitle')} more={newcomer.email} testId="invite">
            <p className="text-xs text-content-secondary">{t(newcomer.name ? 'workspace.share.noKeysBody' : 'workspace.share.noAccountBody')}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="primary" loading={busy === 'invite'} leadingIcon={<Link2 className="h-4 w-4" />} onClick={() => void invite(newcomer.email)}>{t('workspace.share.createInvite')}</Button>
              <Button size="sm" onClick={() => setNewcomer(null)}>{t('common.cancel')}</Button>
            </div>
          </Box>
        )}
        {newcomer?.is === 'invited' && <Invited email={newcomer.email} link={newcomer.link} onDone={() => setNewcomer(null)} />}
        {problem && <p role="alert" className="pt-3 text-sm text-danger">{problem}</p>}
      </section>

      <section aria-label={t('workspace.share.accessTitle')}>
        <h3 className="text-sm font-semibold text-content">{t('workspace.share.accessTitle')}</h3>
        {access.length === 0 && <p className="pt-1 text-sm text-content-tertiary">{t('workspace.share.accessEmpty')}</p>}
        <ul className="divide-y divide-[var(--border-subtle)]">
          {access.map((g) => (
            <Person
              key={g.recipient_id}
              grant={g}
              name={nameOf(g)}
              mine={identity}
              theirs={known.of(g.recipient_id) ?? null}
              roles={roles}
              busy={busy === g.recipient_id}
              onRole={(to) => void changeRole(g, to)}
              onRemove={() => void askToRemove(g)}
            >
              {leaving && 'person' in leaving && leaving.person.recipient_id === g.recipient_id && (
                <Box title={t('workspace.share.removeConfirm', { name: nameOf(g) })} testId="remove-access">
                  {leaving.unknown.length > 0 && <Notice tone="warning">{t('workspace.share.rotateDrops', { names: leaving.unknown.map(nameOf).join(', ') })}</Notice>}
                  <div>
                    <Button size="sm" variant="primary" loading={busy === 'leaving'} leadingIcon={<RotateCcw className="h-3.5 w-3.5" />} onClick={() => void removeForGood(g, leaving.unknown.length)}>
                      {t('workspace.share.removeAndRotate')}
                    </Button>
                    <p className="pt-1 text-xs text-content-tertiary">{t('workspace.share.removeAndRotateHint')}{inviting && ` ${t('workspace.share.invitesEnd')}`}</p>
                  </div>
                  <div>
                    <Button size="sm" disabled={busy === 'leaving'} onClick={() => void removeOnly(g)}>{t('workspace.share.removeOnly')}</Button>
                    <p className="pt-1 text-xs text-content-tertiary">{t('workspace.share.removeOnlyHint')}</p>
                  </div>
                  <Button size="sm" variant="ghost" disabled={busy === 'leaving'} onClick={() => setLeaving(null)}>{t('common.cancel')}</Button>
                </Box>
              )}
            </Person>
          ))}
        </ul>
        {access.length > 1 && !leaving && (
          <Button size="sm" variant="ghost" className="mt-2 !text-danger" onClick={() => setLeaving({ everybody: true })}>{t('workspace.share.stopAll')}</Button>
        )}
        {leaving && 'everybody' in leaving && (
          <Box title={t('workspace.share.stopAll')} testId="remove-everybody">
            <p className="text-xs text-content-secondary">{t('workspace.share.stopAllConfirm')}{inviting && ` ${t('workspace.share.invitesEnd')}`}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="danger" loading={busy === 'leaving'} onClick={() => void removeEverybody()}>{t('workspace.share.stopAllAction')}</Button>
              <Button size="sm" disabled={busy === 'leaving'} onClick={() => setLeaving(null)}>{t('common.cancel')}</Button>
            </div>
          </Box>
        )}
      </section>

      {inviting && (
        <Invitations
          open={data.invitations}
          busy={busy}
          onCancel={(i) => void act(i.id, () => workspaceApi.revokeInvitation(doc.id, i.id), t('workspace.share.inviteCancelled'))}
        />
      )}

      <AccessHistory documentId={doc.id} stamp={data} />
    </div>
  )
}

/** Something about one person that wants an answer. */
function Box({ title, more, children, testId }: { title: string; more?: string; children: ReactNode; testId: string }) {
  return (
    <div className="mt-3 space-y-3 rounded-xl border border-line bg-surface-elevated p-4" data-testid={testId}>
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-content">{title}</p>
        {more && <p className="truncate text-xs text-content-tertiary">{more}</p>}
      </div>
      {children}
    </div>
  )
}

/** Who was found, whether these are the keys they always had, and the last step. */
function Found({ who, mine, busy, onShare, onCancel }: {
  who: Extract<Newcomer, { is: 'found' }>; mine: PublicKeys; busy: boolean; onShare: () => void; onCancel: () => void
}) {
  const { t } = useLanguage()
  const { verdict, keys } = who
  const [sure, setSure] = useState(false)
  const number = useSafetyNumber(mine, keys)
  return (
    <Box title={who.name} more={who.email} testId="share-with">
      {verdict.status === 'changed'
        ? <KeyChange mine={mine} offered={keys} before={verdict.before} sure={sure} onSure={setSure} />
        : (
          <div className="space-y-1.5">
            <p className="flex items-center gap-1.5 text-xs text-content-secondary">
              <ShieldCheck className={verdict.status === 'known' ? 'h-3.5 w-3.5 text-success' : 'h-3.5 w-3.5 text-content-tertiary'} aria-hidden="true" />
              {t(verdict.status === 'known' ? 'workspace.share.keyKnown' : 'workspace.share.keyFirstSeen')}
            </p>
            <SafetyNumber number={number} />
            <p className="text-xs text-content-tertiary">{t('workspace.share.compareHint')}</p>
          </div>
        )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="primary" loading={busy} disabled={verdict.status === 'changed' && !sure} onClick={onShare}>{t('workspace.share.shareAction')}</Button>
        <Button size="sm" disabled={busy} onClick={onCancel}>{t('common.cancel')}</Button>
      </div>
    </Box>
  )
}

/** The link is there this one time: the server never had all of it. */
function Invited({ email, link, onDone }: { email: string; link: string; onDone: () => void }) {
  const { t } = useLanguage()
  const { showToast } = useToast()
  return (
    <Box title={t('workspace.share.inviteReadyTitle')} more={email} testId="invited">
      <div className="flex items-center gap-2">
        <input
          readOnly
          aria-label={t('workspace.share.inviteLink')}
          value={link}
          onFocus={(e) => e.currentTarget.select()}
          className="h-8 min-w-0 flex-1 rounded-md border border-line bg-surface px-2.5 font-mono text-xs text-content"
        />
        <Button size="sm" leadingIcon={<Copy className="h-3.5 w-3.5" />} onClick={() => copyText(link).then(() => showToast(t('share.link.copied')), () => showToast(t('share.link.copyFailed'), 'error'))}>
          {t('share.link.copy')}
        </Button>
      </div>
      <p className="text-xs text-content-secondary">{t('workspace.share.inviteOnceWarning')} {t('workspace.share.inviteLinkWarning')}</p>
      <Button size="sm" onClick={onDone}>{t('common.close')}</Button>
    </Box>
  )
}

function Person({ grant, name, mine, theirs, roles, busy, onRole, onRemove, children }: {
  grant: GrantRecipientWire
  name: string
  mine: PublicKeys
  /** Null while their keys are not known. */
  theirs: PublicKeys | null
  roles: { value: string; label: string }[]
  busy: boolean
  onRole: (role: number) => void
  onRemove: () => void
  children: ReactNode
}) {
  const { t } = useLanguage()
  const [compare, setCompare] = useState(false)
  const number = useSafetyNumber(mine, compare ? theirs : null)
  return (
    <li className="py-2.5" data-access={grant.recipient_email} data-role={grant.role}>
      <div className="flex items-center gap-3">
        <Avatar name={name} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm text-content">{name}</span>
          <span className="block truncate text-xs text-content-tertiary">
            {grant.recipient_email}{!grant.accepted_at && ` · ${t('workspace.share.pending')}`}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1">
          <IconButton size="sm" variant="ghost" label={t('workspace.share.numberOf', { name })} aria-expanded={compare} onClick={() => setCompare(!compare)}>
            <ShieldCheck className="h-4 w-4" />
          </IconButton>
          <Select size="sm" aria-label={t('share.mayNamed', { name })} options={roles} value={String(grant.role)} disabled={busy} onChange={(e) => onRole(Number(e.target.value))} containerClassName="w-28 sm:w-32" />
          <IconButton size="sm" label={t('share.takeAway', { name })} loading={busy} onClick={onRemove}><X className="h-4 w-4" /></IconButton>
        </span>
      </div>
      {compare && (
        <div className="space-y-1.5 pl-11 pt-2">
          {theirs ? (
            <>
              <SafetyNumber number={number} />
              <p className="text-xs text-content-tertiary">{t('workspace.share.compareHint')}</p>
            </>
          ) : <p className="text-xs text-content-tertiary">{t('workspace.share.keysUnknown', { name })}</p>}
        </div>
      )}
      {children}
    </li>
  )
}

function Invitations({ open, busy, onCancel }: { open: InvitationWire[]; busy: string; onCancel: (invitation: InvitationWire) => void }) {
  const { t } = useLanguage()
  const fmt = useFormat()
  return (
    <section aria-label={t('workspace.share.invitesTitle')}>
      <h3 className="text-sm font-semibold text-content">{t('workspace.share.invitesTitle')}</h3>
      <ul className="divide-y divide-[var(--border-subtle)]">
        {open.map((i) => {
          const over = new Date(i.expires_at).getTime() < Date.now()
          return (
            <li key={i.id} data-invitation={i.email} className="flex items-center gap-3 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-content">{i.email}</span>
                <span className="flex items-center gap-1.5 text-xs text-content-tertiary">
                  {over && <AlertTriangle className="h-3.5 w-3.5 text-warning" aria-hidden="true" />}
                  {t(i.role === ROLE_EDITOR ? 'share.role.editor' : 'share.role.viewer')} · {over ? t('workspace.share.inviteExpired') : t('workspace.share.inviteExpires', { date: fmt.date(i.expires_at) })}
                </span>
              </span>
              <IconButton size="sm" label={t('workspace.share.cancelInvite')} loading={busy === i.id} onClick={() => onCancel(i)}><X className="h-4 w-4" /></IconButton>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
