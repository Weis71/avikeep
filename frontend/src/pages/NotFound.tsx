import { ArrowLeft, Compass } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import PublicFrame, { PublicCard } from '../components/PublicFrame'
import { Button } from '../components/ui'
import { useLanguage } from '../context/LanguageContext'

/** An address that leads nowhere. It looks the same for a page that does not
 *  exist and for one somebody may not see: which of the two is not said. */
export default function NotFound() {
  const { t } = useLanguage()
  const navigate = useNavigate()
  return (
    <PublicFrame>
      <PublicCard icon={Compass} title={t('notFound.title')} description={t('notFound.text')} testId="not-found">
        <Button variant="primary" size="lg" fullWidth leadingIcon={<ArrowLeft className="h-4 w-4" />} onClick={() => navigate('/')}>{t('notFound.back')}</Button>
      </PublicCard>
    </PublicFrame>
  )
}
