// The assistant makes, renames and files documents while the Workspace, Home or
// the search bar may show them. It says so here, and they look again.
const listeners = new Set<() => void>()

export function documentsChanged(): void {
  for (const tell of [...listeners]) tell()
}

export function onDocumentsChanged(tell: () => void): () => void {
  listeners.add(tell)
  return () => { listeners.delete(tell) }
}
