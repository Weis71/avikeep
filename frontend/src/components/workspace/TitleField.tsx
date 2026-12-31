import { useCallback, useEffect, useRef, useState } from 'react'
import { useLanguage } from '../../context/LanguageContext'
import { MAX_TITLE_LENGTH } from './NameDocumentDialog'

/** A pause this long, and the new name is sent. */
const PAUSE_MS = 700

/** A document's name, which is changed where it stands. */
export default function TitleField({ title, rename }: { title: string; rename: (title: string) => void }) {
  const { t } = useLanguage()
  /** What is being typed; null while nobody types. */
  const [text, setText] = useState<string | null>(null)
  const now = useRef({ text, title, rename })
  now.current = { text, title, rename }

  const send = useCallback(() => {
    const { text: typed, title: before, rename: give } = now.current
    const name = typed?.trim()
    if (name && name !== before) give(name) // no name is no new name
  }, [])
  useEffect(() => {
    if (text === null) return
    const timer = setTimeout(send, PAUSE_MS)
    return () => clearTimeout(timer)
  }, [text, send])
  useEffect(() => send, [send]) // closed in the middle of it

  return (
    <input
      value={text ?? title}
      maxLength={MAX_TITLE_LENGTH}
      placeholder={t('workspace.untitled')}
      aria-label={t('workspace.documentTitle')}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => { send(); setText(null) }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur()
        if (e.key === 'Escape' && text !== null) { e.preventDefault(); now.current.text = null; setText(null) }
      }}
      className="h-9 min-w-16 flex-1 truncate rounded-md border border-transparent bg-transparent px-2 text-sm font-semibold text-content
                 outline-none transition-colors duration-fast ease-out placeholder:text-content-muted hover:border-line focus:border-line-strong focus:bg-surface-elevated"
    />
  )
}
