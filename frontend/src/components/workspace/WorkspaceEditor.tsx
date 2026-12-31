import { useEffect, useState } from 'react'
import { AlertTriangle, ArrowLeft, Eye, Maximize2, Minimize2, MoreHorizontal, ShieldCheck, ShieldOff } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { useFullWindow } from '../../hooks/useFullWindow'
import { useSlow } from '../../hooks/useSlow'
import type { DocumentBody, PresentationBody, SpreadsheetBody } from '../../utils/workspace/localProvider'
import type { DocumentModel } from '../../utils/workspace/provider'
import { Button, ContextMenu, EmptyState, IconButton, Spinner, cn, useWindow } from '../ui'
import type { DropdownItem } from '../ui'
import ConvertToCollabDialog from './ConvertToCollabDialog'
import DeckEditor from './editors/DeckEditor'
import DocumentEditor from './editors/DocumentEditor'
import OfficeEditor from './editors/OfficeEditor'
import SheetEditor from './editors/SheetEditor'
import { IconFavorites, IconSharedByMe, IconVersionHistory } from './icons'
import KindIcon, { KIND_PALETTE } from './KindIcon'
import { KIND_META } from './kinds'
import type { Library, OpenDocument } from './library'
import { STATUS_META, STATUS_ORDER } from './model'
import ReturnToE2EEDialog from './ReturnToE2EEDialog'
import { SaveBadge, SaveBar } from './SaveState'
import TitleField from './TitleField'
import { unsavedText, useText } from './useText'
import VersionHistoryPanel from './VersionHistoryPanel'
import { workspaceErrorText } from './workspaceError'

/** What the library opens a document for, when it is not just to read it. */
export type OfficeWish = 'convert' | 'return'

/**
 * One open document: its name, what can be done with it, and its editor. A
 * private one is opened and saved by useText.ts; one that the server can read
 * is in the Office editor, which keeps it itself.
 */
