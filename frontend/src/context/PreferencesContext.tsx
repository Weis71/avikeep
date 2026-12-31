import {
  createContext, useContext, useEffect, useState, useCallback, useMemo, ReactNode,
} from 'react'
import { authApi } from '../api'
import { useAuth } from './AuthContext'
import { useLanguage } from './LanguageContext'
import {
  DEFAULT_PREFERENCES, type Preferences,
  formatDate, formatTime, formatDateTime, formatRelative, formatRelativeShort,
  inLanguage, weekStartIndex,
} from '../utils/datetime'

/**
 * PreferencesContext — the user's regional & formatting choices, plus the
 * formatters bound to them.
 *
 * Components call `fmt.dateTime(x)` rather than importing the raw helpers, so
 * they never have to thread preferences through props, and a change here
 * re-renders every date in the app at once.
 *
 * Failure is deliberately silent and non-blocking: these are display
 * preferences, so a failed load falls back to all-'auto' (identical to the
 * behaviour before this feature existed) rather than blocking the UI or
 * showing an error for something the user didn't ask for.
 */

interface PreferencesContextValue {
  preferences: Preferences
  loading: boolean
  saving: boolean
  /** Persists the full set and updates local state on success. */
  save: (next: Preferences) => Promise<void>
  /** Local-only update, for live preview before the user commits. */
  preview: (next: Preferences) => void
  fmt: {
    date: (v: Date | string | number) => string
    time: (v: Date | string | number) => string
    /** Wall-clock time including seconds, for live readouts. */
    clock: (v: Date | string | number) => string
    dateTime: (v: Date | string | number) => string
    relative: (v: Date | string | number) => string
    /** Abbreviated relative phrase, for tight list columns. */
    relativeShort: (v: Date | string | number) => string
    weekStartIndex: number
  }
}

const PreferencesContext = createContext<PreferencesContextValue | undefined>(undefined)

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const { currentLanguage: language } = useLanguage()
  const who = user?.id
  const [preferences, setPreferences] = useState<Preferences>(DEFAULT_PREFERENCES)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)

  // Load on sign-in; reset to defaults on sign-out so a second account on the
  // same browser never inherits the first one's formatting.
  useEffect(() => {
    let cancelled = false
    if (!who) {
      setPreferences(DEFAULT_PREFERENCES)
      return
    }
    setLoading(true)
    authApi.getPreferences()
      .then((res) => { if (!cancelled) setPreferences({ ...DEFAULT_PREFERENCES, ...res.data }) })
      .catch(() => { /* display-only: stay on defaults */ })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [who])

  const preview = useCallback((next: Preferences) => setPreferences(next), [])

  const save = useCallback(async (next: Preferences) => {
    setSaving(true)
    try {
      const res = await authApi.setPreferences(next)
      setPreferences({ ...DEFAULT_PREFERENCES, ...res.data })
    } finally {
      setSaving(false)
    }
  }, [])

  const fmt = useMemo(() => {
    const chosen = inLanguage(preferences, language)
    return {
      date: (v: Date | string | number) => formatDate(v, chosen),
      time: (v: Date | string | number) => formatTime(v, chosen),
      clock: (v: Date | string | number) => formatTime(v, chosen, { seconds: true }),
      dateTime: (v: Date | string | number) => formatDateTime(v, chosen),
      relative: (v: Date | string | number) => formatRelative(v, chosen),
      relativeShort: (v: Date | string | number) => formatRelativeShort(v, chosen),
      weekStartIndex: weekStartIndex(chosen),
    }
  }, [preferences, language])

  const value = useMemo<PreferencesContextValue>(
    () => ({ preferences, loading, saving, save, preview, fmt }),
    [preferences, loading, saving, save, preview, fmt],
  )

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>
}

export function usePreferences() {
  const ctx = useContext(PreferencesContext)
  if (!ctx) throw new Error('usePreferences must be used within PreferencesProvider')
  return ctx
}

/** Shorthand for the common case — just the formatters. */
export function useFormat() {
  return usePreferences().fmt
}
