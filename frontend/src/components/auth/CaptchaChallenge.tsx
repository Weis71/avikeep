import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Loader2, RotateCcw, ShieldAlert } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import { useAppearance } from '../../context/AppearanceContext'
import {
  CAPTCHA_FRAME_HEIGHT,
  CAPTCHA_RESET_MESSAGE,
  type CaptchaFrameSize,
  captchaFrameSize,
  captchaFrameUrl,
  readCaptchaMessage,
  turnstileTheme,
} from '../../utils/captchaFrame'
import { FOCUS_RING, INK_FAINT } from './authStyles'

/** How long the frame may stay silent before the page offers "Try again". */
const FRAME_SILENCE_MS = 25_000

/**
 * The check after repeated failures, on servers that use Cloudflare Turnstile
 * (GET /api/system/status, `captcha`). It runs in a frame the server serves
 * under rules of its own (utils/captchaFrame.ts), and the server has Cloudflare
 * confirm the token. Without that service nothing is asked: a check of our own
 * would be one that every script passes.
 */
export default function CaptchaChallenge({ token, onVerify }: { token: string; onVerify: (token: string) => void }) {
  const { t, currentLanguage } = useLanguage()
  const { resolvedTheme } = useAppearance()
  const boxRef = useRef<HTMLDivElement>(null)
  const frameRef = useRef<HTMLIFrameElement>(null)
  // The token the frame last gave, until the page has used it.
  const issued = useRef('')
  // Measured before the first paint; the frame loads once it is known.
  const [size, setSize] = useState<CaptchaFrameSize | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)

  // The normal widget is 300px wide; narrower boxes get the compact one.
  useLayoutEffect(() => {
    setSize(captchaFrameSize(boxRef.current?.clientWidth ?? 0))
  }, [])

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const message = readCaptchaMessage(event, frameRef.current?.contentWindow, window.location.origin)
      if (!message) return
      switch (message.type) {
        case 'ready':
          setReady(true)
          setFailed(false)
          break
        case 'token':
          issued.current = message.token
          setReady(true)
          setFailed(false)
          onVerify(message.token)
          break
        case 'expired':
          issued.current = ''
          onVerify('')
          break
        case 'error':
          issued.current = ''
          setFailed(true)
          onVerify('')
          break
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [onVerify])

  // frame.js reports a Cloudflare script that has not loaded after 20 s. If
  // the frame says nothing at all (its own page did not load), say so too.
  useEffect(() => {
    if (!size || ready || failed) return
    const timer = window.setTimeout(() => setFailed(true), FRAME_SILENCE_MS)
    return () => window.clearTimeout(timer)
  }, [size, attempt, ready, failed])

  // A token is good for one attempt. When the page drops the one the frame
  // gave (after an attempt), the frame gets a fresh one.
  useEffect(() => {
    if (token === '' && issued.current !== '') {
      issued.current = ''
      frameRef.current?.contentWindow?.postMessage(CAPTCHA_RESET_MESSAGE, window.location.origin)
    }
  }, [token])

  const retry = () => {
    issued.current = ''
    onVerify('')
    setReady(false)
    setFailed(false)
    setAttempt(n => n + 1)
  }

  const height = CAPTCHA_FRAME_HEIGHT[size ?? 'normal']
  return (
    <div className="rounded-xl border p-4" style={{ borderColor: 'var(--color-warning-border)', background: 'var(--color-warning-soft)' }}>
      <div className="mb-3 flex items-center gap-2">
        <ShieldAlert className="h-4 w-4" style={{ color: 'var(--color-warning)' }} aria-hidden />
        <span className="text-xs font-semibold" style={{ color: 'var(--color-warning)' }}>{t('login.captchaRequired')}</span>
      </div>
      <div ref={boxRef} className="relative" style={{ height }}>
        {!ready && !failed && (
          <div className="absolute inset-0 flex items-center justify-center" aria-hidden>
            <Loader2 className="h-4 w-4 animate-spin" style={{ color: 'var(--color-warning)' }} />
          </div>
        )}
        {size && (
          <iframe
            key={attempt}
            ref={frameRef}
            src={captchaFrameUrl({ theme: turnstileTheme(resolvedTheme), size, language: currentLanguage, attempt })}
            title={t('login.captchaRequired')}
            className="relative block w-full border-0"
            // Same color scheme as the framed page, which declares none, so
            // the browser keeps the frame transparent.
            style={{ height, colorScheme: 'normal' }}
          />
        )}
      </div>
      {failed ? (
        <div role="alert" className="mt-2.5 flex items-center justify-between gap-3">
          <p className="text-2xs" style={{ color: 'var(--color-warning)' }}>{t('login.captchaLoadError')}</p>
          <button
            type="button"
            onClick={retry}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-2xs font-semibold text-content-secondary hover:text-content ${FOCUS_RING}`}
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden /> {t('common.retry')}
          </button>
        </div>
      ) : (
        <p className="mt-2.5 text-2xs" style={{ color: INK_FAINT }}>{t('login.captchaHint')}</p>
      )}
    </div>
  )
}
