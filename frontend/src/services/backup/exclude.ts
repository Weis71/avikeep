// services/backup/exclude.ts — which paths a run leaves out.
//
// Patterns are globs, matched case-insensitively (the file systems people back
// up from mostly are):
//   name        no "/"        matches that name at any depth   ("Thumbs.db", "*.tmp")
//   a/b         contains "/"  matches from the folder's root   ("Projects/build")
//   name/       ends in "/"   matches folders only             ("node_modules/")
//   *  any characters except "/"     **  anything, "/" included     ?  one character

/** System and temporary files nobody wants restored. On by default. */
export const SYSTEM_EXCLUDES = [
  'Thumbs.db', 'ehthumbs.db', 'desktop.ini', '.DS_Store', '._*',
  '~$*', '*.tmp', '*.temp', '*.crdownload', '*.part', '*.partial', '*.download', '.~lock.*#',
  '$RECYCLE.BIN/', 'System Volume Information/', '.Trash-*/', '.Trashes/', '.Spotlight-V100/', '.fseventsd/',
  'node_modules/', '__pycache__/', '.cache/',
]

interface Rule {
  re: RegExp
  dirOnly: boolean
  onName: boolean
}

function globToRegExp(glob: string): RegExp {
  let src = ''
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i]
    if (ch === '*') {
      if (glob[i + 1] === '*') {
        src += '.*'
        i++
        if (glob[i + 1] === '/') i++ // "**/" also matches zero folders
      } else {
        src += '[^/]*'
      }
    } else if (ch === '?') {
      src += '[^/]'
    } else {
      src += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&')
    }
  }
  return new RegExp(`^${src}$`, 'i')
}

function compileRule(pattern: string): Rule | null {
  let p = pattern.trim().replace(/\\/g, '/')
  if (!p || p.startsWith('#')) return null
  const dirOnly = p.endsWith('/')
  if (dirOnly) p = p.replace(/\/+$/, '')
  if (p.startsWith('/')) p = p.replace(/^\/+/, '')
  if (!p) return null
  const onName = !p.includes('/')
  return { re: globToRegExp(p), dirOnly, onName }
}

/** True when `path` ("/"-separated, relative to the backed-up folder) is excluded. */
export type Excluder = (path: string, isDir: boolean) => boolean

export function compileExcludes(patterns: string[]): Excluder {
  const rules = patterns.map(compileRule).filter((r): r is Rule => r !== null)
  if (rules.length === 0) return () => false
  return (path, isDir) => {
    const name = path.slice(path.lastIndexOf('/') + 1)
    for (const r of rules) {
      if (r.dirOnly && !isDir) continue
      if (r.re.test(r.onName ? name : path)) return true
    }
    return false
  }
}

/** Splits a text box's contents into patterns: one per line or comma. */
export function parsePatterns(text: string): string[] {
  return text.split(/[\n,]/).map((s) => s.trim()).filter(Boolean).slice(0, 200)
}
