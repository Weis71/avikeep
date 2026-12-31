import { useLocation } from 'react-router-dom'
import { FileText, Image, Layers, Music, ShieldAlert, Star, Trash2, Users, UsersRound, Video } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useLanguage } from '../../context/LanguageContext'
import { useSpaces } from '../../context/SpacesContext'
import { folderPath, kindPath, PLACES } from '../../utils/places'
import { spaceName } from '../files/names'
import ImportButton from '../import/ImportButton'
import { Panel, PanelLink, PanelSection } from './Panel'
import StorageMeter from './StorageMeter'

/** The places files are in, what kind they are, and how much room is left. */
export default function FilesPanel({ onImport, className }: { onImport: () => void; className?: string }) {
  const { t } = useLanguage()
  const { pathname } = useLocation()
  const { me } = useAuth()
  const { personal, teams, visits, loaded } = useSpaces()
  const mine = pathname === PLACES.files || pathname.startsWith(`${PLACES.files}/${me?.storage.space_id}`)
  return (
    <Panel
      label={t('rail.files')}
      className={className}
      foot={(
        <>
          <ImportButton onClick={onImport} />
          {personal && <StorageMeter used={personal.used_bytes} reserved={personal.reserved_bytes} quota={personal.quota_bytes} />}
        </>
      )}
    >
      <PanelSection title={t('panel.library')}>
        <PanelLink id="nav-all" to={PLACES.files} active={mine} icon={<Layers />}>{t('files.mine')}</PanelLink>
        <PanelLink id="nav-shared" to={PLACES.shared} icon={<Users />}>{t('nav.shared')}</PanelLink>
        <PanelLink id="nav-favorites" to={PLACES.starred} icon={<Star />}>{t('nav.favorites')}</PanelLink>
        <PanelLink id="nav-trash" to={PLACES.trash} icon={<Trash2 />}>{t('nav.trash')}</PanelLink>
      </PanelSection>
      <PanelSection title={t('files.teams')}>
        {teams.map((s) => <PanelLink key={s.id} id={`nav-space-${s.id}`} to={folderPath(s.id)} icon={<UsersRound />}>{s.name}</PanelLink>)}
        {loaded && teams.length === 0 && <p className="px-3 text-xs leading-relaxed text-content-tertiary">{t('files.noTeams')}</p>}
      </PanelSection>
      {visits.length > 0 && (
        <PanelSection title={t('files.visits')}>
          {visits.map((s) => <PanelLink key={s.id} id={`nav-space-${s.id}`} to={folderPath(s.id)} icon={<ShieldAlert />}>{spaceName(s, t)}</PanelLink>)}
        </PanelSection>
      )}
      <PanelSection title={t('panel.browse')}>
        <PanelLink id="nav-documents" to={kindPath('documents')} icon={<FileText />}>{t('nav.documents')}</PanelLink>
        <PanelLink id="nav-images" to={kindPath('images')} icon={<Image />}>{t('filter.images')}</PanelLink>
        <PanelLink id="nav-videos" to={kindPath('videos')} icon={<Video />}>{t('filter.videos')}</PanelLink>
        <PanelLink id="nav-audio" to={kindPath('audio')} icon={<Music />}>{t('nav.audio')}</PanelLink>
      </PanelSection>
    </Panel>
  )
}
