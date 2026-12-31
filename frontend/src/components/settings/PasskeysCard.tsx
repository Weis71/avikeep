import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Fingerprint, Link2, Plus, Trash2 } from 'lucide-react'
import { browserSupportsWebAuthn, startRegistration } from '@simplewebauthn/browser'
import { passkeysApi, type Passkey } from '../../api'
import { useAccountKey } from '../../context/AccountKeyContext'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { useToast } from '../../context/ToastContext'
import { linkPasskey, passkeyCancelled, passkeyErrorText } from '../../utils/passkeys'
import { refusalOf } from '../../utils/refusal'
import { buildPrfCapabilityExtension, prfCapabilityEnabled } from '../../utils/webauthnPrf'
import { Badge, Button, Dialog, IconButton, Input, SkeletonRow } from '../ui'
import SettingsCard, { SettingsRow } from './SettingsCard'

/** Settings → Security → Passkeys. A browser's passkey window opens only after a
 *  click, never by itself: also linking one that was just added is a button. */
export default function PasskeysCard() {
  const { getAccountKey } = useAccountKey()
  const { t } = useLanguage()
  const fmt = useFormat()
  const { showToast } = useToast()
  const [supported] = useState(browserSupportsWebAuthn)
  const [passkeys, setPasskeys] = useState<Passkey[] | null>(null)
  const [failed, setFailed] = useState('')
  const [full, setFull] = useState(false)
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')
  /** What is under way: a passkey's id, or "add". */
  const [busy, setBusy] = useState('')
  const [removing, setRemoving] = useState<Passkey | null>(null)

  const load = useCallback(async () => {
    try {
      const { data } = await passkeysApi.list()
      setPasskeys(data.passkeys)
      setFull(data.passkeys.length >= data.most)
      setFailed('')
    } catch (err) {
      setFailed(passkeyErrorText(err, t))
    }
  }, [t])
  useEffect(() => { void load() }, [load])

  const run = async (what: string, action: () => Promise<void>) => {
    if (busy) return
    setBusy(what)
    try {
      await action()
    } catch (err) {
      if (!passkeyCancelled(err) && refusalOf(err).code !== 'REAUTH_CANCELLED') showToast(passkeyErrorText(err, t), 'error')
    } finally {
      setBusy('')
    }
  }

  const add = (e: FormEvent) => {
    e.preventDefault()
    void run('add', async () => {
      const { data } = await passkeysApi.addBegin()
      const credential = await startRegistration({ optionsJSON: { ...data.publicKey, extensions: buildPrfCapabilityExtension() } as never })
      await passkeysApi.addFinish(credential, name.trim(), prfCapabilityEnabled(credential.clientExtensionResults))
      setName('')
      setNaming(false)
      showToast(t('sec.passkeyAdded'))
      await load()
    })
  }

  const link = (p: Passkey) => run(p.id, async () => {
    const key = getAccountKey()
    if (!key) return
    if (await linkPasskey(p.id, key)) showToast(t('passkeyBanner.success'))
    else showToast(t('passkey.err.cannotUnlock'), 'error')
    await load()
  })

  const remove = (p: Passkey) => {
    setRemoving(null)
    void run(p.id, async () => {
      await passkeysApi.remove(p.id)
      showToast(t('sec.passkeyRemoved'))
      await load()
    })
  }

  return (
    <SettingsCard
      icon={Fingerprint}
      title={t('sec.passkeysTitle')}
      badge={!!passkeys?.length && <Badge>{passkeys.length}</Badge>}
      description={t('sec.passkeysHint')}
      testId="passkeys"
    >
      {failed ? <p role="alert" className="text-sm text-danger">{failed}</p>
        : !passkeys ? <SkeletonRow count={1} />
          : passkeys.length === 0 ? <p className="text-sm text-content-tertiary">{t('sec.noPasskeys')}</p>
            : (
              <ul className="space-y-2">
                {passkeys.map((p) => {
                  const label = p.name || t('sec.passkeyUnnamed')
                  return (
                    <SettingsRow
                      key={p.id}
                      icon={Fingerprint}
                      title={label}
                      badges={<>
                        {p.linked && <Badge tone="success" title={t('sec.passkeyInstantUnlockHint')}>{t('sec.passkeyInstantUnlock')}</Badge>}
                        {p.synced && <Badge>{t('sec.passkeySynced')}</Badge>}
                        {p.locked && <Badge tone="danger">{t('sec.passkeyCloneWarning')}</Badge>}
                      </>}
                      detail={`${t('sec.passkeyCreated')} ${fmt.date(p.created_at)} · ${p.last_used_at ? `${t('sec.passkeyLastUsed')} ${fmt.date(p.last_used_at)}` : t('sec.passkeyNeverUsed')}`}
                      action={<>
                        {supported && p.key_capable && !p.linked && !p.locked && (
                          <Button
                            size="sm" onClick={() => void link(p)} loading={busy === p.id} disabled={!!busy}
                            leadingIcon={<Link2 className="h-3.5 w-3.5" />} title={t('sec.passkeyInstantUnlockHint')}
                          >
                            {t('passkeyBanner.enable')}
                          </Button>
                        )}
                        <IconButton size="sm" label={`${t('sec.removePasskey')}: ${label}`} disabled={!!busy} onClick={() => setRemoving(p)}>
                          <Trash2 className="h-4 w-4" />
                        </IconButton>
                      </>}
                    />
                  )
                })}
              </ul>
            )}

      {!failed && passkeys && (
        <div className="mt-4">
          {!supported ? <p className="text-sm text-warning">{t('sec.passkeysNotSupported')}</p>
            : naming ? (
              <form onSubmit={add} className="flex flex-wrap items-center gap-2">
                <Input
                  containerClassName="min-w-[220px] flex-1" maxLength={100} autoFocus
                  value={name} onChange={(e) => setName(e.target.value)}
                  placeholder={t('sec.passkeyNamePlaceholder')} aria-label={t('sec.passkeyNamePlaceholder')}
                />
                <Button type="submit" variant="primary" loading={busy === 'add'} leadingIcon={<Fingerprint className="h-4 w-4" />}>{t('sec.confirmAddPasskey')}</Button>
                <Button variant="ghost" onClick={() => { setNaming(false); setName('') }}>{t('common.cancel')}</Button>
              </form>
            ) : (
              <Button onClick={() => setNaming(true)} disabled={full} leadingIcon={<Plus className="h-4 w-4" />}>{t('sec.addPasskey')}</Button>
            )}
        </div>
      )}

      <Dialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        size="sm"
        title={t('sec.removePasskeyTitle', { name: removing?.name || t('sec.passkeyUnnamed') })}
        description={t('sec.removePasskeyBody')}
        footer={<>
          <Button onClick={() => setRemoving(null)}>{t('common.cancel')}</Button>
          <Button variant="danger" onClick={() => removing && remove(removing)}>{t('sec.removePasskey')}</Button>
        </>}
      />
    </SettingsCard>
  )
}
