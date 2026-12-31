import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ShieldAlert } from 'lucide-react'
import { spacesApi, type Space, type Visit } from '../../api'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { useToast } from '../../context/ToastContext'
import { filesChanged } from '../../services/fileChanges'
import { fileErrorText } from '../../utils/fileError'
import { PLACES } from '../../utils/places'
import { Button } from '../ui'
import { spaceName } from './names'

/** Stands above files an administrator opened: whose they are, why they are
 *  open and until when. Everything done meanwhile is recorded. */
export default function VisitBanner({ space }: { space: Space }) {
  const { t } = useLanguage()
  const fmt = useFormat()
  const { showToast } = useToast()
  const navigate = useNavigate()
  const [visit, setVisit] = useState<Visit | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let gone = false
    spacesApi.visits(space.id).then(({ data }) => { if (!gone) setVisit(data.visits.find((v) => v.id === space.visit) ?? null) }).catch(() => {})
    return () => { gone = true }
  }, [space.id, space.visit])

  // It ends by itself: then the lists ask again and say so.
  useEffect(() => {
    if (!visit) return
    const timer = setTimeout(filesChanged, Math.max(0, new Date(visit.expires_at).getTime() - Date.now()) + 1000)
    return () => clearTimeout(timer)
  }, [visit])

  const end = async () => {
    setBusy(true)
    try {
      await spacesApi.endVisit(space.visit!)
      showToast(t('files.visitEnded'))
      navigate(PLACES.administration)
      filesChanged()
    } catch (err) {
      showToast(fileErrorText(err, t), 'error')
      setBusy(false)
    }
  }

  return (
    <div role="note" data-testid="visit-banner" className="mx-5 mt-4 flex flex-wrap items-start gap-3 rounded-xl border border-warning-border bg-warning-soft px-4 py-3 sm:mx-8">
      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
      <div className="min-w-[14rem] flex-1 text-sm text-content">
        <p className="font-medium">{t('files.visitTitle', { name: spaceName(space, t) })}</p>
        <p className="pt-0.5 text-content-secondary">
          {t(space.kind === 'personal' ? 'files.visitTold' : 'files.visitRecorded')}
          {visit && ` ${t('files.visitUntil', { time: fmt.time(visit.expires_at), reason: visit.reason })}`}
        </p>
      </div>
      <Button size="sm" onClick={end} loading={busy}>{t('files.visitEnd')}</Button>
    </div>
  )
}
