import { useState } from 'react'
import { Megaphone, Plus, Undo2 } from 'lucide-react'
import { companyApi, type Announcement } from '../../api'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { useToast } from '../../context/ToastContext'
import { useAnswer } from '../../hooks/useAnswer'
import { Badge, Button, Card, EmptyState, Input, Textarea } from '../ui'
import { dayBounds } from './dates'
import { AdminPage, Doing, Missing, useWindow } from './kit'

/** Messages to everybody, shown in Help and on the status page. */
export default function Announcements() {
  const { t } = useLanguage()
  const fmt = useFormat()
  const { showToast } = useToast()
  const { data, error, busy, reload } = useAnswer('announcements', companyApi.announcements)
  const writing = useWindow<true>()
  const ending = useWindow<Announcement>()
  return (
    <AdminPage
      title={t('admin.announcements')} description={t('admin.announcements.about')} testId="admin-announcements-page"
      actions={<Button id="announce" variant="primary" leadingIcon={<Plus className="h-4 w-4" />} onClick={() => writing.show(true)}>{t('admin.announce')}</Button>}
    >
      {!data ? <Missing error={error} onRetry={reload} busy={busy} />
        : data.announcements.length === 0 ? <EmptyState icon={<Megaphone className="h-6 w-6" />} title={t('admin.announcements.none')} description={t('admin.announcements.noneHint')} />
          : (
            <ul className="space-y-3">
              {data.announcements.map((a) => (
                <li key={a.id} data-announcement={a.title} data-active={a.active}>
                  <Card padding="md">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <h2 className="flex flex-wrap items-center gap-2 text-sm font-semibold text-content">
                          <span className="break-words">{a.title}</span>
                          <Badge tone={a.active ? 'success' : 'neutral'}>{t(a.active ? 'admin.announcement.shown' : 'admin.announcement.over')}</Badge>
                        </h2>
                        <p className="mt-1 text-xs text-content-tertiary">{fmt.dateTime(a.created_at)}{a.expires_at && ` · ${t('admin.announcement.until', { when: fmt.dateTime(a.expires_at) })}`}</p>
                      </div>
                      {a.active && <Button size="sm" leadingIcon={<Undo2 className="h-3.5 w-3.5" />} onClick={() => ending.show(a)}>{t('admin.announcement.withdraw')}</Button>}
                    </div>
                    <p className="mt-3 max-w-[80ch] whitespace-pre-wrap break-words text-sm leading-relaxed text-content-secondary">{a.body}</p>
                  </Card>
                </li>
              ))}
            </ul>
          )}
      {writing.about && <Write key={writing.key} open={writing.open} onClose={writing.hide} reload={reload} />}
      {ending.about && (
        <Doing
          key={ending.key} open={ending.open} onClose={ending.hide} title={t('admin.announcement.withdrawTitle', { name: ending.about.title })} description={t('admin.announcement.withdrawText')} confirm={t('admin.announcement.withdraw')}
          run={async () => { await companyApi.withdrawAnnouncement(ending.about!.id); showToast(t('admin.announcement.withdrawn')); void reload() }}
        />
      )}
    </AdminPage>
  )
}

function Write({ open, onClose, reload }: { open: boolean; onClose: () => void; reload: () => Promise<void> }) {
  const { t } = useLanguage()
  const { showToast } = useToast()
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [until, setUntil] = useState('')
  const end = until ? dayBounds('', until).to ?? null : null
  const past = !!end && new Date(end) <= new Date()
  const publish = async () => {
    await companyApi.announce({ title: title.trim(), body: body.trim(), expires_at: end })
    showToast(t('admin.announcement.published'))
    void reload()
  }
  return (
    <Doing open={open} onClose={onClose} title={t('admin.announce')} confirm={t('admin.announcement.publish')} ready={!!title.trim() && !!body.trim() && !past} run={publish}>
      <Input id="announcement-title" label={t('admin.announcement.title')} value={title} maxLength={200} autoFocus autoComplete="off" onChange={(e) => setTitle(e.target.value)} />
      <Textarea id="announcement-body" label={t('admin.announcement.text')} rows={6} value={body} maxLength={5000} onChange={(e) => setBody(e.target.value)} />
      <Input id="announcement-until" type="date" label={t('admin.announcement.last')} hint={t('admin.announcement.lastHint')} value={until} error={past ? t('share.form.dayPast') : undefined} onChange={(e) => setUntil(e.target.value)} containerClassName="max-w-[14rem]" />
    </Doing>
  )
}
