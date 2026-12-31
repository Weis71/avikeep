/**
 * Atmosphere — the light the whole app sits in (Graphite, Dec 2026).
 *
 * The recipe:
 *
 *  1. Lighting: three very large, very soft radial pools, deliberately off-axis
 *     and of different sizes (a centred symmetrical glow is the tell of a
 *     template). Cool up top, barely warm low on the right. Monochrome on
 *     purpose: it reads as light temperature, not as colour.
 *  2. Grain: an inline SVG turbulence at a few percent, which breaks up the
 *     banding that makes a digital gradient look computed.
 *  3. Vignette: the edges of the window fall away a little.
 *
 * One fixed layer, mounted once at the App root between the page background
 * and the content (which sits at z-10), inert to the pointer. No animation and
 * no backdrop-filter: a backdrop is not an effect, and blur over a large fixed
 * layer is what caused the compositor tiling the app had before.
 *
 * Every value is a theme token (--atm-*), so Light gets a softer version and
 * Midnight (OLED black) switches it off entirely by setting them transparent.
 */

/** Inline turbulence, kept readable rather than base64. */
const GRAIN = encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180">
     <filter id="n">
       <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="3" stitchTiles="stitch"/>
       <feColorMatrix type="saturate" values="0"/>
     </filter>
     <rect width="180" height="180" filter="url(#n)" opacity="0.5"/>
   </svg>`.replace(/\s+/g, ' '),
)

export default function Atmosphere() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
      <div
        className="absolute inset-0"
        style={{
          background: `
            radial-gradient(58% 44% at 18% 8%,  var(--atm-cool) 0%, transparent 68%),
            radial-gradient(46% 38% at 88% 32%, var(--atm-cool-2) 0%, transparent 70%),
            radial-gradient(70% 50% at 72% 96%, var(--atm-warm) 0%, transparent 72%)
          `,
        }}
      />
      <div
        className="absolute inset-0"
        style={{
          backgroundImage: `url("data:image/svg+xml,${GRAIN}")`,
          backgroundRepeat: 'repeat',
          opacity: 'var(--atm-grain)',
          mixBlendMode: 'overlay',
        }}
      />
      <div
        className="absolute inset-0"
        style={{
          background: 'radial-gradient(120% 90% at 50% 40%, transparent 55%, var(--atm-vignette) 100%)',
        }}
      />
    </div>
  )
}
