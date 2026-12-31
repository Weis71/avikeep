// qrImage.ts — reads a QR code from a picture (a file, a photo, a pasted
// screenshot), entirely in this browser: the image is never uploaded.
// Chromium's built-in BarcodeDetector is used where it exists (not on
// Windows); otherwise jsQR, which is loaded only when a QR image is read.

export const QR_IMAGE_MAX_BYTES = 20 * 1024 * 1024
// Large photos are scaled down to about this many pixels first, which keeps
// decoding fast and still leaves a QR code enough pixels per module.
const MAX_PIXELS = 4_000_000

type Detector = new (o: { formats: string[] }) => { detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]> }

async function loadImage(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  try {
    const bmp = await createImageBitmap(file)
    return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() }
  } catch {
    // createImageBitmap cannot read every format (SVG); an <img> can.
    const url = URL.createObjectURL(file)
    try {
      const img = new Image()
      img.src = url
      await img.decode()
      return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => {} }
    } finally {
      URL.revokeObjectURL(url)
    }
  }
}

/** The text of the first QR code in the image, or null when none is found. */
export async function readQrFromImage(file: Blob): Promise<string | null> {
  if (file.size > QR_IMAGE_MAX_BYTES) throw new Error('too large')
  const img = await loadImage(file)
  try {
    if (!img.width || !img.height) return null
    const scale = Math.min(1, Math.sqrt(MAX_PIXELS / (img.width * img.height)))
    const w = Math.max(1, Math.round(img.width * scale))
    const h = Math.max(1, Math.round(img.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    // A white backdrop, so a QR code drawn on a transparent PNG still reads.
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, w, h)
    ctx.drawImage(img.source, 0, 0, w, h)

    const Native = (window as unknown as { BarcodeDetector?: Detector }).BarcodeDetector
    if (Native) {
      try {
        const found = await new Native({ formats: ['qr_code'] }).detect(canvas)
        if (found[0]?.rawValue) return found[0].rawValue
      } catch { /* fall back to jsQR */ }
    }
    const { default: jsQR } = await import('jsqr')
    const data = ctx.getImageData(0, 0, w, h)
    // attemptBoth: light-on-dark codes (dark-mode screenshots) read too.
    const code = jsQR(data.data, w, h, { inversionAttempts: 'attemptBoth' })
    return code?.data || null
  } finally {
    img.close()
  }
}
