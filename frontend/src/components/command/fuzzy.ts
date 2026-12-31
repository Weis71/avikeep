/**
 * Subsequence matcher for the command palette.
 *
 * Not Levenshtein and not a substring test. Command palettes are judged on
 * whether "vlt" finds "Vault" and "aps" finds "Appearance Settings" — both are
 * subsequence matches, which neither of the obvious alternatives handles.
 *
 * The scoring exists so the *order* is right, not just the filter. Ranking
 * rules, highest first:
 *
 *   - a prefix match beats a match in the middle ("set" → "Settings" above
 *     "Reset password")
 *   - a match at a word boundary beats one mid-word
 *   - consecutive characters beat scattered ones
 *   - shorter targets win ties, so "AI" outranks "AI Assistant Settings"
 *
 * Pure and allocation-light: it runs on every keystroke across every
 * registered command, so it stays a single pass with no regex construction.
 */

export interface FuzzyResult {
  matched: boolean
  score: number
  /** Indices of matched characters, for highlighting. */
  indices: number[]
}

const NO_MATCH: FuzzyResult = { matched: false, score: 0, indices: [] }

export function fuzzyMatch(query: string, target: string): FuzzyResult {
  if (!query) return { matched: true, score: 0, indices: [] }

  const q = query.toLowerCase()
  const t = target.toLowerCase()
  if (q.length > t.length) return NO_MATCH

  const indices: number[] = []
  let score = 0
  let ti = 0
  let lastHit = -2

  for (let qi = 0; qi < q.length; qi++) {
    const ch = q[qi]
    let found = -1
    while (ti < t.length) {
      if (t[ti] === ch) { found = ti; break }
      ti++
    }
    if (found === -1) return NO_MATCH

    // Start of string, or the character after a separator, is a word boundary.
    const prev = found > 0 ? t[found - 1] : ''
    const isBoundary = found === 0 || prev === ' ' || prev === '-' || prev === '_' || prev === '/'

    if (found === 0) score += 12          // prefix match
    else if (isBoundary) score += 8       // word start
    else score += 1

    if (found === lastHit + 1) score += 6 // consecutive run

    indices.push(found)
    lastHit = found
    ti++
  }

  // Mild preference for shorter targets — keeps exact-ish hits on top.
  score -= Math.min(t.length / 12, 4)
  return { matched: true, score, indices }
}

/** Convenience: match against several fields, keeping the best result. */
export function fuzzyMatchAny(query: string, targets: (string | undefined)[]): FuzzyResult {
  let best = NO_MATCH
  for (const t of targets) {
    if (!t) continue
    const r = fuzzyMatch(query, t)
    if (r.matched && (!best.matched || r.score > best.score)) best = r
  }
  return best
}
