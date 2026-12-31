import { useRef, useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import Avatar from '../Avatar'
import ProfileDropdown from '../ProfileDropdown'

/** The picture of whoever is signed in, and the menu behind it. */
export default function AccountButton({ size }: { size: 'sm' | 'md' }) {
  const { user } = useAuth()
  const { t } = useLanguage()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  return (
    <div className="relative" ref={ref}>
      <ProfileDropdown isOpen={open} onClose={() => setOpen(false)} containerRef={ref} />
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-label={t('menu.account', { name: user?.full_name ?? '' })}
        aria-expanded={open}
        className="block rounded-full transition-shadow hover:ring-2 hover:ring-[var(--border-strong)]"
      >
        <Avatar name={user?.full_name ?? ''} src={user?.avatar} size={size} />
      </button>
    </div>
  )
}
