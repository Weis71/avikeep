/**
 * Tiny className joiner.
 *
 * Deliberately not `clsx` + `tailwind-merge`. Those are ~4KB gzipped combined
 * and their real value is resolving conflicting Tailwind classes at runtime —
 * a problem this design system avoids by construction: every primitive owns
 * its own base classes and exposes variants, so a caller passing `className`
 * is adding to the component, not fighting it. When a caller genuinely needs
 * to override, the primitive puts the incoming className last, which is all
 * the precedence CSS needs.
 */
export type ClassValue = string | false | null | undefined

export function cn(...values: ClassValue[]): string {
  let out = ''
  for (const v of values) {
    if (!v) continue
    out = out ? `${out} ${v}` : v
  }
  return out
}
