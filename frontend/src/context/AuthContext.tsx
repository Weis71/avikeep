import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { browserSupportsWebAuthn, startAuthentication } from '@simplewebauthn/browser'
import {
  authApi, HELD_BACK_EVENT, passkeysApi, SIGNED_OUT_EVENT, type Me, type Permission, type SignOutReason, type User,
} from '../api'
import { openUnderPasskey } from '../utils/accountKey'
import { forgetKeyOnDevice, keepKeyOnDevice, keyOnDevice } from '../utils/deviceKey'
import { announceLeaving, lastThings } from '../utils/leaving'
import { linkPasskey } from '../utils/passkeys'
import { isPublicPage } from '../utils/publicPages'
import { refusalOf } from '../utils/refusal'
import { chooseOwnPassword, isAccountKey, openAccountKey, signIn } from '../utils/signIn'
import { rememberSignOutReason } from '../utils/signOutReason'
import { buildPrfEvalExtension, extractPrfSecret } from '../utils/webauthnPrf'
import { useAccountKey } from './AccountKeyContext'

interface AuthContextValue {
  /** What the server says about whoever is signed in; null for nobody. */
  me: Me | null
  user: User | null
  /** The first answer has not come yet. */
  loading: boolean
  /** Nobody could say whether somebody is signed in: no answer, or an error. */
  unreachable: boolean
  /** Whether Administration lets this person do something. It decides what is
   *  shown; the server checks every request again. */
  can: (permission: Permission) => boolean
  login: (email: string, password: string, code?: string, captchaToken?: string) => Promise<void>
  /** The account key may stay closed: UnlockGate then asks for the password. */
  loginWithPasskey: () => Promise<void>
  /** The reason is for the sign-in page, when the person did not ask for it. */
  logout: (reason?: SignOutReason) => Promise<void>
  /** Asks the server again. null when nobody is signed in, or no answer came. */
  refreshUser: () => Promise<Me | null>
  /** Opens the account key with the password; false when that is wrong. Rejects
   *  when the server did not answer, which says nothing about the password. */
  unlock: (password: string) => Promise<boolean>
  /** In place of the password an administrator gave (utils/signIn.ts). */
  setOwnPassword: (password: string, had: Uint8Array | null, startOver: boolean) => Promise<void>
  /** Drops the key this browser holds, when the server says that it is not the
   *  account's. UnlockGate then asks for the password. */
  forgetKey: () => Promise<void>
  /** A passkey that could open the account key next time and does not yet. A
   *  browser's passkey window never opens by itself: PasskeyLinkBanner asks. */
  passkeyOffer: string | null
  dismissPasskeyOffer: () => void
  /** Links that passkey. Whether it worked. */
  acceptPasskeyOffer: () => Promise<boolean>
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined)

// Tells the other tabs of this browser which account is signed in ('' for
// none). They share its cookies: without this, a tab left open in one account
// would go on in the next one, encrypting with the first one's key. A sign-in
// says so twice: at once, and again when this tab is through and the key is in
// the device's store, where a reloaded tab finds it.
interface AccountMessage { userId: string; ready: boolean }

