// ─── Technical details for whoever helps ────────────────────────────────────────
// What "Copy technical details" copies (components/support/AskAdministrator):
// only on a click, and readable in full before that. Nothing is sent anywhere.
// Nothing here identifies the person, and nothing is secret: no URL query
// strings or fragments (an invitation or share link carries a key there), no
// storage contents, no cookies.
//
// English on purpose: an administrator may paste these lines into a bug report.

export interface DiagnosticLine {
  label: string
  value: string
}

/** What the collector reads. Injected so the tests don't need a browser. */
export interface DiagnosticEnv {
  userAgent: string
  brands?: { brand: string; version: string }[]
  platform?: string
  language?: string
  appLanguage: string
  timeZone?: string
  screen?: { width: number; height: number }
  viewport?: { width: number; height: number }
  pixelRatio?: number
  online?: boolean
  pathname?: string
  build?: string
  passkeys?: boolean
  folderAccess?: boolean
  vaultUnlocked?: boolean
  now: Date
}

export function collectDiagnostics(env: DiagnosticEnv): DiagnosticLine[] {
  const lines: DiagnosticLine[] = []
  const add = (label: string, value: string | undefined) => {
    if (value && value.trim()) lines.push({ label, value: value.trim() })
  }
  add('App version', env.build || 'development build')
  add('Browser', describeBrowser(env.userAgent, env.brands))
  add('Operating system', describeOS(env.userAgent, env.platform))
  add('Language', [env.appLanguage, env.language && env.language !== env.appLanguage ? `browser ${env.language}` : ''].filter(Boolean).join(', '))
  add('Time zone', env.timeZone)
  if (env.screen) add('Screen', `${env.screen.width}×${env.screen.height}${env.pixelRatio && env.pixelRatio !== 1 ? ` @${round(env.pixelRatio)}x` : ''}`)
  if (env.viewport) add('Window', `${env.viewport.width}×${env.viewport.height}`)
  if (env.online !== undefined) add('Connection', env.online ? 'online' : 'offline')
  add('Came from', safePath(env.pathname))
  if (env.passkeys !== undefined) add('Passkeys', env.passkeys ? 'supported' : 'not supported')
  if (env.folderAccess !== undefined) add('Scheduled backups', env.folderAccess ? 'supported' : 'not supported in this browser')
  if (env.vaultUnlocked !== undefined) add('Encryption key', env.vaultUnlocked ? 'unlocked on this device' : 'locked on this device')
  add('Reported at', env.now.toISOString())
  return lines
}

/** The block that is copied, in the order the preview shows. */
export function formatDiagnostics(lines: DiagnosticLine[]): string {
  if (lines.length === 0) return ''
  return ['— Technical details —', ...lines.map((l) => `${l.label}: ${l.value}`)].join('\n')
}

function round(n: number): string {
  return String(Math.round(n * 100) / 100)
}

/** Only the path: query strings and fragments can carry tokens and keys. */
export function safePath(pathname: string | undefined): string {
  if (!pathname) return ''
  const path = pathname.split(/[?#]/)[0]
  // Ids in paths (/files/<id>, /i/<id>) are dropped too: they say nothing
  // useful that the person can't say better.
  return path
    .split('/')
    .map((seg) => (/^[A-Za-z0-9_-]{16,}$/.test(seg) ? ':id' : seg))
    .join('/')
    .slice(0, 120)
}

export function describeBrowser(ua: string, brands?: { brand: string; version: string }[]): string {
  // Client hints first: they are exact where they exist (Chromium browsers).
  if (brands && brands.length) {
    const real = brands.find((b) => !/not.?a.?brand|chromium/i.test(b.brand)) ?? brands.find((b) => /chromium/i.test(b.brand))
    if (real) return `${real.brand} ${real.version}`
  }
  const rules: [RegExp, string][] = [
    [/Edg(?:A|iOS)?\/(\d+)/, 'Edge'],
    [/OPR\/(\d+)/, 'Opera'],
    [/SamsungBrowser\/(\d+)/, 'Samsung Internet'],
    [/Firefox\/(\d+)/, 'Firefox'],
    [/FxiOS\/(\d+)/, 'Firefox'],
    [/CriOS\/(\d+)/, 'Chrome'],
    [/Chrome\/(\d+)/, 'Chrome'],
    [/Version\/(\d+(?:\.\d+)?).*Safari/, 'Safari'],
  ]
  for (const [re, name] of rules) {
    const m = re.exec(ua)
    if (m) return `${name} ${m[1]}`
  }
  return 'Unknown browser'
}

export function describeOS(ua: string, platform?: string): string {
  if (/Windows NT 10/.test(ua)) return 'Windows 10 or 11'
  if (/Windows NT/.test(ua)) return 'Windows'
  if (/iPhone|iPad|iPod/.test(ua)) {
    const m = /OS (\d+)[._](\d+)/.exec(ua)
    return m ? `iOS ${m[1]}.${m[2]}` : 'iOS'
  }
  if (/Android/.test(ua)) {
    const m = /Android (\d+(?:\.\d+)?)/.exec(ua)
    return m ? `Android ${m[1]}` : 'Android'
  }
  if (/Mac OS X/.test(ua)) return 'macOS'
  if (/CrOS/.test(ua)) return 'ChromeOS'
  if (/Linux/.test(ua)) return 'Linux'
  return platform || 'Unknown'
}

/**
 * Reads the live browser. `fromPath` is the page the person was on before
 * opening the Help Center, when the link that brought them here said so; the
 * help page itself is no clue.
 */
export function browserDiagnosticEnv(appLanguage: string, vaultUnlocked: boolean, build: string, fromPath?: string): DiagnosticEnv {
  const nav = navigator as Navigator & { userAgentData?: { brands?: { brand: string; version: string }[]; platform?: string } }
  let timeZone: string | undefined
  try { timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone } catch { timeZone = undefined }
  return {
    userAgent: nav.userAgent,
    brands: nav.userAgentData?.brands,
    platform: nav.userAgentData?.platform,
    language: nav.language,
    appLanguage,
    timeZone,
    screen: { width: window.screen.width, height: window.screen.height },
    viewport: { width: window.innerWidth, height: window.innerHeight },
    pixelRatio: window.devicePixelRatio,
    online: nav.onLine,
    pathname: fromPath,
    build,
    passkeys: typeof window.PublicKeyCredential === 'function',
    folderAccess: 'showDirectoryPicker' in window,
    vaultUnlocked,
    now: new Date(),
  }
}
