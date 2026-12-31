import { useEffect, useState } from 'react'
import { useLanguage } from '../../context/LanguageContext'
import { safetyNumberOf } from '../../utils/workspace/fingerprint'
import type { PublicKeys } from '../../utils/workspace/fingerprint'
import { Checkbox, Notice, cn } from '../ui'

/** The number two people compare; "" until it is worked out. */
export function useSafetyNumber(mine: PublicKeys | null, theirs: PublicKeys | null): string {
  const [known, setKnown] = useState<{ mine: PublicKeys; theirs: PublicKeys; number: string } | null>(null)
  useEffect(() => {
    if (!mine || !theirs) return
    let over = false
    void safetyNumberOf(mine, theirs).then((number) => { if (!over) setKnown({ mine, theirs, number }) })
    return () => { over = true }
  }, [mine, theirs])
  return known && known.mine === mine && known.theirs === theirs ? known.number : ''
}

/** A number to be read aloud and compared. */
export function SafetyNumber({ label, number, old }: { label?: string; number: string; old?: boolean }) {
  return (
    <div>
      {label && <p className="text-2xs font-medium text-content-tertiary">{label}</p>}
      <p className={cn('select-all break-words font-mono text-xs tracking-wider', old ? 'text-content-tertiary line-through' : 'text-content')}>{number || '…'}</p>
    </div>
  )
}

/**
 * Somebody's keys are others than before. "They started over" and "somebody is
 * in between" look the same from here, so a person has to find out, and says
 * here that they did.
 */
export default function KeyChange({ mine, offered, before, sure, onSure }: {
  mine: PublicKeys
  offered: PublicKeys
  /** Null when there is no note of what they were. */
  before: PublicKeys | null
  sure: boolean
  onSure: (sure: boolean) => void
}) {
  const { t } = useLanguage()
  const was = useSafetyNumber(mine, before)
  const now = useSafetyNumber(mine, offered)
  return (
    <div className="space-y-3">
      <Notice tone="danger">
        <p className="font-medium text-content">{t('workspace.share.keyChanged')}</p>
        <p className="mt-1">{t('workspace.share.keyChangedBody')}</p>
      </Notice>
      <SafetyNumber label={t('workspace.share.previousKey')} number={before ? was : '—'} old={!!before} />
      <SafetyNumber label={t('workspace.share.currentKey')} number={now} />
      <Checkbox id="key-change-sure" checked={sure} onChange={onSure}>{t('workspace.share.keyChangedConfirm')}</Checkbox>
    </div>
  )
}
