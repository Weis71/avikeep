import { createContext, useContext, useLayoutEffect } from 'react'
import type { Target } from '../../services/transfers'

/**
 * What the frame around the pages does for them: take files from this device
 * and bring them where somebody is. A page that shows a folder says so with
 * `useFilesGoHere`.
 */
export interface Shell {
  /** Asks for files or a folder and uploads them to where the person is. */
  upload: (what?: 'files' | 'folder') => void
  newFolder: () => void
  openImport: () => void
  offer: (where: Dropping) => void
}

/** `null` is a place that takes no files, or one that is not known yet. A page
 *  that says nothing leaves them to the top of one's own files. */
export type Dropping = Target | null | undefined

export const ShellContext = createContext<Shell | null>(null)

export function useShell(): Shell {
  const shell = useContext(ShellContext)
  if (!shell) throw new Error('useShell is only for what is inside the app shell')
  return shell
}

export function useFilesGoHere(where: Dropping) {
  const { offer } = useShell()
  const [space, folder, name] = where ? [where.space, where.folder, where.name] : [undefined, undefined, undefined]
  const none = where === null
  // Before the page is painted: who sees its upload button can use it.
  useLayoutEffect(() => {
    offer(none ? null : space ? { space, folder: folder ?? null, name: name ?? '' } : undefined)
    return () => offer(undefined)
  }, [offer, none, space, folder, name])
}
