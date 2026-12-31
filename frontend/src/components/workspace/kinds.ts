// workspace/kinds.ts — one source of truth for how each document kind looks.
//
// Icon, label and colour live together so the library card, the create tile,
// the filter chip and the editor header can never disagree about what a
// spreadsheet looks like.
//
// Colours are the semantic state tokens (info / success / warning) rather than
// hand-picked hexes. That is what makes the kind colours correct in light mode
// for free: index.css defines a *darker* variant of each in [data-theme='light']
// so they stay legible on white, and the same class does the right thing in
// both themes without a `dark:` override anywhere.

import { IconDocument, IconSpreadsheet, IconPresentation } from './icons'
import type { WorkspaceIconType } from './icons'
import type { TranslationKey } from '../../i18n'
import type { WorkspaceKind } from '../../utils/workspace/provider'

export interface KindMeta {
  icon: WorkspaceIconType
  labelKey: TranslationKey
  /** Plural, for filter chips. */
  pluralKey: TranslationKey
  /** Solid foreground — icons and accents. */
  fg: string
  /** Tinted background for the icon tile. */
  bg: string
  /** Hairline that matches the tint. */
  border: string
  /** Solid SVG stroke, for the overview donut's arcs. */
  stroke: string
  /** Solid dot, for legends. */
  dot: string
}

export const KIND_META: Record<WorkspaceKind, KindMeta> = {
  document: {
    icon: IconDocument,
    labelKey: 'workspace.kind.document',
    pluralKey: 'workspace.kind.documents',
    fg: 'text-info',
    bg: 'bg-info-soft',
    border: 'border-info-border',
    stroke: 'stroke-info',
    dot: 'bg-info',
  },
  spreadsheet: {
    icon: IconSpreadsheet,
    labelKey: 'workspace.kind.spreadsheet',
    pluralKey: 'workspace.kind.spreadsheets',
    fg: 'text-success',
    bg: 'bg-success-soft',
    border: 'border-success-border',
    stroke: 'stroke-success',
    dot: 'bg-success',
  },
  presentation: {
    icon: IconPresentation,
    labelKey: 'workspace.kind.presentation',
    pluralKey: 'workspace.kind.presentations',
    fg: 'text-warning',
    bg: 'bg-warning-soft',
    border: 'border-warning-border',
    stroke: 'stroke-warning',
    dot: 'bg-warning',
  },
}

/** Creation order, and the order kinds appear everywhere in the UI. */
export const KIND_ORDER: readonly WorkspaceKind[] = ['document', 'spreadsheet', 'presentation'] as const
