import { useEffect, useMemo, useRef, useState } from 'react'
import { Globe2, Clock, CalendarDays, Check, RotateCcw, Locate, Search, X } from 'lucide-react'
import { useLanguage } from '../../context/LanguageContext'
import { usePreferences } from '../../context/PreferencesContext'
import {
  DEFAULT_PREFERENCES, detectTimezone, inLanguage, localeFor, timezoneLabel, zoneOffset,
  isValidLocale, isValidTimezone,
  formatDate, formatTime, formatRelative,
  type Preferences, type DateFormat, type TimeFormat, type WeekStart,
} from '../../utils/datetime'
import { Button, Card, CardBody, CardHeader, Chip, IconButton, Input } from '../ui'

/**
 * Region & time.
 *
 * Two things drive the shape of this screen.
 *
 * First, a format preference is meaningless as words — "dmy" tells you nothing
 * and "27/11/2026" tells you everything. So every control is labelled with its
 * own live output, and the card at the top is a running clock in the selected
 * zone rather than a static sample. Choosing becomes a matter of recognising
 * the right answer instead of decoding an abbreviation.
 *
 * Second, the two free-text fields here previously took the whole app down.
 * A locale or zone is handed straight to Intl, Intl throws RangeError on
 * anything it doesn't recognise, and a throw during render unmounts the tree —
 * so typing the "E" of "Europe/Paris" blanked the screen. That is fixed at the
 * source (utils/datetime.ts cannot throw any more), and this screen adds the
 * other half: a partial or wrong value is reported in the field and simply is
 * not applied, rather than being silently swallowed.
 */

function supportedTimezones(): string[] {
  try {
    const f = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf
    if (typeof f === 'function') return f('timeZone')
  } catch { /* not supported — fall through */ }
  return []
}

// One click for the common case, instead of a scroll through 400+ zones.
const QUICK_ZONES = [
  'Africa/Casablanca', 'Europe/London', 'Europe/Paris', 'Europe/Madrid',
  'America/New_York', 'America/Los_Angeles', 'Asia/Dubai', 'Asia/Tokyo',
]

/** Accent- and case-insensitive, so "reunion" matches "Indian/Réunion". */
function normalize(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
}

function zoneCity(tz: string): string {
  const seg = tz.split('/')
  return (seg[seg.length - 1] ?? tz).replace(/_/g, ' ')
}

function zoneArea(tz: string): string {
  return tz.includes('/') ? tz.split('/')[0] : 'Other'
}

/**
 * A clock that actually ticks, isolated into its own component so the
 * once-a-second re-render costs one text node instead of the whole page.
 */
function LiveClock({ prefs }: { prefs: Preferences }) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(id)
  }, [])
  return (
    <p className="text-3xl font-semibold tabular-nums tracking-tight text-content">
      {formatTime(now, prefs, { seconds: true })}
    </p>
  )
}

/**
 * Zone picker: a filter plus a listbox.
 *
 * Roving tabindex rather than 400 tab stops — exactly one option is reachable
 * with Tab and arrows/Home/End move within the list, which is the standard
 * listbox contract and the only way a list this long is usable from a keyboard.
 */
