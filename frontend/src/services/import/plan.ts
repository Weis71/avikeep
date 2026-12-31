import { fileName, folderName, NameSet } from './names'
import type { ImportPlan, SourceEntry } from './types'

/**
 * Decides what goes where, once, before anything is sent.
 *
 * Names are the ones that will be stored, and two things in one folder never get
 * the same one. The same source gives the same plan every time: a second import
 * into the same place finds what the first one brought.
 *
 * `largest` is the largest file the server takes.
 */
export function buildPlan(entries: readonly SourceEntry[], largest: number): ImportPlan {
  const plan: ImportPlan = { files: [], folders: [], skipped: [], totalBytes: 0 }
  const places = new Map<string, { path: string[]; names: NameSet }>([['[]', { path: [], names: new NameSet() }]])

  // Where a folder of the source goes. It is named when something first needs it,
  // so a folder of which nothing is imported is not made.
  const place = (source: string[]): { path: string[]; names: NameSet } => {
    const key = JSON.stringify(source)
    const known = places.get(key)
    if (known) return known
    const above = place(source.slice(0, -1))
    const path = [...above.path, above.names.claim(folderName(source[source.length - 1]), 'folder')]
    const made = { path, names: new NameSet() }
    places.set(key, made)
    plan.folders.push(path)
    return made
  }

  for (const entry of entries) {
    if (entry.kind === 'folder') {
      if (!entry.skip) place([...entry.path, entry.name])
      continue
    }
    const skip = entry.skip ?? (entry.size > largest ? 'too-large' : null)
    if (skip) {
      plan.skipped.push({ entry, reason: skip })
      continue
    }
    const { path, names } = place(entry.path)
    plan.files.push({ entry, path, name: names.claim(fileName(entry.name), 'file') })
    plan.totalBytes += entry.size
  }
  return plan
}
