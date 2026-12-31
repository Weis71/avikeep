import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useLanguage } from '../../context/LanguageContext'
import { useToast } from '../../context/ToastContext'
import { PLACES, workspacePath } from '../../utils/places'
import type { WorkspaceKind } from '../../utils/workspace/provider'
import { useWindow } from '../ui'
import InvitationClaim from './InvitationClaim'
import { KIND_ORDER } from './kinds'
import { documentOf } from './library'
import type { OpenDocument } from './library'
import LibraryPage, { NotThere } from './LibraryPage'
import NameDocumentDialog from './NameDocumentDialog'
import ShareDialog from './ShareDialog'
import { useBrowse } from './useBrowse'
import { useImport } from './useImport'
import { useLibrary } from './useLibrary'
import { unsavedText } from './useText'
import WorkspaceEditor from './WorkspaceEditor'
import type { OfficeWish } from './WorkspaceEditor'

/**
 * The Workspace and its addresses: /workspace, /workspace/<document>,
 * /workspace/new/<kind>, /workspace/invitation/<id>. It stays while documents
 * are opened and closed, and with it the opened titles, what was searched for,
 * and a running import.
 */
export default function WorkspaceArea() {
  const { t } = useLanguage()
  const { showToast } = useToast()
  const navigate = useNavigate()
  const [first = '', rest = ''] = (useParams()['*'] ?? '').split('/')
  const making = first === 'new'
  const invited = first === 'invitation'
  const id = making || invited ? '' : first
  const { library, state, act } = useLibrary()
  const browse = useBrowse()
  const { goTo } = browse
  const open = useCallback((document: string) => navigate(workspacePath(document)), [navigate])
  const back = useCallback(() => navigate(PLACES.workspace, { replace: true }), [navigate])
  const imports = useImport(library, browse.query.folderId, open)
  const share = useWindow<string>()
  /** What the document was opened for, when that was asked for in the library. */
  const [wish, setWish] = useState<{ id: string; what: OfficeWish } | null>(null)
  const wishTaken = useCallback(() => setWish(null), [])
  const scrolled = useRef(0)

  const naming = useWindow<WorkspaceKind>()
  const { show: askForName, hide: forgetName } = naming
  const wanted = making ? KIND_ORDER.find((k) => k === rest) : undefined
  useEffect(() => { if (wanted) askForName(wanted); else forgetName() }, [wanted, askForName, forgetName])

  const found = id ? documentOf(state, id) : null
  const last = useRef<OpenDocument | null>(null)
  if (typeof found === 'object' && found) last.current = found
  const wasOpen = last.current?.id === id
  // Somebody took it away while something typed here was not saved: it stays on
  // the screen until the person has copied what they need.
  const kept = found === 'gone' && wasOpen && !!unsavedText(id)
  const document = kept ? { ...last.current!, canEdit: false, owner: false } : found
  useEffect(() => {
    if ((making && !wanted) || (invited && !rest)) back()
    if (found === 'waiting') { goTo('shared'); back() }
    // Somebody took it away while it was open: that was said already.
    if (found === 'gone' && !kept) { if (!wasOpen) showToast(t('files.err.notFound'), 'error'); back() }
  }, [making, wanted, invited, rest, found, kept, wasOpen, goTo, back, showToast, t])

  const shared = share.about ? documentOf(state, share.about) : null

  return (
    <>
      {document && typeof document === 'object' && library ? (
        <WorkspaceEditor
          key={id}
          doc={document}
          library={library}
          act={act}
          wish={wish?.id === id ? wish.what : null}
          onWishTaken={wishTaken}
          onBack={() => navigate(PLACES.workspace)}
          onShare={() => share.show(id)}
        />
      ) : document ? <NotThere state={state} library={library} /> : invited ? (
        <InvitationClaim key={rest} id={rest} library={library} state={state} onOpen={(document) => navigate(workspacePath(document), { replace: true })} onBack={back} />
      ) : (
        <LibraryPage
          library={library}
          state={state}
          act={act}
          browse={browse}
          scrolled={scrolled}
          onImport={imports.pick}
          onShare={share.show}
          onOffice={(doc) => {
            setWish({ id: doc.id, what: doc.edit_mode === 'collaborative' ? 'return' : 'convert' })
            open(doc.id)
          }}
        />
      )}

      {naming.about && library && (
        <NameDocumentDialog
          key={`name ${naming.key}`}
          kind={naming.about}
          taken={state.docs?.map((d) => d.title) ?? []}
          open={naming.open}
          onClose={back}
          create={async (title) => {
            const made = await library.create(naming.about!, { title, folder: browse.query.folderId })
            navigate(workspacePath(made), { replace: true })
          }}
        />
      )}
      {shared && typeof shared === 'object' && library && (
        <ShareDialog
          key={`share ${share.key}`}
          doc={shared}
          library={library}
          state={state}
          open={share.open}
          onClose={share.hide}
        />
      )}
      {imports.node}
    </>
  )
}
