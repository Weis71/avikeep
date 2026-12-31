import { useCallback, useEffect, useRef, useState } from 'react'
import { Clock } from 'lucide-react'
import { authApi } from '../../api'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { inUse, onInputInFrame } from '../../utils/inUse'
import { Button } from '../ui'

/**
 * IdleGuard — the browser's half of the idle limit.
 *
 * The server ends a session after a time without activity, and counts the
 * requests somebody caused (backend/internal/middleware/access.go). A page that
 * is only being read causes none, so while there is input this sends one now
 * and then. The other way round, nobody may be in front of the screen any more:
 * after the limit without input in any tab of this browser it signs out by
 * itself, and says so a minute before. Uploads that are under way count as use:
 * somebody started them and waits (utils/inUse.ts).
 */

/** When there was input last, in any tab of this browser. */
const LAST_INPUT_KEY = 'avikeep-last-input'
const WARN_MS = 60_000
const INPUT_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'] as const

function sharedInput(): number {
  try { return Number(localStorage.getItem(LAST_INPUT_KEY)) || 0 } catch { return 0 }
}

export default function IdleGuard() {
  const { me, logout } = useAuth()
  const { t } = useLanguage()
  const limitMs = (me?.idle_seconds ?? 0) * 1000
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null)

  const signOut = useRef(logout)
  signOut.current = logout
  const input = useRef({ last: Date.now(), shared: 0 })

  const mark = useCallback(() => {
    const now = Date.now()
    input.current.last = now
    if (now - input.current.shared < 5_000) return
    input.current.shared = now
    try { localStorage.setItem(LAST_INPUT_KEY, String(now)) } catch { /* then every tab counts for itself */ }
  }, [])
  // Refused or unanswered, it changes nothing here: the next request says why.
  const stillHere = useCallback(() => { authApi.stillHere().catch(() => {}) }, [])

  useEffect(() => {
    if (!limitMs) return
    mark()
    const how: AddEventListenerOptions = { capture: true, passive: true }
    INPUT_EVENTS.forEach((e) => window.addEventListener(e, mark, how))
    const stopFrames = onInputInFrame(mark)

    const beatEvery = Math.min(Math.max(limitMs / 3, 60_000), 300_000)
    let lastBeat = Date.now()
    const timer = window.setInterval(() => {
      const now = Date.now()
      if (inUse()) mark()
      const last = Math.max(input.current.last, sharedInput())
      const left = limitMs - (now - last)
      if (left <= 0) {
        window.clearInterval(timer)
        void signOut.current('idle')
        return
      }
      setSecondsLeft(left <= WARN_MS ? Math.ceil(left / 1000) : null)
      if (now - last < 60_000 && now - lastBeat >= beatEvery) {
        lastBeat = now
        stillHere()
      }
    }, 1000)
    return () => {
      INPUT_EVENTS.forEach((e) => window.removeEventListener(e, mark, how))
      stopFrames()
      window.clearInterval(timer)
      setSecondsLeft(null)
    }
  }, [limitMs, mark, stillHere])

  if (secondsLeft === null) return null
  return (
    <div role="alertdialog" aria-live="assertive" aria-label={t('idle.title')} className="fixed inset-x-0 bottom-6 z-[10000] flex justify-center px-4">
      <div className="flex w-full max-w-md items-start gap-3 rounded-xl border border-warning-border bg-surface p-4 [box-shadow:var(--surface-highlight),var(--shadow-lg)]">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-warning-soft text-warning">
          <Clock className="h-4 w-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-content">{t('idle.title')}</p>
          <p className="mt-0.5 text-xs leading-relaxed text-content-secondary">{t('idle.body', { seconds: secondsLeft })}</p>
        </div>
        <Button size="sm" variant="primary" onClick={() => { mark(); stillHere() }}>{t('idle.stay')}</Button>
      </div>
    </div>
  )
}
