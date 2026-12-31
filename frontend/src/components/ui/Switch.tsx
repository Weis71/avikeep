import { useReducedMotion } from 'framer-motion'
import { cn } from './cn'

/**
 * The app's one on/off switch.
 *
 * There were three of these before, and two of them did not animate at all.
 * Both drove the thumb with framer-motion's `layout` prop while ALSO swapping a
 * Tailwind `translate-x-5` class:
 *
 *     <motion.span layout className={on ? 'translate-x-5' : 'translate-x-0'} />
 *
 * That cannot work. `layout` animates changes to an element's layout box, and a
 * transform does not change the layout box — the thumb occupies the same slot
 * either way, so framer-motion sees nothing to animate. The class swap is then
 * the only thing that happens, and with no `transition-transform` on the
 * element it applies on the next frame. The thumb teleports. Worse, the two
 * mechanisms both want to own `transform`, so when `layout` did fire it fought
 * the class.
 *
 * The fix is to stop using layout animation for something that is not a layout
 * change: one transform, one transition, no motion component. That is also why
 * this renders a plain <span> rather than a <motion.span> — the animation is
 * pure CSS and there is nothing for React to re-render mid-flight.
 *
 * The thumb travel is expressed as a real pixel offset rather than a utility
 * class so the geometry stays honest at both sizes: track width minus thumb
 * width minus the padding on each side.
 */

export type SwitchSize = 'sm' | 'md'

const SIZES: Record<SwitchSize, { track: string; thumb: string; travel: string }> = {
  // Track 40x22, thumb 18, inset 2 -> travel 40 - 18 - 4 = 18px
  sm: { track: 'h-[22px] w-10', thumb: 'h-[18px] w-[18px]', travel: '18px' },
  // Track 44x24, thumb 20, inset 2 -> travel 44 - 20 - 4 = 20px
  md: { track: 'h-6 w-11', thumb: 'h-5 w-5', travel: '20px' },
}

export interface SwitchProps {
  checked: boolean
  onChange: (next: boolean) => void
  /** Accessible name. Required: an unlabelled switch is unusable by screen reader. */
  label: string
  id?: string
  disabled?: boolean
  size?: SwitchSize
  /** Renders the ON state in the danger tone, for switches that turn a protection off. */
  tone?: 'accent' | 'danger'
  className?: string
}

export default function Switch({
  checked, onChange, label, id, disabled, size = 'md', tone = 'accent', className,
}: SwitchProps) {
  const reduce = useReducedMotion()

  return (
    <button
      type="button"
      id={id}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'group relative inline-flex shrink-0 items-center rounded-full p-0.5',
        'border border-transparent',
        // Colour and geometry animate on the same curve so the track fill and
        // the thumb travel read as one movement rather than two.
        !reduce && 'transition-colors duration-base ease-out',
        SIZES[size].track,
        // On is the primary-action colour: the inverse with the Ink accent
        // (white on the Dark themes, near-black on Light) or the chosen accent.
        // The raw Ink accent is a mid zinc, and on the Dark themes it was
        // nearly the same grey as the off track.
        checked
          ? tone === 'danger' ? 'bg-danger' : 'bg-[color:var(--btn-primary-bg)]'
          // A real token, not `bg-white/10`: at 10% white the off state was
          // invisible against a light background.
          : 'bg-line-strong hover:bg-content-muted',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-surface',
        disabled ? 'cursor-not-allowed opacity-40' : 'cursor-pointer',
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none rounded-full shadow-sm',
          // A white thumb on the white "on" track would vanish: it takes the
          // primary text colour there instead.
          checked && tone !== 'danger' ? 'bg-[color:var(--btn-primary-fg)]' : 'bg-white',
          SIZES[size].thumb,
          // `ease-in-out` is the config's curve for movement between two known
          // states, which is exactly what a switch does. The squish on press is
          // what makes the control feel physical; it is the only flourish here
          // and it costs nothing when motion is reduced.
          !reduce && 'transition-transform duration-base ease-in-out',
          !disabled && !reduce && 'group-active:scale-90',
        )}
        style={{ transform: checked ? `translateX(${SIZES[size].travel})` : 'translateX(0)' }}
      />
    </button>
  )
}