export function AuthProvider({ children }: { children: ReactNode }) {
  const { setAccountKey, getAccountKey, clearAccountKey } = useAccountKey()
  const [me, setMe] = useState<Me | null>(null)
  const [loading, setLoading] = useState(true)
  const [unreachable, setUnreachable] = useState(false)
  const [passkeyOffer, setPasskeyOffer] = useState<string | null>(null)
  // The passkey they signed in with: if the password had to open the key, this
  // is the one to offer first.
  const lastPasskey = useRef<string | null>(null)
  const meRef = useRef(me)
  meRef.current = me

  const refreshUser = useCallback(async (): Promise<Me | null> => {
    try {
      const { data } = await authApi.me()
      const kept = getAccountKey()
      if (kept && !(await isAccountKey(kept, data.key_check))) clearAccountKey()
      rememberSignOutReason(null)
      setUnreachable(false)
      setMe(data)
      return data
    } catch (err) {
      const { status, code } = refusalOf(err)
      const over = status === 401 || code === 'ACCOUNT_DISABLED'
      // Anything else says nothing about the session: what is known stays.
      setUnreachable(!over)
      if (over) {
        if (code === 'SESSION_TIMEOUT') rememberSignOutReason('idle')
        if (code === 'ACCOUNT_DISABLED') rememberSignOutReason('suspended')
        setMe(null)
      }
      return null
    }
  }, [getAccountKey, clearAccountKey])

  // A new tab, a reload, a restarted browser: the cookie still holds the
  // session, and the key may still be kept on this device (utils/deviceKey.ts).
  // UnlockGate asks for the password only when it is not.
  useEffect(() => {
    void (async () => {
      const now = await refreshUser()
      if (now && !getAccountKey()) {
        const kept = await keyOnDevice(now.user.id)
        if (kept && await isAccountKey(kept, now.key_check)) setAccountKey(kept)
        else if (kept) void forgetKeyOnDevice(now.user.id)
      }
    })().finally(() => setLoading(false))
  }, [refreshUser, getAccountKey, setAccountKey])

  // ── The end of a session ──────────────────────────────────────────────────
  // The sign-in page is loaded anew: that drops everything this page has
  // decrypted, in whichever part of the app.
  const leave = useCallback((reason: SignOutReason | null) => {
    const id = meRef.current?.user.id
    announceLeaving()
    rememberSignOutReason(reason)
    clearAccountKey()
    if (id) void forgetKeyOnDevice(id)
    const { pathname, search } = window.location
    if (isPublicPage(pathname)) { // reloading /i/… would lose the key in its address
      setMe(null)
      return
    }
    window.location.assign(reason && pathname !== '/' ? `/login?next=${encodeURIComponent(pathname + search)}` : '/login')
  }, [clearAccountKey])

  useEffect(() => {
    const onOver = (e: Event) => { if (meRef.current) leave((e as CustomEvent<SignOutReason>).detail) }
    // Once held back, every request of an open page says so again: the page in
    // front of it asks by itself from then on (BlockedGate).
    const onHeldBack = () => { if (meRef.current && !meRef.current.blocked) void refreshUser() }
    window.addEventListener(SIGNED_OUT_EVENT, onOver)
    window.addEventListener(HELD_BACK_EVENT, onHeldBack)
    return () => {
      window.removeEventListener(SIGNED_OUT_EVENT, onOver)
      window.removeEventListener(HELD_BACK_EVENT, onHeldBack)
    }
  }, [leave, refreshUser])

  // Another tab signed in as somebody else, or out: start over here.
  const otherTabs = useRef<BroadcastChannel | null>(null)
  const tellOtherTabs = (userId: string, ready: boolean) => otherTabs.current?.postMessage({ userId, ready } satisfies AccountMessage)
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return
    const channel = new BroadcastChannel('account-in-this-browser')
    otherTabs.current = channel
    channel.onmessage = ({ data }: MessageEvent<AccountMessage>) => {
      if (data.userId === (meRef.current?.user.id ?? '')) return
      clearAccountKey()
      if (!data.ready) return
      const { pathname } = window.location
      announceLeaving()
      if (isPublicPage(pathname) && pathname !== '/login') void refreshUser()
      else window.location.reload()
    }
    return () => {
      otherTabs.current = null
      channel.close()
    }
  }, [clearAccountKey, refreshUser])

  // ── Signing in ────────────────────────────────────────────────────────────

  const hold = async (now: Me, key: Uint8Array) => {
    setAccountKey(key)
    await keepKeyOnDevice(now.user.id, key)
  }

  const enter = async (now: Me, key: Uint8Array | null) => {
    clearAccountKey() // another account's may still be here
    tellOtherTabs(now.user.id, false)
    if (key) await hold(now, key)
    rememberSignOutReason(null)
    tellOtherTabs(now.user.id, true)
    setUnreachable(false)
    setMe(now)
  }

  const offerPasskey = async (now: Me) => {
    if (now.step || now.blocked || !browserSupportsWebAuthn()) return
    try {
      const { data } = await passkeysApi.list()
      const able = data.passkeys.filter((p) => p.key_capable && !p.linked && !p.locked)
      setPasskeyOffer((able.find((p) => p.id === lastPasskey.current) ?? able[0])?.id ?? null)
    } catch { /* nothing to offer then */ }
  }

  const login = async (email: string, password: string, code?: string, captchaToken?: string) => {
    const { me: now, accountKey } = await signIn(email, password, { code: code?.trim() || undefined, captcha_token: captchaToken || undefined })
    await enter(now, accountKey)
    if (accountKey) void offerPasskey(now)
  }

  const loginWithPasskey = async () => {
    const { data: begin } = await passkeysApi.signInBegin()
    const credential = await startAuthentication({ optionsJSON: { ...begin.publicKey, extensions: buildPrfEvalExtension() } as never })
    const { data: { passkey_id, passkey_wrapped_key, ...now } } = await passkeysApi.signInFinish(credential)
    lastPasskey.current = passkey_id
    // The passkey's own secret opens the key, if it is linked. The server never
    // sees that secret. Otherwise the copy on this device, if there is one.
    const secret = extractPrfSecret(credential.clientExtensionResults)
    const tries = [
      async () => (secret && passkey_wrapped_key ? openUnderPasskey(passkey_wrapped_key, secret) : null),
      () => keyOnDevice(now.user.id),
    ]
    let key: Uint8Array | null = null
    for (const open of tries) {
      const got = await open().catch(() => null)
      if (got && await isAccountKey(got, now.key_check)) {
        key = got
        break
      }
    }
    await enter(now, key)
  }

  const unlock = async (password: string): Promise<boolean> => {
    if (!me) return false
    const key = await openAccountKey(password)
    if (!key) return false
    await hold(me, key)
    void offerPasskey(me)
    return true
  }

  const setOwnPassword = async (password: string, had: Uint8Array | null, startOver: boolean) => {
    if (!me) return
    await hold(me, await chooseOwnPassword(me.user.email, password, had, startOver))
    await refreshUser()
  }

  const forgetKey = useCallback(async () => {
    clearAccountKey()
    if (meRef.current) await forgetKeyOnDevice(meRef.current.user.id)
  }, [clearAccountKey])

  const acceptPasskeyOffer = async (): Promise<boolean> => {
    const key = getAccountKey()
    try {
      return !!passkeyOffer && !!key && await linkPasskey(passkeyOffer, key)
    } catch (err) {
      console.warn('[account] the passkey was not linked', err)
      return false
    } finally {
      setPasskeyOffer(null) // only now: the banner shows that it is working
    }
  }

  const logout = async (reason?: SignOutReason) => {
    await lastThings()
    // If the server did not hear it, the session is still open and the next
    // page says so. The key is gone from here either way.
    try { await authApi.logout() } catch { /* see above */ }
    tellOtherTabs('', true)
    leave(reason ?? null)
  }

  return (
    <AuthContext.Provider value={{
      me, user: me?.user ?? null, loading, unreachable, can: (p) => me?.permissions.includes(p) ?? false,
      login, loginWithPasskey, logout, refreshUser, unlock, setOwnPassword, forgetKey,
      passkeyOffer, dismissPasskeyOffer: () => setPasskeyOffer(null), acceptPasskeyOffer,
    }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
