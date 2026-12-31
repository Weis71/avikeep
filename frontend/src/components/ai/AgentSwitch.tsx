import type { ReactNode } from 'react'
import { AgentIcon, AssistantIcon } from '../icons/AppIcons'
import type { AgentId, AgentInfo, Conversation } from '../../services/ai/types'
import { useLanguage } from '../../context/LanguageContext'
import { Tooltip, cn } from '../ui'

interface SwitchProps {
  agents: AgentInfo[]
  current: AgentId | null
  conversation: Conversation | null
  disabled: boolean
  onChange: (agent: AgentId | null) => void
}

/**
 * AVIkeep AI (chat and the general assistant, on the model the person picks) or
 * XWork (the workspace and document agent, on its own model). A conversation
 * keeps the agent it started with, so switching while one is open starts a new
 * one, which the tooltip says.
 */
export function AgentSwitch({ agents, current, conversation, disabled, onChange }: SwitchProps) {
  const { t } = useLanguage()
  const xwork = agents.find((a) => a.id === 'xwork')
  if (!xwork) return null
  const started = (conversation?.transcript.length ?? 0) > 0
  const item = (value: AgentId | null, icon: ReactNode, label: string, hint: string, extra?: ReactNode) => (
    <Tooltip content={started && value !== current ? `${hint}. ${t('xwork.agent.switchNew')}.` : hint} side="bottom">
      <button
        type="button"
        role="radio"
        aria-checked={current === value}
        disabled={disabled}
        onClick={() => { if (value !== current) onChange(value) }}
        className={cn(
          'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50',
          current === value ? 'bg-[color:var(--btn-primary-bg)] text-[color:var(--btn-primary-fg)]' : 'text-content-secondary hover:text-content',
        )}
      >
        {icon}{label}{extra}
      </button>
    </Tooltip>
  )
  return (
    <div role="radiogroup" aria-label={t('xwork.agent.label')} className="inline-flex items-center gap-0.5 rounded-lg border border-line-subtle bg-surface p-0.5">
      {item(null, <AssistantIcon className="h-3.5 w-3.5" />, t('xwork.agent.general'), t('xwork.agent.generalHint'))}
      {item(
        'xwork',
        <AgentIcon className="h-3.5 w-3.5" />,
        t('xwork.agent.xwork'),
        xwork.available ? t('xwork.agent.xworkHint') : `${t('xwork.agent.xworkHint')} · ${t('xwork.agent.notSetUp')}`,
        !xwork.available ? <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-warning" aria-hidden /> : null,
      )}
    </div>
  )
}

/** XWork's model, shown in place of the model picker: it is fixed, and the tooltip says so. */
export function XWorkModelChip({ info }: { info: AgentInfo }) {
  const { t } = useLanguage()
  return (
    <Tooltip content={t('xwork.model.fixed', { model: info.model_label, vendor: info.vendor })} side="bottom">
      <span tabIndex={0} className="hidden min-w-0 max-w-[15rem] items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-medium text-content sm:inline-flex">
        <span className="truncate">{info.model_label}</span>
        <span className="hidden shrink-0 text-xs font-normal text-content-tertiary sm:inline">· {info.vendor}</span>
      </span>
    </Tooltip>
  )
}
