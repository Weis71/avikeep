import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, Check, Loader2, Lock, PanelLeft, Plus } from 'lucide-react'
import { authApi } from '../../api'
import { useAccountKey } from '../../context/AccountKeyContext'
import { useAppearance } from '../../context/AppearanceContext'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { usePreferences } from '../../context/PreferencesContext'
import { useToast } from '../../context/ToastContext'
import type { AppControls, AppSettings } from '../../services/ai/appSettings'
import type { PendingAttachment } from '../../services/ai/attachments'
import { WorkspaceError } from '../../services/ai/errors'
import { aiStore, type SaveState } from '../../services/ai/store'
import { fileErrorText } from '../../utils/fileError'
import { findPath, workspacePath } from '../../utils/places'
import { IconButton, Tooltip, cn } from '../ui'
import { AgentSwitch, XWorkModelChip } from './AgentSwitch'
import Composer from './Composer'
import ConversationSidebar from './ConversationSidebar'
import EmptyState from './EmptyState'
import { AccessChip, ModeSwitch, ModelPicker } from './ModelControls'
import Thread from './Thread'

/** A removed model's id, readable: "gemini/gemini-3.6-flash" → "gemini-3.6-flash". */
function modelName(id: string): string {
  return id.split('/').pop() || id
}

/**
 * AVIkeep AI: chat, and an agent that works in somebody's Files and Workspace.
 * XWork, the workspace and document agent, is the second agent on the same
 * screen.
 *
 * The tools run in this browser, with the person's own rights. Conversations are
 * sealed here before they are saved, and what the agent changes in the Workspace
 * is sealed here too. The server passes on what is said to the model that was
 * chosen. See services/ai.
 */
