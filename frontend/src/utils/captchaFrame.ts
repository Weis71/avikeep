// The sign-in page's Cloudflare Turnstile check.
//
// Turnstile is a third-party script, and the app's Content-Security-Policy
// allows scripts from this origin only. So the check runs in a small page the
// backend serves under a policy of its own (/api/captcha/frame,
// backend/internal/captchaframe), shown here in a frame. The frame sends back
// one useful thing, the token, which the next sign-in attempt carries; the
// backend verifies it with Cloudflare. These helpers build the frame's
// address and read its messages.

/** Marks messages to and from the frame (frame.js uses the same value). */
export const CAPTCHA_MESSAGE_SOURCE = 'avikeep-captcha'

export type CaptchaFrameSize = 'normal' | 'compact'

/** Turnstile's sizes (Cloudflare's docs): normal is 300×65, compact 150×140. */
export const CAPTCHA_FRAME_HEIGHT: Record<CaptchaFrameSize, number> = { normal: 65, compact: 140 }

/** The narrowest box the normal widget fits in. */
export const NORMAL_WIDGET_WIDTH = 300

/** Cloudflare's longest token (siteverify's documented limit). */
export const MAX_TOKEN_LENGTH = 2048

// The app's languages as Turnstile names them. The Portuguese strings are
// Brazilian (você), and Turnstile's Portuguese is pt-br.
const TURNSTILE_LANGUAGES: Record<string, string> = {
  en: 'en', fr: 'fr', es: 'es', de: 'de', it: 'it', pt: 'pt-br', ru: 'ru', tr: 'tr',
}

export function turnstileLanguage(appLanguage: string): string {
  return TURNSTILE_LANGUAGES[appLanguage] ?? 'auto'
}

/** The normal widget where it fits, else the compact one. */
export function captchaFrameSize(boxWidth: number): CaptchaFrameSize {
  return boxWidth >= NORMAL_WIDGET_WIDTH ? 'normal' : 'compact'
}

/** Turnstile has a light and a dark widget; Midnight is a dark theme. */
export function turnstileTheme(resolvedTheme: string): 'light' | 'dark' {
  return resolvedTheme === 'light' ? 'light' : 'dark'
}

/**
 * The frame's address. `attempt` makes "Try again" load a new frame rather
 * than reuse the one that failed.
 */
export function captchaFrameUrl(opts: { theme: 'light' | 'dark'; size: CaptchaFrameSize; language: string; attempt?: number }): string {
  const query = new URLSearchParams({ theme: opts.theme, size: opts.size, lang: turnstileLanguage(opts.language) })
  if (opts.attempt) query.set('attempt', String(opts.attempt))
  return `/api/captcha/frame?${query.toString()}`
}

export type CaptchaFrameMessage =
  | { type: 'ready' }
  | { type: 'token'; token: string }
  | { type: 'expired' }
  | { type: 'error'; code: string }

/**
 * Reads a message from the frame. Anything that does not come from this
 * page's own origin and from the frame's own window, or is not in the
 * frame's format, is ignored (null).
 */
export function readCaptchaMessage(
  event: { origin: string; source: unknown; data: unknown },
  frameWindow: unknown,
  ownOrigin: string,
): CaptchaFrameMessage | null {
  if (!frameWindow || event.source !== frameWindow || event.origin !== ownOrigin) return null
  const data = event.data as Record<string, unknown> | null
  if (!data || typeof data !== 'object' || data.source !== CAPTCHA_MESSAGE_SOURCE) return null
  switch (data.type) {
    case 'ready':
      return { type: 'ready' }
    case 'expired':
      return { type: 'expired' }
    case 'token':
      return typeof data.token === 'string' && data.token.length > 0 && data.token.length <= MAX_TOKEN_LENGTH
        ? { type: 'token', token: data.token }
        : null
    case 'error':
      return { type: 'error', code: typeof data.code === 'string' ? data.code.slice(0, 64) : 'unknown' }
    default:
      return null
  }
}

/** Asks the frame for a new token: each one is good for one attempt. */
export const CAPTCHA_RESET_MESSAGE = { source: CAPTCHA_MESSAGE_SOURCE, type: 'reset' } as const
