import { Download, Info, UserPlus } from 'lucide-react'
import { itemsApi, type Item } from '../../api'
import { useLanguage } from '../../context/LanguageContext'
import { useFormat } from '../../context/PreferencesContext'
import { formatBytes } from '../../utils/format'
import { IconButton } from '../ui'
import FileViewer from './FileViewer'
import { useItemActions } from './ItemActions'
import { canManage } from './names'

/** Shows a file on the whole screen, with what can be done with it. */
export default function PreviewDialog({ open, item, among, onShow, onClose }: {
  open: boolean
  item: Item
  among: readonly Item[]
  onShow: (item: Item) => void
  onClose: () => void
}) {
  const { t } = useLanguage()
  const fmt = useFormat()
  const actions = useItemActions()
  const download = () => actions.download([item])
  return (
    <FileViewer
      open={open}
      file={item}
      among={among}
      onShow={onShow}
      onClose={onClose}
      source={{
        // The version makes a new address after the file was changed.
        address: `${itemsApi.contentAddress(item.id)}?v=${item.version}`,
        begin: async (most, signal) => (await itemsApi.content(item.id, signal, most)).data,
        onDownload: download,
      }}
      description={`${formatBytes(item.size)} · ${fmt.dateTime(item.updated_at)}${item.updated_by ? ` · ${item.updated_by}` : ''}`}
      actions={(
        <>
          {canManage(item) && !item.visit && <IconButton size="sm" label={t('action.share')} onClick={() => actions.share({ item })}><UserPlus className="h-4 w-4" /></IconButton>}
          <IconButton size="sm" label={t('files.details')} onClick={() => actions.details(item)}><Info className="h-4 w-4" /></IconButton>
          <IconButton size="sm" label={t('action.download')} onClick={download}><Download className="h-4 w-4" /></IconButton>
        </>
      )}
    />
  )
}
