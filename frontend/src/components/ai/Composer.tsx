import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ArrowUp, FileText, Image as ImageIcon, Loader2, Paperclip, Square, X } from 'lucide-react'
import { FilesIcon, WorkspaceIcon } from '../icons/AppIcons'
import { LIMITS, readAttachment, selectedFileAttachment, type AttachError, type PendingAttachment } from '../../services/ai/attachments'
import { aiStore } from '../../services/ai/store'
import type { DriveFile } from '../../services/ai/fileIndex'
import type { AgentId, AIModel, ChatMode } from '../../services/ai/types'
import { useLanguage } from '../../context/LanguageContext'
import type { TranslationKey } from '../../i18n'
import { Dropdown, cn } from '../ui'
import DocumentPicker from './DocumentPicker'
import FilePicker, { fileGlyph } from './FilePicker'

const ERROR_KEY: Record<AttachError, TranslationKey> = {
  too_large: 'ai.attach.tooLarge',
  unsupported: 'ai.attach.unsupported',
  unreadable: 'ai.attach.unreadable',
  empty: 'ai.attach.empty',
  legacy_office: 'ai.attach.legacyOffice',
}

interface ComposerProps {
  model: AIModel | undefined
  mode: ChatMode
  /** XWork: files can be selected from Files, and the copy says so. */
  agent?: AgentId | null
  /** Why nothing can be sent right now (XWork not available, the conversation's model removed…). */
  blocker?: string | null
  running: boolean
  disabled: boolean
  /** Text put in the box from outside (a suggestion). */
  seed: { text: string; n: number } | null
  onSend: (text: string, attachments: PendingAttachment[]) => void
  onStop: () => void
  loadWorkspaceAttachment: (id: string) => Promise<PendingAttachment>
}

