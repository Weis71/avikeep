import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronRight, Download, FolderOpen } from 'lucide-react'
import { visitorApi, type OpenedLink, type VisitorFolder, type VisitorItem } from '../../api'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { useToast } from '../../context/ToastContext'
import { usePages } from '../../hooks/usePages'
import { useSlow } from '../../hooks/useSlow'
import { fileErrorText } from '../../utils/fileError'
import { formatBytes } from '../../utils/format'
import { refusalOf } from '../../utils/refusal'
import { saveAddress } from '../../utils/saveAddress'
import FileView, { type FileSource } from '../files/FileView'
import FileViewer from '../files/FileViewer'
import { ItemGlyph } from '../files/FileTypeIcon'
import { Badge, Button, EmptyState, IconButton, Notice, Spinner, cn } from '../ui'

/** A folder on the way down from what the link shares. */
export interface Step { id: string; name: string }

interface Props {
  link: OpenedLink
  way: Step[]
  onWay: (way: Step[]) => void
  onChanged: (link: OpenedLink) => void
  /** The server does not let this visit go on. */
  onLost: () => void
}

/** Whether a refusal is about the link as a whole. */
const isLost = (err: unknown) => ['LINK_CLOSED', 'LINK_REOPEN', 'MAINTENANCE_MODE'].includes(refusalOf(err).code)

/** The file or the folder behind a public link, once it is open. */
export default function OpenLink({ link, way, onWay, onChanged, onLost }: Props) {
  const { t } = useLanguage()
  const fmt = useFormat()
  const { showToast } = useToast()
  const [busy, setBusy] = useState('')
  const { item } = link
  const usedUp = link.downloads_left === 0
  const mayDownload = link.may_download && !usedUp

  /** Asks first whether the link still opens: the browser would show a refused
   *  download as a broken one. */
  const download = async (address: string) => {
    if (busy) return
    setBusy(address)
    try {
      const { data } = await visitorApi.get(link.id)
      saveAddress(address)
      onChanged(data.downloads_left === null ? data : { ...data, downloads_left: data.downloads_left - 1 })
    } catch (err) {
      if (isLost(err)) onLost()
      else showToast(fileErrorText(err, t), 'error')
    } finally {
      setBusy('')
    }
  }
  const sourceOf = (file: VisitorItem): FileSource => ({
    address: visitorApi.contentAddress(link.id, file.id),
    begin: async (most, signal) => (await visitorApi.begin(link.id, file.id, most, signal)).data,
    onDownload: mayDownload ? () => void download(visitorApi.downloadAddress(link.id, file.id)) : null,
  })

  const here = way[way.length - 1]?.id ?? item.id
  const whole = item.kind === 'folder' ? visitorApi.archiveAddress(link.id, here === item.id ? undefined : here) : visitorApi.downloadAddress(link.id, item.id)
  const facts = [
    t('link.by', { who: link.maker }),
    link.company,
    ...(item.kind === 'file' ? [formatBytes(item.size)] : []),
    ...(link.expires_at ? [t('link.until', { date: fmt.date(link.expires_at) })] : []),
  ]

  return (
    <>
      <div className="flex flex-wrap items-start gap-x-6 gap-y-4" data-testid="open-link">
        <div className="flex min-w-0 flex-1 items-start gap-3.5">
          <div className="mt-1"><ItemGlyph item={item} /></div>
          <div className="min-w-0">
            {link.label && <p className="eyebrow mb-1">{link.label}</p>}
            <h1 className="break-words text-xl font-semibold tracking-tight text-content sm:text-2xl">{item.name}</h1>
            <p className="mt-1 text-sm text-content-tertiary">{facts.join(' · ')}</p>
            {(!link.may_download || link.downloads_left !== null) && (
              <p className="mt-2">
                {link.may_download
                  ? <Badge tone={usedUp ? 'neutral' : 'info'}>{t('link.left', { count: link.downloads_left! })}</Badge>
                  : <Badge tone="neutral">{t('share.link.viewOnly')}</Badge>}
              </p>
            )}
          </div>
        </div>
        {link.may_download && (
          <Button variant="primary" size="lg" id="link-download" leadingIcon={<Download className="h-4 w-4" />} disabled={usedUp} loading={busy === whole} onClick={() => void download(whole)}>
            {t(item.kind === 'folder' ? 'link.downloadAll' : 'action.download')}
          </Button>
        )}
      </div>
      {usedUp && <div className="mt-5"><Notice tone="info">{t('link.lastTaken')}</Notice></div>}
      {item.kind === 'folder'
        ? <Folder link={link} way={way} onWay={onWay} onLost={onLost} sourceOf={sourceOf} busy={busy} />
        : link.may_view
          ? (
            <div className="relative mt-6 min-h-[22rem] flex-1 overflow-hidden rounded-2xl border border-line bg-surface">
              <div className="absolute inset-0"><FileView key={item.id} file={item} source={sourceOf(item)} /></div>
            </div>
          )
          : !usedUp && <p className="mt-5 text-sm text-content-tertiary">{t('link.countsDownloads')}</p>}
    </>
  )
}

const CELL_BUTTON = 'grid h-9 w-9 place-items-center rounded-lg text-content-tertiary transition-colors duration-fast hover:bg-surface-hover hover:text-content disabled:opacity-50'

