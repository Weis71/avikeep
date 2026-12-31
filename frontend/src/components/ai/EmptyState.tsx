import { AlertTriangle, Info, Lock, ShieldCheck, X } from 'lucide-react'
import { AgentIcon, AssistantIcon } from '../icons/AppIcons'
import type { AgentInfo, AIModel, ChatMode } from '../../services/ai/types'
import { useLanguage } from '../../context/LanguageContext'
import type { TranslationKey } from '../../i18n'
import { Button } from '../ui'

const AGENT_SUGGESTIONS: TranslationKey[] = ['ai.sug.organizeFiles', 'ai.sug.storage', 'ai.sug.report', 'ai.sug.settings']
const CHAT_SUGGESTIONS: TranslationKey[] = ['ai.sug.explain', 'ai.sug.email', 'ai.sug.plan', 'ai.sug.avikeep']

/** XWork's starting points: a short label on the card, and the full request it puts in the box. */
const XWORK_SUGGESTIONS: { label: TranslationKey; prompt: TranslationKey }[] = [
  { label: 'xwork.sug.organize.label', prompt: 'xwork.sug.organize.prompt' },
  { label: 'xwork.sug.summarize.label', prompt: 'xwork.sug.summarize.prompt' },
  { label: 'xwork.sug.pdf.label', prompt: 'xwork.sug.pdf.prompt' },
  { label: 'xwork.sug.extract.label', prompt: 'xwork.sug.extract.prompt' },
  { label: 'xwork.sug.report.label', prompt: 'xwork.sug.report.prompt' },
  { label: 'xwork.sug.duplicates.label', prompt: 'xwork.sug.duplicates.prompt' },
]

interface Props {
  name: string
  mode: ChatMode
  model: AIModel | undefined
  /** XWork's description when XWork is the selected agent. */
  xwork: AgentInfo | null
  /** The model chosen before, no longer offered, and the one used instead. */
  formerModel?: { model: string; current: string } | null
  onDismissFormer?: () => void
  onSuggestion: (text: string) => void
  onUseGeneral: () => void
}

export default function EmptyState({ name, mode, model, xwork, formerModel, onDismissFormer, onSuggestion, onUseGeneral }: Props) {
  const { t } = useLanguage()
  if (xwork) return <XWorkEmpty info={xwork} onSuggestion={onSuggestion} onUseGeneral={onUseGeneral} />
  const agent = mode === 'agent' && !!model?.tools
  const suggestions = agent ? AGENT_SUGGESTIONS : CHAT_SUGGESTIONS
  return (
    <div className="flex-1 overflow-y-auto px-4">
      <div className="mx-auto flex min-h-full max-w-2xl flex-col justify-center py-10">
        {formerModel && (
          <div className="mb-5 flex items-start gap-2 rounded-lg border border-line-subtle bg-surface px-3 py-2.5 text-sm text-content-secondary" role="status">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-content-tertiary" />
            <p className="min-w-0 flex-1">{t('xwork.formerModel', formerModel)}</p>
            {onDismissFormer && (
              <button type="button" onClick={onDismissFormer} aria-label={t('common.close')} className="rounded p-0.5 text-content-muted hover:bg-surface-hover hover:text-content">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}
        <div className="mb-5 flex h-11 w-11 items-center justify-center rounded-xl border border-line-subtle bg-surface-elevated text-content">
          {agent ? <AgentIcon className="h-6 w-6" /> : <AssistantIcon className="h-6 w-6" />}
        </div>
        <h2 className="text-2xl font-semibold tracking-tight text-content">
          {name ? t('ai.empty.greeting', { name }) : t('ai.empty.greetingAnon')}
        </h2>
        <p className="mt-2 max-w-xl text-sm leading-relaxed text-content-secondary">{agent ? t('ai.empty.agentLead') : t('ai.empty.chatLead')}</p>
        <div className="mt-6 grid gap-2 sm:grid-cols-2">
          {suggestions.map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => onSuggestion(t(key))}
              className="rounded-xl border border-line-subtle bg-surface px-3.5 py-3 text-left text-sm text-content-secondary transition-colors hover:border-line hover:bg-surface-hover hover:text-content"
            >
              {t(key)}
            </button>
          ))}
        </div>
        <p className="mt-6 flex items-start gap-1.5 text-xs leading-relaxed text-content-tertiary">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            {model?.local ? t('ai.empty.privacyLocal') : t('ai.empty.privacy', { vendor: model?.vendor ?? '' })}
          </span>
        </p>
      </div>
    </div>
  )
}

function XWorkEmpty({ info, onSuggestion, onUseGeneral }: { info: AgentInfo; onSuggestion: (text: string) => void; onUseGeneral: () => void }) {
  const { t } = useLanguage()
  if (!info.available) {
    const reason = info.reason === 'not_configured' || info.reason === 'model_unavailable' || info.reason === 'company_policy' ? info.reason : 'other'
    return (
      <div className="flex flex-1 items-center justify-center overflow-y-auto px-6 py-10">
        <div className="flex max-w-md flex-col items-center gap-3 text-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-line-subtle bg-surface-elevated text-warning">
            <AlertTriangle className="h-5 w-5" />
          </span>
          <h2 className="text-lg font-semibold text-content">{t('xwork.unavailable.title')}</h2>
          <p className="text-sm leading-relaxed text-content-secondary">{t(`xwork.unavailable.${reason}` as TranslationKey, { model: info.model })}</p>
          <Button variant="secondary" size="sm" onClick={onUseGeneral}>{t('xwork.unavailable.useGeneral')}</Button>
        </div>
      </div>
    )
  }
  return (
    <div className="flex-1 overflow-y-auto px-4">
      <div className="mx-auto flex min-h-full max-w-2xl flex-col justify-center py-10">
        <div className="mb-5 flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[color:var(--btn-primary-bg)] text-[color:var(--btn-primary-fg)]">
            <AgentIcon className="h-6 w-6" />
          </span>
          <div className="min-w-0">
            <h2 className="text-2xl font-semibold tracking-tight text-content">XWork</h2>
            <p className="text-xs text-content-tertiary">{t('xwork.empty.subtitle')} · {info.model_label}</p>
          </div>
        </div>
        <p className="max-w-xl text-sm leading-relaxed text-content-secondary">{t('xwork.empty.lead')}</p>
        <div className="mt-6 grid gap-2 sm:grid-cols-2">
          {XWORK_SUGGESTIONS.map((s) => (
            <button
              key={s.label}
              type="button"
              onClick={() => onSuggestion(t(s.prompt))}
              className="group rounded-xl border border-line-subtle bg-surface px-3.5 py-3 text-left transition-colors hover:border-line hover:bg-surface-hover"
            >
              <span className="block text-sm font-medium text-content">{t(s.label)}</span>
              <span className="mt-0.5 line-clamp-2 block text-xs leading-relaxed text-content-tertiary group-hover:text-content-secondary">{t(s.prompt)}</span>
            </button>
          ))}
        </div>
        <div className="mt-6 space-y-2 text-xs leading-relaxed text-content-tertiary">
          <p className="flex items-start gap-1.5">
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{t('xwork.empty.privacy', { model: info.model_label, vendor: info.vendor })}</span>
          </p>
          <p className="flex items-start gap-1.5">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{t('xwork.empty.rules')}</span>
          </p>
        </div>
      </div>
    </div>
  )
}
