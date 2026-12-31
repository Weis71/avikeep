import type { CSSProperties } from 'react'
import BrandKnot from './BrandKnot'

/**
 * SwirlIcon — the AVIkeep knot as a monochrome, currentColor glyph. Drop-in
 * for lucide icons in nav/menus: it inherits text color exactly like an SVG
 * icon, so it picks up active/hover accent states for free. (The name predates
 * the knot mark — kept so its many call sites didn't need touching.)
 */
export default function SwirlIcon({
  className,
  style,
}: {
  className?: string
  style?: CSSProperties
}) {
  return <BrandKnot className={className} style={style} />
}
