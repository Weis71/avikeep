import { useEffect, useRef, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { AlertCircle, CheckCircle2, X } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import { FOCUS_RING } from './authStyles'

const TONES = {
  danger: { icon: AlertCircle, box: 'border-danger-border bg-danger-soft text-danger', role: 'alert' },
  success: { icon: CheckCircle2, box: 'border-success-border bg-success-soft text-success', role: 'status' },
} as const

/**
 * A message on a sign-in form. It opens and closes with its height, so the form
 * moves instead of jumping.
 * @param onShown called once it is open, and when it says something new
 */
export default function AuthNotice({ tone, children, onClose, onShown }: {
  tone: keyof typeof TONES
  children: ReactNode
  onClose?: () => void
  onShown?: () => void
}) {
  const { t } = useLanguage()
  const { icon: Icon, box, role } = TONES[tone]
  const element = useRef<HTMLDivElement>(null)
  const shown = useRef(onShown)
  shown.current = onShown
  useEffect(() => {
    if (children && (element.current?.offsetHeight ?? 0) > 0) shown.current?.()
  }, [children])

  return (
    <AnimatePresence mode="wait">
      {children && (
        <motion.div
          ref={element}
          initial={{ opacity: 0, height: 0, marginBottom: 0 }}
          animate={{ opacity: 1, height: 'auto', marginBottom: 20 }}
          exit={{ opacity: 0, height: 0, marginBottom: 0 }}
          onAnimationComplete={(to) => { if ((to as { opacity?: number }).opacity === 1) shown.current?.() }}
          className="overflow-hidden"
        >
          <div role={role} className={`flex items-start gap-2.5 rounded-xl border p-3.5 text-sm ${box}`}>
            <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1 break-words">{children}</span>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className={`shrink-0 rounded opacity-70 transition-opacity hover:opacity-100 ${FOCUS_RING}`}
                aria-label={t('common.close')}
              >
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
