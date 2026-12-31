import { useEffect, useRef } from 'react'
import { useLanguage } from '../../context/LanguageContext'
import { useAccountKey } from '../../context/AccountKeyContext'
import { useToast } from '../../context/ToastContext'
import { backupStore } from '../../services/backup/store'
import GuardDialog from './GuardDialog'
import { changesText, runErrorText, useBackupState } from './useBackup'

/**
 * Mounted by the Dashboard for every signed-in, unlocked session: starts the
 * backup scheduler, says when a backup finishes, and puts the ransomware
 * guard's question on screen wherever the person is in the app.
 */
export default function BackupRunner() {
  const { t } = useLanguage()
  const { showToast } = useToast()
  const { hasAccountKey, getAccountKey } = useAccountKey()
  const state = useBackupState()
  const shown = useRef(0)

  useEffect(() => {
    if (hasAccountKey) backupStore.attach(getAccountKey)
  }, [hasAccountKey, getAccountKey])

  useEffect(() => {
    const done = state.lastFinished
    if (!done || done.seq === shown.current) return
    shown.current = done.seq
    const name = state.plans.find((p) => p.id === done.planId)?.config?.name ?? ''
    const r = done.record
    if (r.status === 'success') {
      const changes = (r.added ?? 0) + (r.changed ?? 0) + (r.removed ?? 0)
      showToast(changes === 0 ? t('backup.toast.nothing', { name }) : t('backup.toast.success', { name, changes: changesText(r, t) }))
    } else if (r.status === 'failed') {
      showToast(t('backup.toast.failed', { name, error: runErrorText(r.error, t) }), 'error')
    } else if (r.status === 'discarded') {
      showToast(t('backup.toast.discarded', { name }), 'info')
    } else {
      showToast(t('backup.toast.stopped', { name }), 'info')
    }
  }, [state.lastFinished, state.plans, showToast, t])

  const planId = state.guardPrompt
  const plan = planId ? state.plans.find((p) => p.id === planId) : undefined
  return (
    <GuardDialog
      open={!!planId}
      planName={plan?.config?.name ?? ''}
      report={planId ? state.runs[planId]?.guard ?? null : null}
      onDecide={(d) => { if (planId) backupStore.resolveGuard(planId, d) }}
      onClose={() => backupStore.closeGuard()}
    />
  )
}
