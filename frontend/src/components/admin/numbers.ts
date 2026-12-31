/** A whole number as it is typed. null: nothing there; undefined: not a number,
 *  or out of bounds. */
export function wholeNumber(text: string, least: number, most: number): number | null | undefined {
  const typed = text.trim()
  if (!typed) return null
  const n = Number(typed)
  return /^\d+$/.test(typed) && n >= least && n <= most ? n : undefined
}
