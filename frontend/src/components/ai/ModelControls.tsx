import { useState, type ReactNode } from 'react'
import { AlertTriangle, ChevronDown, Lock, MessageSquare, ShieldCheck, Unplug } from 'lucide-react'
import { AgentIcon } from '../icons/AppIcons'
import type { AIModel, ChatMode, Conversation } from '../../services/ai/types'
import { useLanguage } from '../../context/LanguageContext'
import { Button, Dialog, Dropdown, Tooltip, cn } from '../ui'

function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'success' }) {
  return (
    <span className={cn(
      'rounded px-1.5 py-px text-2xs font-medium',
      tone === 'success' ? 'bg-success-soft text-success' : 'bg-surface-elevated text-content-tertiary border border-line-subtle',
    )}>{children}</span>
  )
}

interface PickerProps {
  models: AIModel[]
  current: AIModel | undefined
  conversation: Conversation | null
  disabled: boolean
  /** The conversation's model is no longer offered: the person must choose another (never done for them). */
  missing?: boolean
  onPick: (id: string) => void
}

/** Picks the model. Switching provider mid-conversation is confirmed: the whole history goes to the new one. */
export function ModelPicker({ models, current, conversation, disabled, missing = false, onPick }: PickerProps) {
  const { t } = useLanguage()
  const [confirm, setConfirm] = useState<AIModel | null>(null)

  const choose = (m: AIModel) => {
    if (current && m.id === current.id) return
    const hasHistory = (conversation?.transcript.length ?? 0) > 0
    const newRecipient = !current || m.local !== current.local || m.vendor !== current.vendor
    if (hasHistory && newRecipient && !m.local) setConfirm(m)
    else onPick(m.id)
  }

  return (
    <>
      <Dropdown
        label={t('ai.model')}
        align="start"
        menuClassName="w-80 max-h-[70vh] overflow-y-auto"
        trigger={(props) => (
          <button
            type="button"
            {...props}
            disabled={disabled || models.length === 0}
            className={cn(
              'inline-flex max-w-[15rem] items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-medium hover:bg-surface-hover disabled:opacity-60 transition-colors',
              missing ? 'border border-warning-border bg-warning-soft text-warning' : 'text-content',
            )}
          >
            {missing && <AlertTriangle className="h-3.5 w-3.5 shrink-0" />}
            <span className="truncate">{current?.label ?? (missing ? t('xwork.chooseModel') : t('ai.models.none'))}</span>
            {current?.local && <Lock className="h-3 w-3 shrink-0 text-success" />}
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-content-tertiary" />
          </button>
        )}
        items={models.map((m, i) => ({
          id: m.id,
          selected: m.id === current?.id,
          separatorBefore: i > 0 && models[i - 1].vendor !== m.vendor,
          onSelect: () => choose(m),
          label: (
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-sm text-content">{m.label}</span>
              <span className="truncate text-2xs text-content-tertiary">{m.local ? t('ai.model.localHint') : t('ai.model.vendorHint', { vendor: m.vendor })}</span>
            </span>
          ),
          meta: (
            <span className="flex gap-1">
              {m.tools ? <Badge>{t('ai.model.agent')}</Badge> : <Badge>{t('ai.model.chatOnly')}</Badge>}
              {m.local && <Badge tone="success">{t('ai.model.local')}</Badge>}
            </span>
          ),
        }))}
      />
      <Dialog
        open={!!confirm}
        onClose={() => setConfirm(null)}
        title={t('ai.switchTitle', { model: confirm?.label ?? '' })}
        description={t('ai.switchBody', { vendor: confirm?.vendor ?? '' })}
        size="sm"
        footer={(
          <>
            <Button variant="ghost" onClick={() => setConfirm(null)}>{t('common.cancel')}</Button>
            <Button variant="primary" onClick={() => { if (confirm) onPick(confirm.id); setConfirm(null) }}>{t('ai.switchConfirm')}</Button>
          </>
        )}
      />
    </>
  )
}

interface ModeProps {
  mode: ChatMode
  model: AIModel | undefined
  disabled: boolean
  onChange: (mode: ChatMode) => void
}

/** Chat or Agent. Agent needs a model that can use tools. */
export function ModeSwitch({ mode, model, disabled, onChange }: ModeProps) {
  const { t } = useLanguage()
  const agentOk = !!model?.tools
  const effective: ChatMode = agentOk ? mode : 'chat'
  const item = (value: ChatMode, icon: ReactNode, label: string, hint: string, off = false) => (
    <Tooltip content={off ? t('ai.mode.unavailable') : hint} side="bottom">
      <button
        type="button"
        role="radio"
        aria-checked={effective === value}
        disabled={disabled || off}
        onClick={() => onChange(value)}
        className={cn(
          'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50',
          effective === value ? 'bg-[color:var(--btn-primary-bg)] text-[color:var(--btn-primary-fg)]' : 'text-content-secondary hover:text-content',
        )}
      >
        {icon}{label}
      </button>
    </Tooltip>
  )
  return (
    <div role="radiogroup" aria-label={t('ai.mode.label')} className="inline-flex items-center gap-0.5 rounded-lg border border-line-subtle bg-surface p-0.5">
      {item('chat', <MessageSquare className="h-3.5 w-3.5" />, t('ai.mode.chat'), t('ai.mode.chatHint'))}
      {item('agent', <AgentIcon className="h-3.5 w-3.5" />, t('ai.mode.agent'), t('ai.mode.agentHint'), !agentOk)}
    </div>
  )
}

/** What this conversation may see, and a way to take it back. */
export function AccessChip({ conversation, disabled, onRevoke }: { conversation: Conversation | null; disabled: boolean; onRevoke: () => void }) {
  const { t } = useLanguage()
  const a = conversation?.access
  if (!a) return null
  const shared = a.sharedDocs.length + (a.sharedFiles?.length ?? 0)
  const areas = [
    a.workspace || a.shareAll || a.sharedDocs.length ? t('ai.area.workspace') : '',
    a.files || a.sharedFiles?.length ? t('ai.area.files') : '',
    a.settings ? t('ai.area.settings') : '',
  ].filter(Boolean)
  if (!areas.length) return null
  const detail = [
    a.shareAll ? t('ai.access.all') : '',
    a.shareAllFiles ? t('xwork.access.allFiles') : '',
    !a.shareAll && !a.shareAllFiles && shared ? t('ai.access.shared', { count: shared }) : '',
  ].filter(Boolean).join(' · ')
  return (
    <Dropdown
      label={t('ai.access.label')}
      align="end"
      trigger={(props) => (
        <button type="button" {...props} title={t('ai.access.label')} className="inline-flex items-center gap-1.5 rounded-lg border border-success-border bg-success-soft px-2 py-1 text-xs font-medium text-success">
          <ShieldCheck className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{areas.join(' · ')}</span>
          {detail && <span className="hidden md:inline text-content-tertiary">· {detail}</span>}
        </button>
      )}
      items={[
        { id: 'info', label: <span className="block max-w-[16rem] whitespace-normal text-xs text-content-tertiary">{t('ai.access.revokeHint')}</span>, disabled: true },
        { id: 'revoke', label: t('ai.access.revokeAll'), icon: <Unplug className="h-4 w-4" />, destructive: true, separatorBefore: true, onSelect: onRevoke, disabled },
      ]}
    />
  )
}
