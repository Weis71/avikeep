import { useRef, useState } from 'react'
import { Download, Upload, AlertTriangle, FileText, Check, Loader2 } from 'lucide-react'
import { Modal } from '../ui'
import { parseCSV, csvRowsToItems, exportVaultJSON, parseVaultExportJSON, downloadTextFile, type ImportedItem } from '../../utils/vaultImportExport'
import type { DecryptedItem, DecryptedFolder } from '../VaultDashboard'
import type { TranslationKey } from '../../i18n'
import type { TranslationParams } from '../../context/LanguageContext'

type Mode = 'import' | 'export'

interface Props {
  items: DecryptedItem[]
  folders: DecryptedFolder[]
  onImport: (parsed: ImportedItem[]) => Promise<void>
  /** The plaintext export asks for the PIN again unless the Vault was
   * unlocked moments ago. True once it was. */
  ensureFresh: () => Promise<boolean>
  onClose: () => void
  t: (k: TranslationKey, params?: TranslationParams) => string
}

export default function VaultImportExportModal({ open, ...props }: Props & { open: boolean }) {
  // What was read from a file is forgotten when the window closes: its content goes with it.
  return (
    <Modal open={open} onClose={props.onClose} title={props.t('vault.io.title')}>
      <ImportExport {...props} />
    </Modal>
  )
}

function ImportExport({ items, folders, onImport, ensureFresh, onClose, t }: Props) {
  const [mode, setMode] = useState<Mode>('import')
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Import state
  const [parsed, setParsed] = useState<ImportedItem[] | null>(null)
  const [parseError, setParseError] = useState('')
  const [importing, setImporting] = useState(false)
  const [importDone, setImportDone] = useState(0)

  // Export state
  const [exportConfirmed, setExportConfirmed] = useState(false)

  const handleFile = async (file: File) => {
    setParseError('')
    setParsed(null)
    try {
      const text = await file.text()
      const looksJson = file.name.toLowerCase().endsWith('.json') || text.trim().startsWith('{')
      const result = looksJson ? parseVaultExportJSON(text) : csvRowsToItems(parseCSV(text))
      if (result.length === 0) { setParseError(t('vault.io.emptyFile')); return }
      setParsed(result)
    } catch {
      setParseError(t('vault.io.parseFailed'))
    }
  }

  const runImport = async () => {
    if (!parsed || importing) return
    setImporting(true)
    try {
      await onImport(parsed)
      setImportDone(parsed.length)
    } catch {
      setParseError(t('vault.io.importFailed'))
    } finally {
      setImporting(false)
    }
  }

  const [exporting, setExporting] = useState(false)
  const runExport = async () => {
    if (exporting) return
    setExporting(true)
    let fresh = false
    try {
      fresh = await ensureFresh()
    } finally {
      setExporting(false)
    }
    if (!fresh) return
    const json = exportVaultJSON(items, folders)
    const stamp = new Date().toISOString().slice(0, 10)
    downloadTextFile(`avikeep-vault-export-${stamp}.json`, json, 'application/json')
  }

  return (
    <>
      {/* Mode tabs */}
      <div className="flex gap-1">
        {(['import', 'export'] as Mode[]).map((m) => (
          <button
            key={m}
            onClick={() => setMode(m)}
            className={`flex-1 flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-colors ${
              mode === m ? 'bg-[color:var(--btn-primary-bg)] text-[color:var(--btn-primary-fg)]' : 'text-content-secondary hover:bg-surface-elevated'
            }`}
            aria-pressed={mode === m}
          >
            {m === 'import' ? <Upload className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
            {t(m === 'import' ? 'vault.io.import' : 'vault.io.export')}
          </button>
        ))}
      </div>

      <div className="space-y-4 pt-4">
        {mode === 'import' ? (
          importDone > 0 ? (
            <div className="flex flex-col items-center gap-2 py-6 text-center">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-500/10">
                <Check className="h-5 w-5 text-success" />
              </span>
              <p className="text-sm font-medium dark:text-white text-gray-900">{t('vault.io.importSuccess', { count: importDone })}</p>
              <button onClick={onClose} className="mt-2 px-4 py-2 rounded-xl text-sm font-semibold bg-[color:var(--btn-primary-bg)] text-[color:var(--btn-primary-fg)] hover:bg-[color:var(--btn-primary-hover)]">
                {t('vault.io.close')}
              </button>
            </div>
          ) : (
            <>
              <p className="text-xs leading-relaxed dark:text-gray-400 text-gray-600">{t('vault.io.importHint')}</p>
              <input
                ref={fileInputRef} type="file" accept=".csv,.json" className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); e.target.value = '' }}
              />
              <button
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed dark:border-white/10 border-gray-300 py-6 dark:text-gray-400 text-gray-600 dark:hover:bg-white/5 hover:bg-gray-50 transition-colors"
              >
                <FileText className="h-6 w-6" />
                <span className="text-xs font-medium">{t('vault.io.chooseFile')}</span>
              </button>
              {parseError && <p className="text-xs text-danger">{parseError}</p>}
              {parsed && (
                <div className="rounded-xl border dark:border-white/10 border-gray-200 p-3 space-y-2">
                  <p className="text-xs font-semibold dark:text-gray-200 text-gray-800">{t('vault.io.previewCount', { count: parsed.length })}</p>
                  <ul className="space-y-1 max-h-32 overflow-y-auto">
                    {parsed.slice(0, 5).map((it, i) => (
                      <li key={i} className="flex items-center justify-between text-xs dark:text-gray-400 text-gray-600">
                        <span className="truncate">{it.payload.name}</span>
                        {it.payload.password && <span className="shrink-0 font-mono text-2xs text-gray-500">••••••••</span>}
                      </li>
                    ))}
                  </ul>
                  <button
                    onClick={runImport}
                    disabled={importing}
                    className="flex w-full items-center justify-center gap-2 rounded-xl py-2 text-sm font-semibold disabled:opacity-60 bg-[color:var(--btn-primary-bg)] text-[color:var(--btn-primary-fg)] hover:bg-[color:var(--btn-primary-hover)]"
                  >
                    {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                    {t('vault.io.importCount', { count: parsed.length })}
                  </button>
                </div>
              )}
            </>
          )
        ) : (
          <>
            <div className="flex items-start gap-3 rounded-xl border border-amber-500/10 bg-amber-500/5 p-3.5">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-warning" />
              <p className="text-xs leading-relaxed text-content-secondary">{t('vault.io.exportWarning')}</p>
            </div>
            <label className="flex items-start gap-2.5 text-xs dark:text-gray-400 text-gray-600 cursor-pointer">
              <input
                type="checkbox" checked={exportConfirmed}
                onChange={(e) => setExportConfirmed(e.target.checked)}
                className="mt-0.5 accent-[var(--color-accent)]"
              />
              {t('vault.io.exportConfirm')}
            </label>
            <button
              onClick={() => void runExport()}
              disabled={!exportConfirmed || exporting}
              className="flex w-full items-center justify-center gap-2 rounded-xl py-2 text-sm font-semibold disabled:opacity-40 disabled:cursor-not-allowed bg-[color:var(--btn-primary-bg)] text-[color:var(--btn-primary-fg)] hover:bg-[color:var(--btn-primary-hover)]"
            >
              <Download className="h-4 w-4" /> {t('vault.io.exportCount', { count: items.length })}
            </button>
          </>
        )}
      </div>
    </>
  )
}
