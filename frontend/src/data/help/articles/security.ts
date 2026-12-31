import type { HelpArticle } from '../types'

// Signing in, keys, and who can read what.

export const securityArticles: HelpArticle[] = [
  {
    id: 'how-encryption-works',
    topic: 'security',
    title: 'Two kinds of storage, and who can read what',
    summary: 'Ordinary files can be managed by your company. Confidential things can’t be opened by anybody without a key.',
    popular: true,
    keywords: ['encryption', 'e2ee', 'end-to-end', 'zero knowledge', 'privacy', 'secure', 'keys', 'safe', 'who can see my files', 'what is avikeep'],
    blocks: [
      {
        type: 'list',
        items: [
          '**Files and team folders** are encrypted on the server’s disks, with keys the server has. So your company can manage them, bring them back and make copies. An administrator can open them, but only with a reason, for a limited time, and it is recorded.',
          '**The Vault, confidential spaces, Workspace documents, AI conversations and folder backups** are locked in your browser before they are sent (end-to-end encrypted). The server keeps them but can’t read them, and neither can an administrator.',
        ],
      },
      { type: 'p', text: 'What only you or a few people may read, such as salaries, contracts or personnel files, belongs in the Vault or in a confidential space.' },
      { type: 'note', tone: 'warning', text: 'If you lose your password, your recovery key and every passkey marked **No password needed**, nobody can open your end-to-end encrypted things again. There is no back door, not even for the administrator.' },
      { type: 'note', tone: 'info', text: 'One limit remains: the server also delivers this app. Whoever controls the server could change the app, so only use a server run by people you trust.' },
    ],
    action: { kind: 'route', label: 'See what administrators can see', to: '/support/articles/what-administrators-can-see' },
    related: ['what-administrators-can-see', 'confidential-spaces', 'recovery-key'],
  },
  {
    id: 'turn-on-two-factor',
    topic: 'security',
    title: 'Turn on two-factor authentication',
    summary: 'Ask for a code from your phone as well as your password when you sign in.',
    popular: true,
    keywords: ['2fa', 'two factor', 'mfa', 'authenticator', 'totp', 'google authenticator', 'otp', 'code'],
    blocks: [
      {
        type: 'steps',
        items: [
          'Open **Settings → Security & Auth**.',
          'Under **Two-Factor Authentication**, choose **Set up 2FA**. AVIkeep may ask for your password once more.',
          'Scan the QR code with an authenticator app, or type the secret into it.',
          'Enter the 6-digit code the app shows to finish.',
          'Save your 10 backup codes somewhere safe, away from your phone.',
        ],
      },
      { type: 'p', text: 'To turn it off later, confirm with your password and a code from the app, or a backup code. For a new phone, choose **Use another authenticator app** instead.' },
    ],
    action: { kind: 'route', label: 'Open Security & Auth', to: '/settings?section=security' },
    related: ['backup-codes', 'passkeys', 'lost-two-factor-device'],
  },
  {
    id: 'backup-codes',
    topic: 'security',
    title: 'Use and renew your backup codes',
    summary: 'One-time codes that let you sign in when your authenticator isn’t available.',
    keywords: ['backup codes', 'recovery codes', 'lost phone', '2fa codes', 'one time'],
    blocks: [
      { type: 'p', text: 'When you turn on two-factor authentication you get 10 backup codes. Each one works once, in place of a code from your app.' },
      { type: 'p', text: '**Settings → Security & Auth → Backup codes** shows how many you have left. Choose **Regenerate backup codes** to get a fresh set: you confirm with your password and a code, and the old codes stop working at once.' },
    ],
    action: { kind: 'route', label: 'Open Security & Auth', to: '/settings?section=security' },
    related: ['turn-on-two-factor', 'lost-two-factor-device'],
  },
  {
    id: 'lost-two-factor-device',
    topic: 'security',
    title: 'I lost the phone with my authenticator app',
    summary: 'Get back in with a backup code, a passkey or your recovery key, then set up your new phone.',
    keywords: ['lost phone', 'new phone', 'stolen phone', 'authenticator lost', 'can\'t get code', 'reset two-factor'],
    blocks: [
      {
        type: 'steps',
        items: [
          'On the sign-in page, enter a backup code instead of the code from the app. Each one works once. Or sign in with a passkey.',
          'No backup code and no passkey? Choose **Lost your phone and your backup codes?** on the sign-in page. Your password and your recovery key together turn two-factor off and remove your passkeys.',
          'After signing in, open **Settings → Security & Auth** and set up two-factor on the new phone, with **Use another authenticator app** if it is still on. The old phone’s codes stop working.',
        ],
      },
      { type: 'note', tone: 'warning', text: 'The recovery key replaces one lost thing, not two. If you don’t have it, or have just used it for a forgotten password, ask an administrator to reset two-factor for you. That opens nothing that is end-to-end encrypted.' },
    ],
    action: { kind: 'troubleshoot', label: 'Get guided help', id: 'two-factor' },
    related: ['backup-codes', 'passkeys', 'turn-on-two-factor'],
  },
  {
    id: 'passkeys',
    topic: 'security',
    title: 'Sign in with a passkey',
    summary: 'Your fingerprint, your face or a security key instead of a password.',
    popular: true,
    keywords: ['passkey', 'webauthn', 'fido', 'face id', 'touch id', 'fingerprint', 'windows hello', 'security key', 'yubikey', 'passwordless'],
    blocks: [
      {
        type: 'steps',
        items: [
          'Open **Settings → Security & Auth → Passkeys** and choose **Add a passkey**.',
          'Confirm with your password if you are asked for it, then follow what your device says.',
          'Next time, choose **Sign in with a passkey** on the sign-in page. You need neither your email address nor a code.',
        ],
      },
      { type: 'p', text: 'You can have up to 10 passkeys, for example one for each device. A passkey marked **No password needed** also opens your private documents, without your password.' },
      { type: 'p', text: 'Remove a passkey when you give a device away. Sessions opened with it end at once.' },
    ],
    action: { kind: 'route', label: 'Open Security & Auth', to: '/settings?section=security' },
    related: ['turn-on-two-factor', 'vault-locked-screen', 'recovery-key'],
  },
  {
    id: 'recovery-key',
    topic: 'security',
    title: 'Your recovery key',
    summary: 'It opens your Vault and your private documents if you forget your password.',
    keywords: ['recovery key', 'backup key', 'lost key', 'new recovery key', 'lose my recovery key', 'lost recovery key'],
    blocks: [
      {
        type: 'list',
        items: [
          'It is made in your browser at your first sign-in. The server never sees it, so nobody can send it to you again.',
          'Keep it on paper or in another password manager, away from your password.',
          'It replaces one lost thing: a forgotten password or, together with your password, a lost phone. It keeps working afterwards.',
        ],
      },
      { type: 'p', text: 'Lost it while you still know your password? Choose **Make a new recovery key** in **Settings → Security & Auth**. The old key works until you have saved the new one.' },
    ],
    action: { kind: 'route', label: 'Open Security & Auth', to: '/settings?section=security' },
    related: ['forgot-password', 'how-encryption-works', 'lost-two-factor-device'],
  },
  {
    id: 'active-sessions',
    topic: 'security',
    title: 'Sign out of other devices',
    summary: 'See where you are signed in, and end what you don’t recognize.',
    keywords: ['sessions', 'devices', 'sign out everywhere', 'log out', 'revoke', 'logged in', 'lost laptop'],
    blocks: [
      { type: 'p', text: '**Settings → Security & Auth → Active Sessions** lists the devices that are signed in to your account, and where they are if the server knows it.' },
      { type: 'p', text: 'End one with **Revoke session**, or all others at once with **Sign out everywhere else**. If you didn’t recognize one, change your password too.' },
    ],
    action: { kind: 'route', label: 'Open Security & Auth', to: '/settings?section=security' },
    related: ['login-history', 'change-your-password', 'suspicious-sign-in'],
  },
  {
    id: 'suspicious-sign-in',
    topic: 'security',
    title: 'Wrong passwords and a locked sign-in',
    summary: 'What happens after failed tries, and what to do when they weren’t yours.',
    keywords: ['locked', 'too many attempts', 'blocked', 'alert email', 'hacked', 'brute force', 'suspicious activity', 'wrong password'],
    blocks: [
      {
        type: 'list',
        items: [
          'After 5 wrong tries in a row you get an email, if this server can send any.',
          'After 10, signing in is closed for 15 minutes.',
          'Where you signed in lately, other people’s wrong tries can’t lock you out.',
        ],
      },
      { type: 'p', text: 'These tries weren’t yours? Then somebody knows your email address and is guessing. Change your password, sign out the other devices and turn on two-factor authentication.' },
    ],
    action: { kind: 'route', label: 'Open Security & Auth', to: '/settings?section=security' },
    related: ['active-sessions', 'turn-on-two-factor', 'stay-safe-from-phishing'],
  },
  {
    id: 'stay-safe-from-phishing',
    topic: 'security',
    title: 'Recognize scams and fake messages',
    summary: 'What nobody who helps you ever needs to know.',
    keywords: ['phishing', 'scam', 'fraud', 'fake email', 'impersonation', 'social engineering'],
    blocks: [
      { type: 'p', text: 'Nobody needs your password, recovery key, backup codes, two-factor codes or vault PIN to help you: not the administrator of this server, and not someone who says they work on AVIkeep. Never share them.' },
      {
        type: 'list',
        items: [
          'Only sign in on the AVIkeep address you normally use. Check it before you type your password.',
          'Treat messages that pressure you to act fast as suspicious.',
          'Not sure a message is genuine? Ask the administrator of this server in person or by phone, not by replying to it.',
        ],
      },
    ],
    action: { kind: 'route', label: 'Open Security & Auth', to: '/settings?section=security' },
    related: ['suspicious-sign-in', 'what-administrators-can-see'],
  },
  {
    id: 'what-administrators-can-see',
    topic: 'security',
    title: 'What administrators can and can’t see',
    summary: 'What the people who look after this server can read, and what stays closed to them.',
    popular: true,
    keywords: ['privacy', 'administrator', 'admin access', 'can the admin see my files', 'data access', 'server owner', 'file names', 'trust', 'spy'],
    blocks: [
      { type: 'p', text: 'Closed to them:' },
      {
        type: 'list',
        items: [
          'Your Vault, and the names of what is in it.',
          'Confidential spaces they are not a member of: names, files and notes.',
          'Your private Workspace documents, your AI conversations and the backups of your folders.',
          'Your password, your PIN and your recovery key. They never leave your browser.',
        ],
      },
      { type: 'p', text: 'Open to them:' },
      {
        type: 'list',
        items: [
          'Files and team folders, once they have opened them with a reason. If they are your own files, you are told at once who it was and why. Your company can also switch this off for personal files.',
          'The audit log: who signed in from where, and who uploaded, opened, shared or deleted what.',
          'Your name, address, role and groups, how much storage you use, and how many confidential spaces there are.',
          'Documents that you open in the Office editor: the server itself can read those.',
        ],
      },
      { type: 'note', tone: 'warning', text: 'An administrator can reset your password and then sign in as you. You notice it: you get a message, your own password stops working, and it is in the audit log. Your end-to-end encrypted things stay closed even then.' },
    ],
    related: ['how-encryption-works', 'notification-settings', 'ai-privacy'],
  },
]
