// slides/images.ts — make oversized pictures fit an encrypted document.
//
// A deck's pictures travel inside the document (encrypted with it), and one
// encrypted document is capped at 8 MB. Decks routinely carry 4000–6000 px
// camera photos shown at a few hundred pixels; re-encoding those at 2560 px on
// the long side (more than a 4K projector shows across a slide) keeps them
// sharp and makes a typical deck fit. Pictures with transparency stay
// transparent (WebP); GIFs are left alone (they may be animated).
//
// Browser only (needs createImageBitmap + canvas). Returns null when it cannot
// help, and the importer then keeps the original bytes.

import type { MediaShrinker } from './importPptx'

const MAX_SIDE = 2560
/** Below this, re-encoding costs more than it saves. */
const MIN_BYTES = 350_000

function canvasFor(w: number, h: number): { ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D; toBlob: (type: string, q: number) => Promise<Blob | null> } | null {
  if (typeof OffscreenCanvas !== 'undefined') {
    const c = new OffscreenCanvas(w, h)
    const ctx = c.getContext('2d')
    return ctx ? { ctx, toBlob: (type, q) => c.convertToBlob({ type, quality: q }).catch(() => null) } : null
  }
  if (typeof document === 'undefined') return null
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')
  return ctx ? { ctx, toBlob: (type, q) => new Promise((res) => c.toBlob(res, type, q)) } : null
}

function hasTransparency(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, w: number, h: number): boolean {
  // A coarse grid is enough: a logo's transparent margin shows up immediately.
  const step = Math.max(1, Math.floor(Math.min(w, h) / 48))
  const data = ctx.getImageData(0, 0, w, h).data
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      if (data[(y * w + x) * 4 + 3] < 250) return true
    }
  }
  return false
}

export const shrinkPicture: MediaShrinker = async (bytes, mime) => {
  if (mime === 'image/gif' || typeof createImageBitmap !== 'function') return null
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: mime }))
  } catch {
    return null
  }
  const big = Math.max(bitmap.width, bitmap.height)
  if (bytes.length < MIN_BYTES && big <= MAX_SIDE) { bitmap.close?.(); return null }
  const scale = Math.min(1, MAX_SIDE / big)
  const w = Math.max(1, Math.round(bitmap.width * scale))
  const h = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = canvasFor(w, h)
  if (!canvas) { bitmap.close?.(); return null }
  canvas.ctx.drawImage(bitmap, 0, 0, w, h)
  bitmap.close?.()
  const alpha = mime !== 'image/jpeg' && hasTransparency(canvas.ctx, w, h)
  const blob = await canvas.toBlob(alpha ? 'image/webp' : 'image/jpeg', alpha ? 0.9 : 0.86)
  if (!blob || blob.size >= bytes.length * 0.9) return null
  const outType = blob.type || (alpha ? 'image/webp' : 'image/jpeg')
  // A browser that cannot write WebP hands back PNG; still fine if smaller.
  if (!/^image\/(png|jpeg|webp)$/.test(outType)) return null
  return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: outType }
}
