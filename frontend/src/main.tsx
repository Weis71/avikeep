import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { AuthProvider } from './context/AuthContext'
import { AppearanceProvider } from './context/AppearanceContext'
import { LanguageProvider, startLanguage } from './context/LanguageContext'
import { AccountKeyProvider } from './context/AccountKeyContext'
import { PreferencesProvider } from './context/PreferencesContext'
import { RealtimeProvider } from './context/RealtimeContext'
import { ToastProvider } from './context/ToastContext'
// Inter, served from our own origin. The optical-size build: large headings get
// Inter's display cut (tighter, finer) and small text its text cut, chosen by
// the browser from the font size (`font-optical-sizing: auto`, the default).
// Each script's file downloads only when a page uses that script.
import '@fontsource-variable/inter/opsz.css'
import './index.css'

const root = ReactDOM.createRoot(document.getElementById('root')!)

// The texts come first, so that the page never shows in another language.
void startLanguage().then((start) => root.render(
  <React.StrictMode>
    <BrowserRouter>
      {/* AppearanceProvider must be outermost so its DOM injection runs
          before any child renders and reads CSS variables. */}
      <AppearanceProvider>
        <LanguageProvider start={start}>
          {/* Directly inside LanguageProvider because the toast host translates
              its own chrome, and outside everything else so any feature — the
              dashboard, the Workspace hub, the Vault — reaches one toast
              surface instead of growing a second one. */}
          <ToastProvider>
          {/* Outside AuthProvider, which sets the account key when somebody
              signs in and drops it when they sign out. */}
          <AccountKeyProvider>
            <AuthProvider>
              {/* Inside AuthProvider: preferences are per-user, so they load
                  when a session appears and reset when it goes away. */}
              <PreferencesProvider>
                {/* Also inside AuthProvider: the live-update socket exists
                    only while there is a session to authenticate it, and it
                    closes itself the moment that session goes away. */}
                <RealtimeProvider>
                  <App />
                </RealtimeProvider>
              </PreferencesProvider>
            </AuthProvider>
          </AccountKeyProvider>
          </ToastProvider>
        </LanguageProvider>
      </AppearanceProvider>
    </BrowserRouter>
  </React.StrictMode>,
))
