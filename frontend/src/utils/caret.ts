// The caret in a page that is written anew: it goes back to where it was,
// counted in characters, since none of the old nodes is there any more.

/** How many characters stand before the caret; null when it is elsewhere. */
export function caretIn(page: HTMLElement): number | null {
  const at = window.getSelection()
  if (!at?.focusNode || !page.contains(at.focusNode)) return null
  const before = document.createRange()
  before.selectNodeContents(page)
  before.setEnd(at.focusNode, at.focusOffset)
  return before.toString().length
}

export function putCaret(page: HTMLElement, after: number): void {
  const texts = document.createTreeWalker(page, NodeFilter.SHOW_TEXT)
  let last: Text | null = null
  while (texts.nextNode()) {
    last = texts.currentNode as Text
    if (after <= last.length) break
    after -= last.length
  }
  window.getSelection()?.collapse(last ?? page, last ? Math.min(after, last.length) : 0)
}
