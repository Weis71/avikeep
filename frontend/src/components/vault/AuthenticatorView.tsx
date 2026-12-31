import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Check, Copy, ImageUp, Pencil, Plus, Search, Timer } from 'lucide-react'
import type { TranslationKey } from '../../i18n'
import type { TranslationParams } from '../../context/LanguageContext'
import type { DecryptedItem } from '../VaultDashboard'
import { generateTOTP, isValidBase32Secret, secondsRemaining } from '../../utils/totp'
import { QR_IMAGE_MAX_BYTES, readQrFromImage } from '../../utils/qrImage'
import {
  entryName, isOwnServerEntry, normalizeSecret, parseAuthenticatorInput, type AuthEntryDraft, type AuthInput,
} from '../../utils/authenticator'
import { Button, Dialog, IconButton, cn } from '../ui'

type Translate = (k: TranslationKey, params?: TranslationParams) => string

export type AddCodesResult = { added: number; failed: boolean }

interface Entry {
  item: DecryptedItem
  name: string
  account: string
  secret: string
  algorithm: 'SHA-1' | 'SHA-256' | 'SHA-512'
  digits: number
  period: number
}

const inputCls =
  'w-full px-3 py-2 rounded-xl text-sm dark:bg-white/5 bg-gray-50 border dark:border-white/10 border-gray-300 dark:text-white text-gray-900 outline-none focus:border-[var(--color-accent)] transition-colors'

const sigOf = (e: Entry) => `${e.secret}|${e.algorithm}|${e.digits}|${e.period}`

function pretty(code: string): string {
  if (code.length === 6) return `${code.slice(0, 3)} ${code.slice(3)}`
  if (code.length === 8) return `${code.slice(0, 4)} ${code.slice(4)}`
  return code
}

function useNow(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])
  return now
}

/**
 * Every 2FA code the Vault holds (Authenticator entries and logins with a
 * 2FA secret), made on this device from the decrypted secrets, with the next
 * code and the time left. Copying uses the Vault's clipboard wipe.
 */