function Folder({ link, way, onWay, onLost, sourceOf, busy }: Pick<Props, 'link' | 'way' | 'onWay' | 'onLost'> & { sourceOf: (file: VisitorItem) => FileSource; busy: string }) {
  const { t } = useLanguage()
  const fmt = useFormat()
  const here = way[way.length - 1]?.id ?? link.item.id
  const list = usePages<VisitorItem, VisitorFolder>(`${link.id} ${here}`, async (offset, limit, signal) => (await visitorApi.folder(link.id, { folder: here, offset, limit, signal })).data, 200)
  const [shown, setShown] = useState<VisitorItem | null>(null)
  const [open, setOpen] = useState(false)
  const slow = useSlow(list.loading)

  const lost = useRef(onLost)
  lost.current = onLost
  useEffect(() => { if (list.error && isLost(list.error)) lost.current() }, [list.error])
  useEffect(() => { setOpen(false) }, [here])

  const files = list.items.filter((i) => i.kind === 'file')
  const show = useCallback((file: VisitorItem) => { setShown(file); setOpen(true) }, [])
  const choose = (it: VisitorItem) => {
    if (it.kind === 'folder') onWay([...way, { id: it.id, name: it.name }])
    else if (link.may_view) show(it)
    else sourceOf(it).onDownload?.()
  }
  const steps: Step[] = [{ id: link.item.id, name: link.item.name }, ...way]
  const gone = !!list.error && refusalOf(list.error).status === 404

  return (
    <div className="mt-6">
      {way.length > 0 && (
        <nav aria-label={t('files.way')} className="mb-3 flex flex-wrap items-center gap-1 text-sm">
          {steps.map((s, i) => (
            <span key={s.id} className="flex min-w-0 items-center gap-1">
              {i > 0 && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-content-muted" aria-hidden />}
              {i < steps.length - 1
                ? <button type="button" onClick={() => onWay(way.slice(0, i))} className="max-w-[16rem] truncate rounded-md px-1.5 py-0.5 text-content-tertiary transition-colors hover:bg-surface-hover hover:text-content">{s.name}</button>
                : <span aria-current="page" className="max-w-[20rem] truncate px-1.5 py-0.5 font-medium text-content">{s.name}</span>}
            </span>
          ))}
        </nav>
      )}
      {!!list.error && !isLost(list.error) && (
        <div className="mb-4">
          <Notice tone="warning" action={gone
            ? <Button size="sm" onClick={() => onWay([])} disabled={way.length === 0}>{t('link.toTop')}</Button>
            : <Button size="sm" onClick={list.reload} loading={list.busy}>{t('common.retry')}</Button>}
          >
            {gone ? t('link.folderGone') : fileErrorText(list.error, t)}
          </Notice>
        </div>
      )}
      {list.loading && slow && <div className="flex justify-center py-16"><Spinner size="lg" /></div>}
      {!list.loading && !list.error && list.items.length === 0 && <EmptyState icon={<FolderOpen className="h-6 w-6" />} title={t('files.emptyLook')} />}
      {list.items.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-line bg-surface [box-shadow:var(--surface-highlight),var(--shadow-sm)]">
          <table className="w-full table-fixed text-left">
            <thead className="border-b border-line-subtle bg-[var(--bg-glass)]">
              <tr>
                <th scope="col" className="eyebrow px-4 py-2.5">{t('table.name')}</th>
                <th scope="col" className="eyebrow hidden w-[20%] px-4 py-2.5 md:table-cell">{t('table.modified')}</th>
                <th scope="col" className="eyebrow hidden w-[14%] px-4 py-2.5 sm:table-cell">{t('table.size')}</th>
                {link.may_download && <th scope="col" className="w-14 px-2 py-2.5"><span className="sr-only">{t('table.actions')}</span></th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {list.items.map((it) => {
                const source = it.kind === 'file' ? sourceOf(it) : null
                return (
                  <tr key={it.id} data-item={it.id} className="transition-colors hover:bg-surface-hover">
                    <td className="max-w-0 px-4 py-2.5">
                      <div className="flex min-w-0 items-center gap-3">
                        <ItemGlyph item={it} />
                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            title={it.name}
                            // Without a preview and without downloads left there is nothing to open.
                            disabled={it.kind === 'file' && !link.may_view && !source?.onDownload}
                            onClick={() => choose(it)}
                            className="block max-w-full truncate rounded-sm text-left text-sm font-medium text-content outline-offset-2 enabled:hover:underline"
                          >
                            {it.name}
                          </button>
                          <span className="num mt-0.5 block truncate text-xs text-content-tertiary sm:hidden">{it.kind === 'file' && `${formatBytes(it.size)} · `}{fmt.date(it.updated_at)}</span>
                        </div>
                      </div>
                    </td>
                    <td className="hidden truncate px-4 py-3 text-sm text-content-tertiary md:table-cell" title={fmt.dateTime(it.updated_at)}>{fmt.date(it.updated_at)}</td>
                    <td className="num hidden px-4 py-3 text-sm text-content-secondary sm:table-cell">{it.kind === 'file' ? formatBytes(it.size) : '—'}</td>
                    {link.may_download && (
                      <td className="px-2 py-1.5">
                        {source && (
                          <button type="button" className={cn(CELL_BUTTON, 'ml-auto')} disabled={!source.onDownload || !!busy} onClick={() => source.onDownload?.()} title={t('action.download')} aria-label={t('files.downloadNamed', { name: it.name })}>
                            <Download className="h-4 w-4" aria-hidden />
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {list.more && <div className="mt-4 flex justify-center"><Button onClick={list.loadMore} loading={list.busy}>{t('common.showMore')}</Button></div>}
      {shown && (
        <FileViewer
          open={open}
          file={shown}
          among={files}
          source={sourceOf(shown)}
          description={`${formatBytes(shown.size)} · ${fmt.dateTime(shown.updated_at)}`}
          onShow={show}
          onClose={() => setOpen(false)}
          actions={sourceOf(shown).onDownload && <IconButton size="sm" label={t('action.download')} onClick={() => sourceOf(shown).onDownload?.()}><Download className="h-4 w-4" /></IconButton>}
        />
      )}
    </div>
  )
}
