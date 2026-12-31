import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import {
  ShieldCheck, Plus, Search, Star, Globe, StickyNote, KeyRound, Timer,
  Copy, Check, Eye, EyeOff, Trash2, X, RefreshCw, Wand2, Folder,
  QrCode, ChevronDown, Pencil, Tag, AlertCircle, MoreHorizontal,
  ShieldAlert, Clock3, ArrowLeftRight, FileText, Lock, Download, LifeBuoy, Settings2, Users,
} from 'lucide-react'
import { vaultApi, VAULT_LOCKED_EVENT, type VaultManifestWire } from '../api'
import { useFormat } from '../context/PreferencesContext'
import { useOverlayA11y } from './ui/useOverlayA11y'
import { useLanguage } from '../context/LanguageContext'
import type { TranslationKey } from '../i18n'
import type { TranslationParams } from '../context/LanguageContext'
import { decryptVaultFolder, decryptVaultItem, encryptVaultFolder, encryptVaultItem } from '../utils/vaultCrypto'
import { refusalOf } from '../utils/refusal'
import type { VaultPlace } from '../utils/places'
import { isFresh, type LockReason, type OpenVault } from '../utils/vaultLockRules'
import { lockOnServer } from '../utils/vaultSession'
import {
  checkManifest, lastSeenSeq, ledgerFolder, ledgerFromWire, ledgerItem, manifestKeys, manifestProof, rememberSeq,
  withFolder, withItem, withoutFolder, withoutItem, type Ledger, type ManifestKeys,
} from '../utils/vaultManifest'
import { ensureIdentity, IdentityReplacedError } from '../utils/workspace/identity'
import { useAccountKey } from '../context/AccountKeyContext'
import IntegrityBanner, { type IntegrityNotice } from './vault/IntegrityBanner'
import {
  generatePassword, generatePassphrase, PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH,
} from '../utils/passwordGen'
import { estimateStrength } from '../utils/passwordStrength'
import { generateTOTP, secondsRemaining, parseOtpauthURI, isValidBase32Secret } from '../utils/totp'
import { computeVaultHealth, computeItemScore, type HealthIssue, type VaultHealthReport } from '../utils/vaultHealth'
import { type ImportedItem, downloadTextFile } from '../utils/vaultImportExport'
import { useAuth } from '../context/AuthContext'
import BrandSpinner from './BrandSpinner'
import VaultHealthPanel from './vault/VaultHealthPanel'
import VaultSecurityNotice from './vault/VaultSecurityNotice'
import VaultSecurityAssistant from './vault/VaultSecurityAssistant'
import VaultImportExportModal from './vault/VaultImportExportModal'
import VaultPinGate, { type LockNote } from './vault/VaultPinGate'
import VaultPinConfirm from './vault/VaultPinConfirm'
import VaultSettingsPanel from './vault/VaultSettingsPanel'
import AuthenticatorView, { type AddCodesResult } from './vault/AuthenticatorView'
import type { AuthEntryDraft } from '../utils/authenticator'
import { readQrFromImage } from '../utils/qrImage'
import { isMigrationUri, parseMigrationUri } from '../utils/otpMigration'
import { useVaultAutoLock } from './vault/useVaultAutoLock'
import { ConfidentialSpaces } from '../services/spaces/spaces'
import { trustName, type TrustEntry } from '../services/spaces/trust'
import SpacesView from './vault/spaces/SpacesView'
import { Button, IconButton, Chip, Dropdown, Modal, PageHeader, cn } from './ui'

// ─── Types ─────────────────────────────────────────────────────────────────────

export type VaultItemType = 'login' | 'note' | 'apikey' | 'totp' | 'file' | 'recovery'

// Everything in this payload is encrypted client-side before upload — the
// server only ever sees the resulting opaque blob (see utils/vaultCrypto.ts).
export interface VaultPayload {
  name: string
  username?: string
  email?: string
  url?: string
  password?: string
  totp?: string // base32 secret; presence turns on the live code
  totpAlgorithm?: 'SHA-1' | 'SHA-256' | 'SHA-512'
  totpDigits?: number
  totpPeriod?: number
  notes?: string
  tags?: string[]
  category?: string // note: personal/work/server/other · apikey: provider kind
  fields?: { label: string; value: string }[] // apikey extra credentials
  // ISO timestamp of the last time the `password` value itself changed —
  // distinct from the item's overall updatedAt, which also bumps on
  // unrelated edits (tags, folder, notes...). Used by vaultHealth.ts to
  // flag stale passwords. Stamped client-side in ItemEditor's save().
  passwordUpdatedAt?: string
  // Self-reported only — AVIkeep cannot manage or verify a real WebAuthn
  // passkey for an external site, so this is a manual "I use a passkey for
  // this account elsewhere" note, not a functioning credential.
  hasPasskey?: boolean
  // ISO timestamp of the last time this item's password was copied from the
  // vault. Stamped client-side (see recordPasswordCopy in VaultDashboard),
  // debounced, and never blocks or errors the UI if the write-back fails.
  lastCopiedAt?: string
}

export interface DecryptedItem {
  id: string
  itemType: VaultItemType
  folderId: string | null
  favorite: boolean
  createdAt: string
  updatedAt: string
  payload: VaultPayload
}

export interface DecryptedFolder {
  id: string
  name: string
  /** An emoji. */
  icon: string
}

// Icons offered for a new folder.
export const FOLDER_ICON_PRESETS: { icon: string; labelKey: TranslationKey }[] = [
  { icon: '🏠', labelKey: 'vault.folder.presetPersonal' },
  { icon: '💼', labelKey: 'vault.folder.presetWork' },
  { icon: '🎓', labelKey: 'vault.folder.presetUniversity' },
  { icon: '🚀', labelKey: 'vault.folder.presetStartup' },
  { icon: '🎮', labelKey: 'vault.folder.presetGaming' },
  { icon: '📁', labelKey: 'vault.folder.presetCustom' },
]
const DEFAULT_FOLDER_ICON = '📁'

/** What a folder's sealed name holds. */
function readFolder(opened: { name?: string; icon?: string }): { name: string; icon: string } {
  return { name: opened.name ?? '', icon: opened.icon || DEFAULT_FOLDER_ICON }
}

type SortMode = 'updated' | 'created' | 'name'

const TYPE_META: Record<VaultItemType, { icon: React.ElementType; labelKey: TranslationKey; color: string }> = {
  login:    { icon: Globe,      labelKey: 'vault.itemLogin',    color: '#60a5fa' },
  note:     { icon: StickyNote, labelKey: 'vault.itemNote',     color: '#fbbf24' },
  apikey:   { icon: KeyRound,   labelKey: 'vault.itemApiKey',   color: '#a78bfa' },
  totp:     { icon: Timer,      labelKey: 'vault.itemTotp',     color: '#34d399' },
  file:     { icon: FileText,   labelKey: 'vault.itemFile',     color: '#f472b6' },
  recovery: { icon: LifeBuoy,   labelKey: 'vault.itemRecovery', color: '#2dd4bf' },
}

const NOTE_CATEGORIES: { id: string; labelKey: TranslationKey }[] = [
  { id: 'personal', labelKey: 'vault.catPersonal' },
  { id: 'work',     labelKey: 'vault.catWork' },
  { id: 'server',   labelKey: 'vault.catServer' },
  { id: 'other',    labelKey: 'vault.catOther' },
]

// API-key categories are product names — not translated, like brand names.
const APIKEY_CATEGORIES = ['OpenAI', 'GitHub', 'Cloudflare', 'AWS', 'SSH', 'Database', 'License', 'Other']

const STRENGTH_KEYS: TranslationKey[] = [
  'vault.strengthVeryWeak', 'profile.strengthWeak', 'profile.strengthFair', 'profile.strengthGood', 'profile.strengthStrong',
]
const STRENGTH_COLORS = ['#f87171', '#fb923c', '#fbbf24', '#34d399', '#22d3ee']

// ─── Small shared pieces ───────────────────────────────────────────────────────

// The item's type icon. Logins used to try the site's own icon from a
// third-party icon service, keyed by the saved URL's domain. The CSP allows
// images from this origin only, so it never loaded (each try logged a CSP
// error), and if it ever did, it would tell that service, from this
// address, which sites this vault holds logins for. A password manager
// shouldn't, so nothing leaves the page for icons.
function ItemIcon({ item, className, tinted }: { item: DecryptedItem; className?: string; tinted?: boolean }) {
  const meta = TYPE_META[item.itemType]
  return <meta.icon className={className} style={tinted ? { color: meta.color } : undefined} />
}

// How long a copied secret is allowed to sit in the OS clipboard before we
// wipe it ourselves — standard password-manager hygiene, so a password
// copied once doesn't linger there indefinitely.
const CLIPBOARD_CLEAR_MS = 25_000

// How long to wait before recording another payload.lastCopiedAt write-back
// for the same item — avoids spamming the API on rapid repeat copies.
const COPY_DEBOUNCE_MS = 30_000

function useCopy(): [copiedKey: string | null, copy: (key: string, value: string) => void] {
  const [copied, setCopied] = useState<string | null>(null)
  const timer = useRef<number>(0)
  const clearTimer = useRef<number>(0)
  const copy = useCallback((key: string, value: string) => {
    navigator.clipboard?.writeText(value).catch(() => { /* clipboard unavailable */ })
    setCopied(key)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setCopied(null), 1500)

    // Reset the wipe timer on every copy, so only the most recent secret
    // gets cleared — copying a second value shouldn't blow away the first
    // wipe early, and shouldn't leave the first timer double-firing either.
    window.clearTimeout(clearTimer.current)
    clearTimer.current = window.setTimeout(() => {
      navigator.clipboard?.writeText('').catch(() => { /* clipboard unavailable */ })
    }, CLIPBOARD_CLEAR_MS)
  }, [])
  return [copied, copy]
}

function StrengthBar({ password, t }: { password: string; t: (k: TranslationKey) => string }) {
  if (!password) return null
  const { bits, score } = estimateStrength(password)
  return (
    <div className="mt-1.5">
      <div className="h-1 w-full rounded-full dark:bg-white/10 bg-gray-200 overflow-hidden">
        <div
          className="h-full rounded-full transition duration-300"
          style={{ width: `${Math.min(100, ((score + 1) / 5) * 100)}%`, background: STRENGTH_COLORS[score] }}
        />
      </div>
      <p className="text-2xs mt-1" style={{ color: STRENGTH_COLORS[score] }}>
        {t(STRENGTH_KEYS[score])} · {bits} bits
      </p>
    </div>
  )
}

