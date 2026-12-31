/**
 * Squarified treemap layout (Bruls, Huizing & van Wijk, 2000).
 *
 * Lays rectangles whose areas are proportional to their values inside a
 * width × height box, keeping each one as close to square as the greedy
 * row-filling allows: a square tile is easier to compare and to label than a
 * sliver. Pure and deterministic, so the Space Lens map can be tested without a
 * browser.
 */

export interface TreemapItem {
  id: string
  value: number
}

export interface TreemapRect {
  id: string
  value: number
  x: number
  y: number
  w: number
  h: number
}

/** The worst aspect ratio of a row of areas laid along a side of length `side`. */
function worst(sum: number, min: number, max: number, side: number): number {
  const s2 = sum * sum
  const w2 = side * side
  return Math.max((w2 * max) / s2, s2 / (w2 * min))
}

/**
 * Tiles for `items`, largest first. Items with a value of 0 or less take no
 * area and are left out. The tiles exactly cover the box (up to floating-point
 * rounding) and never overlap.
 */
export function squarify(items: readonly TreemapItem[], width: number, height: number): TreemapRect[] {
  const sorted = items.filter((i) => i.value > 0 && Number.isFinite(i.value)).sort((a, b) => b.value - a.value || a.id.localeCompare(b.id))
  if (!sorted.length || width <= 0 || height <= 0) return []
  const total = sorted.reduce((s, i) => s + i.value, 0)
  const scale = (width * height) / total
  const areas = sorted.map((i) => i.value * scale)

  const out: TreemapRect[] = []
  let x = 0
  let y = 0
  let w = width
  let h = height
  let i = 0
  while (i < sorted.length) {
    const side = Math.min(w, h)
    let j = i + 1
    let sum = areas[i]
    let min = areas[i]
    let max = areas[i]
    let ratio = worst(sum, min, max, side)
    // Grow the row while adding the next area does not make its worst tile worse.
    while (j < sorted.length) {
      const a = areas[j]
      const next = worst(sum + a, Math.min(min, a), Math.max(max, a), side)
      if (next > ratio) break
      sum += a
      min = Math.min(min, a)
      max = Math.max(max, a)
      ratio = next
      j += 1
    }
    const last = j === sorted.length
    if (w >= h) {
      // A column along the left edge.
      const colW = last ? w : sum / h
      let cy = y
      for (let k = i; k < j; k++) {
        const th = k === j - 1 ? y + h - cy : areas[k] / colW
        out.push({ id: sorted[k].id, value: sorted[k].value, x, y: cy, w: colW, h: th })
        cy += th
      }
      x += colW
      w -= colW
    } else {
      // A row along the top edge.
      const rowH = last ? h : sum / w
      let cx = x
      for (let k = i; k < j; k++) {
        const tw = k === j - 1 ? x + w - cx : areas[k] / rowH
        out.push({ id: sorted[k].id, value: sorted[k].value, x: cx, y, w: tw, h: rowH })
        cx += tw
      }
      y += rowH
      h -= rowH
    }
    i = j
  }
  return out
}

/**
 * Splits items into those worth a tile and the rest. An item gets its own tile
 * when it holds at least `minShare` of the total and is among the `maxTiles`
 * largest; everything else is folded into one "smaller items" tile, because a
 * hundred hairline tiles are noise, not information. Folding a single item
 * would only rename it, so a lone leftover keeps its own tile.
 */
export function foldSmall<T extends TreemapItem>(items: readonly T[], minShare: number, maxTiles: number): { shown: T[]; rest: T[] } {
  const sorted = items.filter((i) => i.value > 0).sort((a, b) => b.value - a.value || a.id.localeCompare(b.id))
  const total = sorted.reduce((s, i) => s + i.value, 0)
  if (!total) return { shown: [], rest: [] }
  const shown: T[] = []
  const rest: T[] = []
  for (const item of sorted) {
    if (shown.length < maxTiles - 1 && item.value / total >= minShare) shown.push(item)
    else rest.push(item)
  }
  if (rest.length === 1) return { shown: [...shown, rest[0]], rest: [] }
  return { shown, rest }
}
