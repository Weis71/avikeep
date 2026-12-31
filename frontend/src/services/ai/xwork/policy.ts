// services/ai/xwork/policy.ts — when XWork asks first, and the limits of one request.
//
// The general assistant asks before every change. XWork is meant to get work
// done, so it follows the rule people expect from a careful assistant:
//
//   • creating something (a file, a document, a folder, a copy) and small,
//     recoverable changes (renaming or moving up to BATCH_LIMIT items, tags,
//     status, stars) happen right away, and each one has an Undo button;
//   • a larger batch is shown first and waits for approval;
//   • anything that removes, replaces or rewrites what exists (moving files to
//     the Trash, replacing an original, editing a document in place, settings)
//     is always confirmed.
//
// None of this is about what other people can see: that is asked every time,
// before this rule is looked at (needApproval in tools.ts). Consent to share
// something with the model is separate, too: the tools ask for it.

import type { ChangePreview } from '../types'

export const BATCH_LIMIT = 10

/** Changes one request may make before XWork has to stop and report. */
export const MAX_WRITES_PER_REQUEST = 80

/** How long one request may keep working before it pauses (the person can continue it). */
export const MAX_REQUEST_MS = 20 * 60_000

export type Decision = 'auto' | 'ask'

export function xworkDecision(p: ChangePreview): Decision {
  switch (p.type) {
    case 'create':
    case 'folder':
    case 'file-folder':
    case 'rename':
    case 'move':
    case 'file-rename':
    case 'folder-rename':
    case 'status':
    case 'tags':
      return 'auto'
    case 'files-move':
    case 'files-star':
    case 'files-copy':
      return p.count <= BATCH_LIMIT ? 'auto' : 'ask'
    default:
      // files-trash, replace-original, edit-document/spreadsheet/presentation, settings
      return 'ask'
  }
}

/** JSON with sorted keys, so the same call written twice compares equal. */
export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value as Record<string, unknown>).sort()
      .map((k) => `${JSON.stringify(k)}:${stableJson((value as Record<string, unknown>)[k])}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

/** Identifies one change, so the same change asked for twice in a request runs once. */
export function fingerprint(name: string, input: unknown): string {
  return `${name}:${stableJson(input)}`
}
