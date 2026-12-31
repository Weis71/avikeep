import { useState } from 'react'
import { Check, Copy, Download } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import { saveTextFile } from '../../utils/saveTextFile'
import { Button } from '../ui'

/** New backup codes. The server keeps only their hashes, so this is the one
 *  time they can be read: whoever shows this must not close it by itself. */
export default function BackupCodesPanel({ codes }: { codes: string[] }) {
  const { t } = useLanguage()
  const [copied, setCopied] = useState(false)
  const text = codes.join('\n')

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch { /* no clipboard here: the codes can still be selected */ }
  }

  return (
    <div data-testid="backup-codes">
      <div className="grid select-all grid-cols-2 gap-x-4 gap-y-2 rounded-xl border border-line bg-surface-elevated p-4 font-mono text-sm tracking-wide text-content">
        {codes.map((code) => <span key={code}>{code}</span>)}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button className="flex-auto" onClick={copy} leadingIcon={copied ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}>
          {copied ? t('backupCodes.copied') : t('backupCodes.copy')}
        </Button>
        <Button
          className="flex-auto"
          leadingIcon={<Download className="h-4 w-4" />}
          onClick={() => saveTextFile('backup-codes.txt', `${t('backupCodes.title')} (${window.location.host})\n\n${text}\n`)}
        >
          {t('backupCodes.download')}
        </Button>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-content-tertiary">{t('backupCodes.hint')}</p>
    </div>
  )
}
