import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { FileQuestion } from 'lucide-react'
import { itemsApi, type Crumb, type Item } from '../../api'
import { useLanguage } from '../../context/LanguageContext'
import { useSpaces } from '../../context/SpacesContext'
import { folderPath, itemPath, PLACES } from '../../utils/places'
import { refusalOf } from '../../utils/refusal'
import { EmptyState } from '../ui'
import TryAgain from './TryAgain'

/** Looks where something is and goes there. What was shared by itself, out of a
 *  folder one may not see, is shown among the shared things. */
export default function FindItem() {
  const { t } = useLanguage()
  const { item: id = '' } = useParams()
  const { loaded, byId } = useSpaces()
  const navigate = useNavigate()
  const [found, setFound] = useState<{ item: Item; path: Crumb[] } | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [tries, setTries] = useState(0)

  useEffect(() => {
    let gone = false
    setError(null)
    itemsApi.get(id).then(({ data }) => { if (!gone) setFound(data) }).catch((err) => { if (!gone) setError(err) })
    return () => { gone = true }
  }, [id, tries])

  useEffect(() => {
    if (!found || !loaded) return
    const { item, path } = found
    const seen = item.parent_id ? path.some((c) => c.id === item.parent_id) : !!byId(item.space_id)
    navigate(item.kind === 'folder' ? folderPath(item.space_id, item.id) : seen ? itemPath(item) : `${PLACES.shared}#${item.id}`, { replace: true })
  }, [found, loaded, byId, navigate])

  if (!error) return null
  if (refusalOf(error).status !== 404) return <div className="p-8"><TryAgain error={error} onRetry={() => setTries((n) => n + 1)} /></div>
  return (
    <EmptyState
      className="flex-1"
      icon={<FileQuestion className="h-6 w-6" />}
      title={t('files.gone')}
      description={t('files.goneHint')}
      action={<Link to={PLACES.files} className="text-sm font-medium text-content underline underline-offset-4">{t('files.toMine')}</Link>}
    />
  )
}