function ZoneListbox({
  zones, value, onSelect, labelId,
}: {
  zones: string[]
  value: string
  onSelect: (tz: string) => void
  labelId: string
}) {
  const { t } = useLanguage()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)

  const matches = useMemo(() => {
    const q = normalize(query.trim())
    const pool = q ? zones.filter((z) => normalize(z).includes(q)) : zones
    // Each row costs an Intl construction for its offset, so the list is
    // capped; search narrows well below this in practice.
    return pool.slice(0, 120)
  }, [zones, query])

  useEffect(() => { setActive(0) }, [query])

  // Keep the highlighted row in view when arrowing past the fold.
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`)
      ?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (matches.length === 0) return
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(i + 1, matches.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)) }
    else if (e.key === 'Home') { e.preventDefault(); setActive(0) }
    else if (e.key === 'End') { e.preventDefault(); setActive(matches.length - 1) }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(matches[active]) }
  }

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-content-tertiary"
          aria-hidden="true"
        />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={t('region.searchZone')}
          aria-label={t('region.searchZone')}
          aria-controls={`${labelId}-list`}
          autoComplete="off"
          spellCheck={false}
          className="h-9 w-full rounded-md border border-line bg-surface-elevated pl-9 pr-10 text-sm text-content
                     outline-none transition-colors duration-fast ease-out
                     placeholder:text-content-muted hover:border-line-strong
                     focus:border-[var(--color-accent)]"
        />
        {query && (
          <IconButton
            size="sm" variant="ghost" label={t('region.clearSearch')}
            onClick={() => setQuery('')}
            className="absolute right-0.5 top-1/2 -translate-y-1/2"
          >
            <X className="h-3.5 w-3.5" />
          </IconButton>
        )}
      </div>

      {matches.length === 0 ? (
        <p className="px-3 py-6 text-center text-xs text-content-tertiary">{t('region.noZones')}</p>
      ) : (
        <div
          ref={listRef}
          id={`${labelId}-list`}
          role="listbox"
          aria-labelledby={labelId}
          className="max-h-64 overflow-y-auto rounded-md border border-line"
        >
          {matches.map((tz, i) => {
            const selected = value === tz
            return (
              <div
                key={tz}
                data-idx={i}
                role="option"
                aria-selected={selected}
                tabIndex={i === active ? 0 : -1}
                onClick={() => onSelect(tz)}
                onFocus={() => setActive(i)}
                onKeyDown={onKeyDown}
                className={`flex cursor-pointer items-center gap-3 px-3 py-2 text-sm outline-none
                            transition-colors duration-fast ease-out
                            focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-accent)] ${
                  selected
                    ? 'bg-[var(--color-accent)]/10 text-[var(--color-accent)]'
                    : 'text-content hover:bg-surface-elevated'
                }`}
              >
                <span className="min-w-0 flex-1 truncate">
                  {zoneCity(tz)}
                  <span className="ml-2 text-2xs text-content-tertiary">{zoneArea(tz)}</span>
                </span>
                <span className="shrink-0 font-mono text-2xs tabular-nums text-content-tertiary">
                  {zoneOffset(tz)}
                </span>
                {selected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export default function RegionTab() {
  const { t, currentLanguage } = useLanguage()
  const { preferences, saving, save, preview } = usePreferences()

  const [draft, setDraft] = useState<Preferences>(preferences)
  const shown = inLanguage(draft, currentLanguage)
  // The last values the server actually holds. This has to be tracked
  // separately from `preferences`, because `preview()` writes the draft back
  // into `preferences` for the live preview — so comparing draft against it
  // always said "no changes" and the Save button could never enable.
  const [saved, setSaved] = useState<Preferences>(preferences)
  const [savedFlash, setSavedFlash] = useState(false)
  const [error, setError] = useState('')
  // What is in the locale box, which is not the same as what is applied: an
  // in-progress or invalid tag lives here and never reaches the preferences.
  const [localeText, setLocaleText] = useState(
    preferences.locale_region === 'auto' ? '' : preferences.locale_region,
  )

  // Adopt server values only until the user touches something.
  //
  // This guard is load-bearing: `preview()` writes the draft back into the
  // shared preferences, so without it every keystroke re-entered this effect
  // and reset the field to the saved value — the locale box could not be typed
  // into at all. Once the user has edited anything the draft is authoritative;
  // before that, a late-arriving fetch still populates the form.
  const touched = useRef(false)
  useEffect(() => {
    if (touched.current) return
    setDraft(preferences)
    setSaved(preferences)
    setLocaleText(preferences.locale_region === 'auto' ? '' : preferences.locale_region)
  }, [preferences])

  // Live preview: push the draft into the shared context so the clock above —
  // and every other date on screen — reflects it immediately.
  useEffect(() => { preview(draft) }, [draft, preview])

  const zones = useMemo(supportedTimezones, [])
  const dirty = useMemo(
    () => (Object.keys(DEFAULT_PREFERENCES) as (keyof Preferences)[])
      .some((k) => draft[k] !== saved[k]),
    [draft, saved],
  )

  const set = <K extends keyof Preferences>(key: K, value: Preferences[K]) => {
    touched.current = true
    setDraft((d) => ({ ...d, [key]: value }))
  }

  // Empty means automatic. Anything else is applied only once it is a tag Intl
  // actually recognises, so half-typed input previews as automatic instead of
  // as a broken value.
  const onLocaleChange = (raw: string) => {
    const text = raw.trim()
    touched.current = true
    setLocaleText(raw)
    set('locale_region', text && isValidLocale(text) ? text : 'auto')
  }
  const localeError = localeText.trim() && !isValidLocale(localeText.trim())
    ? t('region.invalidLocale')
    : undefined

  const onSave = async () => {
    setError('')
    try {
      await save(draft)
      setSaved(draft)
      setSavedFlash(true)
      window.setTimeout(() => setSavedFlash(false), 2000)
    } catch (e) {
      // Restore the last known-good values so the UI never claims a setting is
      // active when the server rejected it.
      preview(saved)
      setDraft(saved)
      setLocaleText(saved.locale_region === 'auto' ? '' : saved.locale_region)
      setError(e instanceof Error ? e.message : t('region.saveFailed'))
    }
  }

  const onReset = () => {
    touched.current = true
    setDraft(DEFAULT_PREFERENCES)
    setLocaleText('')
  }

  // Sample chosen so the formats are unmistakably different: a day past the
  // 12th so dmy and mdy cannot look alike, and an afternoon hour so 12h and
  // 24h differ.
  const sample = useMemo(() => new Date(2026, 10, 27, 15, 42, 0), [])
  const resolvedZone = draft.timezone === 'auto' || !isValidTimezone(draft.timezone)
    ? detectTimezone()
    : draft.timezone

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-semibold text-[var(--text-primary)]">{t('region.title')}</h2>
        <p className="mt-1 text-sm text-[var(--text-tertiary)]">{t('region.subtitle')}</p>
      </div>

      {/* ── Live clock ───────────────────────────────────────────────────── */}
      <Card>
        <CardBody>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-2xs uppercase tracking-wide text-content-tertiary">
                {t('region.currentTime')}
              </p>
              <LiveClock prefs={shown} />
              <p className="mt-1 text-sm text-content-secondary">{formatDate(new Date(), shown)}</p>
            </div>
            <div className="text-right">
              <p className="font-mono text-xs text-content-tertiary">{timezoneLabel(shown)}</p>
              <p className="mt-1 text-2xs text-content-tertiary">
                {t('region.previewRelative')}: {formatRelative(Date.now() - 3 * 3600_000, shown)}
              </p>
            </div>
          </div>
        </CardBody>
      </Card>

      {/* ── Time zone ────────────────────────────────────────────────────── */}
      <Card>
        <CardHeader
          title={
            <span id="region-tz-label" className="flex items-center gap-2">
              <Globe2 className="h-4 w-4" aria-hidden="true" />{t('region.timezone')}
            </span>
          }
          description={t('region.timezoneDesc')}
        />
        <CardBody className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Chip selected={draft.timezone === 'auto'} onClick={() => set('timezone', 'auto')}
                  icon={<Locate className="h-3.5 w-3.5" />}>
              {t('region.auto')} · {detectTimezone()}
            </Chip>
            {QUICK_ZONES.map((z) => (
              <Chip key={z} selected={draft.timezone === z} onClick={() => set('timezone', z)}>
                {zoneCity(z)}
              </Chip>
            ))}
          </div>

          {zones.length > 0 ? (
            <ZoneListbox
              zones={zones}
              value={draft.timezone}
              onSelect={(tz) => set('timezone', tz)}
              labelId="region-tz-label"
            />
          ) : (
            // No Intl.supportedValuesOf on this engine: degrade to typing it,
            // validated rather than trusted.
            <Input
              label={t('region.timezoneAll')}
              value={draft.timezone === 'auto' ? '' : draft.timezone}
              onChange={(e) => set('timezone', e.target.value.trim() || 'auto')}
              placeholder="Africa/Casablanca"
              hint={t('region.timezoneManualHint')}
              error={draft.timezone !== 'auto' && !isValidTimezone(draft.timezone)
                ? t('region.invalidZone') : undefined}
              spellCheck={false}
              autoComplete="off"
            />
          )}

          <p className="text-2xs text-content-tertiary">
            {t('region.previewZone')}: <span className="font-mono">{resolvedZone}</span>
          </p>
        </CardBody>
      </Card>

      {/* ── Formats ──────────────────────────────────────────────────────── */}
      <Card>
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <CalendarDays className="h-4 w-4" aria-hidden="true" />{t('region.formats')}
            </span>
          }
          description={t('region.formatsDesc')}
        />
        <CardBody className="space-y-4">
          <div>
            <p id="region-datefmt" className="mb-1.5 text-xs font-medium text-content-secondary">
              {t('region.dateFormat')}
            </p>
            <div className="flex flex-wrap gap-2" role="group" aria-labelledby="region-datefmt">
              {(['auto', 'dmy', 'mdy', 'ymd'] as DateFormat[]).map((f) => (
                <Chip key={f} selected={draft.date_format === f} onClick={() => set('date_format', f)}>
                  {f === 'auto' ? t('region.auto') : formatDate(sample, { ...shown, date_format: f })}
                </Chip>
              ))}
            </div>
          </div>

          <div>
            <p id="region-timefmt" className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-content-secondary">
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />{t('region.timeFormat')}
            </p>
            <div className="flex flex-wrap gap-2" role="group" aria-labelledby="region-timefmt">
              {(['auto', '12h', '24h'] as TimeFormat[]).map((f) => (
                <Chip key={f} selected={draft.time_format === f} onClick={() => set('time_format', f)}>
                  {f === 'auto' ? t('region.auto') : formatTime(sample, { ...shown, time_format: f })}
                </Chip>
              ))}
            </div>
          </div>

          <div>
            <p id="region-weekstart" className="mb-1.5 text-xs font-medium text-content-secondary">
              {t('region.weekStart')}
            </p>
            <div className="flex flex-wrap gap-2" role="group" aria-labelledby="region-weekstart">
              {(['auto', 'sat', 'sun', 'mon'] as WeekStart[]).map((w) => (
                <Chip key={w} selected={draft.week_start === w} onClick={() => set('week_start', w)}>
                  {t(`region.week.${w}` as never)}
                </Chip>
              ))}
            </div>
          </div>

          <Input
            label={t('region.locale')}
            value={localeText}
            onChange={(e) => onLocaleChange(e.target.value)}
            placeholder={`${t('region.auto')} (${localeFor(currentLanguage)})`}
            hint={t('region.localeHint')}
            error={localeError}
            spellCheck={false}
            autoComplete="off"
          />
        </CardBody>
      </Card>

      {error && <p role="alert" className="text-xs text-danger">{error}</p>}

      <div className="flex items-center gap-2">
        <Button variant="primary" onClick={onSave} disabled={!dirty} loading={saving}
                leadingIcon={<Check className="h-4 w-4" />}>
          {savedFlash ? t('region.saved') : t('common.save')}
        </Button>
        <Button variant="ghost" onClick={onReset} leadingIcon={<RotateCcw className="h-4 w-4" />}>
          {t('region.resetAuto')}
        </Button>
        {dirty && (
          <span className="text-2xs text-content-tertiary" aria-live="polite">
            {t('region.unsaved')}
          </span>
        )}
      </div>
    </div>
  )
}
