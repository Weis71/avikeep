import { useRef } from 'react'
import { motion } from 'framer-motion'

// Six-box one-time-code entry. Handles single-digit typing (auto-advance),
// backspace (clear-then-step-back), arrow-key navigation, manual paste, and
// browser/OS autofill (SMS/authenticator autofill drops the whole code into
// whichever box is focused — onChange, not just onPaste, has to handle a
// multi-character value for that to work).
export default function OtpInput({
  length = 6, value, onChange, autoFocus = false, disabled = false, onComplete,
}: {
  length?: number
  value: string
  onChange: (v: string) => void
  autoFocus?: boolean
  disabled?: boolean
  /** All digits are there. `value` is one render behind by then: use what this gives. */
  onComplete?: (v: string) => void
}) {
  const inputsRef = useRef<(HTMLInputElement | null)[]>([])
  const digits = Array.from({ length }, (_, i) => value[i] || '')

  const commit = (next: string[], focusIndex: number) => {
    const joined = next.join('')
    onChange(joined)
    inputsRef.current[Math.min(focusIndex, length - 1)]?.focus()
    if (joined.length === length) onComplete?.(joined)
  }

  const handleChange = (i: number, raw: string) => {
    const cleaned = raw.replace(/\D/g, '')
    const next = digits.slice()
    if (!cleaned) {
      next[i] = ''
      onChange(next.join(''))
      return
    }
    // Multiple digits landed at once (autofill, or a paste that slipped past
    // maxLength) — distribute them starting at this box.
    let idx = i
    for (const ch of cleaned) {
      if (idx >= length) break
      next[idx] = ch
      idx++
    }
    commit(next, idx < length ? idx : length - 1)
  }

  const handleKeyDown = (i: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      e.preventDefault()
      const next = digits.slice()
      if (next[i]) {
        next[i] = ''
        onChange(next.join(''))
      } else if (i > 0) {
        next[i - 1] = ''
        onChange(next.join(''))
        inputsRef.current[i - 1]?.focus()
      }
    } else if (e.key === 'ArrowLeft' && i > 0) {
      inputsRef.current[i - 1]?.focus()
    } else if (e.key === 'ArrowRight' && i < length - 1) {
      inputsRef.current[i + 1]?.focus()
    }
  }

  const handlePaste = (i: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '')
    if (!pasted) return
    e.preventDefault()
    const next = digits.slice()
    let idx = i
    for (const ch of pasted) {
      if (idx >= length) break
      next[idx] = ch
      idx++
    }
    commit(next, idx < length ? idx : length - 1)
  }

  return (
    <div className="flex items-center justify-center gap-2">
      {digits.map((d, i) => (
        <motion.input
          key={i}
          ref={(el) => { inputsRef.current[i] = el }}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={1}
          value={d}
          autoFocus={autoFocus && i === 0}
          disabled={disabled}
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          onChange={(e) => handleChange(i, e.target.value)}
          onKeyDown={(e) => handleKeyDown(i, e)}
          onPaste={(e) => handlePaste(i, e)}
          onFocus={(e) => e.target.select()}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, delay: i * 0.03 }}
          className="w-full max-w-[46px] aspect-square rounded-xl text-center text-xl font-semibold outline-none transition"
          style={{
            background: 'var(--bg-elevated)',
            border: `1px solid ${d ? 'var(--color-accent)' : 'var(--border-default)'}`,
            color: 'var(--text-primary)',
            boxShadow: d ? '0 0 0 3px var(--color-accent-shadow)' : 'none',
          }}
        />
      ))}
    </div>
  )
}
