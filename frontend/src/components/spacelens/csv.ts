/**
 * The Space Lens report as CSV: one row per file, largest first.
 *
 * Built in the browser from what the page already has; no request is made.
 * Cells go through csvCell, which neutralises spreadsheet formulas in file
 * names. Dates are the server's ISO timestamps, which every spreadsheet sorts
 * and parses the same way whatever the reader's language.
 */
import type { TranslationKey } from '../../i18n'
import type { Translate } from '../../utils/accountError'
import { saveTextFile } from '../../utils/saveTextFile'
import { toCsv, type LensIndex } from '../../utils/spaceLensAnalysis'
import { bytes } from './format'

export function buildReportCsv(index: LensIndex, t: Translate): string {
  const yes = t('lens.csv.yes')
  const no = t('lens.csv.no')
  const header = [
    t('lens.csv.path'), t('lens.csv.name'), t('lens.csv.type'), t('lens.csv.format'), t('lens.csv.bytes'), t('lens.csv.size'),
    t('lens.csv.added'), t('lens.csv.changed'), t('lens.csv.starred'), t('lens.csv.shared'),
  ]
  const paths = new Map<string | null, string>()
  const pathOf = (id: string | null) => {
    let p = paths.get(id)
    if (p === undefined) paths.set(id, p = index.path(id) || t('lens.map.root'))
    return p
  }
  const rows = index.files.map((f) => [
    pathOf(f.folderId), f.name, t(`lens.cat.${f.category}` as TranslationKey), f.ext, f.size, bytes(f.size),
    f.createdAt, f.updatedAt, f.starred ? yes : no, f.shared ? yes : no,
  ])
  return toCsv([header, ...rows])
}

/** The mark at the start makes Excel read accents and Cyrillic correctly. */
export const downloadCsv = (csv: string, fileName: string) => saveTextFile(fileName, `\uFEFF${csv}`, 'text/csv')
