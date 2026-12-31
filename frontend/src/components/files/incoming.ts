import { isSystemPath, type PickedFile } from '../../services/import/sources/folder'
import type { Incoming } from '../../services/transfers'

/** Files somebody chose or dropped, with the folders they were in. What an
 *  operating system leaves lying in folders (.DS_Store, Thumbs.db) stays out. */
export const incoming = (picked: PickedFile[]): Incoming[] => picked
  .map(({ file, relativePath }) => ({ file, path: relativePath.split('/').slice(0, -1) }))
  .filter(({ file, path }) => path.length === 0 || !isSystemPath([...path, file.name]))
