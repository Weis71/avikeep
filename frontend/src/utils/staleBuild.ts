// utils/staleBuild.ts — a tab that outlived an update.
//
// AVIkeep loads each part of the app (the dashboard, a settings section, an
// editor) from its own file the first time it is needed, and every build names
// those files after their content: Dashboard-B9vnx_vm.js. Installing a new
// version replaces them, so the old names stop existing. A tab opened before
// the update still runs the old version; the first time it needs a part it has
// not loaded yet (the dashboard, right after signing up), it asks for a file
// the server no longer has, gets a 404, and the import fails. Nothing is wrong
// with the account or the page: the tab only has to load the new version.
//
// The cure is one reload, which is also what Vite documents for this case. It
// is guarded twice: a second failure within a minute of reloading means the
// file is really missing (a broken install), and reloading again would only
// loop; and an offline browser is never reloaded, because that would swap the
// app for the browser's own "no internet" page.

const RELOADED_AT = 'avikeep-reloaded-for-update'
/** How soon after a reload a second failure is taken as "reloading does not help". */
export const RELOAD_LOOP_WINDOW_MS = 60_000

// What the browsers say when a module file cannot be loaded:
//   Chrome/Edge  "Failed to fetch dynamically imported module: <url>"
//   Firefox      "error loading dynamically imported module: <url>"
//   Safari       "Importing a module script failed."
//   Vite preload "Unable to preload CSS for <url>"
//   wrong type   "... is not a valid JavaScript MIME type" / "Expected a JavaScript module script ..."
const CHUNK_LOAD_FAILURE =
  /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS|is not a valid JavaScript MIME type|Expected a JavaScript(?:-or-Wasm)? module script/i

/** True for the errors a browser raises when a part of the app could not be loaded. */
export function isChunkLoadError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const { name, message } = error as { name?: unknown; message?: unknown }
  if (name === 'ChunkLoadError') return true
  return typeof message === 'string' && CHUNK_LOAD_FAILURE.test(message)
}

function lastReload(): number | null {
  try {
    const at = Number(sessionStorage.getItem(RELOADED_AT) ?? '0')
    return Number.isFinite(at) ? at : 0
  } catch {
    return null // no sessionStorage: nothing would stop a loop
  }
}

/** Whether reloadForUpdate would reload now. Reads state only: safe during render. */
export function canReloadForUpdate(now: number = Date.now()): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false
  const at = lastReload()
  if (at === null) return false
  return at === 0 || now - at >= RELOAD_LOOP_WINDOW_MS || now < at
}

let reloading = false

/**
 * Reloads the page once to load the version the server has now, and says
 * whether a reload is under way. False while offline, without
 * sessionStorage, and when this tab already reloaded for this within the last
 * minute; the caller then shows its own way out.
 */
export function reloadForUpdate(): boolean {
  if (reloading) return true
  if (!canReloadForUpdate()) return false
  try {
    sessionStorage.setItem(RELOADED_AT, String(Date.now()))
  } catch {
    return false
  }
  reloading = true
  window.location.reload()
  return true
}

/**
 * The running build's id, for error reports: the hash in the entry file's name
 * (index-B1F7C6ry.js → B1F7C6ry). Empty in development, where there is none.
 */
export function buildId(): string {
  if (typeof document === 'undefined') return ''
  for (const s of Array.from(document.querySelectorAll<HTMLScriptElement>('script[type="module"][src]'))) {
    const m = /\/assets\/index-([\w-]+)\.js(?:$|\?)/.exec(s.src)
    if (m) return m[1]
  }
  return ''
}
