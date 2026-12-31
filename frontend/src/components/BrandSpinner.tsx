import mark from '../assets/avikeep-mark.png'

/**
 * BrandSpinner — the exact AVIkeep knot artwork as the app's one loading
 * indicator: the mark is drawn via CSS mask, and a bright band sweeps across
 * it on a loop (a premium "charging" shimmer) instead of a spin. Because it
 * masks the real logo PNG, the loader is pixel-identical to the static brand
 * mark — no approximation.
 *
 * Distinct from the small Loader2 icons left inside buttons ("this action is
 * processing") — those stay as-is; this is reserved for standalone, centered
 * loading states so the brand mark doesn't show up dozens of times per screen.
 */
export default function BrandSpinner({
  size = 28,
  className = '',
}: {
  size?: number
  className?: string
}) {
  return (
    <span
      className={`brand-spinner ${className}`}
      style={{
        width: size,
        height: size,
        WebkitMaskImage: `url(${mark})`,
        maskImage: `url(${mark})`,
      }}
      role="status"
      aria-label="Loading"
    />
  )
}