export default function AuthenticatorView({ items, copied, copy, onEdit, onAdd, t }: {
  items: DecryptedItem[]
  copied: string | null
  copy: (key: string, value: string) => void
  onEdit: (item: DecryptedItem) => void
  onAdd: (drafts: AuthEntryDraft[], onProgress: (done: number) => void) => Promise<AddCodesResult>
  t: Translate
}) {
  const now = useNow()
  const [query, setQuery] = useState('')
  const [adding, setAdding] = useState(false)
  const [notice, setNotice] = useState('')

  const entries = useMemo<Entry[]>(() => items
    .filter((it) => !!it.payload.totp && isValidBase32Secret(it.payload.totp))
    .map((it) => ({
      item: it,
      name: it.payload.name,
      account: it.payload.username || it.payload.email || '',
      secret: it.payload.totp as string,
      algorithm: it.payload.totpAlgorithm ?? 'SHA-1',
      digits: it.payload.totpDigits ?? 6,
      period: it.payload.totpPeriod && it.payload.totpPeriod > 0 ? it.payload.totpPeriod : 30,
    }))
    .sort((a, b) => (a.item.favorite !== b.item.favorite ? (a.item.favorite ? -1 : 1) : a.name.localeCompare(b.name))),
  [items])

  const existing = useMemo(() => new Set(entries.map((e) => normalizeSecret(e.secret))), [entries])

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? entries.filter((e) => `${e.name} ${e.account}`.toLowerCase().includes(q)) : entries
  }, [entries, query])

  // A code is computed again only when its entry's time window turns over.
  const cache = useRef(new Map<string, { win: number; sig: string; code: string; next: string }>())
  const [, bump] = useState(0)
  useEffect(() => {
    const todo = entries.filter((e) => {
      const c = cache.current.get(e.item.id)
      return !c || c.win !== Math.floor(now / 1000 / e.period) || c.sig !== sigOf(e)
    })
    if (!todo.length) return
    void Promise.all(todo.map(async (e) => {
      const win = Math.floor(now / 1000 / e.period)
      const params = { secret: e.secret, algorithm: e.algorithm, digits: e.digits, period: e.period }
      try {
        const [code, next] = await Promise.all([
          generateTOTP(params, win * e.period * 1000),
          generateTOTP(params, (win + 1) * e.period * 1000),
        ])
        cache.current.set(e.item.id, { win, sig: sigOf(e), code, next })
      } catch {
        cache.current.set(e.item.id, { win, sig: sigOf(e), code: '', next: '' })
      }
    })).then(() => bump((n) => n + 1))
  }, [now, entries])

  useEffect(() => {
    if (!notice) return
    const id = window.setTimeout(() => setNotice(''), 5000)
    return () => window.clearTimeout(id)
  }, [notice])

  return (
    <div className="space-y-4" id="vault-panel-authenticator" role="tabpanel" aria-labelledby="vault-tab-authenticator">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500 pointer-events-none" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('vaultx.auth.search')}
            aria-label={t('vaultx.auth.search')}
            className={`${inputCls} pl-9`}
          />
        </div>
        <Button variant="primary" onClick={() => { setNotice(''); setAdding(true) }} leadingIcon={<Plus className="w-4 h-4" />}>
          {t('vaultx.auth.add')}
        </Button>
      </div>

      {notice && (
        <p className="flex items-center gap-1.5 text-xs text-success" role="status">
          <Check className="h-3.5 w-3.5 shrink-0" />{notice}
        </p>
      )}

      {entries.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-line py-16 px-6 text-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl" style={{ background: '#34d3991a', color: '#34d399' }}>
            <Timer className="h-5 w-5" />
          </span>
          <p className="text-sm font-semibold text-content">{t('vaultx.auth.emptyTitle')}</p>
          <p className="max-w-sm text-xs leading-relaxed text-content-tertiary">{t('vaultx.auth.emptyDesc')}</p>
          <Button variant="secondary" size="sm" onClick={() => setAdding(true)} leadingIcon={<Plus className="w-3.5 h-3.5" />}>
            {t('vaultx.auth.add')}
          </Button>
        </div>
      ) : visible.length === 0 ? (
        <p className="py-12 text-center text-sm text-content-tertiary">{t('vaultx.auth.noResults')}</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label={t('vaultx.auth.tab')}>
          {visible.map((e) => {
            const c = cache.current.get(e.item.id)
            const code = c && c.sig === sigOf(e) ? c.code : ''
            const next = c && c.sig === sigOf(e) ? c.next : ''
            const left = secondsRemaining(e.period, now)
            const ending = left <= 5
            const key = `auth-${e.item.id}`
            const r = 15
            const circ = 2 * Math.PI * r
            return (
              <li key={e.item.id} className="rounded-2xl border border-line p-4 transition-colors hover:border-[var(--border-strong,var(--border-subtle))]">
                <div className="flex items-start gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ background: '#34d3991a', color: '#34d399' }}>
                    <Timer className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-content">{e.name}</p>
                    <p className="truncate text-xs text-content-tertiary">{e.account || '\u00a0'}</p>
                  </div>
                  <IconButton size="sm" variant="ghost" label={t('vaultx.auth.edit', { name: e.name })} onClick={() => onEdit(e.item)}>
                    <Pencil className="h-3.5 w-3.5" />
                  </IconButton>
                </div>
                <div className="mt-3 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => { if (code) copy(key, code) }}
                    disabled={!code}
                    aria-label={t('vaultx.auth.copyCode', { name: e.name })}
                    className="group/code -mx-1 flex items-center gap-2 rounded-lg px-1 py-0.5 outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)]"
                  >
                    <span
                      className={cn('font-mono text-2xl font-semibold tabular-nums tracking-wider transition-colors', ending ? 'text-danger' : 'text-content')}
                      data-testid="auth-code"
                    >
                      {code ? pretty(code) : '··· ···'}
                    </span>
                    {copied === key
                      ? <Check className="h-4 w-4 text-success" />
                      : <Copy className="h-4 w-4 text-content-tertiary opacity-0 transition-opacity group-hover/code:opacity-100 group-focus-visible/code:opacity-100" />}
                  </button>
                  <span className="relative flex h-9 w-9 shrink-0 items-center justify-center" role="timer" aria-label={t('vaultx.auth.secondsLeft', { count: left })}>
                    <svg width="36" height="36" viewBox="0 0 36 36" className="absolute inset-0 -rotate-90" aria-hidden>
                      <circle cx="18" cy="18" r={r} fill="none" stroke="var(--glass-border)" strokeWidth="2.5" />
                      <circle
                        cx="18" cy="18" r={r} fill="none" strokeWidth="2.5" strokeLinecap="round"
                        stroke={ending ? '#f87171' : '#34d399'}
                        strokeDasharray={circ} strokeDashoffset={circ * (1 - left / e.period)}
                        style={{ transition: 'stroke-dashoffset 1s linear, stroke 0.3s' }}
                      />
                    </svg>
                    <span className="text-2xs font-semibold tabular-nums text-content-secondary">{left}</span>
                  </span>
                </div>
                <p className="mt-1 text-xs text-content-tertiary">
                  {t('vaultx.auth.next')} <span className="font-mono tabular-nums" data-testid="auth-next">{next ? pretty(next) : ''}</span>
                </p>
              </li>
            )
          })}
        </ul>
      )}

      <p className="text-2xs text-center text-gray-500">{t('vaultx.auth.footnote')}</p>

      <AddCodesDialog
        open={adding}
        existing={existing}
        onAdd={onAdd}
        onClose={(added) => {
          setAdding(false)
          if (added > 0) setNotice(t('vaultx.auth.added', { count: added }))
        }}
        t={t}
      />
    </div>
  )
}

