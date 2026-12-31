import { useCallback, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import type { Translate } from '../../utils/accountError'
import { refusalOf } from '../../utils/refusal'
import type { Dropped } from '../../utils/workspace/dropped'
import { IconButton, Spinner, useWindow } from '../ui'
import ImportModeDialog from './ImportModeDialog'
import { IMPORT_ACCEPT, importFileToModel, officeFileOf, titleFromFilename } from './importFile'
import type { ImportFailure } from './importFile'
import type { Library } from './library'
import { lostText } from './lostText'
import { workspaceErrorText } from './workspaceError'

/** How the last import goes, or went. */
type News = { name: string } & ({ going: true } | { failed: string } | { dropped: Dropped[] })

/**
 * Makes a document of a file from this device. It can be started from several
 * places, and what becomes of it is said at the bottom of the window, also
 * after the new document has opened. `folder` is where it goes.
 */
export function useImport(library: Library | null, folder: string | null, open: (id: string) => void) {
  const { t } = useLanguage()
  const { me } = useAuth()
  const [news, setNews] = useState<News | null>(null)
  const field = useRef<HTMLInputElement>(null)
  const choice = useWindow<File>()

  /** Reads it here and keeps it end-to-end encrypted. */
  const privately = async (file: File) => {
    if (!library) return
    const { name } = file
    setNews({ name, going: true })
    const read = await importFileToModel(file)
    if (!read.ok) return setNews({ name, failed: failureText(read.failure, t) })
    const { kind, title, model, dropped } = read.result
    try {
      const id = await library.create(kind, { title, model, folder, imported: true })
      setNews(dropped.length ? { name, dropped } : null)
      open(id)
    } catch (err) {
      setNews({ name, failed: workspaceErrorText(err, t) })
    }
  }

  /** Gives the file as it is to the Office editor. */
  const exactly = async (file: File) => {
    const office = officeFileOf(file)
    if (!library || !office) return
    const id = await library.create(office.kind, { title: titleFromFilename(file.name), folder, imported: true })
    try {
      await library.toOffice(id, file, office.format, 1)
    } catch (err) {
      await library.remove(id).catch(() => {}) // nobody asked for an empty document
      throw err
    }
    open(id)
  }

  const start = (file: File) => {
    if (me?.company.office_editor && officeFileOf(file)) choice.show(file)
    else void privately(file)
  }

  const node = (
    <>
      {/* `hidden`, never `sr-only`: that one makes the whole window scroll. */}
      <input
        ref={field}
        type="file"
        accept={IMPORT_ACCEPT}
        data-testid="workspace-import-file"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = '' // the same file once more is a new wish
          if (file) start(file)
        }}
      />
      {choice.about && (
        <ImportModeDialog
          key={choice.key}
          file={choice.about}
          open={choice.open}
          onClose={choice.hide}
          privately={(file) => void privately(file)}
          exactly={exactly}
          errorText={(err) => (refusalOf(err).status === 400 ? t('importMode.officeFailed') : workspaceErrorText(err, t))}
        />
      )}
      <div role="status" className="pointer-events-none fixed inset-x-0 bottom-4 z-[170] flex justify-center px-4">
        {news && (
          <div data-testid="workspace-import-news" className="pointer-events-auto flex w-full max-w-lg items-start gap-3 rounded-xl border border-line bg-surface-elevated p-4 [box-shadow:var(--surface-highlight),var(--shadow-lg)]">
            {'going' in news && <Spinner size="sm" />}
            <div className="min-w-0 flex-1 text-sm">
              <p className="break-words font-medium text-content">
                {t('going' in news ? 'workspace.import.working' : 'failed' in news ? 'workspace.import.failedTitle' : 'workspace.import.droppedTitle', { name: news.name })}
              </p>
              {'failed' in news && <p className="mt-1 text-content-secondary">{news.failed}</p>}
              {'dropped' in news && <p className="mt-1 text-content-secondary">{t('workspace.import.droppedBody', { items: lostText(news.dropped, t).join(', ') })}</p>}
            </div>
            {!('going' in news) && <IconButton size="sm" variant="ghost" label={t('common.close')} onClick={() => setNews(null)}><X className="h-4 w-4" /></IconButton>}
          </div>
        )}
      </div>
    </>
  )

  return { pick: useCallback(() => field.current?.click(), []), node }
}

function failureText(failure: ImportFailure, t: Translate): string {
  switch (failure.reason) {
    case 'unsupported': return failure.ext ? t('workspace.import.errUnsupported', { ext: failure.ext }) : t('workspace.import.errNoType')
    case 'legacy': return t('workspace.import.errLegacy', { ext: failure.ext })
    case 'tooLarge': return t('workspace.import.errTooLarge', { limit: Math.floor(failure.limitBytes / 1024 / 1024) })
    case 'unreadable': return t('workspace.import.errUnreadable')
    case 'empty': return t('workspace.import.errEmpty')
  }
}
