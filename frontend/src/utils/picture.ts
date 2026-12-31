// The picture of an account. It is cut and scaled down here, so a photo of any
// size works and what it says about where and when it was taken stays behind.

const SIDE = 512

/** The middle of a picture as a square of at most 512 pixels. Rejects when the
 *  browser cannot read the file. */
export async function avatarPicture(file: Blob): Promise<Blob> {
  const image = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    const cut = Math.min(image.width, image.height)
    const side = Math.min(cut, SIDE)
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = side
    const draw = canvas.getContext('2d')
    if (!draw || !side) throw new Error('nothing to draw')
    draw.imageSmoothingQuality = 'high'
    draw.drawImage(image, (image.width - cut) / 2, (image.height - cut) / 2, cut, cut, 0, 0, side, side)
    // A browser that cannot write WebP answers with a PNG, which is fine too.
    const picture = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.88))
    if (!picture) throw new Error('nothing was written')
    return picture
  } finally {
    image.close()
  }
}
