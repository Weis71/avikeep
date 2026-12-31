// workspace/office.ts — a Workspace document as an Office file.
//
// It is made in the browser, because only the browser can read the document:
// for the Office editor, which gets the document once its owner decides that
// the server may read it, and for a file somebody wants to have.

import { buildDocx } from './docx'
import { localProvider } from './localProvider'
import type { DocumentBody, PresentationBody, SpreadsheetBody } from './localProvider'
import type { WorkspaceKind } from './provider'
import { buildPptxFromDeck } from './slides/exportPptx'
import { buildWorkbook, resolveFormulas, rowsToCsv } from './writeWorkbook'
import { usedSize, cellKey } from './formula'

/** What the server takes for the Office editor. */
export type OfficeFormat = 'docx' | 'xlsx' | 'csv' | 'pptx'

/** A sheet's cells as rows, as far as it is filled. */
export function rowsOf({ cells }: Pick<SpreadsheetBody, 'cells'>): string[][] {
  const { rows, cols } = usedSize(cells)
  return Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => cells[cellKey(r, c)] ?? ''))
}

/** The Office file of a document. */
export function buildOfficeFile(kind: WorkspaceKind, model: unknown): { blob: Blob; format: OfficeFormat } {
  // Checked again here: the writers trust what they are given.
  const body = localProvider.normalizeModel(kind, model)
  switch (kind) {
    case 'document': return { blob: buildDocx((body as DocumentBody).html), format: 'docx' }
    case 'spreadsheet': return { blob: buildWorkbook([{ name: 'Sheet1', rows: rowsOf(body as SpreadsheetBody), header: false }]), format: 'xlsx' }
    case 'presentation': return { blob: buildPptxFromDeck(body as PresentationBody), format: 'pptx' }
  }
}

/** A sheet as CSV, with the results of its formulas. */
export const buildCsv = (sheet: SpreadsheetBody): Blob =>
  new Blob([rowsToCsv(resolveFormulas(rowsOf(sheet)))], { type: 'text/csv' })
