import type { CSSProperties } from 'react'
import mark from '../assets/avikeep-mark.png'

/**
 * The AVIkeep knot — the official brand artwork (rasterized from the brand's
 * own logo file), rendered as a currentColor glyph via CSS mask so it tints
 * exactly like an SVG icon: black on the white brand tile, text-colored in
 * menus, accent on hover. Because it masks the real logo PNG, every rendering
 * is pixel-faithful to the supplied mark — no vector approximation.
 */
export default function BrandKnot({
  className,
  style,
}: {
  className?: string
  style?: CSSProperties
}) {
  return (
    <span
      className={className}
      aria-hidden="true"
      style={{
        display: 'inline-block',
        WebkitMaskImage: `url(${mark})`,
        maskImage: `url(${mark})`,
        WebkitMaskSize: 'contain',
        maskSize: 'contain',
        WebkitMaskRepeat: 'no-repeat',
        maskRepeat: 'no-repeat',
        WebkitMaskPosition: 'center',
        maskPosition: 'center',
        backgroundColor: 'currentColor',
        ...style,
      }}
    />
  )
}
