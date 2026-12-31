import { useState } from 'react'
import { companyApi, type CompanyAnswer, type Settings } from '../../api'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { useToast } from '../../context/ToastContext'
import { useAnswer } from '../../hooks/useAnswer'
import { adminErrorText } from '../../utils/adminError'
import SettingsCard from '../settings/SettingsCard'
import { Button, Input, Notice, Switch, Textarea } from '../ui'
import { AdminPage, Doing, Missing, useWindow } from './kit'
import { reloadOverview } from './overviewStore'

const NAME_MOST = 80

/** The company's name, maintenance, and what the server does on its own. */
export default function CompanySettings() {
  const { t } = useLanguage()
  const company = useAnswer('company', companyApi.get)
  const settings = useAnswer('settings', companyApi.settings)
  return (
    <AdminPage title={t('admin.settings')} description={t('admin.settings.about')} testId="admin-settings-page">
      {!company.data ? <Missing error={company.error} onRetry={company.reload} busy={company.busy} /> : (
        <>
          <Name key={company.data.company.name} answer={company.data} onSaved={company.set} />
          <Maintenance answer={company.data} onSaved={company.set} />
        </>
      )}
      {!settings.data ? <Missing error={settings.error} onRetry={settings.reload} busy={settings.busy} rows={1} /> : <Places settings={settings.data} onSaved={settings.set} />}
    </AdminPage>
  )
}

interface CompanyProps { answer: CompanyAnswer; onSaved: (now: CompanyAnswer) => void }

function Name({ answer: { company }, onSaved }: CompanyProps) {
  const { t } = useLanguage()
  const { refreshUser } = useAuth()
  const { showToast } = useToast()
  const [name, setName] = useState(company.name)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const typed = name.trim()
  const save = async () => {
    setBusy(true)
    setError('')
    try {
      onSaved((await companyApi.rename(typed)).data)
      showToast(t('admin.saved'))
      void refreshUser() // the name stands in many places
    } catch (err) {
      setError(adminErrorText(err, t))
    } finally {
      setBusy(false)
    }
  }
  return (
    <SettingsCard title={t('admin.company.name')} description={t('admin.company.nameHint')}>
      <form className="flex flex-wrap items-start gap-2" onSubmit={(e) => { e.preventDefault(); if (typed && typed !== company.name) void save() }}>
        <Input id="company-name" aria-label={t('admin.company.name')} value={name} maxLength={NAME_MOST} autoComplete="organization" error={error} onChange={(e) => { setName(e.target.value); setError('') }} containerClassName="min-w-[16rem] max-w-md flex-1" />
        <Button type="submit" variant="primary" loading={busy} disabled={!typed || typed === company.name}>{t('common.save')}</Button>
      </form>
    </SettingsCard>
  )
}

function Maintenance({ answer: { company }, onSaved }: CompanyProps) {
  const { t } = useLanguage()
  const { refreshUser } = useAuth()
  const { showToast } = useToast()
  const doing = useWindow<{ on: boolean }>()
  const [note, setNote] = useState('')
  const run = (on: boolean) => async () => {
    onSaved((await companyApi.setMaintenance(on, on ? note.trim() : '')).data)
    showToast(t(on ? 'admin.maintenance.isOn' : 'admin.maintenance.isOff'))
    void refreshUser()
    void reloadOverview()
  }
  return (
    <SettingsCard
      title={t('admin.maintenance')} description={t('admin.maintenance.about')} testId="company-maintenance"
      badge={<Switch id="maintenance" label={t('admin.maintenance')} checked={company.maintenance} tone="danger" onChange={(on) => { setNote(''); doing.show({ on }) }} />}
    >
      {company.maintenance && <Notice tone="warning">{company.maintenance_note ? t('admin.maintenance.onWith', { note: company.maintenance_note }) : t('admin.maintenance.on')}</Notice>}
      {doing.about && (
        <Doing
          key={doing.key} open={doing.open} onClose={doing.hide} danger={doing.about.on} run={run(doing.about.on)}
          title={t(doing.about.on ? 'admin.maintenance.start' : 'admin.maintenance.end')} description={t(doing.about.on ? 'admin.maintenance.startText' : 'admin.maintenance.endText')}
          confirm={t(doing.about.on ? 'admin.maintenance.start' : 'admin.maintenance.end')}
        >
          {doing.about.on && <Textarea id="maintenance-note" label={t('admin.maintenance.note')} hint={t('admin.maintenance.noteHint')} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Doing>
      )}
    </SettingsCard>
  )
}

function Places({ settings, onSaved }: { settings: Settings; onSaved: (now: Settings) => void }) {
  const { t } = useLanguage()
  const { showToast } = useToast()
  const [busy, setBusy] = useState(false)
  const set = async (geolocation: boolean) => {
    setBusy(true)
    try {
      onSaved((await companyApi.saveSettings({ ...settings, geolocation })).data)
      showToast(t('admin.saved'))
    } catch (err) {
      showToast(adminErrorText(err, t), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <SettingsCard
      title={t('admin.places')} description={t('admin.places.about')}
      badge={<Switch id="geolocation" label={t('admin.places')} checked={settings.geolocation} disabled={busy} onChange={(on) => void set(on)} />}
    >
      {settings.geolocation && !settings.places_file && <Notice>{t('admin.places.noFile')}</Notice>}
    </SettingsCard>
  )
}
