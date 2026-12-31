import type { Troubleshooter } from '../../data/help'

/** The node reached by following `choices` (option indexes) from the start. */
export function walk(guide: Troubleshooter, choices: number[]): string {
  let cur = guide.start
  for (const c of choices) {
    const next = guide.nodes[cur]?.options?.[c]?.next
    if (!next) break
    cur = next
  }
  return cur
}

/**
 * The questions and answers so far, as plain lines, so whoever helps can see
 * what was already tried. English on purpose, like the technical details they
 * are copied with (diagnostics.ts).
 */
export function transcript(guide: Troubleshooter, choices: number[]): string[] {
  const lines = [`Guided troubleshooter: ${guide.title}`]
  let cur = guide.start
  for (const c of choices) {
    const node = guide.nodes[cur]
    const option = node?.options?.[c]
    if (!node?.question || !option) break
    lines.push(`• ${node.question} → ${option.label}`)
    cur = option.next
  }
  const end = guide.nodes[cur]
  // An outcome that hands over to a person was never a fix to try, so it is
  // reported as where the guide ended rather than as a suggestion that failed.
  if (end?.outcome) {
    lines.push(end.outcome.escalate
      ? `• Reached: ${end.outcome.title}`
      : `• Suggested: ${end.outcome.title} (did not solve it)`)
  }
  return lines
}
