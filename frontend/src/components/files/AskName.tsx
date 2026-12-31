import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useLanguage } from '../../context/LanguageContext'
import { fileErrorText } from '../../utils/fileError'
import { Button, Dialog, Input } from '../ui'

/** Asks for the name of something, and says there why it cannot be called so. */
export default function AskName({ open, title, description, label, start, file = false, confirm, save, onClose }: {
  open: boolean
  title: string
  description?: string
  label: string
  start: string
  /** What stands behind the last dot is not part of the name to change. */
  file?: boolean
  confirm: string
  save: (name: string) => Promise<void>
  onClose: () => void
}) {
  const { t } = useLanguage()
  const [name, setName] = useState(start)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const field = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const dot = file ? start.lastIndexOf('.') : -1
    field.current?.focus()
    field.current?.setSelectionRange(0, dot > 0 ? dot : start.length)
  }, [start, file])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const wanted = name.trim()
    if (!wanted || busy) return
    if (wanted === start) { onClose(); return }
    setBusy(true)
    try {
      await save(wanted)
      onClose()
    } catch (err) {
      setError(fileErrorText(err, t))
      setBusy(false)
      field.current?.focus()
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      footer={(
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" form="ask-name" variant="primary" loading={busy} disabled={!name.trim()}>{confirm}</Button>
        </>
      )}
    >
      <form id="ask-name" onSubmit={submit} className="pt-1">
        <Input
          ref={field}
          id="ask-name-field"
          label={label}
          value={name}
          maxLength={255}
          autoComplete="off"
          spellCheck={false}
          error={error || undefined}
          onChange={(e) => { setName(e.target.value); setError('') }}
        />
      </form>
    </Dialog>
  )
}
