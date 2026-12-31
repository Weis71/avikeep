import type { CSSProperties } from 'react'

// Shared look of the sign-in controls. Everything resolves to the
// app's own design tokens (var(--bg-*), var(--text-*), var(--color-accent)…)
// rather than hard-coded colours, so the page follows the light/dark theme and
// the chosen accent like every other screen. A hex literal here is a bug: it
// ends up dark-on-dark in one of the themes.

export const INK = 'var(--text-primary)'
export const INK_DIM = 'var(--text-secondary, var(--text-primary))'
export const INK_FAINT = 'var(--text-tertiary, var(--text-secondary, var(--text-primary)))'
export const HAIRLINE = 'var(--border-default)'
/** Accent as text or icon colour: flips to its dark variant on the light theme. */
export const ACCENT_TEXT = 'var(--color-accent-text, var(--color-accent))'

export const FIELD_HEIGHT = 54

export const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface'

/** One definition of what a text control's frame looks like in each state. */
export function shell({ focused = false, invalid = false }: { focused?: boolean; invalid?: boolean } = {}): CSSProperties {
  if (invalid) {
    return {
      background: 'var(--bg-elevated)',
      border: '1px solid color-mix(in srgb, var(--color-danger) 65%, var(--border-strong))',
      boxShadow: focused ? '0 0 0 3px color-mix(in srgb, var(--color-danger) 16%, transparent)' : 'none',
    }
  }
  return {
    background: 'var(--bg-elevated)',
    border: `1px solid ${focused ? 'color-mix(in srgb, var(--color-accent) 60%, var(--border-strong))' : HAIRLINE}`,
    boxShadow: focused ? '0 0 0 3px color-mix(in srgb, var(--color-accent) 14%, transparent)' : 'none',
  }
}

/** The page's primary action: inverse of the canvas, or the accent when one is chosen. */
export const PRIMARY_BTN: CSSProperties = {
  height: 50,
  color: 'var(--btn-primary-fg)',
  background: 'var(--btn-primary-bg)',
  boxShadow: 'var(--shadow-sm)',
}
export const PRIMARY_BTN_CLASS =
  'w-full flex items-center justify-center gap-2 rounded-xl font-medium text-[15px] transition-[filter,box-shadow] duration-base hover:brightness-95 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:brightness-100'

/** Same footprint, no fill: the passkey button and the view toggles. */
export const SECONDARY_BTN: CSSProperties = {
  height: 50,
  color: INK,
  background: 'var(--bg-elevated)',
  border: `1px solid ${HAIRLINE}`,
}
export const SECONDARY_BTN_CLASS =
  'flex items-center justify-center gap-2 rounded-xl text-[15px] transition-colors duration-base hover:bg-line-subtle disabled:opacity-50 disabled:cursor-not-allowed'

/** The floating label that rests as the placeholder and lifts when there is content. */
export function floatingLabel(active: boolean, focused: boolean): CSSProperties {
  return active
    ? { top: 8, fontSize: 10.5, letterSpacing: '0.02em', color: focused ? ACCENT_TEXT : INK_DIM }
    : { top: '50%', transform: 'translateY(-50%)', fontSize: 15, color: INK_DIM }
}
