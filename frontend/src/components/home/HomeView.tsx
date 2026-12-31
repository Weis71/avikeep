import { useMemo, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion, useReducedMotion } from 'framer-motion'
import { ChevronDown, CloudDownload, FolderPlus, Plus, ShieldCheck, Upload, UploadCloud } from 'lucide-react'
import { itemsApi, type Item } from '../../api'
import { useAccountKey } from '../../context/AccountKeyContext'
import { useAppearance } from '../../context/AppearanceContext'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { usePages, type Page } from '../../hooks/usePages'
import { useFilesChanged } from '../../services/fileChanges'
import { newDocumentPath, PLACES, workspacePath } from '../../utils/places'
import BrandKnot from '../BrandKnot'
import BulkBar from '../files/BulkBar'
import { useItemActions } from '../files/ItemActions'
import ItemTable from '../files/ItemTable'
import { useSelection } from '../files/useSelection'
import { useShell } from '../shell/shell'
import { Button, Dropdown, EmptyState } from '../ui'
import { KIND_META, KIND_ORDER } from '../workspace/kinds'
import KindIcon from '../workspace/KindIcon'
import GetStartedChecklist from './GetStartedChecklist'
import { ContinueEditing, ProtectionCard, SectionHeading, SectionLink, StarredCard, VaultCard } from './HomeCards'
import { firstName, greetingKey, type ChecklistId } from './homeLogic'
import StorageCard from './StorageCard'
import { useHomeData } from './useHomeData'

const SECURITY = `${PLACES.settings}?section=security`

/**
 * Home — where the app opens: a greeting, the two first actions, and one look
 * at everything that matters (storage, protection, the Vault, what was edited
 * and uploaded last). The recent files are the table every page of Files uses,
 * so everything that can be done with a file there can be done here.
 */
