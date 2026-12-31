import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import { ActionDialog, Button, Input } from '../ui'
import { IconTags } from './icons'
import type { WorkspaceDoc } from './model'
import { workspaceErrorText } from './workspaceError'

const MOST_TAGS = 12
const MOST_CHARACTERS = 24

/**
 * The tags of one document. The server cannot read them; suggestions come from
 * the documents that are open in this browser.
 */
export default function TagEditor({ doc, known, open, onClose, save }: {
  doc: WorkspaceDoc
  /** Every tag there is, for suggestions. */
  known: string[]
  open: boolean
  onClose: () => void
  save: (tags: string[]) => Promise<void>
}) {
  const { t } = useLanguage()
  const [tags, setTags] = useState(doc.tags)
  const [text, setText] = useState('')

  /** "Work" and "work" are one tag: they would look like the same filter twice. */
  const including = (typed: string): string[] => {
    const tag = typed.trim().replace(/\s+/g, ' ')
    const there = tags.some((one) => one.toLowerCase() === tag.toLowerCase())
    return tag && !there && tags.length < MOST_TAGS ? [...tags, tag] : tags
  }
  const add = (typed: string) => { setTags(including(typed)); setText('') }

  const words = text.trim().toLowerCase()
  const suggested = known.filter((tag) => !tags.includes(tag) && tag.toLowerCase().includes(words)).slice(0, 8)
  const full = tags.length >= MOST_TAGS

  return (
    <ActionDialog
      open={open}
      onClose={onClose}
      size="sm"
      title={t('workspace.menu.tags')}
      description={doc.title || t('workspace.untitled')}
      confirm={t('common.save')}
      // What still stands in the field was meant to be one, too.
      run={() => save(including(text))}
      errorText={(err) => workspaceErrorText(err, t)}
    >
      <ul className="flex min-h-[28px] flex-wrap gap-1.5">
        {!tags.length && <li className="text-xs text-content-tertiary">{t('workspace.noTags')}</li>}
        {tags.map((tag) => (
          <li key={tag} className="inline-flex items-center gap-0.5 rounded-md border border-line bg-surface-elevated py-0.5 pl-2 pr-0.5 text-xs text-content">
            {tag}
            <button type="button" onClick={() => setTags(tags.filter((one) => one !== tag))} aria-label={t('workspace.removeTag', { tag })} className="grid h-6 w-6 place-items-center rounded text-content-tertiary transition-colors duration-fast hover:text-danger">
              <X className="h-3 w-3" />
            </button>
          </li>
        ))}
      </ul>

      <div className="flex items-end gap-2">
        <Input
          id="tag-field"
          autoFocus
          value={text}
          maxLength={MOST_CHARACTERS}
          autoComplete="off"
          leadingIcon={<IconTags className="h-4 w-4" />}
          placeholder={t('workspace.addTagPlaceholder')}
          aria-label={t('workspace.addTagPlaceholder')}
          containerClassName="flex-1"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Enter' && words) { e.preventDefault(); add(text) }
            if (e.key === 'Backspace' && !text) setTags(tags.slice(0, -1))
          }}
        />
        <Button leadingIcon={<Plus className="h-3.5 w-3.5" />} disabled={!words || full} onClick={() => add(text)}>{t('workspace.addTag')}</Button>
      </div>
      {full && <p className="text-xs text-warning">{t('workspace.tagLimit', { n: MOST_TAGS })}</p>}

      {suggested.length > 0 && !full && (
        <div>
          <p className="mb-1.5 text-2xs text-content-tertiary">{t('workspace.tagSuggestions')}</p>
          <div className="flex flex-wrap gap-1.5">
            {suggested.map((tag) => (
              <button key={tag} type="button" onClick={() => add(tag)} className="rounded-md border border-line bg-surface px-2 py-1 text-xs text-content-secondary transition-colors duration-fast hover:border-line-strong hover:text-content">
                {tag}
              </button>
            ))}
          </div>
        </div>
      )}
    </ActionDialog>
  )
}
