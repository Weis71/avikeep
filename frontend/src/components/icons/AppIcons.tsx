import type { SVGProps } from 'react'

/**
 * AVIkeep icon set — the eight glyphs that stand for the product itself.
 *
 * The rest of the interface uses stock outline icons (lucide) for generic
 * actions: a trash can is a trash can everywhere. These seven are different,
 * because they are what people recognise AVIkeep BY (the rail, the command
 * palette, the support entry), and a telescope, a lone sparkle and a lifebuoy
 * said nothing specific about a storage analyser, an assistant and a help desk.
 *
 * One family, so they read as one product:
 *   - 24px grid, round caps and joins, 1.75 stroke (the weight the rest of the
 *     interface is drawn at, see the strokeWidth passed from the rail)
 *   - a soft layer: the main body of each glyph carries a low-opacity fill of
 *     the same colour. It is what gives a flat outline some depth without a
 *     second colour, and it follows `currentColor`, so the glyph is correct on
 *     a dark canvas, a light canvas and on the inverse tile of the active rail
 *     item without any theme logic here
 *   - one solid "accent" mark per glyph (a dot, a spark, a satellite): the
 *     detail that makes each one specific
 *
 * Every component takes the same props as a lucide icon (className, size,
 * strokeWidth, style, aria-*), so it can be dropped in wherever one is used.
 */

export interface AppIconProps extends Omit<SVGProps<SVGSVGElement>, 'children' | 'ref'> {
  size?: number | string
  strokeWidth?: number | string
}

/** The soft layer: same colour as the stroke, at low opacity, no outline. */
const SOFT = { fill: 'currentColor', fillOpacity: 0.2, stroke: 'none' } as const
/** The solid accent mark. */
const SOLID = { fill: 'currentColor', stroke: 'none' } as const

function Svg({ size = 24, strokeWidth = 1.75, children, ...rest }: AppIconProps & { children: React.ReactNode }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {/* The artwork sits in roughly 3.5..20.5 of the 24px grid, which makes it
          look a size smaller than a stock icon of the same nominal size. Scaling
          the group (stroke included) evens that out. */}
      <g transform="translate(12 12) scale(1.08) translate(-12 -12)">{children}</g>
    </svg>
  )
}

/** Home: a house whose body is the soft layer, a door, and one solid dot (the knot's centre) as its light. */
export function HomeIcon(props: AppIconProps) {
  return (
    <Svg {...props}>
      <path {...SOFT} d="M5.5 10.4 12 4.9l6.5 5.5V18a1.8 1.8 0 0 1-1.8 1.8H7.3A1.8 1.8 0 0 1 5.5 18z" />
      <path d="M3.5 12 10.9 5.6a1.7 1.7 0 0 1 2.2 0L20.5 12" />
      <path d="M5.5 10.4V18a1.8 1.8 0 0 0 1.8 1.8h9.4a1.8 1.8 0 0 0 1.8-1.8v-7.6" />
      <path d="M10 19.8v-3.3a2 2 0 0 1 4 0v3.3" />
      <circle {...SOLID} cx="12" cy="11.4" r="1.15" />
    </Svg>
  )
}

/** Files: a folder whose front panel is filled and carries one solid dot (the knot's centre). */
export function FilesIcon(props: AppIconProps) {
  return (
    <Svg {...props}>
      <path d="M3.5 7V6.5a2 2 0 0 1 2-2h3.2c.55 0 1.07.24 1.43.66l.94 1.1c.38.44.93.7 1.51.7H18.5a2 2 0 0 1 2 2V17.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />
      <path {...SOFT} d="M3.5 10.5h17v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />
      <path d="M3.5 10.5h17" />
      <circle {...SOLID} cx="12" cy="15" r="1.2" />
    </Svg>
  )
}

/** Workspace: two pages, the front one with lines of text. Documents, sheets and decks are all pages. */
export function WorkspaceIcon(props: AppIconProps) {
  return (
    <Svg {...props}>
      <path d="M8.5 6.5v-.8a2.2 2.2 0 0 1 2.2-2.2h6.1a2.2 2.2 0 0 1 2.2 2.2v9.6a2.2 2.2 0 0 1-2.2 2.2H16" />
      <rect {...SOFT} x="4.5" y="6.5" width="11.5" height="14" rx="2.2" />
      <rect x="4.5" y="6.5" width="11.5" height="14" rx="2.2" />
      <path d="M8 11.4h4.6M8 14.9h3" />
    </Svg>
  )
}

