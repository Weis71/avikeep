import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Check, AlertTriangle, Info, X } from 'lucide-react'
import { IconButton, cn } from '../components/ui'
import { useLanguage } from './LanguageContext'

/**
 * The one toast surface for the whole app.
 *
 * WHY IT IS A CONTEXT
 * ───────────────────
 * The only toast used to be a local component inside `Dashboard.tsx`, which meant
 * anything rendered *within* the dashboard — the Workspace hub, the Vault — had
 * no way to reach it and would have had to grow its own. Two toast styles in one
 * product is the kind of seam users read as unfinished, so there is exactly one
 * here and everything consumes it.
 *
 * WHY IT IS A STACK, NOT A SLOT
 * ─────────────────────────────
 * The old one held a single toast and each new call replaced the last, so two
 * events arriving together meant the first was never read. Realtime sharing
 * events genuinely do arrive in bursts (a grant and the owner's access-changed
 * nudge are one action), so a slot loses information.
 *
 * ANTI-SPAM
 * ─────────
 * Three rules, because "useful notifications" and "quiet" are the same problem:
 *   1. Identical text inside DEDUPE_MS is dropped — the same event delivered to
 *      two sockets, or a re-render, cannot double a toast.
 *   2. At most MAX_VISIBLE on screen; the oldest is retired early rather than
 *      letting a burst build a wall.
 *   3. Callers are expected to skip events they caused themselves. That check
 *      needs the actor id, so it belongs at the call site, not here.
 */

export type ToastTone = 'success' | 'error' | 'info'

interface Toast {
  id: number
  message: string
  tone: ToastTone
}

const MAX_VISIBLE = 3
const DEDUPE_MS = 4000
/** Errors linger: they usually describe something the user has to act on. */
const DISMISS_MS: Record<ToastTone, number> = { success: 4000, info: 5000, error: 7000 }

interface ToastValue {
  /**
   * `type` is named and ordered to match the call signature the dashboard's
   * local `showToast` already had, so its existing call sites needed no edits.
   */
  showToast: (message: string, type?: ToastTone) => void
}

const ToastContext = createContext<ToastValue | null>(null)

export function useToast(): ToastValue {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>')
  return ctx
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const nextId = useRef(1)
  /** message → last shown at. Cheap dedupe without holding dead toasts around. */
  const lastShown = useRef(new Map<string, number>())
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>())

  const dismiss = useCallback((id: number) => {
    setToasts((cur) => cur.filter((t) => t.id !== id))
    const timer = timers.current.get(id)
    if (timer) { clearTimeout(timer); timers.current.delete(id) }
  }, [])

  const showToast = useCallback((message: string, type: ToastTone = 'success') => {
    const text = message.trim()
    if (!text) return

    const now = Date.now()
    const prev = lastShown.current.get(text)
    if (prev !== undefined && now - prev < DEDUPE_MS) return
    lastShown.current.set(text, now)

    // Keep the dedupe map from growing without bound over a long session.
    if (lastShown.current.size > 50) {
      for (const [k, at] of lastShown.current) {
        if (now - at > DEDUPE_MS) lastShown.current.delete(k)
      }
    }

    const id = nextId.current++
    setToasts((cur) => [...cur, { id, message: text, tone: type }].slice(-MAX_VISIBLE))
    timers.current.set(id, setTimeout(() => dismiss(id), DISMISS_MS[type]))
  }, [dismiss])

  const value = useMemo(() => ({ showToast }), [showToast])

  return (
    <ToastContext.Provider value={value}>
      {children}
      <ToastHost toasts={toasts} onDismiss={dismiss} />
    </ToastContext.Provider>
  )
}

const TONE: Record<ToastTone, { cls: string; icon: typeof Check; iconCls: string }> = {
  // Design tokens, not raw palette values. The previous toast hard-coded
  // emerald-900/red-900, which only reads correctly on a dark background — in
  // light mode it was a dark slab with low-contrast text.
  success: { cls: 'border-success-border bg-success-soft', icon: Check, iconCls: 'text-success' },
  error: { cls: 'border-danger/40 bg-danger-soft', icon: AlertTriangle, iconCls: 'text-danger' },
  info: { cls: 'border-info-border bg-info-soft', icon: Info, iconCls: 'text-info' },
}

function ToastHost({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: number) => void }) {
  const { t } = useLanguage()
  if (!toasts.length) return null

  return (
    // z-250 sits ABOVE Dialog (200) in the app's ladder, below Tooltip (300):
    // a toast saying your access was just revoked has to be readable even while
    // a dialog is open. `pointer-events-none` on the column so the gaps between
    // toasts never swallow clicks meant for the page.
    <div
      className="fixed top-4 right-4 z-[250] flex flex-col gap-2 w-[min(92vw,24rem)] pointer-events-none"
      role="region"
      aria-live="polite"
      aria-label={t('toast.regionLabel')}
    >
      <AnimatePresence initial={false}>
        {toasts.map((toast) => {
          const tone = TONE[toast.tone]
          const Icon = tone.icon
          return (
            <motion.div
              key={toast.id}
              layout
              initial={{ opacity: 0, y: -12, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, x: 16, scale: 0.97 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className={cn(
                'pointer-events-auto flex items-start gap-2.5 px-3.5 py-3 rounded-xl border shadow-lg',
                'text-sm text-content',
                tone.cls,
              )}
            >
              <Icon className={cn('mt-0.5 w-4 h-4 shrink-0', tone.iconCls)} aria-hidden="true" />
              <p className="flex-1 min-w-0">{toast.message}</p>
              <IconButton
                size="sm"
                variant="ghost"
                label={t('common.close')}
                onClick={() => onDismiss(toast.id)}
                className="-mr-1 -mt-1 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </IconButton>
            </motion.div>
          )
        })}
      </AnimatePresence>
    </div>
  )
}
