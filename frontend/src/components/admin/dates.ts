/** Days in filters are the calendar's of whoever looks: "2026-12-24" begins and
 *  ends at midnight here, not in Greenwich. */
export function dayBounds(from: string, to: string): { from?: string; to?: string } {
  const at = (day: string, add: number) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
    if (!m) return undefined
    const date = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + add)
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString()
  }
  return { from: at(from, 0), to: at(to, 1) }
}