/** Vault: a safe door. Rounded frame, a dial, and a solid centre pin. */
export function VaultIcon(props: AppIconProps) {
  return (
    <Svg {...props}>
      <rect {...SOFT} x="3.5" y="4.5" width="17" height="15" rx="3" />
      <rect x="3.5" y="4.5" width="17" height="15" rx="3" />
      <circle cx="12" cy="12" r="3.7" />
      <circle {...SOLID} cx="12" cy="12" r="1.15" />
      <path d="M12 8.3v1.3M12 14.4v1.3M8.3 12h1.3M14.4 12h1.3" strokeWidth="1.4" />
      <path d="M6 19.5v1.3M18 19.5v1.3" />
    </Svg>
  )
}

/** Space Lens: a magnifier whose glass holds a storage pie, with one slice taken out. */
export function LensIcon(props: AppIconProps) {
  return (
    <Svg {...props}>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path {...SOFT} d="M10.5 10.5V6.5a4 4 0 1 1-4 4z" />
      <path d="M10.5 6.5a4 4 0 1 1-4 4" />
      <path d="M10.5 6.5v4h-4" />
      <path d="M15.3 15.3 20 20" />
    </Svg>
  )
}

/**
 * Backup: a dial with its hand at a past moment, wrapped by an arrow turning
 * back. Every version, back in time. The solid centre is the point you return to.
 */
export function BackupIcon(props: AppIconProps) {
  return (
    <Svg {...props}>
      <circle {...SOFT} cx="12.5" cy="12" r="5.6" />
      <path d="M4.6 9.6a8.1 8.1 0 1 1-.35 4.3" />
      <path d="M4.2 5.6v4.1h4.1" />
      <path d="M12.5 8.9V12l2.2 1.5" strokeWidth="1.5" />
      <circle {...SOLID} cx="12.5" cy="12" r="1.05" />
    </Svg>
  )
}

/** AVIkeep Assistant: a speech bubble holding a four-point spark. An answer, not a robot. */
export function AssistantIcon(props: AppIconProps) {
  return (
    <Svg {...props}>
      <path {...SOFT} d="M6 4.5h12A2.5 2.5 0 0 1 20.5 7v7a2.5 2.5 0 0 1-2.5 2.5h-5.7L8.6 20a.55.55 0 0 1-.9-.43V16.5H6A2.5 2.5 0 0 1 3.5 14V7A2.5 2.5 0 0 1 6 4.5z" />
      <path d="M6 4.5h12A2.5 2.5 0 0 1 20.5 7v7a2.5 2.5 0 0 1-2.5 2.5h-5.7L8.6 20a.55.55 0 0 1-.9-.43V16.5H6A2.5 2.5 0 0 1 3.5 14V7A2.5 2.5 0 0 1 6 4.5z" />
      <path {...SOLID} strokeLinejoin="round" d="M12 7.2c.26 1.78 1.17 2.69 2.95 2.95-1.78.26-2.69 1.17-2.95 2.95-.26-1.78-1.17-2.69-2.95-2.95 1.78-.26 2.69-1.17 2.95-2.95z" />
    </Svg>
  )
}

/** AVIkeep Agent: a processor core carrying the assistant's spark. The deeper one, the one that does the work. */
export function AgentIcon(props: AppIconProps) {
  return (
    <Svg {...props}>
      <rect {...SOFT} x="5.5" y="5.5" width="13" height="13" rx="3.2" />
      <rect x="5.5" y="5.5" width="13" height="13" rx="3.2" />
      <path d="M9.5 2.8v2.7M14.5 2.8v2.7M9.5 18.5v2.7M14.5 18.5v2.7M2.8 9.5h2.7M2.8 14.5h2.7M18.5 9.5h2.7M18.5 14.5h2.7" />
      <path {...SOLID} strokeLinejoin="round" d="M12 9.05c.26 1.78 1.17 2.69 2.95 2.95-1.78.26-2.69 1.17-2.95 2.95-.26-1.78-1.17-2.69-2.95-2.95 1.78-.26 2.69-1.17 2.95-2.95z" />
    </Svg>
  )
}

/** Support: a headset. A person on the other end, which a lifebuoy never said. */
export function SupportIcon(props: AppIconProps) {
  return (
    <Svg {...props}>
      <path d="M4 13.5V12a8 8 0 0 1 16 0v1.5" />
      <rect {...SOFT} x="3" y="12.5" width="3.8" height="5.6" rx="1.7" />
      <rect x="3" y="12.5" width="3.8" height="5.6" rx="1.7" />
      <rect {...SOFT} x="17.2" y="12.5" width="3.8" height="5.6" rx="1.7" />
      <rect x="17.2" y="12.5" width="3.8" height="5.6" rx="1.7" />
      <path d="M19.1 18.1v.5a2.4 2.4 0 0 1-2.4 2.4h-3" />
      <rect {...SOLID} x="10.6" y="19.7" width="3.2" height="2.6" rx="1.2" />
    </Svg>
  )
}

/** The type of any icon in this file, or a lucide icon: what a nav item may carry. */
export type AnyIcon = (props: AppIconProps) => JSX.Element
