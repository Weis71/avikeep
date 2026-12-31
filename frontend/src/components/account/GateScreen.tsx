import { useRef, type ReactNode } from 'react'
import { LogOut } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import BrandMark from '../BrandMark'
import { Button } from '../ui'

/**
 * GateScreen — the page that stands between signing in and the app while
 * something is still to be done. The server refuses everything else meanwhile
 * (backend/internal/middleware/access.go), so there is nothing to get around.
 *
 * It always says who is signed in and offers a way out: somebody who ended up
 * here in the wrong account must not be stuck.
 */
export default function GateScreen({ icon: Icon, title, description, children, testId }: {
  icon: LucideIcon
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  testId?: string
}) {
  const { user, logout } = useAuth()
  const { t } = useLanguage()
  return (
    <div className="fixed inset-0 z-[9999] overflow-y-auto" style={{ background: 'var(--bg-base)' }} data-testid={testId}>
      <div className="flex min-h-full flex-col items-center justify-center px-4 py-8">
        <BrandMark size={36} interactive={false} />
        <main className="mt-6 w-full max-w-md rounded-2xl border border-line bg-surface p-6 [box-shadow:var(--surface-highlight),var(--shadow-lg)] sm:p-8">
          <span
            className="mb-4 grid h-10 w-10 place-items-center rounded-xl"
            style={{ background: 'color-mix(in srgb, var(--color-accent) 14%, transparent)', color: 'var(--color-accent-text, var(--color-accent))' }}
          >
            <Icon className="h-5 w-5" aria-hidden />
          </span>
          <h1 className="text-xl font-semibold tracking-tight text-content">{title}</h1>
          {description && <p className="mt-2 text-sm leading-relaxed text-content-secondary">{description}</p>}
          <div className="mt-6">{children}</div>
        </main>
        {user && (
          <div className="mt-5 flex max-w-md flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-content-tertiary">
            <span className="break-all">{t('account.gate.signedInAs', { email: user.email })}</span>
            <Button variant="ghost" size="sm" onClick={() => void logout()} leadingIcon={<LogOut className="h-3.5 w-3.5" />}>
              {t('menu.signOut')}
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * Stands a page in front of an app that is already open, without closing it.
 *
 * A dropped VPN, a short maintenance or a new rule about two-factor must not
 * cost anybody the text they had not saved yet. It stays where it was, out of
 * sight and out of reach, until the page is gone again. An app that was not
 * open yet is not mounted at all.
 */
export function InFront({ page, children }: { page: ReactNode; children: ReactNode }) {
  const opened = useRef(false)
  if (!page) opened.current = true
  return (
    <>
      {opened.current && <div className="contents" style={page ? { visibility: 'hidden' } : undefined}>{children}</div>}
      {page}
    </>
  )
}
