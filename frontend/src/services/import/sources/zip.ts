// A ZIP file: what other clouds hand out as "Download".
//
// Its list of contents is read first and one entry after the other from the disk
// when its turn comes, unpacked while it is sent, so an archive of many gigabytes
// never lies in memory.
//
// Somebody else made it, so nothing in it is believed: a path that climbs out of
// its folder is left out, an entry must be as long as the list says
// (services/uploads.ts) and its check sum must be right.
import { configure, BlobReader, ZipReader, type FileEntry } from '@zip.js/zip.js'
import { canBeRead } from '../../../utils/localFile'
import { localRefusal } from '../../../utils/refusal'
import { splitPath } from '../names'
import type { ImportSource, ScannedSource, SkipReason, SourceEntry } from '../types'
import { isSystemPath } from './folder'

// Its workers are made from blob: addresses, which the page's rules
// (Content-Security-Policy) do not allow. The browser unpacks by itself anyway.
configure({ useWebWorkers: false })

/** Against a list that is made to fill the memory. */
export const ENTRIES_MOST = 100_000

/** How something can be packed: not at all, Deflate, Deflate64. */
const PACKED = [0, 8, 9]

export async function zipFromFile(file: File): Promise<ScannedSource> {
  const wrong = async (code: string) => localRefusal(await canBeRead(file) ? code : 'SOURCE_GONE')

  // "tolerant": the library otherwise refuses the whole archive for one name such
  // as "../x". It is left out below.
  const all = await new ZipReader(new BlobReader(file), { checkCrc32: true }).getEntries({ filenameValidation: 'tolerant' })
    .catch(async () => { throw await wrong('ZIP_UNREADABLE') })
  if (all.length > ENTRIES_MOST) throw localRefusal('ZIP_TOO_MANY', { most: ENTRIES_MOST })

  const packed = new Map<string, FileEntry>()
  const entries: SourceEntry[] = []
  all.forEach((e, i) => {
    const id = String(i)
    const path = splitPath(e.filename)
    const usual = path !== null && path.length > 0
    if (e.directory) {
      if (usual && !isSystemPath(path)) entries.push({ id, path: path.slice(0, -1), name: path[path.length - 1], kind: 'folder', size: 0 })
      return
    }
    let skip: SkipReason | undefined
    if (!usual) skip = 'unsafe-path'
    else if (isSystemPath(path)) skip = 'system'
    else if (e.encrypted) skip = 'encrypted'
    else if (!PACKED.includes(e.compressionMethod)) skip = 'unsupported'
    packed.set(id, e as FileEntry)
    entries.push({
      id, kind: 'file', size: e.uncompressedSize, ...(skip && { skip }),
      ...(usual ? { path: path.slice(0, -1), name: path[path.length - 1] } : { path: [], name: e.filename }),
    })
  })

  const source: ImportSource = {
    id: 'zip',
    async open(entry, signal) {
      const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
      // The stream ends only when the check sum was right.
      packed.get(entry.id)!.getData(writable, { signal, preventClose: true })
        .then(() => writable.close(), async (err) => writable.abort(signal.aborted ? err : await wrong('SOURCE_DAMAGED')))
        .catch(() => {}) // whoever reads it knows
      return { size: entry.size, stream: readable }
    },
  }
  return { source, entries, label: file.name.replace(/\.zip$/i, '') || file.name }
}
