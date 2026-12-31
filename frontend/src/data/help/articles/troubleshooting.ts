import type { HelpArticle } from '../types'

// What to do when something does not work, and who to ask.

export const troubleshootingArticles: HelpArticle[] = [
  {
    id: 'ask-your-administrator',
    topic: 'troubleshooting',
    title: 'Ask your administrator for help',
    summary: 'Who can help with this server, and what to send them.',
    popular: true,
    keywords: ['contact', 'support', 'help desk', 'report a problem', 'bug', 'administrator', 'who runs this server', 'talk to someone', 'technical details'],
    blocks: [
      { type: 'p', text: 'AVIkeep runs on a private server, and there is no support desk behind it. Whoever runs the server, usually the one who gave you your account, is the one who can help.' },
      {
        type: 'steps',
        items: [
          'At the end of a help article or guide, choose **Copy technical details**.',
          'Paste them into a message to your administrator, and say what you were doing and what happened instead.',
          'Add a screenshot of the error, if there is one.',
        ],
      },
      { type: 'p', text: 'The details name the app version, your browser and your device. They never contain a password, a key or a file. Choose **See what is copied** to read them first.' },
      { type: 'note', tone: 'tip', text: 'Don’t send passwords, recovery keys, backup codes or vault items. Nobody needs them to help you.' },
    ],
    action: { kind: 'route', label: 'Open the status page', to: '/support/status' },
    related: ['service-status', 'what-administrators-can-see'],
  },
  {
    id: 'service-status',
    topic: 'troubleshooting',
    title: 'Check whether AVIkeep is working normally',
    summary: 'The status page shows live checks and uptime history.',
    keywords: ['status', 'down', 'outage', 'not working', 'slow', 'uptime', 'maintenance', 'incident'],
    blocks: [
      { type: 'p', text: 'The **Status** page in the Help Center shows whether the database, file storage and (when it is enabled) the Office editor are answering, and how quickly.' },
      {
        type: 'list',
        items: [
          'The server checks itself every 5 minutes and keeps 90 days of history.',
          'A grey day means no checks were recorded, for example while the server itself was offline or restarting.',
          'Planned maintenance and notices from the administrator are shown at the top.',
        ],
      },
    ],
    action: { kind: 'route', label: 'Open the status page', to: '/support/status' },
    related: ['page-didnt-load', 'ask-your-administrator'],
  },
  {
    id: 'cant-sign-in',
    topic: 'troubleshooting',
    title: 'I can’t sign in',
    summary: 'Wrong password, a missing code, or a closed door: what to do about each.',
    popular: true,
    keywords: ['login', 'can\'t log in', 'locked out', 'wrong password', 'suspended', 'network', 'vpn', 'expired password'],
    blocks: [
      {
        type: 'list',
        items: [
          '**Wrong email address or password**: check for typos and Caps Lock. Forgot the password? Use **Forgot password?** with your recovery key.',
          '**A code you don’t have**: use a backup code or a passkey, or choose **Lost your phone and your backup codes?**.',
          '**Too many attempts**: wait 15 minutes, then try again.',
          '**First password no longer valid**: it works for 7 days. Ask the administrator for a new one.',
          '**Not from this network, or suspended**: only your administrator can change that.',
        ],
      },
    ],
    action: { kind: 'troubleshoot', label: 'Start the sign-in troubleshooter', id: 'sign-in' },
    related: ['forgot-password', 'lost-two-factor-device', 'suspicious-sign-in'],
  },
  {
    id: 'upload-failed',
    topic: 'troubleshooting',
    title: 'A file won’t upload',
    summary: 'What the message says, and what helps.',
    keywords: ['upload error', 'upload stuck', 'too large', 'storage full', 'network error', 'retry', 'disk full'],
    blocks: [
      {
        type: 'list',
        items: [
          '**Too large**: a file can have up to 10 GB, unless your company has set another limit. Split it, or ask your administrator.',
          '**There is not enough storage left here.**: free up space, or ask your administrator for more.',
          '**The server’s disk is full. Tell your administrator.**: nothing you can do yourself. Your files are safe.',
          '**It stops part-way**: keep the tab open and check the connection. It goes on by itself, or start it again: what is already there isn’t sent twice.',
        ],
      },
    ],
    action: { kind: 'troubleshoot', label: 'Start the upload troubleshooter', id: 'upload' },
    related: ['upload-files', 'storage-quota', 'free-up-space'],
  },
  {
    id: 'page-didnt-load',
    topic: 'troubleshooting',
    title: '“This part of AVIkeep didn’t load”',
    summary: 'Usually an update arrived while your tab was open. Reload the page.',
    keywords: ['error page', 'something went wrong', 'blank page', 'did not load', 'reload', 'crash', 'white screen', 'update'],
    blocks: [
      { type: 'p', text: 'When AVIkeep is updated while a tab is open, that tab can no longer load the parts it hasn’t used yet. It reloads itself once; if the message stays, choose **Reload page**.' },
      { type: 'p', text: 'The same message appears when the connection drops. Reconnect, then reload. Your data is not affected: an error on screen doesn’t change anything stored in your account.' },
      { type: 'note', tone: 'tip', text: 'If it keeps happening, open **Technical details** on the error screen, copy them, and send them to your administrator.' },
    ],
    action: { kind: 'route', label: 'Open the status page', to: '/support/status' },
    related: ['service-status', 'ask-your-administrator'],
  },
  {
    id: 'vault-locked-screen',
    topic: 'troubleshooting',
    title: 'Why AVIkeep asks for your password or PIN again',
    summary: 'It is the lock in front of what only you may read.',
    keywords: ['unlock', 'locked', 'enter password again', 'pin again', 'key missing', 'new browser', 'passkey'],
    blocks: [
      { type: 'p', text: '**Enter your password**: this browser doesn’t have the key to your encrypted things yet, for example after two weeks, in a new browser, or after signing in with a passkey that can’t open them. Your password opens them here. Nothing is lost.' },
      { type: 'p', text: '**The Vault asks for its PIN** each time it has locked: after a while without use, after signing out, and in each new tab.' },
      { type: 'note', tone: 'tip', text: 'A passkey marked **No password needed** signs you in and opens everything except the Vault in one go.' },
    ],
    action: { kind: 'route', label: 'Open the Vault', to: '/vault' },
    related: ['vault-pin', 'passkeys', 'recovery-key'],
  },
  {
    id: 'email-code-not-arriving',
    topic: 'troubleshooting',
    title: 'The email code didn’t arrive',
    summary: 'Check spam, wait a moment, then ask for a new code.',
    keywords: ['no email', 'code not received', 'verification email', 'spam', 'resend'],
    blocks: [
      {
        type: 'steps',
        items: [
          'Look in your spam or junk folder, and in the other tabs of your mailbox.',
          'Wait a minute: some providers deliver late.',
          'Choose **Resend code**. Only the newest code works, for 10 minutes.',
          'Is the address right? If not, choose **Cancel the change** and enter the right one. Your old address keeps working until the new one is confirmed.',
          'Still nothing? Ask your administrator. If the server can’t send email, the code is in its log.',
        ],
      },
    ],
    related: ['verify-your-email', 'ask-your-administrator'],
  },
]
