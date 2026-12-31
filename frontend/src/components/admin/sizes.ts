export const UNITS = [['MB', 2 ** 20], ['GB', 2 ** 30], ['TB', 2 ** 40]] as const

/** A size as it is typed: "50" and "GB". Nothing typed means no limit. */
export interface Size { text: string; unit: number }

export function sizeOf(bytes: number | null): Size {
  if (bytes === null) return { text: '', unit: UNITS[1][1] }
  const unit = [...UNITS].reverse().find(([, u]) => bytes >= u)?.[1] ?? UNITS[0][1]
  return { text: String(Math.round((bytes / unit) * 100) / 100), unit }
}

/** undefined: this is not a size. */
export function bytesOf({ text, unit }: Size): number | null | undefined {
  const typed = text.trim().replace(',', '.')
  if (!typed) return null
  const n = Number(typed)
  return /^\d+(\.\d+)?$/.test(typed) && Number.isFinite(n) ? Math.round(n * unit) : undefined
}
