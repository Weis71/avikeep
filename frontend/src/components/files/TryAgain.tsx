import { useLanguage } from '../../context/LanguageContext'
import { fileErrorText } from '../../utils/fileError'
import { Button } from '../ui'

/** Something could not be loaded: why, and another try. */
export default function TryAgain({ error, onRetry, loading }: { error: unknown; onRetry: () => void; loading?: boolean }) {
  const { t } = useLanguage()
  return (
    <div className="space-y-3 text-sm text-content-secondary" role="alert">
      <p>{fileErrorText(error, t)}</p>
      <Button size="sm" onClick={onRetry} loading={loading}>{t('common.retry')}</Button>
    </div>
  )
}