// TotpCode renders the live 6-digit code with a countdown ring, recomputing
// exactly when the RFC 6238 time-window rolls over. Generation is 100% local.
function TotpCode({ secret, algorithm, digits, period, compact, onCopy, copied }: {
  secret: string
  algorithm?: 'SHA-1' | 'SHA-256' | 'SHA-512'
  digits?: number
  period?: number
  compact?: boolean
  onCopy: (code: string) => void
  copied: boolean
}) {
  const p = period && period > 0 ? period : 30
  const [code, setCode] = useState('')
  const [remaining, setRemaining] = useState(secondsRemaining(p))
  const windowRef = useRef(-1)

  useEffect(() => {
    let alive = true
    const tick = async () => {
      const now = Date.now()
      setRemaining(secondsRemaining(p, now))
      const win = Math.floor(now / 1000 / p)
      if (win !== windowRef.current) {
        windowRef.current = win
        try {
          const c = await generateTOTP({ secret, algorithm, digits, period: p }, now)
          if (alive) setCode(c)
        } catch {
          if (alive) setCode('')
        }
      }
    }
    tick()
    const id = window.setInterval(tick, 1000)
    return () => { alive = false; window.clearInterval(id) }
  }, [secret, algorithm, digits, p])

  if (!code) return null
  const pretty = code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code
  const frac = remaining / p
  const r = 7
  const circ = 2 * Math.PI * r

  return (
    <Button
      variant="secondary"
      size={compact ? 'sm' : 'md'}
      onClick={(e) => { e.stopPropagation(); onCopy(code) }}
      className="rounded-lg"
      title={code}
    >
      <svg width="18" height="18" viewBox="0 0 18 18" className="-rotate-90 shrink-0">
        <circle cx="9" cy="9" r={r} fill="none" stroke="var(--glass-border)" strokeWidth="2.5" />
        <circle
          cx="9" cy="9" r={r} fill="none" strokeWidth="2.5" strokeLinecap="round"
          stroke={remaining <= 5 ? '#f87171' : '#34d399'}
          strokeDasharray={circ} strokeDashoffset={circ * (1 - frac)}
          style={{ transition: 'stroke-dashoffset 1s linear, stroke 0.3s' }}
        />
      </svg>
      <span className={`font-mono font-semibold tabular-nums ${compact ? 'text-sm' : 'text-base'}`} style={{ color: remaining <= 5 ? '#f87171' : 'var(--text-primary)' }}>
        {pretty}
      </span>
      {copied ? <Check className="w-3.5 h-3.5 text-success" /> : <Copy className="w-3.5 h-3.5 text-gray-500" />}
    </Button>
  )
}

// ─── Password / passphrase generator ───────────────────────────────────────────

function GeneratorPanel({ onUse, t }: { onUse?: (pw: string) => void; t: (k: TranslationKey) => string }) {
  const [mode, setMode] = useState<'password' | 'passphrase'>('password')
  const [length, setLength] = useState(20)
  const [upper, setUpper] = useState(true)
  const [lower, setLower] = useState(true)
  const [digits, setDigits] = useState(true)
  const [symbols, setSymbols] = useState(true)
  const [words, setWords] = useState(5)
  const [separator, setSeparator] = useState('-')
  const [capitalize, setCapitalize] = useState(true)
  const [includeNumber, setIncludeNumber] = useState(true)
  const [value, setValue] = useState('')
  const [copied, copy] = useCopy()

  const regenerate = useCallback(() => {
    setValue(mode === 'password'
      ? generatePassword({ length, upper, lower, digits, symbols })
      : generatePassphrase({ words, separator, capitalize, includeNumber }))
  }, [mode, length, upper, lower, digits, symbols, words, separator, capitalize, includeNumber])

  useEffect(() => { regenerate() }, [regenerate])

  // Chip rather than Button: these are on/off switches for generator options
  // (uppercase, digits, symbols…), and Chip carries aria-pressed so the state
  // is announced instead of being colour-only.
  const Toggle = ({ on, set, label }: { on: boolean; set: (v: boolean) => void; label: string }) => (
    <Chip selected={on} onClick={() => set(!on)}>{label}</Chip>
  )

  return (
    <div className="space-y-4">
      {/* Output */}
      <div className="rounded-xl border dark:border-white/10 border-gray-200 dark:bg-white/[0.03] bg-gray-50 p-3">
        <p className="font-mono text-sm break-all dark:text-white text-gray-900 min-h-[2.5rem]">{value}</p>
        <StrengthBar password={value} t={t} />
        <div className="flex items-center gap-2 mt-3">
          <Button
            variant="subtle"
            size="sm"
            onClick={regenerate}
            leadingIcon={<RefreshCw className="w-3.5 h-3.5" />}
          >
            {t('vault.genRegenerate')}
          </Button>
          <Button
            variant="subtle"
            size="sm"
            onClick={() => copy('gen', value)}
            leadingIcon={copied === 'gen'
              ? <Check className="w-3.5 h-3.5 text-success" />
              : <Copy className="w-3.5 h-3.5" />}
          >
            {t('vault.copy')}
          </Button>
          {onUse && (
            <Button variant="primary" size="sm" onClick={() => onUse(value)} className="ml-auto">
              {t('vault.genUse')}
            </Button>
          )}
        </div>
      </div>

      {/* Mode switch */}
      <div className="flex gap-2">
        <Toggle on={mode === 'password'} set={() => setMode('password')} label={t('vault.genPassword')} />
        <Toggle on={mode === 'passphrase'} set={() => setMode('passphrase')} label={t('vault.genPassphrase')} />
      </div>

      {mode === 'password' ? (
        <>
          <div>
            <div className="flex items-center justify-between text-xs dark:text-gray-400 text-gray-600 mb-1.5">
              <span>{t('vault.genLength')}</span>
              <span className="font-mono dark:text-white text-gray-900">{length}</span>
            </div>
            <input
              type="range" min={PASSWORD_MIN_LENGTH} max={PASSWORD_MAX_LENGTH} value={length}
              onChange={(e) => setLength(parseInt(e.target.value, 10))}
              className="w-full accent-[color:var(--btn-primary-bg)]"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Toggle on={upper} set={setUpper} label="A-Z" />
            <Toggle on={lower} set={setLower} label="a-z" />
            <Toggle on={digits} set={setDigits} label="0-9" />
            <Toggle on={symbols} set={setSymbols} label="!@#$" />
          </div>
        </>
      ) : (
        <>
          <div>
            <div className="flex items-center justify-between text-xs dark:text-gray-400 text-gray-600 mb-1.5">
              <span>{t('vault.genWords')}</span>
              <span className="font-mono dark:text-white text-gray-900">{words}</span>
            </div>
            <input
              type="range" min={3} max={10} value={words}
              onChange={(e) => setWords(parseInt(e.target.value, 10))}
              className="w-full accent-[color:var(--btn-primary-bg)]"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs dark:text-gray-400 text-gray-600">
              {t('vault.genSeparator')}
              <input
                value={separator}
                onChange={(e) => setSeparator(e.target.value.slice(0, 3))}
                className="w-12 px-2 py-1 rounded-lg text-center font-mono dark:bg-white/5 bg-gray-100 border dark:border-white/10 border-gray-300 dark:text-white text-gray-900 outline-none"
              />
            </label>
            <Toggle on={capitalize} set={setCapitalize} label={t('vault.genCapitalize')} />
            <Toggle on={includeNumber} set={setIncludeNumber} label={t('vault.genIncludeNumber')} />
          </div>
        </>
      )}
    </div>
  )
}

// ─── Item editor modal ─────────────────────────────────────────────────────────

interface EditorProps {
  itemType: VaultItemType
  existing: DecryptedItem | null
  folders: DecryptedFolder[]
  health: VaultHealthReport
  t: (k: TranslationKey, params?: TranslationParams) => string
  onSave: (payload: VaultPayload, folderId: string | null, favorite: boolean) => Promise<void>
  onDelete?: () => Promise<void>
  onClose: () => void
}

// ItemTimeline — read-only Password Timeline block inside the editor.
// Created/Updated apply to every item type; Password Age, Last Copied,
// Passkey, TOTP and the per-item Security Score only make sense for logins.
function ItemTimeline({ item, health, t }: { item: DecryptedItem; health: VaultHealthReport; t: (k: TranslationKey, params?: TranslationParams) => string }) {
  const fmt = useFormat()
  const daysSince = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / (24 * 60 * 60 * 1000))

  const row = (label: string, value: string) => (
    <div className="flex items-center justify-between gap-3">
      <span className="text-2xs text-gray-500">{label}</span>
      <span className="text-xs font-medium dark:text-gray-200 text-gray-800">{value}</span>
    </div>
  )

  const isLogin = item.itemType === 'login'
  const hasPassword = isLogin && !!item.payload.password
  const lastCopied = item.payload.lastCopiedAt
  const lastCopiedLabel = !lastCopied
    ? t('vault.timeline.never')
    : daysSince(lastCopied) === 0
      ? t('vault.timeline.today')
      : daysSince(lastCopied) === 1
        ? t('vault.timeline.yesterday')
        : t('vault.timeline.daysAgo', { days: daysSince(lastCopied) })

  return (
    <div className="rounded-xl border dark:border-white/10 border-gray-200 dark:bg-white/[0.02] bg-gray-50/60 p-3 space-y-1.5">
      {row(t('vault.timeline.created'), fmt.date(item.createdAt))}
      {row(t('vault.timeline.updated'), fmt.date(item.updatedAt))}
      {hasPassword && row(t('vault.timeline.passwordAge'), t('vault.timeline.daysAgo', { days: daysSince(item.payload.passwordUpdatedAt ?? item.createdAt) }))}
      {isLogin && row(t('vault.timeline.lastCopied'), lastCopiedLabel)}
      {isLogin && row(t('vault.timeline.passkey'), item.payload.hasPasskey ? t('vault.timeline.enabled') : t('vault.timeline.disabled'))}
      {isLogin && row(t('vault.timeline.totp'), item.payload.totp ? t('vault.timeline.enabled') : t('vault.timeline.disabled'))}
      {hasPassword && row(t('vault.timeline.securityScore'), `${computeItemScore(item, health)}/100`)}
    </div>
  )
}

function labelCls() {
  return 'block text-xs font-medium dark:text-gray-400 text-gray-600 mb-1.5'
}
function inputCls() {
  return 'w-full px-3 py-2 rounded-xl text-sm dark:bg-white/5 bg-gray-50 border dark:border-white/10 border-gray-300 dark:text-white text-gray-900 outline-none focus:border-[var(--color-accent)] transition-colors'
}

