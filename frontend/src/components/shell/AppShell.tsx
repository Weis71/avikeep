import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useTheme } from '../../context/AppearanceContext'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { SpacesProvider, useSpaces } from '../../context/SpacesContext'
import { useToast } from '../../context/ToastContext'
import { transfers, type Target } from '../../services/transfers'
import { findPath, PLACES } from '../../utils/places'
import BrandSpinner from '../BrandSpinner'
import ErrorBoundary from '../ErrorBoundary'
import { useCommandPaletteShortcut } from '../command/CommandPalette'
import { useAppCommands } from '../command/useAppCommands'
import { incoming } from '../files/incoming'
import { ItemActionsProvider, useItemActions } from '../files/ItemActions'
import { forgetDocumentTitles } from '../home/documentTitles'
import SearchBar, { type SearchBarHandle } from '../search/SearchBar'
import { Button } from '../ui'
import DropArea from './DropArea'
import FilesPanel from './FilesPanel'
import { MobileTabBar, MobileTopBar } from './MobileNav'
import ProductRail from './ProductRail'
import { PRODUCTS, productOfPath } from './products'
import { ShellContext, type Dropping, type Shell } from './shell'
import TopBar from './TopBar'

const ImportWizard = lazy(() => import('../import/ImportWizard'))
const AdminPanel = lazy(() => import('../admin/AdminPanel'))
// Runs the folder backups that are due while the app is open.
const BackupRunner = lazy(() => import('../backup/BackupRunner'))

/** Home comes with the frame: it is the first page most people see. */
export { default as Home } from '../home/HomeView'

/**
 * The frame around every page: the products, what is inside Files or
 * Administration, search, messages and the account. It stays while pages come
 * and go, and with it what they share: the list of places files can be in, the
 * things one can do with files, and taking files from this device.
 */
export default function AppShell() {
  return (
    <SpacesProvider>
      <ItemActionsProvider>
        <Frame />
      </ItemActionsProvider>
    </SpacesProvider>
  )
}