export default function AIWorkspace() {
  const { me } = useAuth()
  const navigate = useNavigate()
  const { showToast } = useToast()
  const { t, currentLanguage, setLanguage } = useLanguage()
  const { getAccountKey } = useAccountKey()
  const state = useSyncExternalStore(aiStore.subscribe, aiStore.getState)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [seed, setSeed] = useState<{ text: string; n: number } | null>(null)

  const userId = me?.user.id
  const trashDays = me?.company.trash_days ?? 0
  const versionsKept = me?.company.versions_kept ?? 0
  useEffect(() => {
    if (userId) aiStore.attach({ userId, getAccountKey, language: currentLanguage, t, rules: { trashDays, versionsKept } })
  }, [userId, getAccountKey, currentLanguage, t, trashDays, versionsKept])

  // The agent reads and changes settings through the same contexts and API the
  // Settings screens use. A ref keeps the registered functions pointed at the
  // current values without re-registering on every render.
  const appearance = useAppearance()
  const { preferences, save: savePreferences } = usePreferences()
  const live = useRef({ appearance, currentLanguage, setLanguage, preferences, savePreferences })
  live.current = { appearance, currentLanguage, setLanguage, preferences, savePreferences }
  useEffect(() => {
    const controls: AppControls = {
      async read(): Promise<AppSettings> {
        const { appearance: ap, currentLanguage: language, preferences: pr } = live.current
        let notifications: AppSettings['notifications'] = null
        try {
          notifications = (await authApi.getNotificationPreferences()).data
        } catch { /* reported as unavailable */ }
        return {
          theme: ap.theme, accent: ap.accentColor, density: ap.density, font_size: ap.fontSize, corners: ap.borderRadius,
          animations: ap.animations, language, timezone: pr.timezone, date_format: pr.date_format, time_format: pr.time_format,
          week_start: pr.week_start, notifications,
        }
      },
      async apply(patch) {
        const { appearance: ap, setLanguage: setLang, preferences: pr, savePreferences: savePrefs } = live.current
        if (patch.theme) ap.setTheme(patch.theme)
        if (patch.accent) ap.setAccentColor(patch.accent)
        if (patch.density) ap.setDensity(patch.density)
        if (patch.font_size) ap.setFontSize(patch.font_size)
        if (patch.corners) ap.setBorderRadius(patch.corners)
        if (patch.animations !== undefined) ap.setAnimations(patch.animations)
        if (patch.language && !await setLang(patch.language)) throw new WorkspaceError('failed', 'The language could not be loaded.')
        if (patch.timezone || patch.date_format || patch.time_format || patch.week_start) {
          await savePrefs({
            ...pr,
            ...(patch.timezone ? { timezone: patch.timezone } : {}),
            ...(patch.date_format ? { date_format: patch.date_format } : {}),
            ...(patch.time_format ? { time_format: patch.time_format } : {}),
            ...(patch.week_start ? { week_start: patch.week_start } : {}),
          })
        }
        if (patch.notifications && Object.keys(patch.notifications).length) {
          // The server takes all of them at once: the sign-in alerts, which are
          // nothing the agent may change, go back as they are.
          const { data } = await authApi.getNotificationPreferences()
          await authApi.setNotificationPreferences({ ...data, ...patch.notifications, login_alerts: data.login_alerts })
        }
      },
    }
    aiStore.setAppControls(controls)
    return () => aiStore.setAppControls(null)
  }, [])

  const agent = aiStore.currentAgent()
  const xworkInfo = agent === 'xwork' ? aiStore.agentInfo('xwork') ?? null : null
  const model = aiStore.currentModel()
  const missing = aiStore.modelMissing()
  const conv = state.active
  const mode = conv?.mode ?? state.draftMode
  const firstName = (me?.user.full_name ?? '').trim().split(/\s+/)[0]
  const complain = (err: unknown) => showToast(fileErrorText(err, t), 'error')

  const send = (text: string, attachments: PendingAttachment[]) => {
    setSidebarOpen(false)
    void aiStore.send(text, attachments)
  }

  const sidebar = (
    <ConversationSidebar
      list={state.list}
      activeId={state.activeId}
      loading={state.phase === 'loading' && state.list.length === 0}
      error={!!state.listError}
      running={state.running}
      onNew={() => { aiStore.newConversation(); setSidebarOpen(false) }}
      onOpen={(id) => { void aiStore.open(id); setSidebarOpen(false) }}
      onRename={(id, title) => { aiStore.rename(id, title).catch(complain) }}
      onPin={(id) => { aiStore.togglePin(id).catch(complain) }}
      onDelete={(id) => aiStore.remove(id)}
      onRetry={() => void aiStore.loadList()}
    />
  )

  // Without general models the general assistant cannot work; XWork does not need them.
  const noModels = !agent && state.models.length === 0 && state.phase !== 'loading' && state.phase !== 'idle'
  const blocker = agent === 'xwork' && xworkInfo && !xworkInfo.available ? t('xwork.unavailable.composer')
    : missing ? t('xwork.missingModel', { model: modelName(missing) }) : null

  return (
    <div className="flex min-h-0 flex-1">
      {/* Conversations: a column on wide screens, a drawer on narrow ones. */}
      <aside className="hidden w-72 shrink-0 border-r border-[var(--hairline)] bg-surface-base lg:block">{sidebar}</aside>
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label={t('ai.history')}>
          <button type="button" aria-label={t('common.close')} className="absolute inset-0 bg-black/40" onClick={() => setSidebarOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-[85vw] max-w-xs border-r border-line bg-surface-base shadow-xl">{sidebar}</div>
        </div>
      )}

      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[var(--hairline)] px-3 py-2 sm:px-4">
          <IconButton label={t('ai.history')} size="sm" className="lg:hidden" onClick={() => setSidebarOpen(true)}>
            <PanelLeft className="h-4 w-4" />
          </IconButton>
          <AgentSwitch agents={state.agents} current={agent} conversation={conv} disabled={state.running} onChange={(a) => aiStore.setAgent(a)} />
          {agent === 'xwork' ? (
            xworkInfo?.available ? <XWorkModelChip info={xworkInfo} /> : null
          ) : (
            <>
              <ModelPicker
                models={state.models}
                current={model}
                conversation={conv}
                disabled={state.running}
                missing={!!missing}
                onPick={(id) => aiStore.setModel(id)}
              />
              <ModeSwitch mode={mode} model={model} disabled={state.running} onChange={(m) => aiStore.setMode(m)} />
            </>
          )}
          <div className="ml-auto flex items-center gap-2">
            <AccessChip conversation={conv} disabled={state.running} onRevoke={() => aiStore.revokeAccess()} />
            <SaveIndicator state={state.save} hasConversation={!!conv} />
            {state.dailyLimit > 0 && !model?.local && (
              <Tooltip content={t('ai.usage', { used: state.usedToday, limit: state.dailyLimit })} side="bottom">
                <span tabIndex={0} className="hidden text-2xs tabular-nums text-content-muted md:inline">{state.usedToday}/{state.dailyLimit}</span>
              </Tooltip>
            )}
            <IconButton label={t('ai.newChat')} size="sm" className="lg:hidden" onClick={() => aiStore.newConversation()} disabled={state.running}>
              <Plus className="h-4 w-4" />
            </IconButton>
          </div>
        </header>

        {state.phase === 'locked' ? (
          <Centered icon={<Lock className="h-5 w-5" />} text={t('ai.locked')} />
        ) : noModels ? (
          <Centered icon={<AlertTriangle className="h-5 w-5" />} text={state.modelsError ? t('ai.models.error') : t('ai.models.none')} />
        ) : state.activeLoading ? (
          <Centered icon={<Loader2 className="h-5 w-5 animate-spin" />} text={t('ai.opening')} />
        ) : state.activeError ? (
          <Centered icon={<AlertTriangle className="h-5 w-5" />} text={t('ai.activeError')} />
        ) : !conv ? (
          <EmptyState
            name={firstName}
            mode={mode}
            model={model}
            xwork={xworkInfo}
            formerModel={!agent && state.formerModel && model ? { model: modelName(state.formerModel), current: model.label } : null}
            onDismissFormer={() => aiStore.dismissFormerModel()}
            onSuggestion={(text) => setSeed({ text, n: Date.now() })}
            onUseGeneral={() => aiStore.setAgent(null)}
          />
        ) : (
          <Thread
            state={state}
            model={model}
            onAnswer={(id, a) => aiStore.answer(id, a)}
            onUndo={(id) => aiStore.undo(id)}
            onOpenDocument={(id) => navigate(workspacePath(id))}
            onDownloadFile={(id) => aiStore.downloadFile(id)}
            onShowFile={(id) => navigate(findPath(id))}
            onRetry={() => void aiStore.retry()}
            onContinue={() => void aiStore.retry()}
            onReload={() => void aiStore.reloadActive()}
          />
        )}

        <Composer
          model={model}
          mode={mode}
          agent={agent}
          blocker={blocker}
          running={state.running}
          disabled={state.phase === 'locked' || noModels || state.activeLoading || !!state.activeError || state.save === 'conflict' || state.save === 'gone'}
          seed={seed}
          onSend={send}
          onStop={() => aiStore.stop()}
          loadWorkspaceAttachment={(id) => aiStore.attachWorkspaceDocument(id)}
        />
      </section>
    </div>
  )
}

function Centered({ icon, text }: { icon: ReactNode; text: string }) {
  return (
    <div className="flex flex-1 items-center justify-center px-6">
      <div className="flex max-w-sm flex-col items-center gap-3 text-center text-sm text-content-secondary">
        <span className="text-content-tertiary">{icon}</span>
        <p>{text}</p>
      </div>
    </div>
  )
}

function SaveIndicator({ state, hasConversation }: { state: SaveState; hasConversation: boolean }) {
  const { t } = useLanguage()
  if (!hasConversation || state === 'idle') return null
  const saving = state === 'saving'
  const ok = state === 'saved'
  return (
    <span className={cn('hidden items-center gap-1 text-2xs sm:inline-flex', ok || saving ? 'text-content-muted' : 'text-warning')} aria-live="polite">
      {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : ok ? <Check className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
      {saving ? t('ai.saving') : ok ? t('ai.saved') : t('ai.notSaved')}
    </span>
  )
}