type Found = Extract<AuthInput, { kind: 'entries' }>

function AddCodesDialog({ open, existing, onAdd, onClose, t }: {
  open: boolean
  /** Normalised secrets already in the Vault. */
  existing: Set<string>
  onAdd: (drafts: AuthEntryDraft[], onProgress: (done: number) => void) => Promise<AddCodesResult>
  onClose: (added: number) => void
  t: Translate
}) {
  const [text, setText] = useState('')
  const [keyName, setKeyName] = useState('')
  const [keyAccount, setKeyAccount] = useState('')
  const [found, setFound] = useState<Found | null>(null)
  const [skipPicks, setSkipPicks] = useState<Set<number>>(new Set())
  const [error, setError] = useState('')
  const [reading, setReading] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [addedSoFar, setAddedSoFar] = useState(0)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    setText('')
    setKeyName('')
    setKeyAccount('')
    setFound(null)
    setSkipPicks(new Set())
    setError('')
    setReading(false)
    setProgress(null)
    setAddedSoFar(0)
  }, [open])

  const parsedText = useMemo(() => parseAuthenticatorInput(text), [text])
  const bareKey = !found && parsedText.kind === 'key' ? parsedText.secret : ''

  // The first occurrence of each secret in this batch; later ones are repeats.
  const firstIndex = useMemo(() => {
    const m = new Map<string, number>()
    found?.entries.forEach((e, i) => { if (!m.has(e.secret)) m.set(e.secret, i) })
    return m
  }, [found])
  const isDup = (e: AuthEntryDraft, i: number) => existing.has(e.secret) || firstIndex.get(e.secret) !== i
  // Entries are picked unless the user unticked them, except repeats (never)
  // and the AVIkeep code (only when the user ticks it).
  const isPicked = (e: AuthEntryDraft, i: number) => !isDup(e, i) && (isOwnServerEntry(e) ? skipPicks.has(i) : !skipPicks.has(i))
  const togglePick = (i: number) => setSkipPicks((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n })

  const accept = (input: AuthInput): boolean => {
    if (input.kind !== 'entries') return false
    setFound(input)
    setSkipPicks(new Set())
    setError('')
    return true
  }

  const onText = (v: string) => {
    setText(v)
    setError('')
    accept(parseAuthenticatorInput(v))
  }

  const readImage = async (file: File) => {
    setError('')
    if (file.size > QR_IMAGE_MAX_BYTES) { setError(t('vaultx.auth.qrTooLarge')); return }
    setReading(true)
    try {
      const value = await readQrFromImage(file)
      if (!value) { setError(t('vaultx.auth.qrNone')); return }
      if (!accept(parseAuthenticatorInput(value))) setError(t('vaultx.auth.qrNotOtp'))
    } catch {
      setError(t('vaultx.auth.qrNone'))
    } finally {
      setReading(false)
    }
  }

  // A screenshot (or a link) pasted anywhere while this is open. Text pasted
  // into a field goes to that field as usual.
  const handlers = useRef({ readImage, onText })
  handlers.current = { readImage, onText }
  useEffect(() => {
    if (!open) return
    const onPaste = (e: ClipboardEvent) => {
      const file = Array.from(e.clipboardData?.files ?? []).find((f) => f.type.startsWith('image/'))
      if (file) { e.preventDefault(); void handlers.current.readImage(file); return }
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return
      const s = e.clipboardData?.getData('text') ?? ''
      if (s.trim()) { e.preventDefault(); handlers.current.onText(s.trim()) }
    }
    document.addEventListener('paste', onPaste)
    return () => document.removeEventListener('paste', onPaste)
  }, [open])

  const keyDraft: AuthEntryDraft | null = bareKey && keyName.trim()
    ? { issuer: keyName.trim(), account: keyAccount.trim(), secret: bareKey, algorithm: 'SHA-1', digits: 6, period: 30 }
    : null
  const drafts: AuthEntryDraft[] = found
    ? found.entries.filter((e, i) => isPicked(e, i))
    : keyDraft && !existing.has(keyDraft.secret) ? [keyDraft] : []

  const submit = async () => {
    if (!drafts.length || progress) return
    setError('')
    setProgress({ done: 0, total: drafts.length })
    const out = await onAdd(drafts, (done) => setProgress({ done, total: drafts.length }))
    setProgress(null)
    const total = addedSoFar + out.added
    if (out.failed) {
      // What was saved is now in the Vault (shown as a repeat); the rest can be tried again.
      setAddedSoFar(total)
      setError(t('vaultx.auth.addFailed', { count: total }))
      return
    }
    onClose(total)
  }

  const busy = !!progress
  return (
    <Dialog open={open} onClose={() => { if (!busy) onClose(addedSoFar) }} size="md" title={t('vaultx.auth.addTitle')} description={t('vaultx.auth.addDesc')}>
      <div className="space-y-4">
        {!found && (
          <>
            <section className="space-y-2 rounded-xl border border-dashed border-line p-4 text-center">
              <ImageUp className="mx-auto h-6 w-6 text-content-tertiary" />
              <p className="text-sm font-medium text-content">{t('vaultx.auth.qrTitle')}</p>
              <Button variant="secondary" size="sm" onClick={() => fileRef.current?.click()} disabled={reading || busy}>
                {reading ? t('vaultx.auth.qrReading') : t('vaultx.auth.qrChoose')}
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                data-testid="auth-qr-input"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) void readImage(f); e.target.value = '' }}
              />
              <p className="text-2xs text-content-tertiary">{t('vaultx.auth.qrPasteHint')}</p>
            </section>

            <div className="space-y-1.5">
              <label htmlFor="auth-add-text" className="block text-xs font-medium text-content-secondary">{t('vaultx.auth.textLabel')}</label>
              <input
                id="auth-add-text"
                value={text}
                onChange={(e) => onText(e.target.value)}
                placeholder={t('vaultx.auth.textPlaceholder')}
                className={`${inputCls} font-mono`}
                autoComplete="off"
                spellCheck={false}
                disabled={busy}
              />
              {text.trim() && parsedText.kind === 'invalid' && <p className="text-2xs text-danger">{t('vaultx.auth.textInvalid')}</p>}
            </div>

            {bareKey && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="auth-add-name" className="block text-xs font-medium text-content-secondary">{t('vaultx.auth.nameLabel')} *</label>
                  <input id="auth-add-name" value={keyName} onChange={(e) => setKeyName(e.target.value)} placeholder={t('vaultx.auth.namePlaceholder')} className={inputCls} autoComplete="off" disabled={busy} />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="auth-add-account" className="block text-xs font-medium text-content-secondary">{t('vaultx.auth.accountLabel')}</label>
                  <input id="auth-add-account" value={keyAccount} onChange={(e) => setKeyAccount(e.target.value)} className={inputCls} autoComplete="off" disabled={busy} />
                </div>
                {existing.has(bareKey) && <p className="text-2xs text-content-tertiary sm:col-span-2">{t('vaultx.auth.duplicate')}</p>}
                {keyDraft && isOwnServerEntry(keyDraft) && (
                  <p className="flex gap-1.5 text-xs text-warning sm:col-span-2"><AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />{t('vaultx.auth.avikeepWarn')}</p>
                )}
              </div>
            )}
          </>
        )}

        {found && (
          <section className="space-y-3" aria-labelledby="auth-review-title">
            <h3 id="auth-review-title" className="text-sm font-semibold text-content">{t('vaultx.auth.reviewTitle', { count: found.entries.length })}</h3>
            {found.parts > 1 && <p className="text-xs text-content-secondary">{t('vaultx.auth.part', { part: found.part, parts: found.parts })}</p>}
            {found.entries.length > 0 && (
              <ul className="max-h-72 divide-y divide-[var(--border-subtle)] overflow-y-auto rounded-xl border border-line">
                {found.entries.map((e, i) => {
                  const dup = isDup(e, i)
                  const name = entryName(e)
                  return (
                    <li key={`${e.secret}-${i}`}>
                      <label className={cn('flex items-start gap-3 px-3 py-2.5', dup ? 'opacity-60' : 'cursor-pointer')}>
                        <input
                          type="checkbox"
                          className="mt-1 shrink-0"
                          checked={isPicked(e, i)}
                          disabled={dup || busy}
                          onChange={() => togglePick(i)}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-content">{name}</span>
                          {e.issuer && e.account && <span className="block truncate text-xs text-content-tertiary">{e.account}</span>}
                          {dup && <span className="block text-xs text-content-tertiary">{t('vaultx.auth.duplicate')}</span>}
                          {!dup && isOwnServerEntry(e) && (
                            <span className="mt-1 flex gap-1.5 text-xs text-warning"><AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />{t('vaultx.auth.avikeepWarn')}</span>
                          )}
                        </span>
                      </label>
                    </li>
                  )
                })}
              </ul>
            )}
            {found.skipped.length > 0 && (
              <ul className="space-y-1 text-xs text-content-tertiary">
                {found.skipped.map((s, i) => (
                  <li key={i}>
                    {t(s.reason === 'hotp' ? 'vaultx.auth.skippedHotp' : s.reason === 'algorithm' ? 'vaultx.auth.skippedAlgorithm' : 'vaultx.auth.skippedSecret', { name: s.name })}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {error && <p className="text-xs text-danger" role="alert">{error}</p>}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          {found && (
            <Button variant="ghost" size="sm" onClick={() => { setFound(null); setText(''); setError('') }} disabled={busy} className="mr-auto">
              {t('vaultx.auth.startOver')}
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={() => onClose(addedSoFar)} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" size="sm" onClick={() => void submit()} disabled={!drafts.length || busy}>
            {progress
              ? t('vaultx.auth.adding', { done: progress.done, total: progress.total })
              : t('vaultx.auth.addCount', { count: drafts.length })}
          </Button>
        </div>
      </div>
    </Dialog>
  )
}