function Frame() {
  const { t } = useLanguage()
  const { me, can, logout } = useAuth()
  const { byId } = useSpaces()
  const { showToast } = useToast()
  const { isDark, toggleTheme } = useTheme()
  const actions = useItemActions()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const product = productOfPath(pathname)
  const [searching, setSearching] = useState(false)
  const [browsing, setBrowsing] = useState(false)
  const [importing, setImporting] = useState<boolean>() // undefined: not opened yet
  const search = useRef<SearchBarHandle>(null)

  // Files opens again where it was left.
  const [filesPath, setFilesPath] = useState<string>(PLACES.files)
  if (product === 'files' && pathname !== filesPath && !pathname.startsWith(findPath(''))) setFilesPath(pathname)

  const name = product === 'administration' ? t('menu.administration') : t(PRODUCTS.find((p) => p.id === product)!.nameKey)
  useEffect(() => { document.title = `${name} · AVIkeep` }, [name])
  useEffect(() => { setBrowsing(false); setSearching(false) }, [pathname])
  useEffect(() => forgetDocumentTitles, []) // no title that was decrypted outlives the signed-in screen

  // ── Files from this device ─────────────────────────────────────────────────

  const [offered, setOffered] = useState<Dropping>(undefined)
  const mine = useMemo<Target>(() => ({ space: me!.storage.space_id, folder: null, name: t('files.mine') }), [me, t])
  // null: where the person is takes nothing, or is not known yet. It is not put
  // elsewhere instead without their knowing.
  const target = offered === undefined ? mine : offered
  const latest = useRef({ target, actions, refuse: () => {} })
  latest.current = { target, actions, refuse: () => showToast(t('files.err.readOnly'), 'error') }
  const filesInput = useRef<HTMLInputElement>(null)
  const folderInput = useRef<HTMLInputElement | null>(null)
  const take = (input: HTMLInputElement) => {
    // A folder's files say where they were: "Plans/2026/budget.xlsx".
    const files = incoming(Array.from(input.files ?? [], (file) => ({ file, relativePath: file.webkitRelativePath || file.name })))
    input.value = '' // the same file again is a new wish
    if (!files.length) return
    if (latest.current.target) transfers.add(latest.current.target, files)
    else latest.current.refuse()
  }
  const shell = useMemo<Shell>(() => ({
    upload: (what = 'files') => {
      if (latest.current.target) (what === 'folder' ? folderInput : filesInput).current?.click()
      else latest.current.refuse()
    },
    newFolder: () => {
      const { target, actions, refuse } = latest.current
      if (target) actions.newFolder(target)
      else refuse()
    },
    openImport: () => { setBrowsing(false); setImporting(true) },
    offer: setOffered,
  }), [])
  const imported = target ?? mine // the import says where it goes, and asks
  const space = byId(imported.space)

  // ── Search and commands ────────────────────────────────────────────────────

  const commands = useAppCommands({ can, isDark, onToggleTheme: toggleTheme, shell, onSignOut: logout, t })
  useCommandPaletteShortcut(useCallback(() => {
    // The bar at the top is there from 1024 px on.
    if (window.matchMedia('(min-width: 1024px)').matches) search.current?.focus()
    else setSearching((was) => !was)
  }, []))

  const panel = (className: string) => (
    product === 'files' ? <FilesPanel onImport={shell.openImport} className={className} />
      : product === 'administration' && can('overview.view') ? <Suspense fallback={null}><AdminPanel className={className} /></Suspense>
        : null
  )
  const browse = product === 'files' ? t('panel.browseFiles') : product === 'administration' && can('overview.view') ? t('panel.browseAdmin') : null

  return (
    <ShellContext.Provider value={shell}>
      {/* Only the panes scroll. `relative` holds everything that is positioned
          inside, and `overflow-hidden` clips it: a stray element would make
          the whole window scroll. */}
      <div className="relative flex h-screen overflow-hidden transition-colors">
        <a href="#main-content" className="skip-link">{t('common.skipToContent')}</a>

        <MobileTopBar title={name} browse={browse ? { label: browse, onClick: () => setBrowsing(true) } : undefined} onOpenSearch={() => setSearching(true)} />
        <ProductRail active={product} filesPath={filesPath} />
        {panel('hidden lg:flex')}
        <MobileTabBar active={product} filesPath={filesPath} />
        <AnimatePresence>
          {browsing && (
            <>
              <motion.div
                key="behind" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                onClick={() => setBrowsing(false)} className="fixed inset-0 z-40 bg-black/60 lg:hidden"
              />
              <motion.div
                key="panel" initial={{ x: '-100%' }} animate={{ x: 0 }} exit={{ x: '-100%' }} transition={{ type: 'spring', stiffness: 350, damping: 35 }}
                className="fixed inset-y-0 left-0 z-50 flex lg:hidden"
              >
                {panel('w-72')}
              </motion.div>
            </>
          )}
        </AnimatePresence>

        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar ref={search} commands={commands} />
          {/* On phones there is room for the two bars. */}
          <main id="main-content" tabIndex={-1} className="canvas-grid flex min-w-0 flex-1 flex-col overflow-hidden pb-16 pt-12 outline-none lg:pb-0 lg:pt-0">
            {/* What goes wrong in a page leaves the way out of it standing. */}
            <ErrorBoundary label="page" resetKeys={[pathname]}>
              <Suspense fallback={<div className="flex flex-1 items-center justify-center"><BrandSpinner size={40} /></div>}>
                <Outlet />
              </Suspense>
            </ErrorBoundary>
          </main>
        </div>

        <input ref={filesInput} type="file" multiple hidden aria-hidden tabIndex={-1} data-testid="upload-files" onChange={(e) => take(e.currentTarget)} />
        <input
          ref={(el) => { folderInput.current = el; el?.setAttribute('webkitdirectory', '') }}
          type="file" multiple hidden aria-hidden tabIndex={-1} data-testid="upload-folder" onChange={(e) => take(e.currentTarget)}
        />
        <DropArea target={target} active={(product === 'home' || product === 'files') && !importing} />

        <Suspense fallback={null}>
          <BackupRunner />
          {importing !== undefined && (
            <ImportWizard
              open={importing}
              onClose={() => setImporting(false)}
              destination={imported}
              freeBytes={space?.quota_bytes == null ? null : Math.max(0, space.quota_bytes - space.used_bytes - space.reserved_bytes)}
            />
          )}
        </Suspense>

        <AnimatePresence>
          {searching && (
            <motion.div
              role="dialog" aria-modal="true" aria-label={t('search.label')}
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }}
              className="fixed inset-0 z-[150] flex flex-col overflow-y-auto bg-[var(--bg-base)] px-4 pb-4 pt-3"
            >
              <div className="flex items-start gap-2">
                <SearchBar variant="panel" autoFocus className="min-w-0 flex-1" commands={commands} onDone={() => setSearching(false)} />
                <Button variant="ghost" onClick={() => setSearching(false)}>{t('common.cancel')}</Button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </ShellContext.Provider>
  )
}
