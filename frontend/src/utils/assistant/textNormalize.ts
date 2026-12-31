// ════════════════════════════════════════════════════════════════════════
//  AVIkeep AI — text normalization
//
//  Turns free-form user text into a small set of canonical tokens so the
//  matcher can recognize "How can I change my language?", "Where do I
//  switch to French?", and "chnage languag" as the same underlying intent.
//  Every step here is a plain deterministic function — no ML, no network —
//  which is what keeps matching explainable and typo tolerance bounded.
// ════════════════════════════════════════════════════════════════════════

// Words that carry no topical meaning on their own. Stripping them means
// question phrasing ("how do I…", "where can I…", "I'd like to…") never
// has to be enumerated per entry — only the meaningful words matter.
export const STOPWORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'i', 'im', 'my', 'me', 'mine', 'myself', 'you', 'your', 'yours', 'we', 'our', 'ours', 'us',
  'do', 'does', 'did', 'doing', 'done',
  'how', 'what', 'when', 'where', 'why', 'who', 'which', 'whose',
  'to', 'for', 'in', 'on', 'of', 'at', 'by', 'up', 'out', 'as', 'into', 'onto',
  'and', 'or', 'but', 'so', 'if', 'then', 'than',
  'can', 'could', 'would', 'should', 'will', 'shall', 'may', 'might', 'must',
  'it', 'its', 'this', 'that', 'these', 'those', 'with', 'from', 'about',
  'please', 'need', 'needed', 'needing', 'want', 'wanted', 'wanting',
  'get', 'getting', 'got', 'help', 'avikeep',
  'know', 'knowing', 'tell', 'wondering', 'wonder', 'trying', 'try',
  'like', 'just', 'really', 'also', 'there', 'here', 'some', 'any', 'all', 'app',
])

// Multi-word variants that only make sense replaced as a unit before
// tokenization — hyphenation and word order vary too much to catch with
// per-token synonyms alone.
const PHRASE_REPLACEMENTS: [RegExp, string][] = [
  [/\btwo[\s-]?factor\b/g, 'mfa'],
  [/\b2\s?fa\b/g, 'mfa'],
  [/\btotp\b/g, 'mfa'],
  [/\bauthenticator\s?app\b/g, 'mfa'],
  [/\blog[\s-]?in\b/g, 'login'],
  [/\bsign[\s-]?in\b/g, 'login'],
  [/\bsign[\s-]?up\b/g, 'register'],
  [/\bprofile\s?(picture|photo|pic)\b/g, 'avatar'],
  [/\bspace\s?lens\b/g, 'spacelens'],
  [/\bzero[\s-]?knowledge\b/g, 'zeroknowledge'],
  [/\bend[\s-]?to[\s-]?end\b/g, 'e2ee'],
]

// Per-token canonicalization for abbreviations, near-synonyms, and verbs
// that mean the same action in this domain ("switch", "update", "edit" all
// mean "change" when talking about a setting).
const SYNONYMS: Record<string, string> = {
  pw: 'password', pwd: 'password', passcode: 'password', passwd: 'password',
  lang: 'language', translate: 'language', translation: 'language',
  switch: 'change', update: 'change', edit: 'change', modify: 'change', set: 'change', configure: 'change',
  quota: 'storage', space: 'storage', limit: 'storage', capacity: 'storage',
  broken: 'bug', glitch: 'bug', crash: 'bug', crashing: 'bug', glitching: 'bug',
  encrypt: 'encryption', encrypted: 'encryption', decrypt: 'encryption', decryption: 'encryption', decrypted: 'encryption',
  staff: 'support', team: 'support', humans: 'support', agent: 'support',
  remove: 'delete', erase: 'delete', trash: 'delete',
  undelete: 'restore', recovering: 'restore', bring: 'restore', back: 'restore',
  notif: 'notification', alert: 'notification', alerts: 'notification', email: 'notification', emails: 'notification',
  vault: 'encryption', locked: 'lock', unlock: 'lock', unlocked: 'lock',
  link: 'share', url: 'share', sharing: 'share', shared: 'share',
  guy: 'avikeep', platform: 'avikeep', service: 'avikeep', site: 'avikeep', website: 'avikeep', product: 'avikeep', company: 'avikeep',
  theme: 'appearance', themes: 'appearance', colour: 'appearance', color: 'appearance', dark: 'appearance', light: 'appearance',
  cursor: 'appearance', animation: 'appearance', animations: 'appearance',
  cost: 'billing', price: 'billing', pricing: 'billing', pay: 'billing', payment: 'billing', subscription: 'billing', plan: 'billing', plans: 'billing',
  duplicate: 'duplicates', dupe: 'duplicates', dupes: 'duplicates',
  stale: 'unused', old: 'unused', unused: 'unused', inactive: 'unused',
  role: 'roles', permission: 'roles', permissions: 'roles', tier: 'roles',
}

