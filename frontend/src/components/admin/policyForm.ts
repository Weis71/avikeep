import type { Policy } from '../../api'
import { wholeNumber } from './numbers'
import { bytesOf, sizeOf, type Size } from './sizes'

/*
 * The company's rules as somebody types them, and back. The bounds are the
 * server's (backend/internal/company/policy.go), which checks them again.
 */

export const BOUNDS = {
  session_idle_minutes: [5, 1440],
  link_max_days: [1, 3650],
  trash_days: [1, 3650],
  versions_kept: [0, 100],
  audit_keep_days: [90, 36500],
} as const
export type Counted = keyof typeof BOUNDS
/** For these, nothing typed means no limit. */
const MAY_BE_NONE: ReadonlySet<Counted> = new Set(['session_idle_minutes', 'link_max_days', 'audit_keep_days'])

type Sized = 'default_quota_bytes' | 'confidential_quota_bytes'
export type PolicyForm = Omit<Policy, Counted | Sized | 'ip_allowlist'> & Record<Counted, string> & Record<Sized, Size> & { ip_allowlist: string }

const typed = (n: number | null) => (n === null ? '' : String(n))

export function formOf(p: Policy): PolicyForm {
  return {
    ...p,
    session_idle_minutes: typed(p.session_idle_minutes),
    link_max_days: typed(p.link_max_days),
    trash_days: typed(p.trash_days),
    versions_kept: typed(p.versions_kept),
    audit_keep_days: typed(p.audit_keep_days),
    default_quota_bytes: sizeOf(p.default_quota_bytes),
    confidential_quota_bytes: sizeOf(p.confidential_quota_bytes),
    ip_allowlist: p.ip_allowlist.join('\n'),
  }
}

export const networks = (text: string) => text.split(/[\s,;]+/).filter(Boolean)

/** The rules that were typed, or the fields that make no sense. `was` keeps a
 *  size that only looks different because it was rounded for the form. */
export function policyOf(f: PolicyForm, was: Policy): { policy: Policy } | { wrong: (keyof Policy)[] } {
  const wrong: (keyof Policy)[] = []
  const numbers = {} as Record<Counted, number | null>
  for (const field of Object.keys(BOUNDS) as Counted[]) {
    const n = wholeNumber(f[field], BOUNDS[field][0], BOUNDS[field][1])
    if (n === undefined || (n === null && !MAY_BE_NONE.has(field))) wrong.push(field)
    else numbers[field] = n
  }
  const sizes = {} as Record<Sized, number | null>
  for (const field of ['default_quota_bytes', 'confidential_quota_bytes'] as const) {
    const bytes = bytesOf(f[field])
    if (bytes === undefined || (bytes ?? 0) > 2 ** 50) wrong.push(field)
    else sizes[field] = bytes === bytesOf(sizeOf(was[field])) ? was[field] : bytes
  }
  if (wrong.length) return { wrong }
  return {
    policy: {
      ...f, ...sizes, ip_allowlist: networks(f.ip_allowlist),
      session_idle_minutes: numbers.session_idle_minutes, link_max_days: numbers.link_max_days, audit_keep_days: numbers.audit_keep_days,
      trash_days: numbers.trash_days!, versions_kept: numbers.versions_kept!,
    },
  }
}
