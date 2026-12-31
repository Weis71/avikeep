import { motion } from 'framer-motion'
import { Check, Globe } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import { useToast } from '../../context/ToastContext'
import { SUPPORTED_LANGUAGES, type Language } from '../../i18n'

export default function LanguageTab() {
  const { currentLanguage, setLanguage, t } = useLanguage()
  const { showToast } = useToast()
  const choose = async (code: Language) => {
    if (!(await setLanguage(code))) showToast(t('lang.failed'), 'error')
  }

  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
      <div className="glass rounded-2xl p-6">
        <h2 className="text-lg font-semibold dark:text-white text-gray-900 mb-2 flex items-center gap-2">
          <Globe className="w-5 h-5 text-[var(--color-accent)]" />
          {t('settings.language')}
        </h2>
        <p className="text-sm dark:text-gray-400 text-gray-600 mb-6">{t('settings.languageDescription')}</p>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {SUPPORTED_LANGUAGES.map((lang) => {
            const active = currentLanguage === lang.code
            return (
              <button
                key={lang.code}
                onClick={() => void choose(lang.code)}
                className="relative flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-left transition"
                style={{
                  border: active ? '2px solid var(--color-accent)' : '2px solid var(--border-default)',
                  background: active ? 'color-mix(in srgb, var(--color-accent) 6%, var(--bg-elevated))' : 'var(--bg-elevated)',
                }}
              >
                <span className="text-lg leading-none shrink-0">{lang.flag}</span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold truncate" style={{ color: active ? 'var(--color-accent)' : 'var(--text-primary)' }}>
                    {lang.nativeName}
                  </span>
                  <span className="block text-2xs truncate" style={{ color: 'var(--text-tertiary)' }}>
                    {lang.name}
                  </span>
                </span>
                {active && (
                  <motion.div
                    initial={{ scale: 0 }} animate={{ scale: 1 }}
                    transition={{ type: 'spring', stiffness: 500, damping: 25 }}
                    className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full flex items-center justify-center"
                    style={{ backgroundColor: 'var(--color-accent)' }}
                  >
                    <Check className="w-2.5 h-2.5 text-white" />
                  </motion.div>
                )}
              </button>
            )
          })}
        </div>
      </div>
    </motion.div>
  )
}
