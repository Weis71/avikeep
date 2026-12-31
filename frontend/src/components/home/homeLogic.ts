// components/home/homeLogic.ts — the decisions Home makes, kept free of React
// and the DOM so the unit tests (tests/home-logic.test.ts) can pin them down.

import type { TranslationKey } from '../../i18n'

// ─── Greeting ──────────────────────────────────────────────────────────────────

/**
 * The greeting for a local hour (0-23). Three phrases, not four: "Good night"
 * is a goodbye in English, so the small hours get "Good evening".
 */
export function greetingKey(hour: number, withName: boolean): TranslationKey {
  const part = hour >= 5 && hour < 12 ? 'morning' : hour >= 12 && hour < 18 ? 'afternoon' : 'evening'
  return `home.greeting.${part}${withName ? '' : 'NoName'}` as TranslationKey
}

/** The first word of a full name, for the greeting. Empty when there is none. */
export function firstName(fullName: string | null | undefined): string {
  return (fullName ?? '').trim().split(/\s+/)[0] ?? ''
}

// ─── Get-started checklist ────────────────────────────────────────────────────

export type ChecklistId = 'twoStep' | 'passkey' | 'upload' | 'document'

/**
 * done / todo come from real data. `unknown` means the data did not load (or
 * has not yet): such an item is left out rather than shown as either, because
 * a checklist that guesses teaches people to ignore it.
 */
export type ChecklistState = 'done' | 'todo' | 'unknown'

export interface ChecklistFacts {
  /** `user.totp_enabled`; undefined when the profile has not loaded. */
  totpEnabled: boolean | undefined
  /** Registered passkeys; null while loading or when the list failed. */
  passkeyCount: number | null
  /** Whether the account has at least one live file; null when unknown. */
  hasFiles: boolean | null
  /** Whether the account owns at least one Workspace document; null when unknown. */
  hasDocuments: boolean | null
}

export interface ChecklistItem {
  id: ChecklistId
  state: ChecklistState
}

const ORDER: ChecklistId[] = ['twoStep', 'passkey', 'upload', 'document']

function stateOf(value: boolean | null | undefined): ChecklistState {
  return value === true ? 'done' : value === false ? 'todo' : 'unknown'
}

export function checklistItems(f: ChecklistFacts): ChecklistItem[] {
  const states: Record<ChecklistId, ChecklistState> = {
    twoStep: stateOf(f.totpEnabled),
    passkey: f.passkeyCount === null ? 'unknown' : f.passkeyCount > 0 ? 'done' : 'todo',
    upload: stateOf(f.hasFiles),
    document: stateOf(f.hasDocuments),
  }
  return ORDER.map((id) => ({ id, state: states[id] }))
}

export interface ChecklistSummary {
  /** Items to draw: known ones only, in order. */
  visible: ChecklistItem[]
  done: number
  total: number
  /** Every item is known and done: the checklist has nothing left to say. */
  complete: boolean
  /** Something is still loading or failed: never call the list complete then. */
  partial: boolean
}

export function summarizeChecklist(items: ChecklistItem[]): ChecklistSummary {
  const visible = items.filter((i) => i.state !== 'unknown')
  const done = visible.filter((i) => i.state === 'done').length
  const partial = visible.length < items.length
  return { visible, done, total: visible.length, complete: !partial && done === items.length, partial }
}

/** Where "Hide" is remembered: per user, so a shared browser keeps it apart. */
export function checklistHiddenKey(userId: string): string {
  return `avikeep-home-checklist-hidden:${userId}`
}

// ─── Protection ────────────────────────────────────────────────────────────────

export type ProtectionLevel = 'strong' | 'good' | 'basic'

/**
 * One honest status from what the account actually has. A passkey counts as a
 * second step the same way an authenticator app does. Returns null when either
 * fact is still unknown, so the card never claims "basic" for an account whose
 * passkeys simply have not loaded.
 */
export function protectionLevel(totpEnabled: boolean | undefined, passkeyCount: number | null): ProtectionLevel | null {
  if (totpEnabled === undefined || passkeyCount === null) return null
  const layers = (totpEnabled ? 1 : 0) + (passkeyCount > 0 ? 1 : 0)
  return layers === 2 ? 'strong' : layers === 1 ? 'good' : 'basic'
}

// ─── Storage ring ─────────────────────────────────────────────────────────────

export interface RingPart {
  key: string
  value: number
}

export interface RingArc {
  key: string
  /** Fraction of the full circle where the arc starts, 0..1, clockwise from 12 o'clock. */
  start: number
  /** Fraction of the full circle the arc covers, after its gap is taken off. */
  length: number
  /** The part's own share of the quota, 0..1, before any gap. */
  share: number
}

/**
 * Lays the parts around a ring whose full turn is `scale` (the quota, or the
 * used total when that is larger). Parts are scaled together so the last arc
 * ends exactly at "used" even when the server counts bytes the parts do not
 * cover (the same rule as Space Lens's bar). Each arc gives up `gap` (a fraction
 * of the circle) at its end, the 2px surface gap that keeps neighbours apart;
 * an arc too small to survive its gap is drawn as a sliver of `minLength`, so a
 * real but tiny part never vanishes.
 */
export function ringArcs(parts: RingPart[], used: number, scale: number, gap = 0.006, minLength = 0.004): RingArc[] {
  const turn = Math.max(scale, used, 1)
  const live = parts.filter((p) => p.value > 0)
  const sum = live.reduce((s, p) => s + p.value, 0)
  if (sum <= 0 || used <= 0) return []
  const usedShare = Math.min(used, turn) / turn
  let at = 0
  return live.map((p) => {
    const share = (p.value / sum) * usedShare
    const length = Math.max(minLength, share - (live.length > 1 || usedShare < 1 ? gap : 0))
    const arc = { key: p.key, start: at, length, share }
    at += share
    return arc
  })
}

// ─── Time ──────────────────────────────────────────────────────────────────────

/**
 * The unit and signed value for "3 hours ago", for Intl.RelativeTimeFormat
 * (which knows each language's plurals). Under 45 seconds is "now"
 * (value 0 in seconds, which `numeric: 'auto'` words that way).
 */
export function relativeParts(thenMs: number, nowMs: number): { value: number; unit: Intl.RelativeTimeFormatUnit } {
  const s = Math.round((thenMs - nowMs) / 1000)
  const abs = Math.abs(s)
  if (abs < 45) return { value: 0, unit: 'second' }
  if (abs < 45 * 60) return { value: Math.round(s / 60), unit: 'minute' }
  if (abs < 22 * 3600) return { value: Math.round(s / 3600), unit: 'hour' }
  if (abs < 26 * 86400) return { value: Math.round(s / 86400), unit: 'day' }
  if (abs < 320 * 86400) return { value: Math.round(s / (30.44 * 86400)), unit: 'month' }
  return { value: Math.round(s / (365.25 * 86400)), unit: 'year' }
}

export function relativeTime(iso: string, lang: string, nowMs = Date.now()): string {
  const then = Date.parse(iso)
  if (!Number.isFinite(then)) return ''
  const { value, unit } = relativeParts(then, nowMs)
  try {
    return new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(value, unit)
  } catch {
    return new Intl.RelativeTimeFormat('en', { numeric: 'auto' }).format(value, unit)
  }
}