// True sibilant "-es" plurals (box+es, watch+es) need the whole suffix
// stripped; everything else ending in "es" is just an "-e" root plus a
// plain "-s" (file+s, share+s), so only the trailing "s" comes off there —
// otherwise "files" wrongly stems to "fil" instead of "file".
const SIBILANT_ES = /(ches|shes|sses|xes|zes)$/

function stem(token: string): string {
  let t = token
  if (t.length > 5 && t.endsWith('ing')) t = t.slice(0, -3)
  else if (t.length > 4 && t.endsWith('ed')) t = t.slice(0, -2)
  if (t.endsWith('ies') && t.length > 4) t = t.slice(0, -3) + 'y'
  else if (SIBILANT_ES.test(t) && t.length > 5) t = t.slice(0, -2)
  else if (t.endsWith('s') && !t.endsWith('ss') && t.length > 3) t = t.slice(0, -1)
  return t
}

export function canonicalizeToken(raw: string): string {
  const stemmed = stem(raw)
  return SYNONYMS[stemmed] ?? SYNONYMS[raw] ?? stemmed
}

export function normalizeText(text: string): string {
  let t = text.toLowerCase().replace(/['’]/g, '')
  for (const [re, repl] of PHRASE_REPLACEMENTS) t = t.replace(re, repl)
  t = t.replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim()
  return t
}

// Meaningful tokens only (stopwords stripped), each canonicalized — this is
// the representation both queries and knowledge-base phrases are compared
// in, so "How do I switch to French?" and "change app language" land on
// overlapping token sets even though barely any words are shared verbatim.
export function tokenizeMeaningful(text: string): string[] {
  return normalizeText(text)
    .split(' ')
    .filter(Boolean)
    .filter(w => !STOPWORDS.has(w))
    .map(canonicalizeToken)
    .filter(Boolean)
}

// Damerau-Levenshtein (optimal string alignment) — a plain Levenshtein
// scores an adjacent-letter swap ("chnage" vs "change") as 2 edits, which
// pushes common transposition typos past any reasonable distance budget.
// Counting a transposition as a single edit keeps that case affordable
// without having to loosen the budget for everything else too.
function editDistance(a: string, b: string): number {
  const al = a.length
  const bl = b.length
  if (al === 0) return bl
  if (bl === 0) return al
  const dp: number[][] = Array.from({ length: al + 1 }, () => new Array(bl + 1).fill(0))
  for (let i = 0; i <= al; i++) dp[i][0] = i
  for (let j = 0; j <= bl; j++) dp[0][j] = j
  for (let i = 1; i <= al; i++) {
    for (let j = 1; j <= bl; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1)
      }
    }
  }
  return dp[al][bl]
}

// Typo tolerance: two tokens are considered the same word if they're close
// enough in edit distance, scaled by length so short words (where one typo
// changes meaning) stay strict and longer words get a little slack. The
// first-letter match requirement is what keeps this from turning into an
// accidental synonym engine — real typos essentially never touch the first
// character, so it costs nothing there and blocks most cross-word collisions.
export function fuzzyTokenEquals(a: string, b: string): boolean {
  if (a === b) return true
  if (a[0] !== b[0]) return false
  const maxLen = Math.max(a.length, b.length)
  if (maxLen <= 4) return false
  if (Math.abs(a.length - b.length) > 2) return false
  const allowed = maxLen <= 7 ? 1 : 2
  return editDistance(a, b) <= allowed
}

export function tokenInSet(token: string, set: ReadonlySet<string> | string[]): boolean {
  const arr = Array.isArray(set) ? set : Array.from(set)
  for (const s of arr) {
    if (s === token || fuzzyTokenEquals(token, s)) return true
  }
  return false
}
