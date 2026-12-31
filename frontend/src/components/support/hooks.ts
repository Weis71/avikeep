import { useCallback, useEffect, useRef, useState } from 'react'
import { systemApi, type Announcement, type ServiceStatusReport } from '../../api'

/**
 * Live service status. Refreshes on an interval only while the tab is visible:
 * the server caches the checks for 15 seconds anyway, and a background tab
 * polling a status page helps nobody.
 *
 * The last answer is kept for a minute, so moving between pages (Settings →
 * Help, the home page, the status page) shows it at once and then refreshes,
 * instead of flashing a placeholder on every page. It is the same for everyone
 * (no personal data), so keeping it across a sign-out is harmless.
 */
const STATUS_FRESH_MS = 60_000
let lastStatus: { report: ServiceStatusReport; at: number } | null = null

export function useServiceStatus(pollMs = 60_000) {
  const [report, setReport] = useState<ServiceStatusReport | null>(() =>
    lastStatus && Date.now() - lastStatus.at < STATUS_FRESH_MS ? lastStatus.report : null)
  const [error, setError] = useState(false)
  const [loading, setLoading] = useState(() => report === null)
  const alive = useRef(true)

  const refresh = useCallback(async () => {
    try {
      const res = await systemApi.health()
      lastStatus = { report: res.data, at: Date.now() }
      if (!alive.current) return
      setReport(res.data)
      setError(false)
    } catch {
      if (alive.current) setError(true)
    } finally {
      if (alive.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    alive.current = true
    refresh()
    const tick = () => { if (document.visibilityState === 'visible') refresh() }
    const id = window.setInterval(tick, pollMs)
    document.addEventListener('visibilitychange', tick)
    return () => {
      alive.current = false
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [refresh, pollMs])

  return { report, error, loading, refresh }
}

export function useAnnouncements() {
  const [items, setItems] = useState<Announcement[]>([])
  useEffect(() => {
    let alive = true
    systemApi.announcements().then(({ data }) => { if (alive) setItems(data.announcements) }).catch(() => {})
    return () => { alive = false }
  }, [])
  return items
}

// The in-app page someone opened Help from (the menu link passes it), so the
// technical details can say where the problem happened. Memory only, and only
// ever copied by the person's own click. A visit that names no page clears it,
// so an older visit's page never shows up in it.
let origin: string | undefined
export function rememberHelpOrigin(path: unknown) {
  origin = typeof path === 'string' && path.startsWith('/') && !path.startsWith('/support') ? path : undefined
}
export function helpOrigin(): string | undefined {
  return origin
}