export default function HomeView() {
  const navigate = useNavigate()
  const { me } = useAuth()
  const user = me!.user
  const { getAccountKey } = useAccountKey()
  const { t, currentLanguage } = useLanguage()
  const shell = useShell()
  const actions = useItemActions()
  const data = useHomeData(user.id, me!.storage.space_id, getAccountKey)
  const recent = usePages<Item, Page<Item>>('recent', async () => ({ items: (await itemsApi.recent(20)).data.items, more: false }))
  const starred = usePages<Item, Page<Item>>('starred', async () => ({ items: (await itemsApi.starred()).data.items, more: false }))
  useFilesChanged(() => { recent.reload(); starred.reload() })
  const selection = useSelection(recent.items)

  const now = new Date()
  const name = firstName(user.full_name)
  const greeting = name ? t(greetingKey(now.getHours(), true), { name }) : t(greetingKey(now.getHours(), false))
  const dateLabel = useMemo(() => {
    try {
      return new Intl.DateTimeFormat(currentLanguage, { weekday: 'long', day: 'numeric', month: 'long' }).format(now)
    } catch {
      return ''
    }
    // The date only needs to follow the language; a Home left open past
    // midnight is refreshed by the next visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentLanguage])

  const createDocument = (kind: (typeof KIND_ORDER)[number]) => navigate(newDocumentPath(kind))
  const checklistFacts = {
    totpEnabled: user.totp_enabled,
    passkeyCount: data.passkeyCount,
    hasFiles: data.insights.status === 'ready' ? data.insights.data.file_count > 0 : null,
    hasDocuments: data.docs.status === 'ready' ? data.docs.data.length > 0 : null,
  }
  const actOnStep = (id: ChecklistId) => {
    if (id === 'twoStep' || id === 'passkey') navigate(SECURITY)
    else if (id === 'upload') shell.upload()
    else createDocument('document')
  }

  const newItems = [
    { id: 'folder', label: t('action.newFolder'), icon: <FolderPlus className="h-4 w-4" />, onSelect: shell.newFolder },
    ...KIND_ORDER.map((kind, i) => ({
      id: kind,
      label: t(KIND_META[kind].labelKey),
      icon: <KindIcon kind={kind} size={18} />,
      onSelect: () => createDocument(kind),
      separatorBefore: i === 0,
    })),
    { id: 'import', label: t('import.cmd'), icon: <CloudDownload className="h-4 w-4" />, onSelect: shell.openImport, separatorBefore: true },
  ]

  return (
    // overflow-x hidden: the light behind the greeting is wider than the page
    // on purpose (it bleeds to the edges); without it a phone could drag Home
    // a few pixels sideways.
    <div className="flex-1 overflow-y-auto overflow-x-hidden [scrollbar-gutter:stable]">
      <div className="mx-auto w-full max-w-[1200px] px-5 pb-16 sm:px-8">
        {/* ── Hero ── */}
        <header className="relative isolate pb-8 pt-10 sm:pt-14">
          {/* The light this page sits in: a slow drift behind the greeting
              (index.css .home-light), off under Midnight, Reduce motion and the
              in-app animations switch. */}
          <div className="home-light pointer-events-none absolute -left-[12%] -top-24 -z-10 h-[460px] w-[124%]" aria-hidden />
          <BrandKnot className="pointer-events-none absolute -right-4 -top-2 -z-10 hidden h-[280px] w-[280px] text-content opacity-[0.05] md:block" />

          {dateLabel && <p className="eyebrow">{dateLabel}</p>}
          <h1 className="mt-2 text-[2rem] font-semibold leading-[1.1] tracking-[-0.03em] text-content sm:text-display sm:tracking-[-0.032em]">
            {greeting}
          </h1>
          <p className="mt-3 flex max-w-xl items-start gap-2 text-sm leading-relaxed text-content-secondary">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden />
            {t('home.subtitle')}
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <Button id="upload-btn" variant="primary" size="lg" onClick={() => shell.upload()} leadingIcon={<Upload className="h-4 w-4" />}>
              {t('action.upload')}
            </Button>
            <Dropdown
              align="start"
              label={t('home.newMenu')}
              items={newItems}
              trigger={(p) => (
                <Button {...p} variant="secondary" size="lg" leadingIcon={<Plus className="h-4 w-4" />} trailingIcon={<ChevronDown className="h-3.5 w-3.5 text-content-tertiary" />}>
                  {t('home.new')}
                </Button>
              )}
            />
          </div>
        </header>

        <div className="flex flex-col gap-10">
          <Reveal i={0}>
            <GetStartedChecklist userId={user.id} facts={checklistFacts} onAct={actOnStep} />
          </Reveal>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            <Reveal i={1} className="flex"><div className="flex w-full flex-col [&>*]:flex-1"><StorageCard insights={data.insights} onOpenLens={() => navigate(PLACES.lens)} /></div></Reveal>
            <Reveal i={2} className="flex">
              <div className="flex w-full flex-col [&>*]:flex-1">
                <ProtectionCard
                  totpEnabled={user.totp_enabled}
                  passkeyCount={data.passkeyCount}
                  recoveryKeyMade={user.recovery_key_set_at}
                  onReview={() => navigate(SECURITY)}
                />
              </div>
            </Reveal>
            <Reveal i={3} className="flex md:col-span-2 xl:col-span-1">
              <div className="flex w-full flex-col [&>*]:flex-1"><VaultCard onOpen={() => navigate(PLACES.vault)} /></div>
            </Reveal>
          </div>

          <Reveal i={4}>
            <ContinueEditing docs={data.docs} onOpen={(id) => navigate(workspacePath(id))} onOpenWorkspace={() => navigate(PLACES.workspace)} />
          </Reveal>

          {/* Recent gets the full width: the table's columns are sized for it. */}
          <Reveal i={5}>
            <div className="flex flex-col gap-10">
              <section aria-labelledby="home-recent-title" className="min-w-0">
                <SectionHeading
                  id="home-recent-title"
                  title={t('home.recent.title')}
                  action={<SectionLink onClick={() => navigate(PLACES.files)}>{t('home.recent.all')}</SectionLink>}
                />
                {/* The table brings the Files pages' own side padding; cancel it here. */}
                <div className="-mx-5 -mb-8 sm:-mx-8">
                  <BulkBar selection={selection} />
                  <ItemTable
                    items={recent.items}
                    selection={selection}
                    loading={recent.loading}
                    error={recent.error}
                    onRetry={recent.reload}
                    more={false}
                    busy={recent.busy}
                    onMore={recent.loadMore}
                    places
                    people
                    empty={(
                      <div className="rounded-xl border border-line bg-surface">
                        <EmptyState
                          size="sm"
                          icon={<UploadCloud className="h-5 w-5" />}
                          title={t('home.recent.empty')}
                          action={<Button variant="secondary" size="sm" onClick={() => shell.upload()} leadingIcon={<Upload className="h-3.5 w-3.5" />}>{t('action.upload')}</Button>}
                        />
                      </div>
                    )}
                  />
                </div>
              </section>
              {/* Without an answer nothing is said about what is starred. */}
              {(starred.items.length > 0 || !starred.error) && (
                <StarredCard items={starred.items} loading={starred.loading} onOpen={(it) => actions.open(it, starred.items)} onViewAll={() => navigate(PLACES.starred)} />
              )}
            </div>
          </Reveal>
        </div>
      </div>
    </div>
  )
}

/** Calm entrance: fade and a 4px rise, 30ms apart, at most six steps. */
function Reveal({ i, children, className }: { i: number; children: ReactNode; className?: string }) {
  const reduce = useReducedMotion()
  const { animations } = useAppearance()
  if (reduce || !animations) return <div className={className}>{children}</div>
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, delay: Math.min(i, 5) * 0.03, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  )
}