export default function WorkspaceEditor({ doc, library, act, wish, onWishTaken, onBack, onShare }: {
  doc: OpenDocument
  library: Library
  /** Does something that is shown at once, and says why when it failed. */
  act: (change: Promise<unknown> | undefined) => void
  wish: OfficeWish | null
  onWishTaken: () => void
  onBack: () => void
  onShare: () => void
}) {
  const { t } = useLanguage()
  const { me } = useAuth()
  const { on: full, toggle: toggleFull } = useFullWindow()
  const inOffice = doc.editMode === 'collaborative'
  // Somebody gave the document to the Office editor while something typed here
  // was not saved: it stays on the screen until the person has seen to it.
  const [stay, setStay] = useState(() => inOffice && unsavedText(doc.id))
  const [before, setBefore] = useState(inOffice)
  if (before !== inOffice) {
    setBefore(inOffice)
    setStay(inOffice && unsavedText(doc.id))
  }
  const office = inOffice && !stay
  const { model, failed, retry, saving, state, change } = useText(library, doc, !office)

  const converting = useWindow<true>()
  const returning = useWindow<true>()
  /** Everybody has to leave the Office editor, this page as well. */
  const [shut, setShut] = useState(wish === 'return')
  const { show: askToConvert } = converting
  const { show: askToReturn } = returning
  const loaded = !!model
  useEffect(() => {
    if (!wish || (wish === 'convert' && !inOffice && !loaded)) return
    onWishTaken()
    if (wish === 'convert' && !inOffice) askToConvert(true)
    if (wish === 'return' && inOffice) askToReturn(true)
  }, [wish, inOffice, loaded, onWishTaken, askToConvert, askToReturn])

  const convert = async () => {
    await saving!.settle()
    const { buildOfficeFile } = await import('../../utils/workspace/office')
    const { blob, format } = buildOfficeFile(doc.kind, model)
    await library.toOffice(doc.id, blob, format, saving!.at)
  }

  const [history, setHistory] = useState(false)
  const [menu, setMenu] = useState<{ x: number; y: number; status?: boolean } | null>(null)
  /** Where the slide editor puts its own buttons. */
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const readOnly = !doc.canEdit || state.is === 'stopped'
  const slow = useSlow(!office && !model && !failed)

  const status = STATUS_META[doc.status]
  const items: DropdownItem[] = menu?.status
    ? STATUS_ORDER.map((s) => {
      const { icon: Icon, fg, labelKey } = STATUS_META[s]
      return { id: s, icon: <Icon className={cn('h-4 w-4', fg)} />, label: t(labelKey), selected: s === doc.status, onSelect: () => act(library.setStatus(doc.id, s)) }
    })
    : [
      { id: 'status', icon: <status.icon className={cn('h-4 w-4', status.fg)} />, label: t('workspace.menu.status'), meta: t(status.labelKey), onSelect: () => setMenu({ ...menu!, status: true }) },
      { id: 'star', icon: <IconFavorites className={cn('h-4 w-4', doc.starred && 'fill-current text-warning')} />, label: t(doc.starred ? 'action.unstar' : 'action.star'), onSelect: () => act(library.star(doc.id, !doc.starred)) },
      ...(office ? [] : [{ id: 'history', icon: <IconVersionHistory className="h-4 w-4" />, label: t('workspace.versionHistory'), disabled: !saving, onSelect: () => setHistory(true) }]),
      { id: 'share', icon: <IconSharedByMe className="h-4 w-4" />, label: t('workspace.share.menuItem'), separatorBefore: true, onSelect: onShare },
    ]

  return (
    <div
      data-testid="workspace-editor"
      data-document={doc.id}
      className={cn('flex min-h-0 flex-col overflow-hidden bg-surface', full ? 'fixed inset-0 z-[150]' : 'relative flex-1')}
    >
      <header className="relative flex h-14 shrink-0 items-center gap-2 border-b border-line bg-surface px-3 sm:gap-3 sm:px-4">
        {/* Which kind of document this is, at a glance. */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-0.5"
          style={{ backgroundImage: `linear-gradient(90deg, ${KIND_PALETTE[doc.kind].from}, ${KIND_PALETTE[doc.kind].to})` }}
        />
        <IconButton size="sm" variant="ghost" label={t('workspace.back')} onClick={onBack}><ArrowLeft className="h-4 w-4" /></IconButton>
        <KindIcon kind={doc.kind} size={28} className="shrink-0" title={t(KIND_META[doc.kind].labelKey)} />
        {readOnly
          ? <h1 className="min-w-0 flex-1 truncate px-2 text-sm font-semibold text-content">{doc.title || t('workspace.untitled')}</h1>
          : <TitleField title={doc.title} rename={(title) => act(library.rename(doc.id, title))} />}

        {/* Who can read it: always here, always in the same words. */}
        <span
          data-testid="protection"
          data-mode={inOffice ? 'server' : 'e2ee'}
          title={t(inOffice ? 'workspace.collab.badgeHint' : 'workspace.e2eeFooter')}
          className={cn(
            'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border px-2 text-2xs font-medium',
            inOffice ? 'border-warning-border bg-warning-soft text-warning' : 'border-success-border bg-success-soft text-success',
          )}
        >
          {inOffice ? <ShieldOff className="h-3.5 w-3.5" aria-hidden="true" /> : <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />}
          <span className="sr-only md:not-sr-only">{t(inOffice ? 'workspace.collab.badge' : 'workspace.mode.e2ee')}</span>
        </span>
        {!doc.canEdit && (
          <span title={t('workspace.share.viewOnly')} className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-info-border bg-info-soft px-2 text-2xs font-medium text-info">
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="sr-only sm:not-sr-only">{t('workspace.share.viewOnly')}</span>
          </span>
        )}
        {!office && <SaveBadge state={state} />}
        <span ref={setSlot} className="contents" />

        {doc.owner && !inOffice && me?.company.office_editor && (
          <Button size="sm" variant="primary" disabled={!model} onClick={() => askToConvert(true)} title={t('workspace.collab.openIn')} className="min-w-0 shrink">
            <span className="truncate">{t('workspace.collab.openIn')}</span>
          </Button>
        )}
        {doc.owner && office && (
          <Button size="sm" onClick={() => askToReturn(true)} title={t('workspace.collab.returnE2ee')} leadingIcon={<ShieldCheck className="h-3.5 w-3.5" />} className="min-w-0 shrink">
            <span className="truncate">{t('workspace.collab.returnE2ee')}</span>
          </Button>
        )}
        <IconButton size="sm" variant="ghost" label={t(full ? 'workspace.exitFullScreen' : 'workspace.fullScreen')} onClick={toggleFull} className="!hidden sm:!inline-flex">
          {full ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
        </IconButton>
        {doc.owner && (
          <IconButton
            size="sm"
            variant="ghost"
            label={t('workspace.moreActions')}
            aria-haspopup="menu"
            aria-expanded={!!menu}
            onClick={(e) => { const { right, bottom } = e.currentTarget.getBoundingClientRect(); setMenu({ x: right - 220, y: bottom + 4 }) }}
          >
            <MoreHorizontal className="h-4 w-4" />
          </IconButton>
        )}
      </header>

      {!office && saving && (
        <SaveBar state={state} saving={saving} onOffice={() => { setStay(false); void library.read() }} onClose={onBack} />
      )}

      <div className="flex min-h-0 flex-1">
        {office ? !shut && (
          <OfficeEditor documentId={doc.id} title={doc.title} onPrivate={() => void library.read()} />
        ) : failed ? (
          <div className="flex flex-1 items-center justify-center overflow-auto">
            <EmptyState
              icon={<AlertTriangle className="h-5 w-5" />}
              title={t('workspace.loadError')}
              description={workspaceErrorText(failed, t)}
              action={<Button onClick={retry}>{t('common.retry')}</Button>}
            />
          </div>
        ) : !model ? (
          <div className="flex flex-1 items-center justify-center">{slow && <Spinner size="lg" />}</div>
        ) : <PrivateEditor kind={doc.kind} model={model} readOnly={readOnly} onChange={change} title={doc.title} slot={slot} />}
      </div>

      {history && saving && !office && <VersionHistoryPanel documentId={doc.id} library={library} saving={saving} onClose={() => setHistory(false)} />}

      {doc.owner && (
        <>
          <ContextMenu at={menu} onClose={() => setMenu(null)} title={doc.title || t('workspace.untitled')} label={t('workspace.moreActions')} items={items} />
          <ConvertToCollabDialog key={`convert ${converting.key}`} collaborators={doc.shares} open={converting.open} onClose={converting.hide} convert={convert} />
          <ReturnToE2EEDialog
            key={`return ${returning.key}`}
            documentId={doc.id}
            library={library}
            open={returning.open}
            onStart={() => setShut(true)}
            onClose={() => { returning.hide(); setShut(false) }}
          />
        </>
      )}
    </div>
  )
}

function PrivateEditor({ kind, model, readOnly, onChange, title, slot }: {
  kind: OpenDocument['kind']
  model: DocumentModel
  readOnly: boolean
  onChange: (model: DocumentModel) => void
  title: string
  slot: HTMLElement | null
}) {
  switch (kind) {
    case 'document': return <DocumentEditor body={model as DocumentBody} readOnly={readOnly} onChange={onChange} />
    case 'spreadsheet': return <SheetEditor body={model as SpreadsheetBody} readOnly={readOnly} onChange={onChange} />
    case 'presentation': return <DeckEditor body={model as PresentationBody} readOnly={readOnly} onChange={onChange} title={title} actionsHost={slot} />
  }
}
