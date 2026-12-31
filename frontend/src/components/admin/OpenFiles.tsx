import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { spacesApi } from '../../api'
import { useLanguage } from '../../context/LanguageContext'
import { filesChanged } from '../../services/fileChanges'
import { folderPath } from '../../utils/places'
import { Select, Textarea } from '../ui'
import { Doing } from './kit'

const MINUTES = [15, 30, 60, 120, 240, 480]
const REASON_LEAST = 5 // backend/internal/api/spaces.go

/** Opens files that are not one's own, for a reason and for a while. Whose they
 *  are is told; what is done there is recorded. */
export default function OpenFiles({ open, onClose, space, name, personal }: { open: boolean; onClose: () => void; space: string; name: string; personal: boolean }) {
  const { t } = useLanguage()
  const navigate = useNavigate()
  const [reason, setReason] = useState('')
  const [minutes, setMinutes] = useState(60)
  const start = async () => {
    await spacesApi.startVisit(space, reason.trim(), minutes)
    filesChanged()
    navigate(folderPath(space))
  }
  return (
    <Doing
      open={open} onClose={onClose} title={t('admin.open.title', { name })} confirm={t('admin.open')}
      description={t(personal ? 'admin.open.personal' : 'admin.open.team')}
      ready={reason.trim().length >= REASON_LEAST} run={start}
    >
      <Textarea id="visit-reason" label={t('admin.open.reason')} hint={t(personal ? 'admin.open.reasonHint' : 'admin.open.reasonRecorded')} rows={3} maxLength={500} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} />
      <Select
        id="visit-minutes" label={t('admin.open.long')} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}
        options={MINUTES.map((m) => ({ value: String(m), label: m < 60 ? t('admin.minutes', { n: m }) : t('admin.hours', { n: m / 60 }) }))}
      />
    </Doing>
  )
}
