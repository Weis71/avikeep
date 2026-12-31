// What Space Lens does with files, all of it through the same requests as Files
// and Trash. Every outcome is counted: what could not be done is said, never
// rounded up to success.
import { itemsApi } from '../../api'
import { inBatches } from '../../utils/batch'

type Progress = (done: number, total: number) => void

/** The space is not free yet. `entries` are for taking the step back. */
export async function moveToTrash(files: readonly string[], onProgress?: Progress) {
  const { ok, failed, answers } = await inBatches(files, async (ids) => (await itemsApi.trash(ids)).data.entries, onProgress)
  return { ok, failed, entries: answers.flat() }
}

export const restoreFromTrash = (entries: readonly string[], onProgress?: Progress) => inBatches(entries, (ids) => itemsApi.restore(ids), onProgress)

/** Frees the space, and cannot be undone. */
export const deleteForever = (entries: readonly string[], onProgress?: Progress) => inBatches(entries, (ids) => itemsApi.purge(ids), onProgress)
