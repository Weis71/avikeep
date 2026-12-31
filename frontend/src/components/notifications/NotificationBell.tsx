import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell, CheckCheck, Files, Link2, Server, UserRound, type LucideIcon } from 'lucide-react'
import { notificationsApi, type Notice } from '../../api'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { useNotificationEvents } from '../../context/RealtimeContext'
import { noticeView, type NoticeTone, type NoticeView } from '../../utils/notices'
import { VaultIcon, type AnyIcon } from '../icons/AppIcons'
import { Button, EmptyState, SkeletonText, cn } from '../ui'

const DOT: Record<NoticeTone, string> = {
  neutral: 'bg-[color:var(--text-tertiary)]',
  info: 'bg-info',
  warning: 'bg-warning',
  danger: 'bg-danger',
}
const ICON: Record<NoticeView['about'], LucideIcon | AnyIcon> = { account: UserRound, files: Files, link: Link2, vault: VaultIcon, server: Server }

/**
 * The messages somebody got. Nothing polls: the count is read once, again when
 * the tab comes back to the front, and on every nudge of the live connection.
 * A nudge says nothing but "there is something": the list always comes from
 * the server.
 */
export default function NotificationBell({ compact, id }: {
  /** Phones. */
  compact?: boolean
  id: string
}) {
  const { t } = useLanguage()
  const fmt = useFormat()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [unread, setUnread] = useState(0)
  const [items, setItems] = useState<Notice[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [marking, setMarking] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const isOpen = useRef(open)
  isOpen.current = open

  const loadCount = useCallback(() => {
    // A failure keeps the last number; the next nudge tries again.
    notificationsApi.unread().then(({ data }) => setUnread(data.unread)).catch(() => {})
  }, [])
  const loadList = useCallback(() => {
    notificationsApi.list()
      .then(({ data }) => { setItems(data.notifications); setUnread(data.unread); setFailed(false) })
      .catch(() => setFailed(true))
  }, [])

  useEffect(loadCount, [loadCount])
  useEffect(() => {
    const onVisible = () => { if (!document.hidden) loadCount() }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [loadCount])
  useNotificationEvents(() => (isOpen.current ? loadList() : loadCount()))
  useEffect(() => { if (open) loadList() }, [open, loadList])

  useEffect(() => {
    if (!open) return
    // The button is inside `root`: a click on it is not one outside.
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const markRead = (ids?: string[]) => {
    const now = new Date().toISOString()
    return notificationsApi.markRead(ids).then(() => {
      setItems((was) => was?.map((n) => (n.read_at || (ids && !ids.includes(n.id)) ? n : { ...n, read_at: now })) ?? was)
      loadCount()
    }).catch(() => {})
  }
  const openNotice = (n: Notice, to?: string) => {
    if (!n.read_at) void markRead([n.id])
    if (to) { setOpen(false); navigate(to) }
  }

  const label = unread > 0 ? t('notice.titleCount', { count: unread }) : t('notice.title')
  return (
    <div className="relative" ref={root}>
      <button
        type="button" id={id} onClick={() => setOpen(!open)} aria-label={label} aria-expanded={open} aria-haspopup="dialog" title={label}
        className={cn('relative grid h-9 w-9 place-items-center rounded-[10px] text-content-secondary transition-colors duration-fast ease-out hover:bg-surface-hover hover:text-content', open && 'bg-surface-hover text-content')}
      >
        <Bell className={compact ? 'h-[18px] w-[18px]' : 'h-[17px] w-[17px]'} aria-hidden />
        {unread > 0 && (
          <span aria-hidden className="absolute -right-0.5 -top-0.5 grid h-4 min-w-[1rem] place-items-center rounded-full bg-danger px-1 text-2xs font-semibold leading-none text-white ring-2 ring-[var(--bg-base)]">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog" aria-label={t('notice.title')}
          className="absolute right-0 top-full z-50 mt-2 flex max-h-[min(32rem,calc(100vh-4.5rem))] w-[min(23rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-2xl border border-line bg-surface [box-shadow:var(--surface-highlight),var(--shadow-lg)]"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[var(--hairline)] py-2 pl-4 pr-2">
            <p className="text-sm font-semibold text-content">{t('notice.title')}</p>
            <Button
              size="sm" variant="ghost" disabled={unread === 0} loading={marking} leadingIcon={<CheckCheck className="h-3.5 w-3.5" />}
              onClick={() => { setMarking(true); void markRead().finally(() => setMarking(false)) }}
            >
              {t('notice.markAll')}
            </Button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
            {!items && !failed && <div className="p-3"><SkeletonText /></div>}
            {!items && failed && <p className="px-3 py-8 text-center text-xs text-danger" role="alert">{t('notice.failed')}</p>}
            {items?.length === 0 && <EmptyState size="sm" icon={<Bell className="h-5 w-5" />} title={t('notice.emptyTitle')} description={t('notice.emptyBody')} />}
            {items?.map((n) => {
              const view = noticeView(n, t, fmt.dateTime)
              const Icon = ICON[view.about]
              return (
                <button
                  key={n.id} type="button" data-notice={n.kind} onClick={() => openNotice(n, view.to)}
                  className={cn('flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-surface-hover', !n.read_at && 'bg-surface-elevated')}
                >
                  <span className="relative mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-surface-elevated text-content-secondary ring-1 ring-[var(--hairline)]">
                    <Icon className="h-4 w-4" aria-hidden />
                    <span className={cn('absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-[var(--bg-surface)]', DOT[view.tone])} aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={cn('block break-words text-sm leading-snug', n.read_at ? 'text-content-secondary' : 'font-medium text-content')}>{view.title}</span>
                    {view.detail && <span className="mt-0.5 block break-words text-xs text-content-tertiary">{view.detail}</span>}
                    <span className="mt-1 block text-2xs text-content-tertiary">{fmt.relative(n.created_at)}</span>
                  </span>
                  {!n.read_at && <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-[color:var(--color-accent)]" role="img" aria-label={t('notice.unread')} />}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
