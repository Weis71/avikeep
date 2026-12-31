import type { Refusal } from '../../utils/refusal'
import type { ImportSummary, SkipReason, SkippedItem } from './types'

// The report to keep when an import is over. It lists what somebody may want to
// do something about: what did not come across, and why.

export interface ReportLabels {
  title: string
  source: string
  date: string
  result: string
  imported: string
  skipped: string
  failed: string
  notStarted: string
  reasons: Record<SkipReason, string>
}

export interface ReportInput {
  source: string
  when: string
  result: string
  summary: ImportSummary
  bytes: (n: number) => string
  why: (r: Refusal) => string
}

export function buildReport({ source, when, result, summary, bytes, why }: ReportInput, labels: ReportLabels): string {
  const { failures, skipped, rest } = summary
  const failed = new Set(failures.map((f) => f.file))
  const notStarted = rest.filter((f) => !failed.has(f))
  const at = (path: string[], name: string) => [...path, name].join('/')
  const part = (title: string, lines: string[]) => (lines.length ? ['', `${title}: ${lines.length}`, ...lines.map((l) => `  ${l}`)] : [])
  return [
    labels.title,
    '',
    `${labels.source}: ${source}`,
    `${labels.date}: ${when}`,
    `${labels.result}: ${result}${summary.why ? ` (${why(summary.why)})` : ''}`,
    `${labels.imported}: ${summary.imported} (${bytes(summary.importedBytes)})`,
    ...part(labels.failed, failures.map((f) => `${at(f.file.path, f.file.name)}: ${why(f.why)}`)),
    ...part(labels.notStarted, notStarted.map((f) => at(f.path, f.name))),
    ...part(labels.skipped, skipped.map((s) => `${at(s.entry.path, s.entry.name)}: ${labels.reasons[s.reason]}`)),
    '',
  ].join('\n')
}

export function countByReason(skipped: readonly SkippedItem[]): Partial<Record<SkipReason, number>> {
  const count: Partial<Record<SkipReason, number>> = {}
  for (const { reason } of skipped) count[reason] = (count[reason] ?? 0) + 1
  return count
}