export default function Composer({ model, mode, agent = null, blocker = null, running, disabled, seed, onSend, onStop, loadWorkspaceAttachment }: ComposerProps) {
  const { t } = useLanguage()
  const [text, setText] = useState(aiStore.draft)
  useEffect(() => { aiStore.draft = text }, [text])
  const [attachments, setAttachments] = useState<PendingAttachment[]>([])
  const [reading, setReading] = useState(0)
  const [errors, setErrors] = useState<string[]>([])
  const [picker, setPicker] = useState(false)
  const [filePicker, setFilePicker] = useState(false)
  const xwork = agent === 'xwork'
  const fileRef = useRef<HTMLInputElement>(null)
  const boxRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (!seed) return
    setText(seed.text)
    window.setTimeout(() => boxRef.current?.focus(), 0)
  }, [seed])

  // Grows with its content up to a cap, then scrolls.
  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`
  }, [text])

  const add = (list: PendingAttachment[]) => {
    setAttachments((cur) => {
      const next = [...cur]
      for (const a of list) {
        if (next.length >= LIMITS.perMessage) { setErrors((e) => [...e, t('ai.attach.tooMany', { count: LIMITS.perMessage })]); break }
        if (a.info.documentId && next.some((x) => x.info.documentId === a.info.documentId)) continue
        if (a.info.fileId && next.some((x) => x.info.fileId === a.info.fileId)) continue
        next.push(a)
      }
      return next
    })
  }

  const pickFiles = async (files: FileList | null) => {
    if (!files?.length) return
    setErrors([])
    const list = Array.from(files)
    setReading((n) => n + list.length)
    const ready: PendingAttachment[] = []
    for (const f of list) {
      try {
        const r = await readAttachment(f)
        if ('error' in r) setErrors((e) => [...e, t(ERROR_KEY[r.error], { name: f.name })])
        else ready.push(r)
      } catch {
        setErrors((e) => [...e, t('ai.attach.unreadable', { name: f.name })])
      } finally {
        setReading((n) => n - 1)
      }
    }
    add(ready)
  }

  const addDocuments = async (ids: string[]) => {
    setPicker(false)
    setErrors([])
    setReading((n) => n + ids.length)
    const ready: PendingAttachment[] = []
    for (const id of ids) {
      try {
        ready.push(await loadWorkspaceAttachment(id))
      } catch {
        setErrors((e) => [...e, t('ai.attach.docFailed')])
      } finally {
        setReading((n) => n - 1)
      }
    }
    add(ready)
  }

  const addFiles = (files: DriveFile[]) => {
    setFilePicker(false)
    setErrors([])
    add(files.map((f) => selectedFileAttachment(f, aiStore.files.path(f.folderId))))
  }

  // What the chosen model cannot take, said before sending rather than as a server error after.
  const blockers: string[] = blocker ? [blocker] : []
  if (model && !model.vision && attachments.some((a) => a.info.kind === 'image')) blockers.push(t('ai.attach.noVision', { model: model.label }))
  if (model && !model.pdf && attachments.some((a) => a.info.kind === 'pdf')) blockers.push(t('ai.attach.noPdf', { model: model.label }))

  const canSend = !running && !disabled && reading === 0 && blockers.length === 0 && (text.trim().length > 0 || attachments.length > 0) && !!model

  const send = () => {
    if (!canSend) return
    onSend(text, attachments)
    setText('')
    setAttachments([])
    setErrors([])
  }

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      send()
    }
  }

  const recipient = model ? (model.local ? null : model.vendor) : null
  const onlySelected = attachments.length > 0 && attachments.every((a) => a.info.kind === 'file')

  return (
    <div className="shrink-0 border-t border-[var(--hairline)] px-4 pb-4 pt-3 sm:px-6">
      <div className="mx-auto max-w-3xl">
        {(errors.length > 0 || blockers.length > 0) && (
          <div className="mb-2 space-y-1" role="alert">
            {[...blockers, ...errors].map((e, i) => <p key={i} className="text-xs text-danger">{e}</p>)}
          </div>
        )}
        <div
          className={cn(
            'rounded-2xl border bg-surface-elevated transition-colors focus-within:border-line-strong',
            'border-line',
          )}
          onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault() }}
          onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); void pickFiles(e.dataTransfer.files) } }}
        >
          {(attachments.length > 0 || reading > 0) && (
            <div className="flex flex-wrap gap-1.5 px-3 pt-3">
              {attachments.map((a) => (
                <span key={a.key} className="inline-flex max-w-[16rem] items-center gap-1.5 rounded-md border border-line-subtle bg-surface px-2 py-1 text-xs text-content-secondary">
                  {a.info.kind === 'image' ? <ImageIcon className="h-3.5 w-3.5 shrink-0" />
                    : a.info.kind === 'workspace' ? <WorkspaceIcon className="h-3.5 w-3.5 shrink-0" />
                      : a.info.kind === 'file' ? <span className="shrink-0">{fileGlyph(a.info.name, 'h-3.5 w-3.5')}</span>
                        : <FileText className="h-3.5 w-3.5 shrink-0" />}
                  <span className="truncate" title={a.info.name}>{a.info.name}</span>
                  <button type="button" aria-label={t('ai.attach.remove')} onClick={() => setAttachments((cur) => cur.filter((x) => x.key !== a.key))} className="rounded p-0.5 text-content-muted hover:bg-surface-hover hover:text-content">
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
              {reading > 0 && (
                <span className="inline-flex items-center gap-1.5 rounded-md border border-line-subtle bg-surface px-2 py-1 text-xs text-content-tertiary">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> {t('ai.attach.reading')}
                </span>
              )}
            </div>
          )}
          <textarea
            ref={boxRef}
            rows={1}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
            onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); void pickFiles(e.clipboardData.files) } }}
            placeholder={xwork ? t('xwork.composer.placeholder') : mode === 'agent' && model?.tools ? t('ai.composer.placeholderAgent') : t('ai.composer.placeholderChat')}
            aria-label={t('ai.composer.label')}
            disabled={disabled}
            className="block w-full resize-none bg-transparent px-4 pb-2 pt-3 text-[0.9375rem] leading-relaxed text-content outline-none focus-visible:shadow-none placeholder:text-content-muted disabled:opacity-60"
            style={{ maxHeight: 240 }}
          />
          <div className="flex items-center gap-2 px-2 pb-2">
            <Dropdown
              label={t('ai.composer.attach')}
              align="start"
              trigger={(props) => (
                <button type="button" {...props} disabled={disabled} aria-label={t('ai.composer.attach')} title={t('ai.composer.attach')} className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-content-tertiary hover:bg-surface-hover hover:text-content disabled:opacity-50 transition-colors">
                  <Paperclip className="h-4 w-4" />
                </button>
              )}
              items={[
                ...(xwork ? [{ id: 'files', label: t('xwork.composer.fromFiles'), icon: <FilesIcon className="h-4 w-4" />, onSelect: () => setFilePicker(true) }] : []),
                { id: 'file', label: t('ai.composer.attachFile'), icon: <FileText className="h-4 w-4" />, onSelect: () => fileRef.current?.click() },
                { id: 'workspace', label: t('ai.composer.attachDoc'), icon: <WorkspaceIcon className="h-4 w-4" />, onSelect: () => setPicker(true) },
              ]}
            />
            <input ref={fileRef} type="file" multiple hidden onChange={(e) => { void pickFiles(e.target.files); e.target.value = '' }} />
            <p className="min-w-0 flex-1 truncate text-2xs text-content-muted">
              {attachments.length > 0
                ? onlySelected && recipient ? t('xwork.composer.fileNote', { vendor: recipient })
                  : recipient ? t('ai.composer.shareNote', { vendor: recipient }) : t('ai.composer.localNote')
                : t('ai.composer.hint')}
            </p>
            {running ? (
              <button type="button" onClick={onStop} aria-label={t('ai.composer.stop')} title={t('ai.composer.stop')} className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[color:var(--btn-primary-bg)] text-[color:var(--btn-primary-fg)]">
                <Square className="h-3.5 w-3.5" fill="currentColor" />
              </button>
            ) : (
              <button type="button" onClick={send} disabled={!canSend} aria-label={t('ai.composer.send')} title={t('ai.composer.send')} className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[color:var(--btn-primary-bg)] text-[color:var(--btn-primary-fg)] disabled:opacity-30 transition-opacity">
                <ArrowUp className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
        <p className="mt-2 text-center text-2xs text-content-muted">{t(xwork ? 'xwork.composer.disclaimer' : 'ai.composer.disclaimer')}</p>
      </div>
      {filePicker && (
        <FilePicker
          open={filePicker}
          recipient={model ? `${model.vendor} (${model.label})` : ''}
          already={attachments.map((a) => a.info.fileId).filter((id): id is string => !!id)}
          onClose={() => setFilePicker(false)}
          onAdd={addFiles}
        />
      )}
      {picker && (
        <DocumentPicker
          open={picker}
          recipient={model ? (model.local ? model.label : `${model.vendor} (${model.label})`) : ''}
          onClose={() => setPicker(false)}
          onAdd={(ids) => void addDocuments(ids)}
        />
      )}
    </div>
  )
}
