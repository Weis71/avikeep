import type { HelpArticle } from '../types'

// Getting started, your account, and Settings.

export const basicsArticles: HelpArticle[] = [
  // ── Getting started ──
  {
    id: 'tour-of-avikeep',
    topic: 'getting-started',
    title: 'A quick tour of AVIkeep',
    summary: 'What each part of AVIkeep is for and where to find it.',
    popular: true,
    keywords: ['overview', 'start', 'new', 'products', 'navigation', 'menu', 'what is avikeep'],
    blocks: [
      { type: 'p', text: 'AVIkeep runs on your company’s own server. Its parts are in the bar on the left, or at the bottom of the screen on a phone.' },
      {
        type: 'list',
        items: [
          '**Files**: your own files, your team folders and what others share with you.',
          '**Workspace**: private documents, spreadsheets and presentations, end-to-end encrypted.',
          '**Vault**: your passwords, notes and one-time codes, and the confidential spaces you belong to.',
          '**Lens**: what fills your storage, and what can go.',
          '**AI**: an assistant that can work on your files and documents when you let it.',
          '**Backup**: encrypted backups of folders on your computer.',
        ],
      },
      { type: 'p', text: 'Your picture at the top opens a menu with **Settings** and **Help**. People who look after the server also find **Administration** there.' },
    ],
    action: { kind: 'route', label: 'Go to Files', to: '/files' },
    related: ['first-steps', 'how-encryption-works', 'upload-files'],
  },
  {
    id: 'first-steps',
    topic: 'getting-started',
    title: 'What to do first',
    summary: 'A few minutes that make sure you never lose access.',
    popular: true,
    keywords: ['checklist', 'setup', 'secure', 'onboarding', 'begin', 'first sign-in', 'new account'],
    blocks: [
      {
        type: 'steps',
        items: [
          'Choose your own password when you sign in for the first time. Nobody else should know it, not even the administrator who made your account.',
          'Save your recovery key on paper or in another password manager. If you forget your password, only this key can open your Vault and your private documents.',
          'Turn on two-factor authentication in **Settings → Security & Auth**, and keep the 10 backup codes somewhere safe.',
          'Add a passkey on the same page. Then you sign in with your fingerprint, your face or the PIN of your device.',
          'Choose your language and how dates are written in **Settings → Language** and **Settings → Region & time**.',
          'Open the **Vault** once and set a PIN. It is the place for what only you, or a few people, may read.',
        ],
      },
    ],
    action: { kind: 'route', label: 'Open security settings', to: '/settings?section=security' },
    related: ['recovery-key', 'turn-on-two-factor', 'passkeys', 'vault-getting-started'],
  },
  // ── Account ──
  {
    id: 'update-your-profile',
    topic: 'account',
    title: 'Change your name, photo or email address',
    summary: 'All of it is in your profile.',
    keywords: ['avatar', 'picture', 'photo', 'name', 'rename', 'profile', 'change my name', 'change email address'],
    blocks: [
      {
        type: 'steps',
        items: [
          'Open **Settings → Account Profile**.',
          'Correct your **Full name** and save it.',
          'Choose **Upload photo** for a picture, or **Remove Profile Picture** to go back to your initials.',
          'For a new email address, choose **Change address**. You confirm it with a code.',
        ],
      },
      { type: 'p', text: 'The page also shows your role, your account ID and what happened to your account recently.' },
    ],
    action: { kind: 'route', label: 'Open Account Profile', to: '/settings?section=profile' },
    related: ['verify-your-email', 'change-your-password'],
  },
  {
    id: 'change-your-password',
    topic: 'account',
    title: 'Change your password',
    summary: 'Set a new one while you are signed in.',
    keywords: ['change password', 'new password', 'update password', 'strong password', 'password rules'],
    blocks: [
      {
        type: 'steps',
        items: [
          'Open **Settings → Security & Auth** and find **Change Password**.',
          'Enter your current password, a code from your authenticator app if two-factor is on, and the new password.',
          'Choose **Update Password**. Your other devices are signed out. Everything you stored and your recovery key stay as they are.',
        ],
      },
      { type: 'p', text: 'A password needs at least 12 characters and has to be hard to guess. Four or five words that don’t belong together are better than a short one with special characters.' },
      { type: 'note', tone: 'tip', text: 'You forgot the current one? Use **Forgot password?** on the sign-in page, with your recovery key.' },
    ],
    action: { kind: 'route', label: 'Open Security & Auth', to: '/settings?section=security' },
    related: ['forgot-password', 'recovery-key'],
  },
  {
    id: 'forgot-password',
    topic: 'account',
    title: 'I forgot my password',
    summary: 'Set a new one with your recovery key. Nothing is lost.',
    popular: true,
    keywords: ['forgot', 'lost password', 'reset password', 'recover', 'recovery', 'locked out', 'password reset by administrator', 'can\'t login'],
    blocks: [
      {
        type: 'steps',
        items: [
          'On the sign-in page, choose **Forgot password?**.',
          'Enter your email address, your recovery key and a new password.',
          'Sign in with the new password.',
        ],
      },
      { type: 'p', text: 'Your files, your Vault and your documents stay as they are. All your devices are signed out. The recovery key keeps working, so put it back in its safe place. Two-factor authentication stays on.' },
      { type: 'p', text: 'You have neither? A passkey marked **No password needed** helps too: sign in with it and make a new recovery key at once in **Settings → Security & Auth**.' },
      { type: 'note', tone: 'warning', text: 'Without your password, your recovery key or such a passkey, ask an administrator to reset your password. Your files and team folders are still there then. But nobody can open your Vault, your private documents, your AI conversations and your folder backups any more, and you start again with empty ones.' },
    ],
    action: { kind: 'troubleshoot', label: 'Get guided help signing in', id: 'sign-in' },
    related: ['recovery-key', 'cant-sign-in', 'change-your-password'],
  },
  {
    id: 'verify-your-email',
    topic: 'account',
    title: 'Use a new email address',
    summary: 'The new address counts once you have entered the code sent to it.',
    keywords: ['verification', 'verify', 'code', 'confirm email', 'change email', 'new email', 'email code'],
    blocks: [
      {
        type: 'steps',
        items: [
          'Open **Settings → Account Profile**, choose **Change address** and enter the new address.',
          'Enter the 6-digit code that was sent there, on the same page.',
        ],
      },
      { type: 'p', text: 'Until then nothing changes: you sign in with the old address. A code works for 10 minutes, and **Resend code** sends another one. A change nobody confirms ends by itself after 24 hours.' },
      { type: 'note', tone: 'info', text: 'If this server can’t send email, the code is only in its log. Ask the administrator for it. An administrator can also change your address for you.' },
    ],
    action: { kind: 'route', label: 'Open Account Profile', to: '/settings?section=profile' },
    related: ['email-code-not-arriving', 'update-your-profile'],
  },
  {
    id: 'download-your-data',
    topic: 'account',
    title: 'See what is stored about you, or leave',
    summary: 'Download what the server knows about you, and what happens when your account is closed.',
    keywords: ['export', 'gdpr', 'data request', 'copy of data', 'delete account', 'close account', 'leave company', 'deactivate'],
    blocks: [
      { type: 'p', text: '**Settings → Data & Privacy → Download my data** saves a file with your account, your sign-ins and sessions, your storage, and how many items your Vault has. It contains no files and no secrets: download files from **Files**, and your passwords with **Import / Export** in the Vault.' },
      { type: 'p', text: 'You can’t delete your account yourself, because it belongs to your company. Ask an administrator. They decide whether your files are deleted or stay as a team folder. Your Vault, your private documents, your AI conversations and your folder backups are always deleted with the account, so save what you still need before.' },
    ],
    action: { kind: 'route', label: 'Open Data & Privacy', to: '/settings?section=privacy' },
    related: ['what-administrators-can-see', 'vault-import-export'],
  },
  {
    id: 'login-history',
    topic: 'account',
    title: 'See where your account was used',
    summary: 'Check recent sign-ins and access to spot anything you don’t recognize.',
    keywords: ['history', 'activity', 'sign-ins', 'access log', 'devices', 'suspicious'],
    blocks: [
      { type: 'p', text: '**Settings → Data & Privacy → Login & Access History** lists the sign-ins and access to your account, with when each was last seen.' },
      { type: 'p', text: 'If something looks wrong: change your password, sign out the sessions you don’t recognize in **Settings → Security & Auth → Active Sessions**, and turn on two-factor authentication.' },
    ],
    action: { kind: 'route', label: 'Open Data & Privacy', to: '/settings?section=privacy' },
    related: ['active-sessions', 'suspicious-sign-in', 'change-your-password'],
  },
  // ── Settings ──
  {
    id: 'language-and-region',
    topic: 'settings',
    title: 'Change the language, time zone and date format',
    summary: 'Use AVIkeep in your language, with dates and times written your way.',
    keywords: ['change language', 'change time zone', 'language', 'translate', 'french', 'spanish', 'german', 'italian', 'portuguese', 'turkish', 'russian', 'timezone', 'time zone', 'date format', '24 hour', 'week'],
    blocks: [
      { type: 'p', text: '**Settings → Language** switches AVIkeep between English, Français, Español, Deutsch, Italiano, Português, Türkçe and Русский.' },
      { type: 'p', text: '**Settings → Region & time** sets your **Time zone** (automatic, or one you choose), your **Region**, the **Date format**, the **Time format** and the **First day of the week**. A preview shows the result before you save.' },
    ],
    action: { kind: 'route', label: 'Open Language settings', to: '/settings?section=language' },
    related: ['appearance', 'notification-settings'],
  },
  {
    id: 'appearance',
    topic: 'settings',
    title: 'Change how AVIkeep looks',
    summary: 'Light or dark mode, accent colour, text size and animations.',
    keywords: ['theme', 'dark mode', 'light mode', 'colour', 'color', 'font size', 'animations', 'accessibility', 'contrast'],
    blocks: [
      { type: 'p', text: 'Open **Settings → Appearance** to choose:' },
      {
        type: 'list',
        items: [
          '**Display Mode**: Light, Dark, Midnight (pure black) or System, which follows your device.',
          '**Accent Color** for buttons, links and selections, or a ready-made preset.',
          '**Font Size**: Small, Default or Large.',
          '**Border Radius**: from Sharp to Pill.',
          '**Remove animations**, if motion is distracting or your device is slow.',
        ],
      },
    ],
    action: { kind: 'route', label: 'Open Appearance', to: '/settings?section=appearance' },
    related: ['language-and-region'],
  },
  {
    id: 'notification-settings',
    topic: 'settings',
    title: 'Choose which messages you get',
    summary: 'Three switches, and a few messages that always come.',
    keywords: ['notifications', 'emails', 'alerts', 'unsubscribe', 'mute', 'bell'],
    blocks: [
      { type: 'p', text: '**Settings → Notifications** has a switch for sign-ins from a new device, for things others share with you, and for storage that is almost full.' },
      { type: 'p', text: 'Messages about your password, two-factor authentication, passkeys, recovery key and Vault always come. So do those about an administrator who opened your files. They are how you notice something you didn’t do.' },
      { type: 'note', tone: 'info', text: 'Emails arrive only if this server can send them. In the app you find messages under the bell.' },
    ],
    action: { kind: 'route', label: 'Open Notifications', to: '/settings?section=notifications' },
    related: ['suspicious-sign-in', 'what-administrators-can-see'],
  },
]
