/** Hands somebody a small text file through the browser's download. */
export function saveTextFile(name: string, text: string, type = 'text/plain'): void {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  // Some browsers begin only after this has returned.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
