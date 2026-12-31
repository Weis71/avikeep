import { useRef, type ReactNode } from 'react'
import { useLanguage } from '../../context/LanguageContext'
import { useToast } from '../../context/ToastContext'
import { backupStore, type PlanView } from '../../services/backup/store'
import { canKeepFolders, pickFolder } from '../../services/backup/local'
import { ActionDialog, useWindow } from '../ui'

/**
 * "Back up now" and the fixes a plan can need, all from a click (folder
 * pickers and permission prompts only work inside one, and are never opened
 * on their own). Render `input` once: it is the folder picker used by browsers
 * that cannot keep a folder, and the question whether the folder is the right one.
 */
export function usePlanActions(): {
  runNow: (plan: PlanView) => Promise<void>
  allowAccess: (plan: PlanView) => Promise<void>
  chooseFolder: (plan: PlanView) => Promise<void>
  input: ReactNode
} {
  const { t } = useLanguage()
  const { showToast } = useToast()
  const pending = useRef<PlanView | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const other = useWindow<{ plan: PlanView; files: File[]; picked: string }>()

  const start = async (plan: PlanView, files?: File[]) => {
    const res = await backupStore.runNow(plan.id, files)
    if (res === 'busy') showToast(t('backup.busy'), 'info')
  }

  const chooseFolder = async (plan: PlanView) => {
    try {
      const handle = await pickFolder('read')
      await backupStore.useFolder(plan.id, handle)
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') showToast(t('backup.error.generic', { message: (err as Error)?.message ?? '' }), 'error')
    }
  }

  const allowAccess = async (plan: PlanView) => {
    const ok = await backupStore.allowAccess(plan.id)
    if (!ok) showToast(t('backup.error.access'), 'error')
  }

  const runNow = async (plan: PlanView) => {
    if (!plan.config) return
    if (!canKeepFolders()) {
      pending.current = plan
      inputRef.current?.click()
      return
    }
    if (plan.folder === 'missing') {
      try {
        const handle = await pickFolder('read')
        await backupStore.useFolder(plan.id, handle)
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') showToast(t('backup.error.generic', { message: (err as Error)?.message ?? '' }), 'error')
        return
      }
    } else if (plan.folder !== 'granted') {
      const ok = await backupStore.allowAccess(plan.id)
      if (!ok) {
        showToast(t('backup.error.access'), 'error')
        return
      }
    }
    await start(plan)
  }

  const onPicked = (list: FileList | null) => {
    const plan = pending.current
    pending.current = null
    const files = list ? Array.from(list) : []
    if (!plan?.config || !files.length) return
    const picked = ((files[0] as File & { webkitRelativePath?: string }).webkitRelativePath || '').split('/')[0]
    if (picked && picked !== plan.config.folderName) other.show({ plan, files, picked })
    else void start(plan, files)
  }

  const { about } = other
  const input = (
    <>
      <input
        ref={inputRef}
        type="file"
        hidden
        multiple
        // @ts-expect-error webkitdirectory is not in the DOM typings
        webkitdirectory=""
        onChange={(e) => { onPicked(e.target.files); e.target.value = '' }}
      />
      {about && (
        <ActionDialog
          key={other.key} open={other.open} onClose={other.hide} title={t('backup.runNow')} confirm={t('backup.runNow')} errorText={String}
          description={t('backup.wrongFolder', { picked: about.picked, folder: about.plan.config?.folderName ?? '' })}
          run={async () => { void start(about.plan, about.files) }}
        />
      )}
    </>
  )
  return { runNow, allowAccess, chooseFolder, input }
}
