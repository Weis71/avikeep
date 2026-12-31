import { useCallback, useId, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { useLanguage } from '../../context/LanguageContext'
import { Button } from './Button'
import { Dialog } from './Dialog'
import type { DialogProps } from './Dialog'
import { Input } from './Input'

/** A window about something. It still knows what it was about while it fades
 *  away, and starts afresh every time (`key`). */
export function useWindow<T>() {
  const [state, setState] = useState<{ about: T; open: boolean; key: number } | null>(null)
  return {
    about: state?.about ?? null,
    open: !!state?.open,
    key: state?.key ?? 0,
    show: useCallback((about: T) => setState((s) => ({ about, open: true, key: (s?.key ?? 0) + 1 })), []),
    hide: useCallback(() => setState((s) => s && { ...s, open: false }), []),
  }
}

export interface ActionDialogProps {
  open: boolean
  onClose: () => void
  title: ReactNode
  description?: ReactNode
  confirm: string
  danger?: boolean
  /** Whether everything needed is filled in. */
  ready?: boolean
  /** Has to be typed first, for what cannot be undone. */
  typed?: { label: string; text: string }
  /** Closes the window when it went well, unless it answers `false`. */
  run: () => Promise<unknown>
  /** Why `run` did not do it, for the person who wanted it. */
  errorText: (err: unknown) => string
  children?: ReactNode
  size?: DialogProps['size']
  footerNote?: ReactNode
}

/**
 * A window that does something: a form, or a question before a step that is not
 * easily taken back. What goes wrong is said inside it, and what was typed
 * stays.
 */
export function ActionDialog({
  open, onClose, title, description, confirm, danger, ready = true, typed, run, errorText, children, size, footerNote,
}: ActionDialogProps) {
  const { t } = useLanguage()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [text, setText] = useState('')
  const sure = !typed || text.trim().toLocaleLowerCase() === typed.text.trim().toLocaleLowerCase()
  const form = useId()

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || !ready || !sure) return
    setBusy(true)
    setError('')
    try {
      if (await run() !== false) onClose()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      size={size}
      dismissOnOverlayClick={false}
      footer={(
        <>
          {footerNote && <span className="mr-auto text-xs text-content-tertiary">{footerNote}</span>}
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" form={form} variant={danger ? 'danger' : 'primary'} loading={busy} disabled={!ready || !sure}>{confirm}</Button>
        </>
      )}
    >
      <form id={form} onSubmit={submit} className="space-y-4 pt-1">
        {children}
        {typed && (
          <Input id="confirm-typed" label={typed.label} value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" spellCheck={false} />
        )}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      </form>
    </Dialog>
  )
}
