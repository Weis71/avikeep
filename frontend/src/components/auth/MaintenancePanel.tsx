import { Wrench } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import { FOCUS_RING, INK, INK_DIM, INK_FAINT } from './authStyles'

/** In place of the sign-in form while the server is closed for maintenance.
 *  Whoever runs the server can still get in, to open it again. */
export default function MaintenancePanel({ company, note, onStaffSignIn }: { company: string; note: string; onStaffSignIn: () => void }) {
  const { t } = useLanguage()
  return (
    <div className="py-6 text-center" data-testid="maintenance">
      <div
        className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border"
        style={{ background: 'var(--color-warning-soft)', borderColor: 'var(--color-warning-border)' }}
      >
        <Wrench className="h-7 w-7" style={{ color: 'var(--color-warning)' }} aria-hidden />
      </div>
      <h1 className="mb-2 text-2xl font-semibold" style={{ color: INK }}>{t('gate.maintenance.title')}</h1>
      <p className="mx-auto mb-6 max-w-xs text-sm leading-relaxed" style={{ color: INK_DIM }}>
        {t('gate.maintenance.body', { company: company || t('gate.thisServer') })}
      </p>
      {note && (
        <div className="mb-6 rounded-xl border border-line bg-surface-elevated p-4 text-left text-sm leading-relaxed">
          <p className="text-xs font-medium" style={{ color: INK_FAINT }}>{t('gate.maintenance.from')}</p>
          <p className="mt-1 whitespace-pre-line break-words" style={{ color: INK }}>{note}</p>
        </div>
      )}
      <button
        type="button"
        onClick={onStaffSignIn}
        className={`rounded text-xs underline underline-offset-2 transition-colors ${FOCUS_RING}`}
        style={{ color: INK_FAINT }}
      >
        {t('login.staffSignIn')}
      </button>
    </div>
  )
}
