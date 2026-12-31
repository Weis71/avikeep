// workspace/safeImage.ts — the one rule for a picture source, app-wide.
//
// Moved out of localProvider.ts so the slide model (slides/model.ts) can use it
// without an import cycle; localProvider re-exports both names, so existing
// imports keep working.
//
// Anchored at both ends, raster types only, and the payload restricted to the
// base64 alphabet so nothing can be smuggled after the comma. An inline data:
// URI never fetches anything, so a picture in a document someone shared with
// you cannot report your IP address or the time you opened it. SVG is
// excluded: it is a document format that can carry script.

export const SAFE_IMAGE_DATA_URI = /^data:image\/(?:png|jpeg|gif|webp|bmp);base64,[A-Za-z0-9+/]+={0,2}$/

export function isSafeImageSrc(src: unknown): src is string {
  return typeof src === 'string' && SAFE_IMAGE_DATA_URI.test(src.trim())
}
