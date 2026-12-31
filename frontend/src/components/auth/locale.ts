// Flags in the language menu of the sign-in screen.

/** 2-letter ISO country code as a flag, from Unicode regional-indicator symbols. */
function flagEmoji(code: string): string {
  return code.toUpperCase().replace(/./g, (ch) => String.fromCodePoint(127397 + ch.charCodeAt(0)))
}

let flagSupport: boolean | null = null

/**
 * Whether this system draws flag emoji. Windows does not: it draws two letters
 * ("FR") instead, which reads as noise next to every name in a list.
 * Tested once, by drawing a flag in black and looking for any coloured pixel (a
 * letter drawn in black has none; a flag does).
 */
export function supportsFlagEmoji(): boolean {
  if (flagSupport !== null) return flagSupport
  flagSupport = false
  try {
    const canvas = document.createElement('canvas')
    canvas.width = 32
    canvas.height = 32
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (ctx) {
      ctx.textBaseline = 'top'
      ctx.font = '24px sans-serif'
      ctx.fillStyle = '#000'
      ctx.fillText(flagEmoji('FR'), 0, 0)
      const px = ctx.getImageData(0, 0, 32, 32).data
      for (let i = 0; i < px.length; i += 4) {
        if (px[i + 3] > 0 && (px[i] !== px[i + 1] || px[i + 1] !== px[i + 2])) {
          flagSupport = true
          break
        }
      }
    }
  } catch {
    flagSupport = false
  }
  return flagSupport
}