function ItemEditor({ itemType, existing, folders, health, t, onSave, onDelete, onClose }: EditorProps) {
  const panelRef = useRef<HTMLDivElement>(null)
  // Escape, focus-in/restore, scroll lock and a Tab trap. This editor
  // previously closed on a backdrop click and nothing else — which meant a
  // keyboard user could open it and had no way back out.
  useOverlayA11y({ open: true, onClose, panelRef })
  const p = existing?.payload
  const [name, setName] = useState(p?.name ?? '')
  const [username, setUsername] = useState(p?.username ?? '')
  const [email, setEmail] = useState(p?.email ?? '')
  const [url, setUrl] = useState(p?.url ?? '')
  const [password, setPassword] = useState(p?.password ?? '')
  const [showPw, setShowPw] = useState(false)
  const [hasPasskey, setHasPasskey] = useState(p?.hasPasskey ?? false)
  const [totp, setTotp] = useState(p?.totp ?? '')
  const [totpAlgorithm, setTotpAlgorithm] = useState<'SHA-1' | 'SHA-256' | 'SHA-512'>(p?.totpAlgorithm ?? 'SHA-1')
  const [totpDigits, setTotpDigits] = useState(p?.totpDigits ?? 6)
  const [totpPeriod, setTotpPeriod] = useState(p?.totpPeriod ?? 30)
  const [showTotpAdvanced, setShowTotpAdvanced] = useState(false)
  const [notes, setNotes] = useState(p?.notes ?? '')
  const [tagsText, setTagsText] = useState((p?.tags ?? []).join(', '))
  const [category, setCategory] = useState(p?.category ?? (itemType === 'note' ? 'personal' : itemType === 'apikey' ? 'Other' : ''))
  const [fields, setFields] = useState<{ label: string; value: string }[]>(p?.fields ?? [])
  const [shownFields, setShownFields] = useState<Set<number>>(new Set())
  const [folderId, setFolderId] = useState<string | null>(existing?.folderId ?? null)
  const [favorite, setFavorite] = useState(existing?.favorite ?? false)
  const [showGenerator, setShowGenerator] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const qrInputRef = useRef<HTMLInputElement>(null)

  const totpValid = !totp || isValidBase32Secret(totp)
  const canSave = name.trim().length > 0 && totpValid && !(itemType === 'totp' && !totp)

  // QR import, read in this browser (utils/qrImage.ts: the built-in detector
  // where there is one, jsQR otherwise, as on Windows). No image ever leaves
  // the device. A Google Authenticator export with one account fills the
  // form; one with several goes through the Authenticator tab.
  const importQrImage = async (file: File) => {
    setError('')
    try {
      const value = await readQrFromImage(file)
      if (value && isMigrationUri(value)) {
        const batch = parseMigrationUri(value)
        if (batch.accounts.length !== 1) { setError(t('vaultx.auth.multiInEditor')); return }
        const a = batch.accounts[0]
        setTotp(a.secret)
        setTotpAlgorithm(a.algorithm)
        setTotpDigits(a.digits)
        setTotpPeriod(30)
        if (!name.trim()) setName(a.issuer || a.account)
        if (itemType === 'totp' && !username.trim() && a.issuer && a.account) setUsername(a.account)
        return
      }
      if (!value || !/^otpauth:\/\//i.test(value)) { setError(t('vault.qrNoCode')); return }
      applyOtpauth(value)
    } catch {
      setError(t('vault.qrNoCode'))
    }
  }

  const applyOtpauth = (raw: string) => {
    try {
      const parsed = parseOtpauthURI(raw)
      setTotp(parsed.secret)
      setTotpAlgorithm(parsed.algorithm ?? 'SHA-1')
      setTotpDigits(parsed.digits ?? 6)
      setTotpPeriod(parsed.period ?? 30)
      if (!name.trim()) setName(parsed.issuer || parsed.label)
      if (itemType === 'totp' && !username.trim() && parsed.issuer && parsed.label) setUsername(parsed.label)
      setError('')
    } catch {
      setError(t('vault.totpInvalid'))
    }
  }

  const handleTotpInput = (v: string) => {
    if (v.trim().startsWith('otpauth://')) applyOtpauth(v.trim())
    else setTotp(v)
  }

  const save = async () => {
    if (!canSave || saving) return
    setSaving(true)
    setError('')
    const tags = tagsText.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 12)
    const payload: VaultPayload = { name: name.trim() }
    if (itemType === 'login') {
      Object.assign(payload, {
        username: username.trim() || undefined,
        email: email.trim() || undefined,
        url: url.trim() || undefined,
        password: password || undefined,
        totp: totp.trim() || undefined,
        hasPasskey: hasPasskey || undefined,
      })
      if (password) {
        // Only re-stamp when the password value actually changed — editing
        // anything else about the item shouldn't reset its rotation clock.
        // If unchanged and never stamped (item predates this field),
        // leave it unset rather than inventing a fresh date — vaultHealth
        // already falls back to createdAt for that case.
        if (password !== (p?.password ?? '')) {
          payload.passwordUpdatedAt = new Date().toISOString()
        } else if (p?.passwordUpdatedAt) {
          payload.passwordUpdatedAt = p.passwordUpdatedAt
        }
      }
    }
    if (itemType === 'totp') {
      Object.assign(payload, { totp: totp.trim(), username: username.trim() || undefined })
    }
    if ((itemType === 'login' || itemType === 'totp') && totp.trim()) {
      Object.assign(payload, { totpAlgorithm, totpDigits, totpPeriod })
    }
    if (itemType === 'note' || itemType === 'apikey') payload.category = category
    if (itemType === 'apikey') payload.fields = fields.filter((f) => f.label.trim() || f.value.trim())
    if (notes.trim()) payload.notes = notes.trim()
    if (tags.length) payload.tags = tags
    try {
      await onSave(payload, folderId, favorite)
      onClose()
    } catch {
      setError(t('vault.saveFailed'))
      setSaving(false)
    }
  }

  const meta = TYPE_META[itemType]

  return (
    <div className="fixed inset-0 z-[150] flex items-center justify-center bg-black/70 p-4" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={existing ? t('vault.editItem') : t(meta.labelKey)}
        tabIndex={-1}
        className={`w-full ${itemType === 'note' || itemType === 'file' || itemType === 'recovery' ? 'max-w-xl' : 'max-w-lg'} max-h-[90vh] overflow-y-auto rounded-2xl border dark:border-white/10 border-gray-200 dark:bg-surface-base bg-white shadow-2xl outline-none`}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center gap-3 px-5 py-4 border-b dark:border-white/10 border-gray-200 dark:bg-surface-base bg-white">
          <span className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: `${meta.color}1f`, color: meta.color }}>
            <meta.icon className="w-[18px] h-[18px]" />
          </span>
          <h3 className="flex-1 text-base font-semibold dark:text-white text-gray-900">
            {existing ? t('vault.editItem') : t(meta.labelKey)}
          </h3>
          <IconButton
            variant="ghost"
            onClick={() => setFavorite(!favorite)}
            label={t('vault.favorite')}
            aria-pressed={favorite}
          >
            <Star className={`w-4 h-4 ${favorite ? 'fill-warning text-warning' : 'text-content-tertiary'}`} />
          </IconButton>
          {/* This close button had no title and no aria-label — screen readers
              announced it as just "button". */}
          <IconButton variant="ghost" onClick={onClose} label={t('common.cancel')}>
            <X className="w-4 h-4" />
          </IconButton>
        </div>

        <div className="p-5 space-y-4">
          {/* Name */}
          <div>
            <label className={labelCls()}>{itemType === 'file' ? t('vault.fileName') : t('vault.name')} *</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={itemType === 'file' ? t('vault.fileNamePlaceholder') : undefined}
              className={inputCls()}
              autoFocus
            />
          </div>

          {/* Password Timeline — read-only, existing items only (nothing to
              show a brand-new unsaved item yet). */}
          {existing && <ItemTimeline item={existing} health={health} t={t} />}

          {/* Secure File: one large dedicated content editor, no shared fields */}
          {itemType === 'file' && (
            <div>
              <label className={labelCls()}>{t('vault.fileContent')}</label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t('vault.fileContentPlaceholder')}
                rows={16}
                className={`${inputCls()} resize-y font-mono text-xs leading-relaxed`}
                spellCheck={false}
              />
              {existing && (
                <div className="mt-2">
                  <Button
                    variant="subtle"
                    size="sm"
                    onClick={() => downloadTextFile(name.trim().toLowerCase().endsWith('.txt') ? name.trim() : `${name.trim() || 'file'}.txt`, notes, 'text/plain')}
                    leadingIcon={<Download className="w-3.5 h-3.5" />}
                  >
                    {t('vault.downloadTxt')}
                  </Button>
                  <p className="text-2xs text-gray-500 mt-1.5">{t('vault.downloadTxtWarning')}</p>
                </div>
              )}
            </div>
          )}

          {/* Login fields */}
          {itemType === 'login' && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelCls()}>{t('vault.username')}</label>
                  <input value={username} onChange={(e) => setUsername(e.target.value)} className={inputCls()} autoComplete="off" />
                </div>
                <div>
                  <label className={labelCls()}>{t('vault.email')}</label>
                  <input value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls()} autoComplete="off" />
                </div>
              </div>
              <div>
                <label className={labelCls()}>{t('vault.url')}</label>
                <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" className={inputCls()} autoComplete="off" />
              </div>
              <div>
                <label className={labelCls()}>{t('vault.password')}</label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <input
                      type={showPw ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className={`${inputCls()} pr-9 font-mono`}
                      autoComplete="new-password"
                    />
                    <IconButton
                      variant="ghost"
                      size="sm"
                      onClick={() => setShowPw(!showPw)}
                      label={showPw ? t('vault.hide') : t('vault.show')}
                      aria-pressed={showPw}
                      className="absolute right-1 top-1/2 -translate-y-1/2"
                    >
                      {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </IconButton>
                  </div>
                  {/* rounded-xl override: the input beside this is still
                      hand-written with rounded-xl. Once inputs migrate to the
                      Input primitive both will share the control radius and
                      this override comes out. */}
                  <IconButton
                    variant="secondary"
                    size="lg"
                    onClick={() => setShowGenerator(!showGenerator)}
                    label={t('vault.generator')}
                    aria-expanded={showGenerator}
                    className="rounded-xl"
                  >
                    <Wand2 className="w-4 h-4" />
                  </IconButton>
                </div>
                <StrengthBar password={password} t={t} />
              </div>
              {showGenerator && (
                <div className="rounded-xl border dark:border-white/10 border-gray-200 p-4">
                  <GeneratorPanel t={t} onUse={(pw) => { setPassword(pw); setShowGenerator(false) }} />
                </div>
              )}
            </>
          )}

          {/* Authenticator entry: the account the code belongs to */}
          {itemType === 'totp' && (
            <div>
              <label className={labelCls()}>{t('vaultx.auth.accountField')}</label>
              <input value={username} onChange={(e) => setUsername(e.target.value)} className={inputCls()} autoComplete="off" />
            </div>
          )}

          {/* TOTP (login extra + totp type) */}
          {(itemType === 'login' || itemType === 'totp') && (
            <div>
              <label className={labelCls()}>{t('vault.totpSecret')}{itemType === 'totp' ? ' *' : ''}</label>
              <div className="flex gap-2">
                <input
                  value={totp}
                  onChange={(e) => handleTotpInput(e.target.value)}
                  placeholder={t('vault.totpSecretPlaceholder')}
                  className={`${inputCls()} font-mono ${totp && !totpValid ? '!border-red-500/60' : ''}`}
                  autoComplete="off"
                  spellCheck={false}
                />
                <IconButton
                  variant="secondary"
                  size="lg"
                  onClick={() => qrInputRef.current?.click()}
                  label={t('vault.totpImportQr')}
                  className="rounded-xl shrink-0"
                >
                  <QrCode className="w-4 h-4" />
                </IconButton>
                <input
                  ref={qrInputRef} type="file" accept="image/*" className="hidden"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) importQrImage(f); e.target.value = '' }}
                />
              </div>
              {totp && !totpValid && <p className="text-2xs text-danger mt-1">{t('vault.totpInvalid')}</p>}
              {totp && totpValid && (
                <div className="mt-2 flex items-center gap-3">
                  <TotpCode secret={totp} algorithm={totpAlgorithm} digits={totpDigits} period={totpPeriod} onCopy={() => { /* preview only */ }} copied={false} />
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowTotpAdvanced(!showTotpAdvanced)}
                    aria-expanded={showTotpAdvanced}
                    trailingIcon={<ChevronDown className={`w-3 h-3 transition-transform ${showTotpAdvanced ? 'rotate-180' : ''}`} />}
                  >
                    {t('vault.totpAdvanced')}
                  </Button>
                </div>
              )}
              {showTotpAdvanced && totp && (
                <div className="grid grid-cols-3 gap-2 mt-2">
                  <div>
                    <label className={labelCls()}>{t('vault.totpAlgorithm')}</label>
                    <select value={totpAlgorithm} onChange={(e) => setTotpAlgorithm(e.target.value as typeof totpAlgorithm)} className={inputCls()}>
                      <option>SHA-1</option><option>SHA-256</option><option>SHA-512</option>
                    </select>
                  </div>
                  <div>
                    <label className={labelCls()}>{t('vault.totpDigits')}</label>
                    <select value={totpDigits} onChange={(e) => setTotpDigits(parseInt(e.target.value, 10))} className={inputCls()}>
                      <option>6</option><option>7</option><option>8</option>
                    </select>
                  </div>
                  <div>
                    <label className={labelCls()}>{t('vault.totpPeriod')}</label>
                    <select value={totpPeriod} onChange={(e) => setTotpPeriod(parseInt(e.target.value, 10))} className={inputCls()}>
                      <option>30</option><option>60</option>
                    </select>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Passkey flag — self-reported only. AVIkeep never manages or
              verifies a real WebAuthn passkey for an external site; this is
              just a note for the Timeline/Security Assistant. */}
          {itemType === 'login' && (
            <label className="flex items-center gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={hasPasskey}
                onChange={(e) => setHasPasskey(e.target.checked)}
                className="w-4 h-4 rounded accent-[var(--color-accent)]"
              />
              <span className="text-xs dark:text-gray-400 text-gray-600">{t('vault.hasPasskeyLabel')}</span>
            </label>
          )}

          {/* Category (notes + api keys) */}
          {(itemType === 'note' || itemType === 'apikey') && (
            <div>
              <label className={labelCls()}>{t('vault.category')}</label>
              <div className="flex flex-wrap gap-2">
                {(itemType === 'note' ? NOTE_CATEGORIES.map((c) => ({ id: c.id, label: t(c.labelKey) })) : APIKEY_CATEGORIES.map((c) => ({ id: c, label: c }))).map((c) => (
                  <Chip
                    key={c.id}
                    selected={category === c.id}
                    onClick={() => setCategory(c.id)}
                  >
                    {c.label}
                  </Chip>
                ))}
              </div>
            </div>
          )}

          {/* API key credential fields */}
          {itemType === 'apikey' && (
            <div>
              <label className={labelCls()}>{t('vault.fields')}</label>
              <div className="space-y-2">
                {fields.map((f, i) => (
                  <div key={i} className="flex gap-2">
                    <input
                      value={f.label}
                      onChange={(e) => setFields(fields.map((x, j) => j === i ? { ...x, label: e.target.value } : x))}
                      placeholder={t('vault.fieldLabel')}
                      className={`${inputCls()} !w-2/5`}
                      autoComplete="off"
                    />
                    <div className="relative flex-1">
                      <input
                        type={shownFields.has(i) ? 'text' : 'password'}
                        value={f.value}
                        onChange={(e) => setFields(fields.map((x, j) => j === i ? { ...x, value: e.target.value } : x))}
                        placeholder={t('vault.fieldValue')}
                        className={`${inputCls()} pr-9 font-mono`}
                        autoComplete="off"
                      />
                      {/* Neither of these had an accessible name. */}
                      <IconButton
                        variant="ghost"
                        size="sm"
                        onClick={() => setShownFields((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n })}
                        label={shownFields.has(i) ? t('vault.hide') : t('vault.show')}
                        aria-pressed={shownFields.has(i)}
                        className="absolute right-1 top-1/2 -translate-y-1/2"
                      >
                        {shownFields.has(i) ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </IconButton>
                    </div>
                    <IconButton
                      variant="ghost"
                      size="sm"
                      onClick={() => setFields(fields.filter((_, j) => j !== i))}
                      label={t('action.delete')}
                      className="hover:text-danger"
                    >
                      <X className="w-4 h-4" />
                    </IconButton>
                  </div>
                ))}
                {fields.length < 12 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setFields([...fields, { label: '', value: '' }])}
                    leadingIcon={<Plus className="w-3.5 h-3.5" />}
                  >
                    {t('vault.addField')}
                  </Button>
                )}
              </div>
            </div>
          )}

          {/* Notes (Secure File uses its own dedicated content editor above instead).
              Recovery Key reuses this same field for the codes themselves —
              same reuse-payload.notes pattern as Secure File, just a
              distinct itemType/icon/label for organization. */}
          {itemType !== 'file' && (
            <div>
              <label className={labelCls()}>{itemType === 'recovery' ? t('vault.recoveryContent') : t('vault.notes')}</label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={itemType === 'recovery' ? t('vault.recoveryContentPlaceholder') : undefined}
                rows={itemType === 'note' || itemType === 'recovery' ? 14 : 3}
                className={`${inputCls()} resize-y ${itemType === 'recovery' ? 'font-mono text-xs leading-relaxed' : ''}`}
              />
            </div>
          )}

          {/* Tags + folder */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls()}>{t('vault.tags')}</label>
              <input value={tagsText} onChange={(e) => setTagsText(e.target.value)} placeholder={t('vault.tagsPlaceholder')} className={inputCls()} autoComplete="off" />
            </div>
            <div>
              <label className={labelCls()}>{t('vault.folder')}</label>
              <select value={folderId ?? ''} onChange={(e) => setFolderId(e.target.value || null)} className={inputCls()}>
                <option value="">{t('vault.noFolder')}</option>
                {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
            </div>
          </div>

          {error && (
            <p className="flex items-center gap-2 text-xs text-danger"><AlertCircle className="w-4 h-4 shrink-0" /> {error}</p>
          )}

          {/* Footer actions */}
          <div className="flex items-center gap-2 pt-2">
            {existing && onDelete && (
              confirmDelete ? (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={async () => { try { await onDelete(); onClose() } catch { setError(t('vault.deleteFailed')) } }}
                >
                  {t('vault.deleteConfirm')}
                </Button>
              ) : (
                <IconButton
                  variant="ghost"
                  onClick={() => setConfirmDelete(true)}
                  label={t('action.delete')}
                  className="hover:text-danger"
                >
                  <Trash2 className="w-4 h-4" />
                </IconButton>
              )
            )}
            <div className="flex-1" />
            <Button variant="ghost" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            {/* `saving` drove a literal '…' as the label before, which meant a
                screen reader announced the button as "…". Button's `loading`
                shows a spinner and sets aria-busy while keeping the label. */}
            <Button
              variant="primary"
              onClick={save}
              disabled={!canSave}
              loading={saving}
            >
              {existing ? t('common.save') : t('common.create')}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Main view ─────────────────────────────────────────────────────────────────

const VIEWS = ['items', 'authenticator', 'spaces'] as const

export default function VaultDashboard({ initialSearch }: {
  /**
   * Words handed over by the search bar ("Search the Vault for …"). They only
   * fill the Vault's own search box: nothing is read until the PIN screen
   * below has been passed, and the Vault looks for them in this browser, among
   * items it decrypted here.
   */
  initialSearch?: string
} = {}) {
  const { user } = useAuth()
  const { t } = useLanguage()
  // The open Vault, or null while locked. Nothing below is fetched or
  // decrypted until the lock screen hands it over: the server answers 423 to
  // item requests without the vault session that only a right PIN opens, and
  // the key is unwrapped by the lock screen (see utils/vaultSession.ts). When
  // another page is opened this one is gone, and the vault session is ended on
  // the server then too.
  const [vault, setVault] = useState<OpenVault | null>(null)
  const vaultRef = useRef<OpenVault | null>(null)
  useEffect(() => { vaultRef.current = vault }, [vault])
  const [lockNote, setLockNote] = useState<LockNote | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [items, setItems] = useState<DecryptedItem[]>([])
  const [folders, setFolders] = useState<DecryptedFolder[]>([])
  // Rows that did not decrypt: changed on the server, or damaged. Each
  // ciphertext is bound to its own row, so a swap lands here too.
  const [unreadable, setUnreadable] = useState(0)
  const [settingsOpen, setSettingsOpen] = useState(false)
  // A pending "enter your PIN again" for an action that needs a fresh unlock.
  const [pinConfirmOpen, setPinConfirmOpen] = useState(false)
  const pinConfirmRef = useRef<((ok: boolean) => void) | null>(null)
  const settlePinConfirm = useCallback((ok: boolean) => {
    const resolve = pinConfirmRef.current
    pinConfirmRef.current = null
    setPinConfirmOpen(false)
    resolve?.(ok)
  }, [])
  const vaultKeyRef = useRef<CryptoKey | null>(null)
  // The signed manifest (utils/vaultManifest.ts): what this page knows the
  // vault holds and under which manifest number, the identity keys that sign
  // and check it, and a queue so writes go one at a time (each signs the next
  // number). While there is a notice, writes stay paused.
  const { getAccountKey } = useAccountKey()
  const ledgerRef = useRef<Ledger | null>(null)
  const keysRef = useRef<ManifestKeys | null>(null)
  const writeQueueRef = useRef<Promise<unknown>>(Promise.resolve())
  const [integrity, setIntegrity] = useState<IntegrityNotice | null>(null)
  const integrityRef = useRef<IntegrityNotice | null>(null)
  const showIntegrity = useCallback((notice: IntegrityNotice | null) => {
    integrityRef.current = notice
    setIntegrity(notice)
  }, [])
  // Tracks the last local recordPasswordCopy() write per item id, purely to
  // debounce redundant background writes — never read for anything security
  // relevant.
  const lastCopyWriteRef = useRef<Map<string, number>>(new Map())
  // What the Vault keeps for confidential spaces: the keys of colleagues, and
  // how far each space had come. Items like the others, but in no list.
  const trustRef = useRef(new Map<string, { id: string; entry: TrustEntry }>())
  const trustQueueRef = useRef<Promise<unknown>>(Promise.resolve())
  // The confidential spaces, as long as the Vault is open.
  const [spaces, setSpaces] = useState<ConfidentialSpaces | null>(null)
  const spacesRef = useRef<ConfidentialSpaces | null>(null)

  const [search, setSearch] = useState(initialSearch ?? '')
  useEffect(() => { if (initialSearch !== undefined) setSearch(initialSearch) }, [initialSearch])
  const [typeFilter, setTypeFilter] = useState<'all' | VaultItemType>('all')
  const [folderFilter, setFolderFilter] = useState<string>('') // '' = all spaces
  const [tagFilter, setTagFilter] = useState<string>('')
  const [favOnly, setFavOnly] = useState(false)
  const [healthFilter, setHealthFilter] = useState<HealthIssue | null>(null)
  const [recentlyUsedOnly, setRecentlyUsedOnly] = useState(false)
  const [passkeysOnly, setPasskeysOnly] = useState(false)
  const [hasTotpOnly, setHasTotpOnly] = useState(false)
  const [sort, setSort] = useState<SortMode>('updated')
  // The passwords, the Authenticator (every 2FA code in the Vault), or the
  // confidential spaces. The place is in the browser's history and not in the
  // address: Back leads to the folder above instead of out of the Vault, and
  // no address tells which space somebody opened.
  const location = useLocation()
  const navigate = useNavigate()
  const place = (location.state as { vault?: VaultPlace } | null)?.vault ?? { view: 'items' }
  const { view } = place
  const goTo = useCallback((vault: VaultPlace, replace = false) => navigate({ hash: location.hash }, { state: { vault }, replace }), [navigate, location.hash])

  const clearFilters = useCallback(() => {
    setSearch('')
    setTypeFilter('all')
    setFolderFilter('')
    setTagFilter('')
    setFavOnly(false)
    setHealthFilter(null)
    setRecentlyUsedOnly(false)
    setPasskeysOnly(false)
    setHasTotpOnly(false)
  }, [])

  const [editor, setEditor] = useState<{ type: VaultItemType; existing: DecryptedItem | null } | null>(null)
  // addMenuOpen / moreMenuOpen used to live here — Dropdown owns that state now.
  const [generatorOpen, setGeneratorOpen] = useState(false)
  const [foldersOpen, setFoldersOpen] = useState(false)
  const [importExportOpen, setImportExportOpen] = useState(false)
  const [newFolderName, setNewFolderName] = useState('')
  const [newFolderIcon, setNewFolderIcon] = useState(DEFAULT_FOLDER_ICON)
  const [copied, copy] = useCopy()

  const userId = user?.id ?? ''

  // Checks the rows against the signed manifest, or signs the first manifest
  // of a vault that never had one. Returns the ledger writes start from, and
  // what to show.
  const checkVault = useCallback(async (live: Ledger, stored: VaultManifestWire | null): Promise<{ ledger: Ledger; notice: IntegrityNotice | null }> => {
    let keys = keysRef.current
    if (!keys) {
      const mk = getAccountKey()
      if (!mk) return { ledger: live, notice: { problem: 'unchecked' } }
      try {
        keys = await manifestKeys(await ensureIdentity(mk, userId))
      } catch (err) {
        // The published key isn't this account's: nothing it verifies counts.
        const replaced = err instanceof IdentityReplacedError
        return { ledger: live, notice: replaced ? { problem: 'signature', changed: [], missing: [], extra: [], folders: 0 } : { problem: 'unchecked' } }
      }
      keysRef.current = keys
    }
    const report = await checkManifest({ userId, verifyKey: keys.verify, stored, live, lastSeen: lastSeenSeq(userId) })
    if (report) return { ledger: live, notice: report }
    if (!stored) {
      const first: Ledger = { ...live, seq: 1 }
      await vaultApi.sign(await manifestProof(userId, first, keys.sign))
      rememberSeq(userId, 1)
      return { ledger: first, notice: null }
    }
    rememberSeq(userId, stored.seq)
    return { ledger: live, notice: null }
  }, [getAccountKey, userId])

  // quiet: a background reload (after another tab or device wrote first),
  // which keeps the page as it is and lets the caller see errors.
  const load = useCallback(async (quiet = false, retried = false): Promise<void> => {
    const vaultKey = vaultKeyRef.current
    if (!vaultKey || !userId) return
    if (!quiet) {
      setLoading(true)
      setLoadError(false)
    }
    try {
      const { data } = await vaultApi.list()
      let bad = 0
      const decItems: DecryptedItem[] = []
      const trust = new Map<string, { id: string; entry: TrustEntry; at: string }>()
      for (const w of data.items) {
        try {
          if (w.item_type === 'trust') {
            const entry = await decryptVaultItem<TrustEntry>(vaultKey, userId, w.id, w.item_type, w.data)
            const name = trustName(entry)
            // Two tabs may have written the same at once: the newer one counts.
            if ((trust.get(name)?.at ?? '') < w.updated_at) trust.set(name, { id: w.id, entry, at: w.updated_at })
            continue
          }
          const payload = await decryptVaultItem<VaultPayload>(vaultKey, userId, w.id, w.item_type, w.data)
          decItems.push({
            id: w.id, itemType: w.item_type, folderId: w.folder_id ?? null,
            favorite: w.favorite, createdAt: w.created_at, updatedAt: w.updated_at, payload,
          })
        } catch { bad++ }
      }
      const decFolders: DecryptedFolder[] = []
      for (const f of data.folders) {
        try {
          const { name, icon } = readFolder(await decryptVaultFolder<{ name?: string; icon?: string }>(vaultKey, userId, f.id, f.name_enc))
          decFolders.push({ id: f.id, name, icon })
        } catch { bad++ }
      }
      const stored = data.manifest
      const live = await ledgerFromWire(stored?.seq ?? 0, data.items, data.folders)
      let checked: { ledger: Ledger; notice: IntegrityNotice | null }
      try {
        checked = await checkVault(live, stored)
      } catch (err) {
        // Another tab signed this vault's first manifest at the same moment.
        const { code } = refusalOf(err)
        if (!retried && (code === 'VAULT_STALE' || code === 'VAULT_MISMATCH')) {
          await load(true, true)
          return
        }
        checked = { ledger: live, notice: { problem: 'unchecked' } }
      }
      if (vaultKeyRef.current !== vaultKey) return // locked meanwhile
      ledgerRef.current = checked.ledger
      trustRef.current = trust
      showIntegrity(checked.notice)
      const n = checked.notice
      if (n && n.problem !== 'unchecked') {
        void vaultApi.report({ problem: n.problem, changed: n.changed.length, missing: n.missing.length, extra: n.extra.length })
          .catch(() => { /* the banner is the warning that matters */ })
      }
      setItems(decItems)
      setFolders(decFolders)
      setUnreadable(bad)
    } catch (err) {
      if (quiet) throw err
      // 423: the server ended the session; VAULT_LOCKED_EVENT locks the page.
      if (refusalOf(err).status !== 423) setLoadError(true)
    } finally {
      if (!quiet && vaultKeyRef.current === vaultKey) setLoading(false)
    }
  }, [userId, checkVault, showIntegrity])

  const vaultKey = vault?.key
  useEffect(() => { if (vaultKey) void load() }, [vaultKey, load])

  // Lock: drop every decrypted item and folder (and every dialog that shows
  // one) out of the render tree, forget the Vault Key, end the server's vault
  // session, and show the lock screen. The account key is untouched: it
  // belongs to file encryption too.
  const lockVault = useCallback((reason: LockReason) => {
    const was = vaultRef.current
    vaultKeyRef.current = null
    vaultRef.current = null
    spacesRef.current?.close()
    spacesRef.current = null
    setSpaces(null)
    trustRef.current = new Map()
    trustQueueRef.current = Promise.resolve()
    setVault(null)
    // Nothing is shown after the next unlock before everything was read: a
    // confidential space needs what the Vault knows about it.
    setLoading(true)
    setItems([])
    setFolders([])
    setUnreadable(0)
    ledgerRef.current = null
    keysRef.current = null
    writeQueueRef.current = Promise.resolve()
    integrityRef.current = null
    setIntegrity(null)
    setEditor(null)
    setGeneratorOpen(false)
    setFoldersOpen(false)
    setImportExportOpen(false)
    setSettingsOpen(false)
    settlePinConfirm(false)
    lastCopyWriteRef.current.clear()
    if (was) setLockNote({ reason, minutes: was.autolockMinutes })
    // 'server': the session is already gone there.
    if (was && reason !== 'server') void lockOnServer()
  }, [settlePinConfirm])

  // One after the other, so that nothing is stored twice.
  const putTrust = useCallback((entry: TrustEntry): Promise<void> => {
    const write = async () => {
      const key = vaultKeyRef.current
      if (!key) throw new Error('vault locked')
      const name = trustName(entry)
      const known = trustRef.current.get(name)
      const id = known?.id ?? crypto.randomUUID()
      const data = await encryptVaultItem(key, userId, id, 'trust', entry)
      const row = await ledgerItem(id, 'trust', null, false, data)
      await signedWriteRef.current<unknown>((l) => withItem(l, row), (m) => (known
        ? vaultApi.change(id, { folder_id: null, favorite: false, data }, m)
        : vaultApi.add({ folders: [], items: [{ id, item_type: 'trust', folder_id: null, favorite: false, data }] }, m)))
      trustRef.current.set(name, { id, entry })
    }
    const done = trustQueueRef.current.then(write, write)
    trustQueueRef.current = done.catch(() => { /* the caller handles it */ })
    return done
  }, [userId])

  const onUnlock = useCallback((v: OpenVault) => {
    vaultKeyRef.current = v.key
    vaultRef.current = v
    const known = <K extends TrustEntry['kind']>(kind: K, id: string) =>
      trustRef.current.get(trustName({ kind, id }))?.entry as Extract<TrustEntry, { kind: K }> | undefined
    const open = new ConfidentialSpaces(v.key, userId, {
      person: (id) => known('person', id), space: (id) => known('space', id), put: putTrust,
    })
    // Colleagues can only take somebody in whose keys are published.
    open.me().catch(() => { /* the page says so when it is opened */ })
    spacesRef.current = open
    setSpaces(open)
    setLockNote(null)
    setVault(v)
  }, [userId, putTrust])

  // An upload into a confidential space is somebody using the Vault.
  const inUse = useCallback(() => !!spacesRef.current?.transfers.busy, [])
  useVaultAutoLock(vault, lockVault, inUse)

  // The server ended this browser's vault session (idle limit, "Lock on all
  // devices", a PIN change elsewhere, sign-out): any vault request may be the
  // first to find out.
  useEffect(() => {
    const onServerLock = () => { if (vaultKeyRef.current) lockVault('server') }
    window.addEventListener(VAULT_LOCKED_EVENT, onServerLock)
    return () => window.removeEventListener(VAULT_LOCKED_EVENT, onServerLock)
  }, [lockVault])

  // Leaving the Vault view, or closing or reloading the page, ends the vault
  // session on the server too (keepalive, so the request survives the page).
  useEffect(() => {
    const onPageHide = () => { if (vaultKeyRef.current) void lockOnServer({ keepalive: true }) }
    window.addEventListener('pagehide', onPageHide)
    return () => {
      window.removeEventListener('pagehide', onPageHide)
      spacesRef.current?.close()
      spacesRef.current = null
      if (vaultKeyRef.current) {
        vaultKeyRef.current = null
        void lockOnServer({ keepalive: true })
      }
    }
  }, [])

  // Some actions want a recent unlock (the plaintext export, a weaker
  // auto-lock): ask for the PIN again unless the last one was fresh. `force`
  // asks anyway (the server's clock said it was not).
  const ensureFresh = useCallback((force = false): Promise<boolean> => {
    const v = vaultRef.current
    if (!v) return Promise.resolve(false)
    if (!force && isFresh(v)) return Promise.resolve(true)
    return new Promise<boolean>((resolve) => {
      pinConfirmRef.current?.(false)
      pinConfirmRef.current = resolve
      setPinConfirmOpen(true)
    })
  }, [])

  // All tags across the vault, for the filter chip row.
  const allTags = useMemo(() => {
    const s = new Set<string>()
    for (const it of items) for (const tag of it.payload.tags ?? []) s.add(tag)
    return [...s].sort()
  }, [items])

  const health = useMemo(() => computeVaultHealth(items), [items])
  const authCount = useMemo(() => items.filter((it) => !!it.payload.totp && isValidBase32Secret(it.payload.totp)).length, [items])
  const favoriteItems = useMemo(() => items.filter((it) => it.favorite), [items])

  const RECENTLY_USED_DAYS = 7
  const isRecentlyUsed = useCallback((it: DecryptedItem) => {
    const stamp = it.payload.lastCopiedAt ?? it.updatedAt
    return Date.now() - new Date(stamp).getTime() <= RECENTLY_USED_DAYS * 24 * 60 * 60 * 1000
  }, [])

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase()
    let list = items.filter((it) => {
      if (typeFilter !== 'all' && it.itemType !== typeFilter) return false
      if (favOnly && !it.favorite) return false
      if (folderFilter && it.folderId !== folderFilter) return false
      if (tagFilter && !(it.payload.tags ?? []).includes(tagFilter)) return false
      if (healthFilter === 'weak' && !health.weakIds.has(it.id)) return false
      if (healthFilter === 'reused' && !health.reusedIds.has(it.id)) return false
      if (healthFilter === 'old' && !health.oldIds.has(it.id)) return false
      if (healthFilter === 'strong' && !health.strongIds.has(it.id)) return false
      if (recentlyUsedOnly && !isRecentlyUsed(it)) return false
      if (passkeysOnly && !health.passkeyIds.has(it.id)) return false
      if (hasTotpOnly && !health.totpEnabledIds.has(it.id)) return false
      if (q) {
        const hay = [
          it.payload.name, it.payload.username, it.payload.email, it.payload.url,
          it.payload.notes, it.payload.category, ...(it.payload.tags ?? []),
        ].filter(Boolean).join(' ').toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
    list = [...list].sort((a, b) => {
      if (a.favorite !== b.favorite) return a.favorite ? -1 : 1
      if (sort === 'name') return a.payload.name.localeCompare(b.payload.name)
      if (sort === 'created') return b.createdAt.localeCompare(a.createdAt)
      return b.updatedAt.localeCompare(a.updatedAt)
    })
    return list
  }, [items, search, typeFilter, favOnly, folderFilter, tagFilter, healthFilter, health, recentlyUsedOnly, passkeysOnly, hasTotpOnly, isRecentlyUsed, sort])

  // ── CRUD ──
  // Every write goes through signedWrite: after the writes before it, it
  // builds the ledger the write leaves, signs it under the next manifest
  // number, and sends it; the server stores the write and the manifest
  // together or neither. If another tab or device wrote first, the vault is
  // reloaded (and checked) and the write tried once more.
  const signedWrite = <T,>(change: (l: Ledger) => Ledger, send: (manifest: string) => Promise<T>): Promise<T> => {
    const run = async (): Promise<T> => {
      for (let attempt = 0; ; attempt++) {
        const base = ledgerRef.current
        const keys = keysRef.current
        if (!base || !keys || integrityRef.current || !userId) throw new Error('vault writes paused')
        const next: Ledger = { ...change(base), seq: base.seq + 1 }
        const manifest = await manifestProof(userId, next, keys.sign)
        try {
          const out = await send(manifest)
          ledgerRef.current = next
          rememberSeq(userId, next.seq)
          return out
        } catch (err) {
          const { code } = refusalOf(err)
          if (attempt > 0 || (code !== 'VAULT_STALE' && code !== 'VAULT_MISMATCH')) throw err
          await load(true)
        }
      }
    }
    const result = writeQueueRef.current.then(run, run)
    writeQueueRef.current = result.catch(() => { /* the caller handles it */ })
    return result
  }
  // For callbacks memoized before this render's signedWrite existed.
  const signedWriteRef = useRef(signedWrite)
  signedWriteRef.current = signedWrite

  // Each ciphertext is bound to its row (account, item id, type), so a new
  // item's id is chosen here, before it is encrypted; the server checks it is
  // a fresh UUID. An edit keeps the item's id and type.
  const saveItem = async (type: VaultItemType, existing: DecryptedItem | null, payload: VaultPayload, folderId: string | null, favorite: boolean) => {
    const key = vaultKeyRef.current
    if (!key || !userId) throw new Error('vault locked')
    if (existing) {
      const data = await encryptVaultItem(key, userId, existing.id, existing.itemType, payload)
      const entry = await ledgerItem(existing.id, existing.itemType, folderId, favorite, data)
      await signedWrite((l) => withItem(l, entry), (m) => vaultApi.change(existing.id, { folder_id: folderId, favorite, data }, m))
      setItems((list) => list.map((it) => it.id === existing.id
        ? { ...it, payload, folderId, favorite, updatedAt: new Date().toISOString() }
        : it))
    } else {
      const id = crypto.randomUUID()
      const data = await encryptVaultItem(key, userId, id, type, payload)
      const entry = await ledgerItem(id, type, folderId, favorite, data)
      const { data: { items: [created] } } = await signedWrite((l) => withItem(l, entry),
        (m) => vaultApi.add({ folders: [], items: [{ id, item_type: type, folder_id: folderId, favorite, data }] }, m))
      setItems((list) => [{
        id, itemType: type, folderId, favorite,
        createdAt: created.created_at, updatedAt: created.updated_at, payload,
      }, ...list])
    }
  }

  // Imports and Authenticator additions: new folders and items in as few
  // signed writes as possible (up to 250 items, about 4 MB, each; the folders
  // go with the first). Returns how many items were added.
  const createMany = async (
    newFolders: { id: string; name: string; icon: string }[],
    newItems: { itemType: VaultItemType; folderId: string | null; payload: VaultPayload }[],
    onProgress?: (added: number) => void,
  ): Promise<number> => {
    const key = vaultKeyRef.current
    if (!key || !userId) throw new Error('vault locked')
    const folderRows = await Promise.all(newFolders.map(async (f) => ({
      folder: f,
      wire: { id: f.id, name_enc: await encryptVaultFolder(key, userId, f.id, { name: f.name, icon: f.icon }) },
    })))
    const itemRows = await Promise.all(newItems.map(async (it) => {
      const id = crypto.randomUUID()
      return {
        item: it,
        wire: { id, item_type: it.itemType, folder_id: it.folderId, favorite: false, data: await encryptVaultItem(key, userId, id, it.itemType, it.payload) },
      }
    }))
    let added = 0
    let next = 0
    let withFolders = folderRows
    while (next < itemRows.length || withFolders.length) {
      const chunk: typeof itemRows = []
      let bytes = 0
      while (next < itemRows.length && chunk.length < 250 && (chunk.length === 0 || bytes + itemRows[next].wire.data.length <= 4_000_000)) {
        bytes += itemRows[next].wire.data.length
        chunk.push(itemRows[next++])
      }
      const folders = withFolders
      withFolders = []
      const [itemEntries, folderEntries] = await Promise.all([
        Promise.all(chunk.map((r) => ledgerItem(r.wire.id, r.wire.item_type, r.wire.folder_id, false, r.wire.data))),
        Promise.all(folders.map((r) => ledgerFolder(r.wire.id, r.wire.name_enc))),
      ])
      const { data } = await signedWrite((l) => {
        let out = l
        for (const f of folderEntries) out = withFolder(out, f)
        for (const e of itemEntries) out = withItem(out, e)
        return out
      }, (m) => vaultApi.add({ folders: folders.map((r) => r.wire), items: chunk.map((r) => r.wire) }, m))
      if (folders.length) setFolders((f) => [...f, ...folders.map((r) => ({ id: r.folder.id, name: r.folder.name, icon: r.folder.icon }))])
      if (chunk.length) {
        const stamps = new Map(data.items.map((s) => [s.id, s]))
        const now = new Date().toISOString()
        setItems((list) => [...chunk.map((r) => ({
          id: r.wire.id, itemType: r.item.itemType, folderId: r.item.folderId, favorite: false,
          createdAt: stamps.get(r.wire.id)?.created_at ?? now, updatedAt: stamps.get(r.wire.id)?.updated_at ?? now, payload: r.item.payload,
        })), ...list])
      }
      added += chunk.length
      onProgress?.(added)
    }
    return added
  }

  const addAuthenticatorEntries = async (drafts: AuthEntryDraft[], onProgress: (done: number) => void): Promise<AddCodesResult> => {
    let added = 0
    try {
      await createMany([], drafts.map((d) => {
        const payload: VaultPayload = {
          name: d.issuer || d.account, totp: d.secret, totpAlgorithm: d.algorithm, totpDigits: d.digits, totpPeriod: d.period,
        }
        if (d.issuer && d.account) payload.username = d.account
        return { itemType: 'totp' as const, folderId: null, payload }
      }), (n) => { added = n; onProgress(n) })
      return { added, failed: false }
    } catch {
      return { added, failed: true }
    }
  }

  const deleteItem = async (item: DecryptedItem) => {
    await signedWrite((l) => withoutItem(l, item.id), (m) => vaultApi.remove(item.id, m))
    setItems((list) => list.filter((it) => it.id !== item.id))
  }

  const toggleFavorite = async (item: DecryptedItem) => {
    const next = !item.favorite
    setItems((list) => list.map((it) => it.id === item.id ? { ...it, favorite: next } : it))
    try {
      await signedWrite((l) => {
        const cur = l.items.get(item.id.toLowerCase())
        return cur ? withItem(l, { ...cur, favorite: next }) : l
      }, (m) => vaultApi.star(item.id, next, m))
    } catch {
      setItems((list) => list.map((it) => it.id === item.id ? { ...it, favorite: !next } : it))
    }
  }

  // The owner keeps the Vault as it is after a warning: the rows they were
  // shown are signed again, under the next number. If the rows changed again
  // meanwhile, the server refuses (they no longer match) and nothing changes.
  const acceptContents = async () => {
    const keys = keysRef.current
    const shown = ledgerRef.current
    if (!keys || !shown || !userId) throw new Error('vault locked')
    const next: Ledger = { ...shown, seq: shown.seq + 1 }
    await vaultApi.sign(await manifestProof(userId, next, keys.sign))
    rememberSeq(userId, next.seq, true)
    ledgerRef.current = next
    showIntegrity(null)
  }

  // Stamps payload.lastCopiedAt for the Password Timeline. Debounced (skip
  // if already recorded within COPY_DEBOUNCE_MS) and fire-and-forget — a
  // failed write here is non-critical metadata, never surfaced as an error,
  // and never touches passwordUpdatedAt or any other field.
  const recordPasswordCopy = useCallback((item: DecryptedItem) => {
    const key = vaultKeyRef.current
    if (!key || !userId) return
    const last = lastCopyWriteRef.current.get(item.id) ?? 0
    const now = Date.now()
    if (now - last < COPY_DEBOUNCE_MS) return
    lastCopyWriteRef.current.set(item.id, now)
    const nowIso = new Date().toISOString()
    const nextPayload: VaultPayload = { ...item.payload, lastCopiedAt: nowIso }
    setItems((list) => list.map((it) => it.id === item.id ? { ...it, payload: nextPayload } : it))
    encryptVaultItem(key, userId, item.id, item.itemType, nextPayload)
      .then(async (data) => {
        const entry = await ledgerItem(item.id, item.itemType, item.folderId, item.favorite, data)
        return signedWriteRef.current((l) => withItem(l, entry),
          (m) => vaultApi.change(item.id, { folder_id: item.folderId, favorite: item.favorite, data }, m))
      })
      .catch(() => { /* non-critical — swallow */ })
  }, [userId])

  const addFolder = async () => {
    const name = newFolderName.trim()
    const key = vaultKeyRef.current
    if (!name || !key || !userId) return
    const icon = newFolderIcon || DEFAULT_FOLDER_ICON
    const id = crypto.randomUUID()
    const enc = await encryptVaultFolder(key, userId, id, { name, icon })
    const entry = await ledgerFolder(id, enc)
    await signedWrite((l) => withFolder(l, entry), (m) => vaultApi.add({ folders: [{ id, name_enc: enc }], items: [] }, m))
    setFolders((f) => [...f, { id, name, icon }])
    setNewFolderName('')
    setNewFolderIcon(DEFAULT_FOLDER_ICON)
  }

  const removeFolder = async (id: string) => {
    await signedWrite((l) => withoutFolder(l, id), (m) => vaultApi.removeFolder(id, m))
    setFolders((f) => f.filter((x) => x.id !== id))
    setItems((list) => list.map((it) => it.folderId === id ? { ...it, folderId: null } : it))
    if (folderFilter === id) setFolderFilter('')
  }

  // Bulk-create items parsed from a CSV/JSON import (see VaultImportExportModal).
  // Folder names that don't already exist are created once, with the items,
  // in as few signed writes as possible (createMany).
  const importItems = async (parsedItems: ImportedItem[]) => {
    const folderIdByName = new Map(folders.map((f) => [f.name, f.id]))
    const newFolders: { id: string; name: string; icon: string }[] = []
    const rows = parsedItems.map((parsed) => {
      let folderId: string | null = null
      if (parsed.folderName) {
        folderId = folderIdByName.get(parsed.folderName) ?? null
        if (!folderId) {
          folderId = crypto.randomUUID()
          folderIdByName.set(parsed.folderName, folderId)
          newFolders.push({ id: folderId, name: parsed.folderName, icon: DEFAULT_FOLDER_ICON })
        }
      }
      return { itemType: parsed.itemType, folderId, payload: parsed.payload }
    })
    await createMany(newFolders, rows)
  }

  // ── Render states ──
  if (!vault) {
    return <VaultPinGate onUnlock={onUnlock} t={t} lockNote={lockNote} />
  }
  if (loading) {
    return <div className="flex-1 flex items-center justify-center py-24"><BrandSpinner size={44} /></div>
  }
  if (loadError) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center gap-3 py-24 text-center px-6">
        <AlertCircle className="w-9 h-9 text-danger" />
        <p className="text-sm dark:text-gray-400 text-gray-600">{t('vault.loadFailed')}</p>
        <Button variant="primary" onClick={() => void load()} leadingIcon={<RefreshCw className="w-4 h-4" />}>
          {t('common.retry')}
        </Button>
      </div>
    )
  }

  const chip = (active: boolean) =>
    `px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
      active
        ? 'text-white border-transparent'
        : 'dark:text-gray-400 text-gray-600 dark:border-white/10 border-gray-300 dark:hover:bg-white/5 hover:bg-gray-100'
    }`

  return (
    <div className="flex-1 overflow-y-auto [scrollbar-gutter:stable]">
      <div className="max-w-5xl mx-auto px-5 sm:px-8 pb-10 space-y-5">
        <PageHeader
          flush
          eyebrow={t('rail.vault')}
          title={t('vault.title')}
          description={view === 'spaces' ? undefined : <>{t('vault.itemCount', { count: items.length })} · {t('vault.subtitle')}</>}
          actions={
            <>
              <IconButton
                variant="secondary"
                onClick={() => setSettingsOpen(true)}
                label={t('vaultx.settings.title')}
                id="vault-settings-btn"
              >
                <Settings2 className="w-4 h-4" />
              </IconButton>
              <Button
                variant="secondary"
                onClick={() => lockVault('manual')}
                title={t('vault.lock')}
                leadingIcon={<Lock className="w-4 h-4" />}
                id="vault-lock-btn"
              >
                <span className="hidden sm:inline">{t('vault.lock')}</span>
              </Button>
              {view !== 'spaces' && <><Button
                variant="secondary"
                onClick={() => setGeneratorOpen(true)}
                leadingIcon={<Wand2 className="w-4 h-4" />}
              >
                <span className="hidden sm:inline">{t('vault.generator')}</span>
              </Button>
              <Dropdown
                label={t('vault.addItem')}
                items={(Object.keys(TYPE_META) as VaultItemType[]).map((tp) => {
                  const m = TYPE_META[tp]
                  return {
                    id: tp,
                    label: t(m.labelKey),
                    icon: <m.icon className="w-4 h-4" style={{ color: m.color }} />,
                    onSelect: () => setEditor({ type: tp, existing: null }),
                  }
                })}
                trigger={(p) => (
                  <Button variant="primary" {...p} leadingIcon={<Plus className="w-4 h-4" />}>
                    <span className="hidden sm:inline">{t('vault.addItem')}</span>
                  </Button>
                )}
              /></>}
            </>
          }
        />

        {integrity && (
          <IntegrityBanner
            notice={integrity}
            nameOf={(id) => items.find((it) => it.id.toLowerCase() === id)?.payload.name ?? null}
            canAccept={!!keysRef.current}
            onRecheck={() => void load()}
            onAccept={acceptContents}
            t={t}
          />
        )}

        {unreadable > 0 && (
          <div className="flex items-start gap-3 rounded-xl border border-danger-border bg-danger-soft p-3.5" role="alert">
            <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-danger" />
            <p className="text-xs leading-relaxed text-content-secondary">{t('vaultx.unreadable', { count: unreadable })}</p>
          </div>
        )}

        <div
          role="tablist"
          aria-label={t('vaultx.auth.viewsLabel')}
          className="inline-flex gap-1 rounded-xl border border-line p-1"
          onKeyDown={(e) => {
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
            e.preventDefault()
            const next = VIEWS[(VIEWS.indexOf(view) + (e.key === 'ArrowRight' ? 1 : VIEWS.length - 1)) % VIEWS.length]
            goTo({ view: next })
            document.getElementById(`vault-tab-${next}`)?.focus()
          }}
        >
          {([
            { id: 'items', label: t('vaultx.auth.tabItems'), count: items.length, Icon: ShieldCheck },
            { id: 'authenticator', label: t('vaultx.auth.tab'), count: authCount, Icon: Timer },
            { id: 'spaces', label: t('vs.tab'), count: null, Icon: Users },
          ] as const).map(({ id, label, count, Icon }) => (
            <button
              key={id}
              id={`vault-tab-${id}`}
              type="button"
              role="tab"
              aria-selected={view === id}
              aria-controls={`vault-panel-${id}`}
              tabIndex={view === id ? 0 : -1}
              onClick={() => goTo({ view: id })}
              className={cn(
                'inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
                view === id
                  ? 'bg-[color:var(--btn-primary-bg)] text-[color:var(--btn-primary-fg)]'
                  : 'text-content-secondary hover:bg-surface-hover',
              )}
            >
              <Icon className="h-4 w-4" />
              {label}
              {count !== null && <span className="text-xs tabular-nums opacity-70">{count}</span>}
            </button>
          ))}
        </div>

        {view === 'spaces' ? (
          <SpacesView spaces={spaces!} place={place} goTo={goTo} paused={!!integrity} />
        ) : view === 'authenticator' ? (
          <AuthenticatorView
            items={items}
            copied={copied}
            copy={copy}
            onEdit={(item) => setEditor({ type: item.itemType, existing: item })}
            onAdd={addAuthenticatorEntries}
            t={t}
          />
        ) : (
        <div id="vault-panel-items" role="tabpanel" aria-labelledby="vault-tab-items" className="space-y-5">
        {folders.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1 -mb-1">
            <Chip
              selected={folderFilter === ''}
              onClick={() => setFolderFilter('')}
              count={items.length}
              className="shrink-0"
            >
              {t('vault.folder.all')}
            </Chip>
            {folders.map((f) => (
              <Chip
                key={f.id}
                selected={folderFilter === f.id}
                onClick={() => setFolderFilter(folderFilter === f.id ? '' : f.id)}
                icon={<span aria-hidden>{f.icon || DEFAULT_FOLDER_ICON}</span>}
                count={items.filter((it) => it.folderId === f.id).length}
                className="shrink-0"
              >
                {f.name}
              </Chip>
            ))}
            <IconButton
              variant="ghost"
              size="sm"
              onClick={() => setFoldersOpen(true)}
              label={t('vault.folder.manage')}
              className="shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
            </IconButton>
          </div>
        )}

        <VaultSecurityNotice t={t} />
        <VaultSecurityAssistant items={items} health={health} accountTotpEnabled={!!user?.totp_enabled} userName={user?.full_name} t={t} />
        <VaultHealthPanel items={items} activeIssue={healthFilter} onFilterIssue={setHealthFilter} accountTotpEnabled={!!user?.totp_enabled} t={t} />
        {favoriteItems.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1 -mb-1">
            <span className="shrink-0 flex items-center gap-1 text-xs font-medium text-gray-500 pr-1">
              <Star className="w-3.5 h-3.5 fill-amber-400 text-warning" /> {t('vault.favoritesStrip')}
            </span>
            {favoriteItems.slice(0, 12).map((item) => (
              <Button
                key={item.id}
                variant="secondary"
                size="sm"
                onClick={() => setEditor({ type: item.itemType, existing: item })}
                leadingIcon={<ItemIcon item={item} className="w-3.5 h-3.5" tinted />}
                className="shrink-0"
              >
                {item.payload.name}
              </Button>
            ))}
          </div>
        )}

        {/* Toolbar: search + sort + folders */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500 pointer-events-none" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('vault.searchPlaceholder')}
              className="w-full pl-9 pr-3 py-2 rounded-xl text-sm dark:bg-white/5 bg-gray-50 border dark:border-white/10 border-gray-300 dark:text-white text-gray-900 outline-none focus:border-[var(--color-accent)] transition-colors"
            />
          </div>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as SortMode)}
            className="px-3 py-2 rounded-xl text-sm dark:bg-white/5 bg-gray-50 border dark:border-white/10 border-gray-300 dark:text-gray-300 text-gray-700 outline-none"
          >
            <option value="updated">{t('vault.sortUpdated')}</option>
            <option value="created">{t('vault.sortCreated')}</option>
            <option value="name">{t('vault.sortName')}</option>
          </select>
          <select
            value={folderFilter}
            onChange={(e) => setFolderFilter(e.target.value)}
            className="px-3 py-2 rounded-xl text-sm dark:bg-white/5 bg-gray-50 border dark:border-white/10 border-gray-300 dark:text-gray-300 text-gray-700 outline-none max-w-[160px]"
          >
            <option value="">{t('vault.folder.all')}</option>
            {folders.map((f) => <option key={f.id} value={f.id}>{f.icon || DEFAULT_FOLDER_ICON} {f.name}</option>)}
          </select>
          <IconButton
            variant="secondary"
            onClick={() => setFoldersOpen(true)}
            label={t('vault.folder.manage')}
          >
            <Folder className="w-4 h-4" />
          </IconButton>
          <Dropdown
            label={t('vault.io.title')}
            items={[{
              id: 'io',
              label: t('vault.io.title'),
              icon: <ArrowLeftRight className="w-4 h-4" />,
              onSelect: () => setImportExportOpen(true),
            }]}
            trigger={(p) => (
              <IconButton variant="secondary" label={t('vault.io.title')} {...p}>
                <MoreHorizontal className="w-4 h-4" />
              </IconButton>
            )}
          />
        </div>

        {/* Type + favorite chips */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Every filter in this row is a toggle, so all of them are Chips.
              The local chip() helper they used had no aria-pressed, which made
              the entire filter bar state invisible to assistive tech. */}
          <Chip selected={typeFilter === 'all'} onClick={() => setTypeFilter('all')}>{t('vault.typeAll')}</Chip>
          {(Object.keys(TYPE_META) as VaultItemType[]).map((tp) => (
            <Chip key={tp} selected={typeFilter === tp} onClick={() => setTypeFilter(tp)}>
              {t(TYPE_META[tp].labelKey)}
            </Chip>
          ))}
          <Chip
            selected={favOnly}
            onClick={() => setFavOnly(!favOnly)}
            icon={<Star className={`w-3 h-3 ${favOnly ? 'fill-current' : ''}`} />}
          >
            {t('nav.favorites')}
          </Chip>
          <span className="w-px h-5 bg-[var(--border-subtle)] mx-1" />
          <Chip
            selected={recentlyUsedOnly}
            onClick={() => setRecentlyUsedOnly(!recentlyUsedOnly)}
            icon={<Clock3 className="w-3 h-3" />}
          >
            {t('vault.filterRecentlyUsed')}
          </Chip>
          <Chip selected={passkeysOnly} onClick={() => setPasskeysOnly(!passkeysOnly)}>
            {t('vault.filterPasskeys')}
          </Chip>
          <Chip selected={hasTotpOnly} onClick={() => setHasTotpOnly(!hasTotpOnly)}>
            {t('vault.filterTotp')}
          </Chip>
          {allTags.length > 0 && <span className="w-px h-5 bg-[var(--border-subtle)] mx-1" />}
          {allTags.slice(0, 10).map((tag) => (
            <Chip
              key={tag}
              selected={tagFilter === tag}
              onClick={() => setTagFilter(tagFilter === tag ? '' : tag)}
              icon={<Tag className="w-3 h-3" />}
            >
              {tag}
            </Chip>
          ))}
        </div>

        {/* Item list */}
        {visible.length === 0 ? (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-col items-center justify-center py-20 gap-3 text-center">
            <ShieldCheck className="w-10 h-10 text-gray-600" />
            <p className="text-sm font-medium dark:text-gray-300 text-gray-700">{items.length === 0 ? t('vault.empty') : t('vault.noResults')}</p>
            {items.length === 0 && <p className="text-xs text-gray-500 max-w-xs">{t('vault.emptyHint')}</p>}
            {items.length > 0 && (
              <Button variant="subtle" size="sm" onClick={clearFilters} className="mt-1">
                {t('vault.clearFilters')}
              </Button>
            )}
          </motion.div>
        ) : (
          <motion.div layout className="rounded-2xl border dark:border-white/10 border-gray-200 divide-y dark:divide-white/5 divide-gray-100 overflow-hidden">
            <AnimatePresence initial={false} mode="popLayout">
            {visible.map((item) => {
              const m = TYPE_META[item.itemType]
              const sub = item.itemType === 'login'
                ? (item.payload.username || item.payload.email || item.payload.url || '')
                : item.itemType === 'apikey'
                  ? (item.payload.category || '')
                  : item.itemType === 'note'
                    ? t((NOTE_CATEGORIES.find((c) => c.id === item.payload.category)?.labelKey ?? 'vault.catOther'))
                    : (item.itemType === 'file' || item.itemType === 'recovery')
                      ? (item.payload.notes ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)
                      : item.itemType === 'totp' ? (item.payload.username ?? '') : ''
              const folderName = item.folderId ? folders.find((f) => f.id === item.folderId)?.name : null
              return (
                <motion.div
                  key={item.id}
                  layout
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.15 }}
                  onClick={() => setEditor({ type: item.itemType, existing: item })}
                  className="group flex items-center gap-3 px-4 py-3 cursor-pointer dark:hover:bg-white/[0.03] hover:bg-gray-50 transition-colors"
                >
                  <span className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 overflow-hidden" style={{ background: `${m.color}1a`, color: m.color }}>
                    <ItemIcon item={item} className="w-4 h-4" />
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold dark:text-white text-gray-900 truncate">{item.payload.name}</p>
                      {folderName && (
                        <span className="hidden sm:inline-flex items-center gap-1 text-2xs text-gray-500 shrink-0"><Folder className="w-3 h-3" />{folderName}</span>
                      )}
                    </div>
                    <p className="text-xs text-gray-500 truncate">{sub}</p>
                  </div>
                  {(item.payload.tags ?? []).slice(0, 2).map((tag) => (
                    <span key={tag} className="hidden md:inline px-1.5 py-0.5 rounded text-2xs dark:bg-white/5 bg-gray-100 text-gray-500 shrink-0">{tag}</span>
                  ))}
                  {/* Health badges */}
                  {health.weakIds.has(item.id) && (
                    <span className="shrink-0" title={t('vault.health.weak')}>
                      <ShieldAlert className="w-3.5 h-3.5 text-danger" />
                    </span>
                  )}
                  {health.reusedIds.has(item.id) && (
                    <span className="shrink-0" title={t('vault.health.reused')}>
                      <Copy className="w-3.5 h-3.5 text-warning" />
                    </span>
                  )}
                  {health.oldIds.has(item.id) && (
                    <span className="shrink-0" title={t('vault.health.old')}>
                      <Clock3 className="w-3.5 h-3.5 text-gray-400" />
                    </span>
                  )}
                  {/* Live TOTP */}
                  {item.payload.totp && (
                    <TotpCode
                      secret={item.payload.totp}
                      algorithm={item.payload.totpAlgorithm}
                      digits={item.payload.totpDigits}
                      period={item.payload.totpPeriod}
                      compact
                      onCopy={(code) => copy(`otp-${item.id}`, code)}
                      copied={copied === `otp-${item.id}`}
                    />
                  )}
                  {/* Hover copy shortcuts */}
                  <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                    {item.itemType === 'login' && (item.payload.username || item.payload.email) && (
                      <IconButton
                        size="sm"
                        onClick={(e) => { e.stopPropagation(); copy(`u-${item.id}`, item.payload.username || item.payload.email || '') }}
                        label={t('vault.copyUsername')}
                      >
                        {copied === `u-${item.id}` ? <Check className="w-3.5 h-3.5 text-success" /> : <Globe className="w-3.5 h-3.5" />}
                      </IconButton>
                    )}
                    {item.payload.password && (
                      <IconButton
                        size="sm"
                        onClick={(e) => { e.stopPropagation(); copy(`p-${item.id}`, item.payload.password || ''); recordPasswordCopy(item) }}
                        label={t('vault.copyPassword')}
                      >
                        {copied === `p-${item.id}` ? <Check className="w-3.5 h-3.5 text-success" /> : <KeyRound className="w-3.5 h-3.5" />}
                      </IconButton>
                    )}
                    <IconButton
                      size="sm"
                      onClick={(e) => { e.stopPropagation(); setEditor({ type: item.itemType, existing: item }) }}
                      label={t('vault.editItem')}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </IconButton>
                  </div>
                  {/* aria-pressed: favourite is a toggle, and as a bare button
                      with only a `title` its state was invisible to a reader —
                      the filled star said "on" to sighted users only. */}
                  <IconButton
                    size="sm"
                    onClick={(e) => { e.stopPropagation(); toggleFavorite(item) }}
                    label={t('vault.favorite')}
                    aria-pressed={!!item.favorite}
                    className="shrink-0"
                  >
                    <Star className={`w-4 h-4 ${item.favorite ? 'fill-amber-400 text-warning' : 'text-gray-600'}`} />
                  </IconButton>
                </motion.div>
              )
            })}
            </AnimatePresence>
          </motion.div>
        )}
        </div>
        )}

        {/* Zero-knowledge footnote */}
        {view !== 'spaces' && <p className="text-2xs text-gray-500 text-center pb-4">{t('vault.zkFootnote')}</p>}
      </div>

      {/* Editor modal */}
      <AnimatePresence>
        {editor && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
            <ItemEditor
              itemType={editor.type}
              existing={editor.existing}
              folders={folders}
              health={health}
              t={t}
              onSave={(payload, folderId, favorite) => saveItem(editor.type, editor.existing, payload, folderId, favorite)}
              onDelete={editor.existing ? () => deleteItem(editor.existing!) : undefined}
              onClose={() => setEditor(null)}
            />
          </motion.div>
        )}
      </AnimatePresence>

      <Modal open={generatorOpen} onClose={() => setGeneratorOpen(false)} title={t('vault.generator')}>
        <GeneratorPanel t={t} />
      </Modal>

      <Modal open={foldersOpen} onClose={() => setFoldersOpen(false)} title={t('vault.folder.manage')} size="sm">
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {/* Selection was conveyed by an accent background alone, with
                the label hidden in `title`. primary/secondary carries the
                same visual difference, and aria-pressed makes the picked
                icon audible. */}
            {FOLDER_ICON_PRESETS.map((p) => (
              <IconButton
                key={p.icon}
                size="sm"
                variant={newFolderIcon === p.icon ? 'primary' : 'secondary'}
                onClick={() => setNewFolderIcon(p.icon)}
                label={t(p.labelKey)}
                aria-pressed={newFolderIcon === p.icon}
                className="text-base rounded-lg"
              >
                <span aria-hidden>{p.icon}</span>
              </IconButton>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') addFolder() }}
              placeholder={t('vault.folder.newPlaceholder')}
              className={inputCls()}
            />
            <IconButton
              variant="primary"
              size="lg"
              onClick={addFolder}
              disabled={!newFolderName.trim()}
              label={t('common.create')}
              className="rounded-xl shrink-0"
            >
              <Plus className="w-4 h-4" />
            </IconButton>
          </div>
          {folders.length === 0 ? (
            <p className="text-xs text-gray-500 text-center py-4">{t('vault.folder.none')}</p>
          ) : (
            <div className="space-y-1 max-h-64 overflow-y-auto">
              {folders.map((f) => (
                <div key={f.id} className="flex items-center gap-2 px-3 py-2 rounded-lg dark:bg-white/[0.03] bg-gray-50">
                  <span className="text-base shrink-0" aria-hidden>{f.icon || DEFAULT_FOLDER_ICON}</span>
                  <span className="flex-1 text-sm dark:text-gray-200 text-gray-800 truncate">{f.name}</span>
                  <span className="text-2xs text-gray-500">{items.filter((it) => it.folderId === f.id).length}</span>
                  <IconButton
                    size="sm"
                    onClick={() => removeFolder(f.id)}
                    label={t('action.delete')}
                    className="hover:text-danger"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </IconButton>
                </div>
              ))}
            </div>
          )}
        </div>
      </Modal>

      <VaultImportExportModal
        open={importExportOpen}
        items={items}
        folders={folders}
        onImport={importItems}
        ensureFresh={ensureFresh}
        onClose={() => setImportExportOpen(false)}
        t={t}
      />

      <VaultSettingsPanel
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        vault={vault}
        onVaultChange={(next) => setVault((v) => (v ? { ...v, ...next } : v))}
        onLockedEverywhere={() => lockVault('manual')}
        ensureFresh={ensureFresh}
        onMustLock={() => lockVault('manual')}
        t={t}
      />

      <VaultPinConfirm
        open={pinConfirmOpen}
        onClose={() => settlePinConfirm(false)}
        onConfirmed={(freshUntil) => {
          setVault((v) => (v ? { ...v, freshUntil } : v))
          settlePinConfirm(true)
        }}
        onMustLock={() => lockVault('manual')}
        t={t}
      />
    </div>
  )
}
