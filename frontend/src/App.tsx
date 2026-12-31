import { useEffect, Suspense, lazy, type ReactNode } from 'react'
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import BlockedGate, { UnreachableScreen } from './components/account/BlockedGate'
import IdleGuard from './components/account/IdleGuard'
import OwnPasswordGate from './components/account/OwnPasswordGate'
import ReauthDialog from './components/account/ReauthDialog'
import RecoveryKeyGate from './components/account/RecoveryKeyGate'
import TwoFactorGate from './components/account/TwoFactorGate'
import UnlockGate from './components/account/UnlockGate'
import BrandSpinner from './components/BrandSpinner'
import ErrorBoundary from './components/ErrorBoundary'
import PasskeyLinkBanner from './components/PasskeyLinkBanner'
import Atmosphere from './components/shell/Atmosphere'
import { useAccountKey } from './context/AccountKeyContext'
import { useAppearance } from './context/AppearanceContext'
import { useAuth } from './context/AuthContext'
import { stopBackups } from './services/backup/lifecycle'
import { nextParam, safeNextPath } from './utils/nextPath'

// Every page is a file of its own, loaded when somebody opens it. They come as
// real <script type="module"> files, which the page's security rules
// (script-src 'self') require.
const Login = lazy(() => import('./pages/Login'))
const Setup = lazy(() => import('./pages/Setup'))
const AppShell = lazy(() => import('./components/shell/AppShell'))
const Home = lazy(() => import('./components/shell/AppShell').then((m) => ({ default: m.Home })))
const FilesArea = lazy(() => import('./components/files/FilesArea'))
const WorkspaceArea = lazy(() => import('./components/workspace/WorkspaceArea'))
const VaultArea = lazy(() => import('./components/vault/VaultArea'))
const SpaceLens = lazy(() => import('./components/SpaceLensDashboard'))
const AIWorkspace = lazy(() => import('./components/ai/AIWorkspace'))
const BackupView = lazy(() => import('./components/backup/BackupView'))
const Administration = lazy(() => import('./pages/Administration'))
const Settings = lazy(() => import('./pages/Settings'))
const SupportCenter = lazy(() => import('./pages/SupportCenter'))
const TransfersPanel = lazy(() => import('./components/files/TransfersPanel'))
const PublicLinkPage = lazy(() => import('./pages/PublicLinkPage'))
const InvitePage = lazy(() => import('./pages/InvitePage'))
const NotFound = lazy(() => import('./pages/NotFound'))

function Loading() {
  return (
    <div className="flex h-screen items-center justify-center" style={{ background: 'var(--bg-base)' }}>
      <BrandSpinner size={48} />
    </div>
  )
}

/**
 * Gates — what can stand between signing in and the app, in the order somebody
 * meets it. The server decides (`blocked` and `step` of /auth/me) and refuses
 * everything else until the step is done.
 *
 *  1. the company's rules let the person in from here, now;
 *  2. the password an administrator gave them is replaced by their own;
 *  3. there is a recovery key;
 *  4. whoever must have two-factor has it;
 *  5. this browser has the key to what only they can read.
 */
function Gates({ children }: { children: ReactNode }) {
  return (
    <BlockedGate>
      <OwnPasswordGate>
        <RecoveryKeyGate>
          <TwoFactorGate>
            <UnlockGate>{children}</UnlockGate>
          </TwoFactorGate>
        </RecoveryKeyGate>
      </OwnPasswordGate>
    </BlockedGate>
  )
}

/** Around every page for people who are signed in. It stays while pages come
 *  and go, and the uploads' panel with it. */
function SignedIn() {
  const { user, loading, unreachable } = useAuth()
  const location = useLocation()
  if (loading) return <Loading />
  if (!user && unreachable) return <UnreachableScreen />
  if (!user) return <Navigate to={`/login${nextParam(location)}`} replace />
  return (
    <>
      <Gates>
        <Suspense fallback={<Loading />}><Outlet /></Suspense>
        <Suspense fallback={null}><TransfersPanel /></Suspense>
      </Gates>
      <IdleGuard />
    </>
  )
}

/** The sign-in page. Somebody who is signed in goes on to where `?next=` points
 *  (utils/nextPath.ts). */
function SignedOut({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) return <Loading />
  return user ? <Navigate to={safeNextPath()} replace /> : <>{children}</>
}

export default function App() {
  useAppearance() // the theme's variables are on <html>

  // No key outlives the session, and no backup goes on without either.
  const { user, loading } = useAuth()
  const { clearAccountKey, hasAccountKey } = useAccountKey()
  const { pathname } = useLocation()
  useEffect(() => {
    if (!loading && !user) clearAccountKey()
  }, [user, loading, clearAccountKey])
  useEffect(() => {
    if (!hasAccountKey || (!loading && !user)) stopBackups()
  }, [hasAccountKey, user, loading])

  return (
    <div className="min-h-screen" style={{ background: 'var(--bg-base)', color: 'var(--text-primary)', transition: 'background 200ms ease, color 200ms ease' }}>
      {/* The light the app sits in: fixed, inert, below the content layer. */}
      <Atmosphere />
      <div className="relative z-10">
        {/* An error inside a page shows a page of its own that can be recovered
            from, and is gone after navigating away. A page whose file could not
            be loaded (a tab that outlived an update) reloads itself once. */}
        <ErrorBoundary label="route" variant="page" resetKeys={[pathname]}>
          <Suspense fallback={<Loading />}>
            <Routes>
              <Route path="/login" element={<SignedOut><Login /></SignedOut>} />
              <Route path="/setup" element={<Setup />} />
              <Route element={<SignedIn />}>
                <Route element={<AppShell />}>
                  <Route index element={<Home />} />
                  <Route path="files/*" element={<FilesArea />} />
                  <Route path="workspace/*" element={<WorkspaceArea />} />
                  <Route path="vault/*" element={<VaultArea />} />
                  <Route path="lens/:space?" element={<SpaceLens />} />
                  <Route path="assistant" element={<AIWorkspace />} />
                  <Route path="backup" element={<BackupView />} />
                  <Route path="administration/*" element={<Administration />} />
                </Route>
                <Route path="settings" element={<Settings />} />
                <Route path="support/*" element={<SupportCenter />} />
              </Route>
              {/* A public link. What opens it is behind the #, which no browser
                  sends along: it stays out of every server's log. */}
              <Route path="/s" element={<PublicLinkPage />} />
              {/* An invitation to a private document. For people who are not
                  signed in too: they see what they were sent first. The key
                  behind the # never reaches the server. */}
              <Route path="/i/:id" element={<InvitePage />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </div>
      <PasskeyLinkBanner />
      <ReauthDialog />
    </div>
  )
}
