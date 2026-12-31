import { useCallback, useLayoutEffect, useRef } from 'react'
import {
  Bold, Italic, Underline, Strikethrough, List, ListOrdered,
  Heading1, Heading2, Quote, Code2, Undo2, Redo2,
} from 'lucide-react'
import { IconButton } from '../../ui'
import type { DocumentBody } from '../../../utils/workspace/localProvider'
import { sanitizeDocumentHtml } from '../../../utils/workspace/localProvider'
import { useLanguage } from '../../../context/LanguageContext'
import { caretIn, putCaret } from '../../../utils/caret'

/**
 * The word-processor surface.
 *
 * A contentEditable page rather than a framework editor, deliberately: it is
 * the smallest thing that gives real rich text, and everything it produces is
 * plain HTML that can go into a Word file.
 *
 * What is typed is in the page already, and is not written back into it: that
 * would destroy the caret. Any other text (somebody else's, an earlier version)
 * goes in at once, also while somebody has the caret in the page. If it did
 * not, the next key pressed would send the old text over theirs.
 */
export default function DocumentEditor({
  body,
  readOnly,
  onChange,
}: {
  body: DocumentBody
  readOnly: boolean
  onChange: (next: DocumentBody) => void
}) {
  const { t } = useLanguage()
  const ref = useRef<HTMLDivElement>(null)

  /** What the page holds, as far as it was told. */
  const inPage = useRef('')

  useLayoutEffect(() => {
    const el = ref.current
    if (!el || inPage.current === body.html) return
    inPage.current = body.html
    const caret = document.activeElement === el ? caretIn(el) : null
    el.innerHTML = body.html
    if (caret !== null) putCaret(el, caret)
  }, [body.html])

  const tell = useCallback((html: string) => {
    inPage.current = html
    onChange({ ...body, html })
  }, [body, onChange])
  const emit = useCallback(() => { if (ref.current) tell(ref.current.innerHTML) }, [tell])

  // execCommand is deprecated but remains the only cross-browser way to apply
  // formatting to a contentEditable selection without shipping a full editing
  // engine.
  const exec = useCallback((command: string, value?: string) => {
    document.execCommand(command, false, value)
    ref.current?.focus()
    emit()
  }, [emit])

  const tools: Array<
    | { kind: 'sep' }
    | { kind: 'btn'; icon: typeof Bold; label: string; cmd: string; value?: string }
  > = [
    { kind: 'btn', icon: Bold, label: t('workspace.tool.bold'), cmd: 'bold' },
    { kind: 'btn', icon: Italic, label: t('workspace.tool.italic'), cmd: 'italic' },
    { kind: 'btn', icon: Underline, label: t('workspace.tool.underline'), cmd: 'underline' },
    { kind: 'btn', icon: Strikethrough, label: t('workspace.tool.strikethrough'), cmd: 'strikeThrough' },
    { kind: 'sep' },
    { kind: 'btn', icon: Heading1, label: t('workspace.tool.heading1'), cmd: 'formatBlock', value: 'H1' },
    { kind: 'btn', icon: Heading2, label: t('workspace.tool.heading2'), cmd: 'formatBlock', value: 'H2' },
    { kind: 'btn', icon: Quote, label: t('workspace.tool.quote'), cmd: 'formatBlock', value: 'BLOCKQUOTE' },
    { kind: 'btn', icon: Code2, label: t('workspace.tool.code'), cmd: 'formatBlock', value: 'PRE' },
    { kind: 'sep' },
    { kind: 'btn', icon: List, label: t('workspace.tool.bulletList'), cmd: 'insertUnorderedList' },
    { kind: 'btn', icon: ListOrdered, label: t('workspace.tool.numberedList'), cmd: 'insertOrderedList' },
    { kind: 'sep' },
    { kind: 'btn', icon: Undo2, label: t('workspace.tool.undo'), cmd: 'undo' },
    { kind: 'btn', icon: Redo2, label: t('workspace.tool.redo'), cmd: 'redo' },
  ]

  return (
    // flex-1 + min-w-0: the editor sits in a flex ROW (WorkspaceEditor), and
    // without them it shrank to the toolbar's width, so the page was a 480 px
    // strip on the left with the rest of the screen empty.
    <div className="flex flex-col flex-1 min-w-0 h-full min-h-0">
      {!readOnly && (
        <div
          role="toolbar"
          aria-label={t('workspace.tool.toolbar')}
          className="shrink-0 flex items-center gap-0.5 flex-wrap px-4 py-2 border-b border-line bg-surface"
        >
          {tools.map((tool, i) =>
            tool.kind === 'sep' ? (
              <span key={`sep-${i}`} className="w-px h-5 bg-line mx-1.5" aria-hidden="true" />
            ) : (
              <IconButton
                key={tool.cmd + (tool.value ?? '')}
                size="sm"
                variant="ghost"
                label={tool.label}
                // mousedown, not click: clicking a toolbar button would
                // otherwise blur the editor and collapse the selection before
                // the command could apply to it.
                onMouseDown={(e) => { e.preventDefault(); exec(tool.cmd, tool.value) }}
              >
                <tool.icon className="w-4 h-4" />
              </IconButton>
            ),
          )}
        </div>
      )}

      {/* The page. Centred with generous measure — long lines are the fastest
          way to make a document editor feel unconsidered. */}
      <div className="flex-1 min-h-0 overflow-auto bg-surface-base">
        <div className="mx-auto my-6 sm:my-10 w-full max-w-[820px] px-4">
          <div
            ref={ref}
            contentEditable={!readOnly}
            suppressContentEditableWarning
            role="textbox"
            aria-multiline="true"
            aria-label={t('workspace.kind.document')}
            data-placeholder={t('workspace.doc.placeholder')}
            onInput={emit}
            onBlur={() => {
              // Sanitize on blur rather than on every keystroke: pasted markup
              // gets cleaned promptly, but the caret is never yanked mid-word.
              const el = ref.current
              if (!el || readOnly) return
              const clean = sanitizeDocumentHtml(el.innerHTML)
              if (clean !== el.innerHTML) {
                el.innerHTML = clean
                tell(clean)
              }
            }}
            className="workspace-page min-h-[60vh] rounded-xl border border-line bg-surface
                       px-6 sm:px-12 py-8 sm:py-14 shadow-sm outline-none
                       text-content text-base leading-relaxed
                       focus-visible:border-line-strong transition-colors duration-fast ease-out"
          />
        </div>
      </div>
    </div>
  )
}
