import BrandKnot from './BrandKnot'

/**
 * BrandMark — the AVIkeep knot logo, rendered as a premium app-icon tile.
 *
 * The accent-gradient tile + glossy sheen are theme-aware (driven by the runtime
 * accent CSS variables), and the knot gives a subtle quarter-turn on hover. Used
 * as the single brand mark across the sidebar, login, and settings. (The glyph
 * keeps the legacy `brand-mark__swirl` class so the existing sizing/hover CSS
 * applies unchanged.)
 */
export default function BrandMark({
  size = 32,
  interactive = true,
  className = '',
}: {
  size?: number
  interactive?: boolean
  className?: string
}) {
  return (
    <span
      className={`brand-mark ${interactive ? 'brand-mark--interactive' : ''} ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <BrandKnot className="brand-mark__swirl" />
    </span>
  )
}
