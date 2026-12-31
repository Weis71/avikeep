import { spacesApi, uploadsApi, WHOLE_UPLOAD_MOST } from '../../api'
import { makeFolder, patiently, sendFile, unfinished, uploadMark } from '../uploads'
import type { ImportDeps } from './engine'

const PAGE = 1000

/** An import into this space. */
export function serverDeps(space: string): ImportDeps & { forget(): void } {
  // Large files that arrived in part, by their mark. "Import the rest" goes on
  // where they stopped.
  const begun = new Map<string, string>()

  return {
    makeFolder: (parent, name, how, signal) => makeFolder(space, parent, name, how, signal),

    async filesIn(folder, signal) {
      const files: { name: string; size: number }[] = []
      for (let offset = 0, more = true; more; offset += PAGE) {
        const { data } = await patiently(() => spacesApi.items(space, { parent: folder, limit: PAGE, offset, signal }), true, signal)
        files.push(...data.items.filter((i) => i.kind === 'file').map((i) => ({ name: i.name, size: i.size })))
        more = data.more
      }
      return files
    },

    async send({ folder, name, content, signal, onSent }) {
      const mark = content instanceof File && content.size > WHOLE_UPLOAD_MOST ? await uploadMark(space, folder, content) : null
      let upload = mark ? unfinished.find(mark) : undefined
      try {
        await sendFile({
          space, folder, name, content, conflict: 'rename', signal, onSent, began: upload,
          onBegan: (id) => {
            upload = id
            if (mark) { begun.set(mark, id); unfinished.note(mark, id) }
          },
        })
      } catch (err) {
        if (upload && !mark) uploadsApi.cancel(upload).catch(() => {}) // it cannot be gone on with
        throw err
      }
      if (mark) { begun.delete(mark); unfinished.forget(mark) }
    },

    /** Nobody will ask for the rest of them any more. */
    forget() {
      for (const [mark, upload] of begun) {
        unfinished.forget(mark)
        uploadsApi.cancel(upload).catch(() => {}) // the server gives it up by itself after a day
      }
      begun.clear()
    },
  }
}
