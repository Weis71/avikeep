import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Hourglass, Link2Off, Lock, Unplug, Wrench } from 'lucide-react'
import { visitorApi, type OpenedLink } from '../api'
import { PasswordField } from '../components/auth/fields'
import BrandSpinner from '../components/BrandSpinner'
import OpenLink, { type Step } from '../components/links/OpenLink'
import PublicFrame, { PublicCard } from '../components/PublicFrame'
import { Button } from '../components/ui'
import { useLanguage } from '../context/LanguageContext'
import type { TranslationKey } from '../i18n'
import { fileErrorText } from '../utils/fileError'
import { refusalOf } from '../utils/refusal'

/** What this tab keeps beside the address. A page that is loaded again is no new
 *  visit and does not ask for the password again, and the browser's Back button
 *  goes up the folders. */
interface Kept { link?: string; way?: Step[] }

type View =
  | { at: 'opening' }
  | { at: 'password'; error: string }
  | { at: 'closed'; why: string }
  | { at: 'maintained'; note: string }
  | { at: 'failed'; error: unknown }
  | { at: 'open'; link: OpenedLink }

const CLOSED: Record<string, [title: TranslationKey, text: TranslationKey]> = {
  closed: ['link.closed.title', 'link.closed.text'],
  expired: ['link.expired.title', 'link.closed.text'],
  used_up: ['link.usedUp.title', 'link.usedUp.text'],
  pending: ['link.pending.title', 'link.pending.text'],
  unknown: ['link.unknown.title', 'link.unknown.text'],
}

/**
 * What somebody sees who opens a public link: a file, or a folder to look
 * through. What opens the link is behind the # of the address. Browsers do not
 * send that part along, so it is in no server's log; this page hands it over
 * once and gets a cookie for this link alone.
 */
export default function PublicLinkPage() {
  const { t } = useLanguage()
  const { hash, state } = useLocation()
  const navigate = useNavigate()
  const token = hash.slice(1)
  const kept = useRef<Kept>({})
  kept.current = (state ?? {}) as Kept
  const [view, setView] = useState<View>({ at: 'opening' })
  const [busy, setBusy] = useState(false)
  const turn = useRef(0)

  const enter = useCallback(async (password?: string) => {
    const mine = ++turn.current
    const ask = async () => {
      if (kept.current.link && password === undefined) {
        try {
          return (await visitorApi.get(kept.current.link)).data
        } catch (err) {
          if (refusalOf(err).code !== 'LINK_REOPEN') throw err
        }
      }
      return (await visitorApi.open(token, password)).data
    }
    setBusy(true)
    try {
      const link = await ask()
      if (mine !== turn.current) return
      navigate({ hash: `#${token}` }, { replace: true, state: { ...kept.current, link: link.id } satisfies Kept })
      setView({ at: 'open', link })
    } catch (err) {
      if (mine !== turn.current) return
      const { status, code, data } = refusalOf(err)
      if (code === 'LINK_PASSWORD') setView({ at: 'password', error: '' })
      else if (code === 'LINK_PASSWORD_WRONG') setView({ at: 'password', error: t('link.password.wrong') })
      else if (code === 'LINK_CLOSED') setView({ at: 'closed', why: String(data.why) })
      else if (code === 'MAINTENANCE_MODE') setView({ at: 'maintained', note: String(data.note ?? '') })
      else if (status === 404) setView({ at: 'closed', why: 'unknown' })
      else if (password !== undefined) setView({ at: 'password', error: fileErrorText(err, t) })
      else setView({ at: 'failed', error: err })
    } finally {
      if (mine === turn.current) setBusy(false)
    }
  }, [token, navigate, t])

  // Once for each address, not for each language the page is read in.
  const begin = useRef(enter)
  begin.current = enter
  useEffect(() => {
    if (token) {
      setView({ at: 'opening' })
      void begin.current()
    } else {
      setView({ at: 'closed', why: 'unknown' })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a counter, not an element: the newest value is the right one
    return () => { turn.current++ }
  }, [token])

  const name = view.at === 'open' ? view.link.item.name : ''
  useEffect(() => { document.title = name ? `${name} · AVIkeep` : 'AVIkeep' }, [name])

  if (view.at === 'open') {
    return (
      <PublicFrame footer={t('link.recorded')}>
        <OpenLink
          link={view.link}
          way={kept.current.way ?? []}
          onWay={(way) => navigate({ hash: `#${token}` }, { state: { link: view.link.id, way } satisfies Kept })}
          onChanged={(link) => setView({ at: 'open', link })}
          // The link was closed meanwhile, or this visit is over.
          onLost={() => void enter()}
        />
      </PublicFrame>
    )
  }
  return (
    <PublicFrame>
      {view.at === 'opening' && <div className="m-auto"><BrandSpinner size={48} /></div>}
      {view.at === 'password' && <PasswordCard error={view.error} busy={busy} onSubmit={(p) => void enter(p)} />}
      {view.at === 'closed' && <ClosedCard why={view.why} />}
      {view.at === 'maintained' && (
        <PublicCard icon={Wrench} title={t('gate.maintenance.title')} description={view.note ? <span className="whitespace-pre-line break-words">{view.note}</span> : t('link.maintained')} testId="link-maintained">
          <Button variant="primary" size="lg" fullWidth loading={busy} onClick={() => void enter()}>{t('gate.checkAgain')}</Button>
        </PublicCard>
      )}
      {view.at === 'failed' && (
        <PublicCard icon={Unplug} title={t('link.failed')} description={fileErrorText(view.error, t)} testId="link-failed">
          <Button variant="primary" size="lg" fullWidth loading={busy} onClick={() => void enter()}>{t('common.retry')}</Button>
        </PublicCard>
      )}
    </PublicFrame>
  )
}

function ClosedCard({ why }: { why: string }) {
  const { t } = useLanguage()
  const [title, text] = CLOSED[why] ?? CLOSED.closed
  return <PublicCard icon={why === 'pending' ? Hourglass : Link2Off} title={t(title)} description={t(text)} testId={`link-${why}`} />
}

function PasswordCard({ error, busy, onSubmit }: { error: string; busy: boolean; onSubmit: (password: string) => void }) {
  const { t } = useLanguage()
  const [password, setPassword] = useState('')
  const [said, setSaid] = useState('') // what was typed when it was refused
  const wrong = !!error && said === password
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!password || busy) return
    setSaid(password)
    onSubmit(password)
  }
  return (
    <PublicCard icon={Lock} title={t('link.password.title')} description={t('link.password.hint')} testId="link-password">
      <form onSubmit={submit} className="space-y-4">
        <PasswordField id="link-password-field" name="link-password" label={t('login.password')} value={password} onChange={setPassword} autoComplete="off" autoFocus invalid={wrong} describedBy="link-password-error" />
        <p id="link-password-error" role="alert" className="text-sm text-danger empty:hidden">{wrong && !busy ? error : ''}</p>
        <Button type="submit" variant="primary" size="lg" fullWidth loading={busy} disabled={!password}>{t('link.password.open')}</Button>
      </form>
    </PublicCard>
  )
}
