/** What a file can hold that this app's own editors cannot. */
export type Lost = 'table' | 'sheet' | 'row' | 'column' | 'formula' | 'picture' | 'largePicture' | 'linkedPicture' | 'ink' | 'smartArt' | 'chart' | 'object' | 'clip'

/** What was not kept of a file, and how much of it. */
export interface Dropped { what: Lost; count: number }

export const counted = (of: Partial<Record<Lost, number>>): Dropped[] =>
  (Object.entries(of) as [Lost, number][]).filter(([, count]) => count > 0).map(([what, count]) => ({ what, count }))
